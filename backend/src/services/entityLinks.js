'use strict';

// The one place that knows on which screen a record is shown. Action items, notifications and search results get
// their `link` here:
//   /projects/<project>/<page>?tab=<tab>&item=<record>   or   /<page>?item=<record>
// null when no screen shows the record, or when the reader has no grant (or no seat) for that screen, so a link never
// names a project its reader may not see. The screen's own API still authorizes the request.

const policy = require('./policy');

const inProject = (page, tab, module, table) => ({ page, tab, module, table });
const company = (path, module, action = 'view') => ({ path, module, action });

// The procurement tab opens on its requests; every other list is a section of it.
const PROCUREMENT = (section, table) => ({ ...inProject('operations', section ? `procurement&section=${section}` : 'procurement', 'procurement', table) });
const FINANCE = (table) => inProject('operations', 'finance', 'finance', table);
// Records that reach their project through another one.
const VIA_PURCHASE_ORDER = (table) => `(SELECT r.id, po.project_id FROM ${table} r JOIN purchase_orders po ON po.id = r.purchase_order_id)`;

// Keys are the entity types the workflow engine, the event dispatcher and the action items really use. The two-stage
// approvals name the module (purchase_orders, expenses, grn...), so both spellings are listed.
const RECORDS = {
  project: { page: '', module: 'projects', own: true },
  boq_item: inProject('boq', null, 'boq', 'boq_items'),
  schedule_activity: inProject('schedule', 'activities', 'schedule', 'schedule_activities'),
  work_order: inProject('work-orders', null, 'work-orders', 'work_orders'),

  site_daily_report: inProject('site', 'reports', 'site', 'site_daily_reports'),
  engineer_instruction: inProject('site', 'instructions', 'site', 'engineer_instructions'),
  site_visit: inProject('site', 'visits', 'site', 'site_visits'),
  sticky_note: inProject('site', 'today', 'site', 'sticky_notes'),

  quality_test: inProject('qhse', 'tests', 'qhse', 'quality_tests'),
  ncr: inProject('qhse', 'ncrs', 'qhse', 'ncrs'),
  itp: inProject('qhse', 'itp', 'qhse', 'itps'),
  wir: inProject('qhse', 'wirs', 'qhse', 'wirs'),
  punch_item: inProject('qhse', 'punch', 'qhse', 'punch_items'),
  corrective_action: inProject('qhse', 'capa', 'qhse', 'corrective_actions'),
  mock_up: inProject('qhse', 'mockups', 'qhse', 'mock_ups'),
  calibration_record: inProject('qhse', 'calibration', 'qhse', 'calibration_records'),
  qaqc_certificate: inProject('qhse', 'certificates', 'qhse', 'qaqc_certificates'),
  safety_inspection: inProject('qhse', 'inspections', 'qhse', 'safety_inspections'),

  permit: inProject('hse', 'permits', 'hse', 'permits'),
  incident: inProject('hse', 'incidents', 'hse', 'incidents'),
  near_miss: inProject('hse', 'nearmisses', 'hse', 'near_misses'),
  jsa: inProject('hse', 'jsa', 'hse', 'jsas'),

  purchase_request: PROCUREMENT(null, 'purchase_requests'),
  rfq: PROCUREMENT('rfqs', 'rfqs'),
  rfq_award_recommendation: PROCUREMENT('awards', '(SELECT a.id, r.project_id FROM rfq_award_recommendations a JOIN rfqs r ON r.id = a.rfq_id)'),
  purchase_order: PROCUREMENT('orders', 'purchase_orders'),
  material_inspection_request: PROCUREMENT('receipts', 'material_inspection_requests'),
  goods_receipt_note: PROCUREMENT('receipts', VIA_PURCHASE_ORDER('goods_receipt_notes')),
  supplier_invoice: PROCUREMENT('invoices', VIA_PURCHASE_ORDER('supplier_invoices')),
  payment_application: FINANCE('payment_applications'),
  payment_certificate: FINANCE('payment_certificates'),
  credit_note: FINANCE('credit_notes'),
  guarantee: inProject('operations', 'guarantees', 'commercial', 'guarantees'),
  insurance: inProject('operations', 'guarantees&section=insurances', 'commercial', 'insurances'),

  project_document: inProject('documents', 'library', 'docs', 'project_documents'),
  project_rfi: inProject('documents', 'rfis', 'docs', 'project_rfis'),
  project_submittal: inProject('documents', 'submittals', 'docs', 'project_submittals'),
  transmittal: inProject('documents', 'transmittals', 'docs', 'transmittals'),
  correspondence: inProject('documents', 'correspondence', 'docs', 'correspondence'),

  handover_process: inProject('handover', 'lifecycle', 'handover', 'handover_processes'),
  handover_package_item: inProject('handover', 'package', 'handover', 'handover_package_items'),
  asset_register: inProject('handover', 'assets', 'handover', 'asset_register'),
  warranty_claim: inProject('handover', 'claims', 'handover', 'warranty_claims'),

  approval_request: company('/my-actions?tab=approvals', 'approvals'),
  invoice: company('/invoices', 'invoices'),
  expense: company('/expenses', 'expenses'),
  delivery: { receiving: true, table: VIA_PURCHASE_ORDER('deliveries') },
  stock_reservation: company('/reservations', 'warehouses'),
  item: company('/inventory', 'items'),
  // Issue, return and adjustment notes share a table; the note's type is its tab.
  inventory_document: { page: 'inventory/documents', module: 'inventory', tabbed: true,
    table: "(SELECT d.id, COALESCE(d.project_id, w.project_id) AS project_id, d.doc_type || 's' AS tab FROM inventory_documents d JOIN warehouses w ON w.id = d.warehouse_id)" },
  supplier: company('/suppliers', 'suppliers'),
  client: company('/clients', 'clients'),
  asset: company('/assets', 'assets'),
  legal_document: company('/legal', 'legal'),
  employee: company('/hr', 'hr'),
  payroll_period: company('/hr/payroll', 'payroll'),
};
const ALIASES = {
  mir: 'material_inspection_request', rfi: 'project_rfi', submittal: 'project_submittal', punch: 'punch_item',
  handover: 'handover_process', warranty: 'warranty_claim', // the claim workflow announces its result as "warranty"
  safety_incident: 'incident', material: 'item', grn: 'goods_receipt_note', purchase_orders: 'purchase_order',
  permits: 'permit', invoices: 'invoice', expenses: 'expense', payroll: 'payroll_period', legal: 'legal_document', assets: 'asset',
};
const ruleFor = (type) => {
  const key = Object.prototype.hasOwnProperty.call(ALIASES, type) ? ALIASES[type] : type;
  return Object.prototype.hasOwnProperty.call(RECORDS, key) ? RECORDS[key] : null;
};
const isId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0;

