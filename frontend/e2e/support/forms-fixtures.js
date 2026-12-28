'use strict';
// The records the forms refer to: one project with its places, BOQ, partners, stock and people.
// `bulk` adds more than one page (200) of every record that a form offers in a list, to prove lists are complete.
const crypto = require('crypto');

module.exports = async function createFixtures(db, { bcrypt, bulk = false }) {
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const insert = async (table, values) => {
    const keys = Object.keys(values);
    return one(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, Object.values(values));
  };
  const password = `Forms-${crypto.randomBytes(9).toString('hex')}A9!`;
  const hash = await bcrypt.hash(password, 4);
  const role = async (key) => (await one('SELECT id FROM roles WHERE key = $1', [key])).id;
  const addUser = async (key, name) => {
    const row = await insert('users', { name, email: `${key}@forms.example.com`, password: hash, role: key, is_active: true });
    await insert('user_project_roles', { user_id: row.id, project_id: null, role_id: await role(key) });
    return row;
  };
  const owner = await addUser('owner', 'Forms Owner');
  const manager = await addUser('project_manager', 'Forms Manager');
  const engineer = await addUser('site_engineer', 'Forms Engineer');

  const client = await insert('clients', { code: 'CLI-F1', name_en: 'Fixture client', name_ar: 'عميل التجربة', is_active: true });
  const clientB = await insert('clients', { code: 'CLI-F2', name_en: 'Second client', name_ar: 'العميل الثاني', is_active: true });
  const project = await insert('projects', { code: 'FORM-1', name: 'Fixture tower', name_en: 'Fixture tower', name_ar: 'برج التجربة', project_type: 'residential', client_id: client.id, budget: 5000000, contract_value: 6000000, start_date: '2026-01-05', expected_completion: '2027-12-20', status: 'active', project_manager_id: null });
  const projectB = await insert('projects', { code: 'FORM-2', name: 'Other site', name_en: 'Other site', name_ar: 'موقع آخر', project_type: 'residential', client_id: clientB.id, budget: 100000, contract_value: 200000, status: 'active' });
  const phase = await insert('project_phases', { project_id: project.id, code: 'PH-1', name: 'Structure', name_en: 'Structure', name_ar: 'الهيكل', sort_order: 1 });
  const floor = await insert('project_locations', { project_id: project.id, code: 'F1', name: 'First floor', name_en: 'First floor', name_ar: 'الدور الأول' });
  const wbs = await insert('wbs_nodes', { project_id: project.id, code: 'W1', name: 'Structure works' });
  const workPackage = await insert('work_packages', { project_id: project.id, code: 'WP-1', name: 'Concrete package', wbs_node_id: wbs.id });
  const costCode = await one("SELECT * FROM cost_codes ORDER BY id LIMIT 1") || await insert('cost_codes', { code: 'CC-F1', name: 'Concrete', name_en: 'Concrete', name_ar: 'خرسانة' });
  const item = await insert('item_master', { code: 'ITM-F1', category: 'concrete', unit: 'm3', base_unit: 'm3', name_en: 'Fixture cement', name_ar: 'أسمنت التجربة', is_active: true });
  const itemB = await insert('item_master', { code: 'ITM-F2', category: 'steel', unit: 'ton', base_unit: 'ton', name_en: 'Fixture steel', name_ar: 'حديد التجربة', is_active: true });
  const section = await insert('boq_sections', { project_id: project.id, code: 'S1', name: 'Concrete works', name_en: 'Concrete works', name_ar: 'أعمال الخرسانة' });
  const boq = await insert('boq_items', { project_id: project.id, section_id: section.id, code: 'BOQ-F1', description: 'Raft concrete', description_en: 'Raft concrete', description_ar: 'خرسانة اللبشة', unit: 'm3', quantity: 5000, unit_rate: 1200.5, item_master_id: item.id });
  const supplier = await insert('suppliers', { code: 'SUP-F1', name_en: 'Fixture supplier', name_ar: 'مورد التجربة', is_active: true, specialty: 'concrete' });
  const supplierB = await insert('suppliers', { code: 'SUP-F2', name_en: 'Second supplier', name_ar: 'المورد الثاني', is_active: true, specialty: 'steel' });
  const supplierOrg = await insert('organizations', { code: 'ORG-S1', name_en: 'Fixture supplier', name_ar: 'مورد التجربة', org_type: 'supplier', legacy_supplier_id: supplier.id, status: 'active' });
  await db.query('UPDATE suppliers SET organization_id = $1 WHERE id = $2', [supplierOrg.id, supplier.id]);
  const sub = await insert('subcontractors', { code: 'SUB-F1', name: 'Fixture subcontractor', name_en: 'Fixture subcontractor', name_ar: 'مقاول التجربة', is_active: true });
  const subOrg = await insert('organizations', { code: 'ORG-C1', name_en: 'Fixture subcontractor', name_ar: 'مقاول التجربة', org_type: 'subcontractor', legacy_subcontractor_id: sub.id, status: 'active' });
  const consultantOrg = await insert('organizations', { code: 'ORG-E1', name_en: 'Fixture consultant', name_ar: 'استشاري التجربة', org_type: 'consultant', status: 'active' });
  for (const [org, type] of [[supplierOrg, 'supplier'], [subOrg, 'subcontractor'], [consultantOrg, 'consultant']]) await insert('project_participants', { project_id: project.id, organization_id: org.id, participant_type: type });
  const contract = await insert('sub_contracts', { contract_number: 'SC-F1', project_id: project.id, subcontractor_id: sub.id, contract_value: 100000, scope: 'Formwork', status: 'active' });
  const warehouse = await insert('warehouses', { name: 'Site store', name_en: 'Site store', name_ar: 'مخزن الموقع', type: 'project', project_id: project.id });
  const mainStore = await insert('warehouses', { name: 'Main store', name_en: 'Main store', name_ar: 'المخزن الرئيسي', type: 'main' });
  for (const store of [warehouse, mainStore]) for (const row of [item, itemB]) await insert('warehouse_stock', { warehouse_id: store.id, item_id: row.id, quantity: 5000, available_quantity: 5000, avg_unit_cost: 90 });
  // The stock balance is derived from the movements.
  for (const store of [warehouse, mainStore]) for (const row of [item, itemB]) await insert('stock_movements', { warehouse_id: store.id, material_id: row.id, movement_type: 'grn', quantity: 5000, unit_cost: 90, created_by: owner.id });
  // Purchasing in progress: an RFQ with a quotation, and an issued order waiting for its delivery and invoice.
  const rfq = await insert('rfqs', { rfq_number: 'RFQ-F1', project_id: project.id, title: 'Fixture RFQ', status: 'draft', created_by: owner.id });
  await insert('rfqs', { rfq_number: 'RFQ-F2', project_id: project.id, title: 'Second RFQ', status: 'draft', created_by: owner.id });
  const rfqLine = await insert('rfq_lines', { rfq_id: rfq.id, material_id: item.id, description: 'Fixture cement', quantity: 40, unit: 'm3' });
  for (const vendor of [supplier, supplierB]) await insert('rfq_vendors', { rfq_id: rfq.id, supplier_id: vendor.id, status: 'invited' });
  const quotation = await insert('supplier_quotations', { quotation_number: 'QT-F1', rfq_id: rfq.id, supplier_id: supplier.id, total_price: 4000, payment_terms: '30 days', delivery_terms: 'site', lead_time_days: 7, compliant: true, status: 'submitted', created_by: owner.id });
  await insert('supplier_quotation_lines', { quotation_id: quotation.id, rfq_line_id: rfqLine.id, material_id: item.id, quantity: 40, unit_price: 100, total_price: 4000 });
  const order = await insert('purchase_orders', { order_number: 'PO-F1', supplier_id: supplier.id, project_id: project.id, status: 'issued', total_amount: 500000, created_by: owner.id });
  await insert('purchase_order_lines', { purchase_order_id: order.id, material_id: item.id, description: 'Fixture cement', quantity: 5000, unit: 'm3', unit_rate: 100 });
  const employee = await insert('employees', { code: 'EMP-F1', name: 'Fixture employee', name_en: 'Fixture employee', name_ar: 'موظف التجربة', salary: 9000, status: 'active', hire_date: '2024-02-01', department: 'site', designation: 'Engineer' });
  const laborer = await insert('daily_laborers', { code: 'LAB-F1', full_name: 'Fixture labourer', full_name_en: 'Fixture labourer', daily_rate: 350.5, is_active: true, skill_category: 'mason' });
  const asset = await insert('assets', { code: 'AST-F1', name: 'Fixture excavator', name_en: 'Fixture excavator', name_ar: 'حفار التجربة', asset_type: 'equipment', status: 'active', current_project_id: project.id, daily_rate: 2500 });
  const workOrder = await insert('work_orders', { project_id: project.id, phase_id: phase.id, boq_section_id: section.id, title: 'Fixture work order', title_en: 'Fixture work order', title_ar: 'أمر عمل التجربة', status: 'in_progress', planned_start_date: '2026-11-01', planned_end_date: '2027-02-01' });
  const building = await insert('buildings', { project_id: project.id, code: 'B1', name: 'Block one', floors: 5 });
  const unit = await insert('units', { building_id: building.id, code: 'U-F1', type: 'apartment', area: 120, price: 1500000, status: 'available' });
  const activity = await insert('schedule_activities', { project_id: project.id, activity_code: 'ACT-F1', name: 'Pour raft', planned_start: '2026-12-01', planned_finish: '2027-01-15', original_duration: 40, status: 'in_progress' });
  const invoice = await insert('invoices', { invoice_number: 'INV-F1', project_id: project.id, client_id: client.id, amount: 40000, net_amount: 40000, issue_date: '2026-12-01', due_date: '2027-01-10', status: 'sent' });

  await insert('supplier_invoices', { invoice_number: 'SINV-F1', supplier_id: supplier.id, purchase_order_id: order.id, invoice_date: '2026-12-01', total_amount: 90000, tax_amount: 0, status: 'approved', match_status: 'matched', created_by: owner.id });
  const commitment = await insert('commitments', { commitment_number: 'COM-F1', project_id: project.id, source_type: 'purchase_order', source_id: order.id, party_name: 'Fixture supplier', original_amount: 500000, cancelled_amount: 0, status: 'active' });
  await insert('retention_ledger', { project_id: project.id, party_type: 'client', source_type: 'invoice', source_id: invoice.id, invoice_id: invoice.id, direction: 'held', amount: 2000 });

  // Records waiting for a decision.
  const ncr = await insert('ncrs', { ncr_number: 'NCR-F1', project_id: project.id, description: 'Fixture honeycombing', severity: 'minor', status: 'in_progress', raised_by: engineer.id });
  const instruction = await insert('engineer_instructions', { instruction_number: 'EI-F1', project_id: project.id, title: 'Fixture instruction', status: 'implemented', issued_by: engineer.id });
  const letter = await insert('correspondence', { corr_number: 'COR-F1', project_id: project.id, direction: 'outgoing', corr_type: 'letter', subject: 'Fixture letter', body: 'First text', status: 'sent', created_by: owner.id });
  const spareSupplier = await insert('suppliers', { code: 'SUP-F3', name_en: 'Spare vendor', name_ar: 'مورد احتياطي', is_active: true });
  const spareItem = await insert('item_master', { code: 'ITM-F3', category: 'steel', unit: 'ton', base_unit: 'ton', name_en: 'Spare material', name_ar: 'مادة احتياطية', is_active: true });
  const voidInvoice = await insert('invoices', { invoice_number: 'INV-F2', project_id: project.id, client_id: client.id, amount: 1000, net_amount: 1000, issue_date: '2026-12-01', due_date: '2027-01-10', status: 'sent' });
  const cancelOrder = await insert('work_orders', { project_id: project.id, phase_id: phase.id, title: 'Order to cancel', title_en: 'Order to cancel', title_ar: 'أمر للإلغاء', status: 'planned' });

  if (bulk) {
    const series = "generate_series(1, 230) AS n";
    const pad = "'ZZ ' || lpad(n::text, 4, '0')";
    await db.query(`INSERT INTO item_master (code, category, unit, base_unit, name_en, name_ar, is_active) SELECT 'ZI-' || n, 'concrete', 'm3', 'm3', ${pad}, ${pad}, true FROM ${series}`);
    await db.query(`INSERT INTO suppliers (code, name_en, name_ar, is_active) SELECT 'ZS-' || n, ${pad}, ${pad}, true FROM ${series}`);
    await db.query(`INSERT INTO clients (code, name_en, name_ar, is_active) SELECT 'ZC-' || n, ${pad}, ${pad}, true FROM ${series}`);
    await db.query(`INSERT INTO employees (code, name, name_en, name_ar, status, salary) SELECT 'ZE-' || n, ${pad}, ${pad}, ${pad}, 'active', 5000 FROM ${series}`);
    await db.query(`INSERT INTO daily_laborers (code, full_name, is_active, daily_rate) SELECT 'ZL-' || n, ${pad}, true, 300 FROM ${series}`);
    await db.query(`INSERT INTO projects (code, name, name_en, name_ar, status) SELECT 'ZP-' || n, ${pad}, ${pad}, ${pad}, 'active' FROM ${series}`);
    await db.query(`INSERT INTO boq_items (project_id, section_id, code, description, description_en, unit, quantity, unit_rate) SELECT $1, $2, 'ZB-' || n, ${pad}, ${pad}, 'm3', 10, 5 FROM ${series}`, [project.id, section.id]);
    await db.query(`INSERT INTO organizations (code, name_en, name_ar, org_type, status) SELECT 'ZO-' || n, ${pad}, ${pad}, 'supplier', 'active' FROM ${series}`);
  }
  const ids = {};
  for (const [key, row] of Object.entries({ owner, manager, engineer, client, project, projectB, phase, floor, workPackage, costCode, item, itemB, boq, supplier, supplierB, sub, contract, warehouse, mainStore, employee, laborer, asset, workOrder, building, unit, activity, invoice, consultantOrg, ncr, instruction, letter, spareSupplier, spareItem, voidInvoice, cancelOrder, commitment })) ids[key] = row.id;
  return { email: owner.email, password, ids };
};
