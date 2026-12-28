// What an approval is about, in words: titles of action items and notifications ("Payroll #12", not the template key).
const LABELS = {
  payroll: 'Payroll', expenses: 'Expense', purchase_request: 'Purchase request', purchase_order: 'Purchase order',
  rfq_award_recommendation: 'Supplier award', supplier_invoice: 'Supplier invoice', variation: 'Variation',
  payment_certificate: 'Payment certificate', permit: 'Permit to work', wir: 'Work inspection', mir: 'Material inspection',
  punch_item: 'Punch item', handover_process: 'Handover', warranty_claim: 'Warranty claim', observation: 'Observation',
  rfi: 'RFI', submittal: 'Submittal', ncr: 'NCR', invoices: 'Invoice', boq: 'BOQ change',
};

function recordLabel({ entity_type: type, entity_id: id }) {
  const words = String(type || 'record').replace(/_/g, ' ');
  return `${LABELS[type] || words.charAt(0).toUpperCase() + words.slice(1)} #${id}`;
}

module.exports = { recordLabel };