// may(module, action, projectId) from policy rows (policy.loadUserPolicy, or the previewed role's grants).
const accessFrom = (rows) => (module, action, projectId) => policy.decide({ rows, module, action, projectId }).allowed;

const deliveryLink = (project, item) => `/deliveries?project=${Number(project)}&item=${item}`;

// The link of one record whose project is already known.
function linkFor({ type, id, projectId, tab }, may) {
  const rule = ruleFor(type);
  if (!rule || !isId(id)) return null;
  if (rule.path) return may(rule.module, rule.action) ? `${rule.path}${rule.path.includes('?') ? '&' : '?'}item=${Number(id)}` : null;
  if (rule.tabbed) return tab && may(rule.module, 'view', projectId) ? `/${rule.page}?tab=${tab}&item=${Number(id)}` : null;
  const project = rule.own ? id : projectId;
  // Whoever receives deliveries without the procurement grants (the storekeeper) opens an order on the deliveries page.
  const receives = isId(project) && may('procurement', 'receive', Number(project));
  if (rule.receiving) return receives ? deliveryLink(project, Number(id)) : null;
  if (rule === RECORDS.purchase_order && receives && !may('procurement', 'view', Number(project))) return deliveryLink(project, `order-${Number(id)}`);
  if (!isId(project) || !may(rule.module, 'view', Number(project))) return null;
  // The operations page opens for procurement or invoice viewers (frontend utils/projectNav.js); its tabs check their own module.
  if (rule.page === 'operations' && !['procurement', 'invoices'].some((module) => may(module, 'view', Number(project)))) return null;
  if (rule.own) return `/projects/${Number(project)}`;
  return `/projects/${Number(project)}/${rule.page}?${rule.tab ? `tab=${rule.tab}&` : ''}item=${Number(id)}`;
}

