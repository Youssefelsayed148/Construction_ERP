'use strict';

// Reminders for guarantees and insurances that are about to expire: one 30 days before, one 7 days before and one on
// the expiry date. Each person is told once per record, expiry date and stage; the notification's idempotency key is
// what remembers it, so a repeated or parallel run sends nothing twice and a renewed date starts again.
const { query: defaultQuery } = require('../config/database');
const policy = require('./policy');
const sweepLeader = require('./sweepLeader');
const notificationService = require('./notificationService');

const FIRST_NOTICE_DAYS = 30;
const LAST_NOTICE_DAYS = 7;

const KINDS = [
  { type: 'guarantee', label: 'Guarantee', table: 'guarantees', number: 'guarantee_number', expires: 'expires_on' },
  { type: 'insurance', label: 'Insurance', table: 'insurances', number: 'insurance_number', expires: 'expiry_date' },
];

const stageOf = (days) => (days <= 0 ? 'expired' : days <= LAST_NOTICE_DAYS ? '7' : days <= FIRST_NOTICE_DAYS ? '30' : null);

function wording(kind, record) {
  const name = `${kind.label} ${record.number}`;
  if (record.days < 0) return { title: `${name} has expired`, body: `Expired on ${record.expires}.` };
  if (record.days === 0) return { title: `${name} expires today`, body: `Expires on ${record.expires}.` };
  return { title: `${name} expires in ${record.days} day${record.days === 1 ? '' : 's'}`, body: `Expires on ${record.expires}.` };
}

// The people who maintain these records on a project: whoever holds commercial:edit there through a live seat.
async function recipients(q) {
  const users = (await q(
    `SELECT u.id, u.name, u.email, u.role FROM users u
      WHERE u.is_active = true AND EXISTS (SELECT 1 FROM user_project_roles s WHERE s.user_id = u.id) ORDER BY u.id`)).rows;
  const withRows = [];
  for (const user of users) withRows.push({ user, rows: await policy.loadUserPolicy(user.id, q) });
  return (projectId) => withRows
    .filter(({ rows }) => policy.decide({ rows, module: 'commercial', action: 'edit', projectId }).allowed)
    .map(({ user }) => user);
}

async function runCommercialExpirySweep(q = defaultQuery) {
  const due = [];
  for (const kind of KINDS) {
    const { rows } = await q(
      `SELECT id, project_id, ${kind.number} AS number, to_char(${kind.expires}, 'YYYY-MM-DD') AS expires,
              (${kind.expires} - CURRENT_DATE) AS days
         FROM ${kind.table}
        WHERE status = 'active' AND ${kind.expires} <= CURRENT_DATE + $1::int ORDER BY id`, [FIRST_NOTICE_DAYS]);
    due.push(...rows.map((record) => ({ kind, record })));
  }
  if (!due.length) return { records: 0 };
  const peopleFor = await recipients(q);
  for (const { kind, record } of due) {
    const message = {
      ...wording(kind, record), eventType: `${kind.type}.expiring`, entityType: kind.type, entityId: record.id,
      idempotencyKey: `commercial-expiry:${kind.type}:${record.id}:${record.expires}:${stageOf(record.days)}`,
    };
    for (const user of peopleFor(record.project_id)) {
      await notificationService.notify({ ...message, userId: user.id, user }, { query: q, channels: ['in_app'] });
    }
  }
  return { records: due.length };
}

function initCommercialExpiryScheduler() {
  const { timer, execute } = sweepLeader.leaderInterval('commercial_expiry', 12 * 3600 * 1000, (q) => runCommercialExpirySweep(q));
  execute().catch((e) => console.error('[COMMERCIAL] initial expiry reminder run failed:', e.message));
  return timer;
}

module.exports = { runCommercialExpirySweep, initCommercialExpiryScheduler };
