// The simple payment certificate of a subcontract: draft -> certified -> paid. Paying it books the project cost.
// Until it is paid it can be cancelled with a reason.
// All amounts are to date: the work done so far less the deductions and less what earlier certificates already paid.
//
// A subcontract can also be claimed with payment applications (services/commercialRecords.js), whose certificates post
// to the ledger. The two are separate records of the same work, so once one of them has booked a subcontract the other
// is refused.
'use strict';

const numbering = require('./numbering');
const money = require('../utils/money');
const { bad, conflict, missing, forbidden, makerCheckerEnforced, assertNotMaker } = require('./commercialErrors');

const BEFORE = { certified: 'draft', paid: 'certified' };

async function paidToDate(q, contractId) {
  return (await q("SELECT COALESCE(SUM(net_payable), 0) AS total FROM sub_payment_certificates WHERE sub_contract_id = $1 AND status = 'paid'", [contractId])).rows[0].total;
}

// The row lock makes two people working on the same subcontract wait for each other.
async function lockContract(q, contractId) {
  const contract = (await q('SELECT id, project_id FROM sub_contracts WHERE id = $1 FOR UPDATE', [contractId])).rows[0];
  if (!contract) throw missing('contract_not_found', `Subcontract #${contractId} not found`, { contract_id: contractId });
  return contract;
}

async function assertNotOnApplications(q, contractId) {
  const row = (await q("SELECT certificate_number FROM payment_certificates WHERE party_type = 'subcontractor' AND sub_contract_id = $1 AND status = 'certified' LIMIT 1", [contractId])).rows[0];
  if (row) throw conflict('sub_contract_uses_applications', `This subcontract is already certified through payment applications (${row.certificate_number})`, { certificate_number: row.certificate_number });
}

async function assertNotOnSimpleCertificates(q, contractId) {
  if (contractId == null) return;
  await lockContract(q, contractId);
  const row = (await q("SELECT certificate_number FROM sub_payment_certificates WHERE sub_contract_id = $1 AND status IN ('certified', 'paid') LIMIT 1", [contractId])).rows[0];
  if (row) throw conflict('sub_contract_uses_certificates', `This subcontract already has a certified payment certificate (${row.certificate_number})`, { certificate_number: row.certificate_number });
}

// Less than what was already paid would pay the difference twice; more is allowed (paid before the system was used).
async function assertPreviousPaid(q, contractId, previousPaid) {
  const paid = await paidToDate(q, contractId);
  if (money.toMinor(previousPaid) < money.toMinor(paid)) {
    throw conflict('sub_certificate_previous_paid_too_low', `Earlier certificates already paid ${paid}`, { paid });
  }
}

async function createCertificate(q, value, user) {
  if (value.period_to < value.period_from) throw bad('sub_certificate_period_invalid', 'The period cannot end before it starts', {});
  const contract = await lockContract(q, value.sub_contract_id);
  await assertNotOnApplications(q, contract.id);
  const previousPaid = value.previous_paid ?? await paidToDate(q, contract.id);
  await assertPreviousPaid(q, contract.id, previousPaid);
  const net = [value.retention_deduction, previousPaid, value.penalties, value.materials_deducted]
    .reduce((rest, part) => rest - money.toMinor(part), money.toMinor(value.work_value));
  if (net <= 0n) throw bad('certificate_net_non_positive', 'The net certificate must be greater than zero', {});
  const number = await numbering.nextNumber(q, { table: 'sub_payment_certificates', column: 'certificate_number', prefix: 'PC', pad: 4 });
  const row = (await q(
    `INSERT INTO sub_payment_certificates (certificate_number, sub_contract_id, period_from, period_to, work_value, retention_deduction, previous_paid, penalties, materials_deducted, net_payable, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [number, contract.id, value.period_from, value.period_to, value.work_value, value.retention_deduction, previousPaid, value.penalties, value.materials_deducted, money.format(net), value.notes || null, user.id]
  )).rows[0];
  return { row, projectId: contract.project_id };
}

async function moveCertificate(q, id, status, user) {
  const before = (await q('SELECT * FROM sub_payment_certificates WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!before) throw missing('sub_certificate_not_found', `Certificate #${id} not found`, { id });
  if (before.status !== BEFORE[status]) {
    throw conflict('sub_certificate_invalid_step', `Certificate ${before.certificate_number} is ${before.status}: it cannot become ${status}`, { status: before.status });
  }
  if (status === 'certified') await assertNotMaker(q, before.created_by, user.id, 'payment certificate');
  // Two people for a payment: whoever certified the amount does not also record it as paid.
  if (status === 'paid' && before.certified_by != null && Number(before.certified_by) === Number(user.id) && await makerCheckerEnforced(q)) {
    throw forbidden('sub_certificate_same_person', 'The person who certified this certificate cannot also mark it as paid', {});
  }
  const contract = await lockContract(q, before.sub_contract_id);
  await assertNotOnApplications(q, contract.id);
  // Another certificate may have been paid since this one was prepared.
  await assertPreviousPaid(q, contract.id, before.previous_paid);
  const row = (await q(
    `UPDATE sub_payment_certificates SET status = $2::varchar, certified_by = COALESCE(certified_by, $3),
            paid_at = CASE WHEN $2::varchar = 'paid' THEN NOW() ELSE paid_at END, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [before.id, status, user.id]
  )).rows[0];
  return { before, row, projectId: contract.project_id };
}

// A paid certificate has booked its cost and stays. Cancelling the only certified one reopens payment applications.
async function cancelCertificate(q, id, reason, user) {
  const before = (await q('SELECT * FROM sub_payment_certificates WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!before) throw missing('sub_certificate_not_found', `Certificate #${id} not found`, { id });
  if (!['draft', 'certified'].includes(before.status)) {
    throw conflict('sub_certificate_not_cancellable', `Certificate ${before.certificate_number} is ${before.status}: it cannot be cancelled`, { status: before.status });
  }
  const contract = await lockContract(q, before.sub_contract_id);
  const row = (await q(
    `UPDATE sub_payment_certificates SET status = 'cancelled', cancelled_by = $2, cancelled_at = NOW(), cancel_reason = $3, updated_at = NOW()
      WHERE id = $1 RETURNING *`, [before.id, user.id, reason])).rows[0];
  return { before, row, projectId: contract.project_id };
}

module.exports = { paidToDate, createCertificate, moveCertificate, cancelCertificate, assertNotOnSimpleCertificates };