// Fills the missing project of each reference: one query per record type, never one per row.
async function resolveProjects(client, refs) {
  const wanted = new Map();
  for (const ref of refs) {
    const table = ruleFor(ref.type)?.table;
    if (!table || (ref.projectId != null && !ruleFor(ref.type).tabbed) || !isId(ref.id)) continue;
    if (!wanted.has(table)) wanted.set(table, []);
    wanted.get(table).push(ref);
  }
  for (const [table, group] of wanted) {
    const ids = [...new Set(group.map((ref) => Number(ref.id)))];
    const { rows } = await client.query(`SELECT * FROM ${table} src WHERE src.id = ANY($1)`, [ids]);
    const found = new Map(rows.map((row) => [Number(row.id), row]));
    for (const ref of group) {
      ref.projectId = found.get(Number(ref.id))?.project_id ?? null;
      ref.tab = found.get(Number(ref.id))?.tab;
    }
  }
}

// Map of workflow instance id -> row, for the action items that came from a workflow.
async function instancesOf(client, items) {
  const ids = [...new Set(items.filter((it) => it.workflow_instance_id != null).map((it) => Number(it.workflow_instance_id)))];
  if (!ids.length) return new Map();
  const { rows } = await client.query(
    'SELECT id, entity_type, entity_id, project_id, legacy_approval_id, current_step_key, status FROM workflow_instances WHERE id = ANY($1)', [ids]);
  return new Map(rows.map((row) => [Number(row.id), row]));
}

// What an action item is about: the record of its workflow, or its own source. A two-stage approval still waiting is
// decided in the approvals list, so that is where its link goes.
function actionReference(item, instances) {
  if (item.workflow_instance_id == null) return { type: item.source_type, id: item.source_id, projectId: item.project_id };
  const instance = instances.get(Number(item.workflow_instance_id));
  if (!instance) return { type: null };
  if (instance.legacy_approval_id != null && instance.status === 'active') return { type: 'approval_request', id: instance.legacy_approval_id };
  return { type: instance.entity_type, id: instance.entity_id, projectId: item.project_id ?? instance.project_id };
}

async function linksOf(client, refs, userId) {
  if (!refs.some((ref) => ruleFor(ref.type))) return refs.map(() => null);
  await resolveProjects(client, refs);
  const may = accessFrom(await policy.loadUserPolicy(userId, client.query));
  return refs.map((ref) => linkFor(ref, may));
}

// Adds `link` and the project's names to action items, in place. `maySeeProject` is the caller's seat rule: an item
// handed to somebody without a seat on its project keeps that project unnamed.
async function linkActions(client, items, instances, userId, maySeeProject) {
  const links = await linksOf(client, items.map((item) => actionReference(item, instances)), userId);
  const ids = [...new Set(items.filter((it) => it.project_id != null && maySeeProject(Number(it.project_id))).map((it) => Number(it.project_id)))];
  const { rows } = ids.length ? await client.query('SELECT * FROM projects WHERE id = ANY($1)', [ids]) : { rows: [] };
  const projects = new Map(rows.map((row) => [Number(row.id), row]));
  items.forEach((item, i) => {
    const project = projects.get(Number(item.project_id));
    item.link = links[i];
    item.project_name_en = project?.name_en || project?.name || null;
    item.project_name_ar = project?.name_ar || project?.name || null;
  });
}

// Notification rows with `link`. One about an action item opens the record behind it, else the item in My Work.
async function linkNotifications(query, rows, userId) {
  const client = { query };
  const actionIdOf = (row) => (row.action_item_id ?? (row.entity_type === 'action_item' ? row.entity_id : null));
  const ids = [...new Set(rows.map(actionIdOf).filter((id) => id != null).map(Number))];
  const actions = ids.length ? (await query(
    'SELECT id, source_type, source_id, project_id, workflow_instance_id FROM action_items WHERE id = ANY($1)', [ids])).rows : [];
  const instances = await instancesOf(client, actions);
  const byId = new Map(actions.map((action) => [Number(action.id), action]));
  const references = rows.map((row) => {
    const action = byId.get(Number(actionIdOf(row)));
    return action ? actionReference(action, instances) : { type: row.entity_type, id: row.entity_id };
  });
  const links = await linksOf(client, references, userId);
  return rows.map((row, i) => ({ ...row, link: links[i] || (byId.has(Number(actionIdOf(row))) ? `/my-actions?item=${Number(actionIdOf(row))}` : null) }));
}

module.exports = { RECORDS, ALIASES, accessFrom, linkFor, instancesOf, linkActions, linkNotifications };
