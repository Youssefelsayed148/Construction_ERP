// What the three stock documents have in common, and what sets each apart (backend/src/routes/inventory.js). The rules
// themselves (stock balance, lots, what may still be returned or voided) stay on the server.
import { mayLoad } from '../../utils/access';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';

export const TYPES = ['issues', 'returns', 'adjustments'];
export const STATUSES = ['draft', 'posted', 'void'];
export const STATUS_BADGE = { draft: 'badge-warning', posted: 'badge-success', void: 'badge-danger' };

// The grant of each route: POST creates, PUT edits, posting an adjustment approves it, a void is its own action.
export const POST_ACTION = { issues: 'create', returns: 'create', adjustments: 'approve' };
export const mayDo = (user, action, projectId) => mayLoad(user, 'inventory', action, projectId);
export const canPost = (user, type, doc) => doc.status === 'draft' && mayDo(user, POST_ACTION[type], doc.project_id);
export const canEdit = (user, doc) => doc.status === 'draft' && mayDo(user, 'edit', doc.project_id);
// A posted return cannot be undone by a void; the server refuses it.
export const canVoid = (user, type, doc) => (doc.status === 'draft' || (doc.status === 'posted' && type !== 'returns'))
  && mayDo(user, 'void', doc.project_id);

export const itemLabel = (item, locale) => [item.code, localizedName(item, locale)].filter(Boolean).join(' - ');
export const materialOf = (line) => ({ id: line.material_id, code: line.material_code, name_en: line.material_name_en, name_ar: line.material_name_ar });

let lastKey = 0;
export const newLine = (values = {}) => {
  lastKey += 1;
  return { key: lastKey, item: null, quantity: '', direction: 'add', lotId: '', lotNumber: '', issueLineId: null, issued: null, returnable: null, notes: '', ...values };
};
export const isBlank = (line) => !line.item && line.quantity === '' && !line.notes;
export const lineFromDocument = (line) => newLine({
  item: materialOf(line), quantity: String(Math.abs(Number(line.quantity))), direction: Number(line.quantity) < 0 ? 'remove' : 'add',
  lotId: line.lot_id == null ? '' : String(line.lot_id), lotNumber: line.lot_number || '', issueLineId: line.issue_line_id ?? null, notes: line.notes || '',
});
// Issue lines that still have something out.
export const canReturn = (line) => line.returnable == null || Number(line.returnable) > 0;
// A line of a return that undoes an issue line: the server takes the lot and the cost from that issue.
export const lineFromIssue = (line) => newLine({ item: materialOf(line), issueLineId: line.id, issued: Number(line.quantity), returnable: Number(line.returnable ?? line.quantity), lotNumber: line.lot_number || '' });

// Lines taken from an issue and left without a quantity are not part of the return.
export const linesToSend = (lines) => lines.filter((line) => !(line.issueLineId != null && line.quantity === ''));

export function linePayload(type, line) {
  const quantity = Number(line.quantity);
  return {
    material_id: Number(line.item.id),
    quantity: type === 'adjustments' && line.direction === 'remove' ? -quantity : quantity,
    lot_id: line.lotId === '' ? null : Number(line.lotId),
    ...(type === 'returns' ? { issue_line_id: line.issueLineId } : {}),
    notes: line.notes.trim() || null,
  };
}

// Only what is needed to build the request; { [line key]: message key }.
export function incompleteLines(lines) {
  const problems = {};
  for (const line of linesToSend(lines)) {
    if (!line.item) problems[line.key] = 'chooseItem';
    else if (!(Number(line.quantity) > 0)) problems[line.key] = 'enterQuantity';
  }
  return problems;
}

const SHORTAGE = ['insufficient_stock', 'adjustment_exceeds_stock', 'lot_stock_unusable'];
export const isShortage = (error) => SHORTAGE.includes(error?.code);

// Which of the sent lines a refusal is about (their positions). `available` gives the usable quantity of a material, for
// the refusals that do not name a line.
export function refusedLines(error, lines, available = () => null) {
  const params = error?.params || {};
  const where = (test) => lines.flatMap((line, index) => (test(line) ? [index] : []));
  if (params.line != null) return [Number(params.line) - 1].filter((index) => index in lines);
  const field = /^lines\.(\d+)/.exec(params.field || '');
  if (field) return [Number(field[1])].filter((index) => index in lines);
  if (params.issue_line_id != null) return where((line) => Number(line.issue_line_id) === Number(params.issue_line_id));
  if (params.lot_id != null) return where((line) => Number(line.lot_id) === Number(params.lot_id));
  if (!isShortage(error)) return [];
  // An issue draws its quantity; an adjustment draws only where it is negative.
  const signed = error.code === 'adjustment_exceeds_stock' || lines.some((line) => String(line.quantity).startsWith('-'));
  const drawn = (line) => Math.max(0, signed ? -Number(line.quantity) : Number(line.quantity));
  const total = (id) => lines.filter((line) => Number(line.material_id) === Number(id)).reduce((sum, line) => sum + drawn(line), 0);
  return where((line) => {
    const usable = available(line.material_id);
    return usable != null && drawn(line) > 0 && total(line.material_id) > usable;
  });
}

// Refusals of these documents that the shared error catalog does not name.
const OWN_CODES = ['document_not_found', 'document_not_draft', 'document_already_void', 'line_quantity_invalid', 'line_material_required', 'lines_required',
  'material_not_found', 'lot_not_found', 'lot_scope_mismatch', 'lot_blocked', 'lot_expired', 'lot_insufficient', 'lot_stock_unusable', 'issue_line_invalid',
  'issue_line_mismatch', 'adjustment_exceeds_stock', 'issue_has_returns', 'return_cannot_be_voided'];
export const refusalText = (error, t) => (OWN_CODES.includes(error?.code) ? t(`inventory.documents.errors.${error.code}`) : errorMessage(error, t));
