'use strict';

// Upgrade preflight. READ ONLY. Run it with the NEW code against the database (or, better, a restored copy of it)
// BEFORE `npm run migrate`:
//   npm run preflight [-- --json] [--limit=20]
// Lists, per check, the existing rows that would stop a migration or that break a rule a migration adds.
// Exit code: 0 = nothing to fix, 2 = at least one check has offending rows, 1 = the preflight itself failed.
// The informational list of rows the migrations 0001-0017 will rewrite stays in scripts/preflight-upgrade.sql.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
const BLOCKS = 'migration stops';
const INVALID = 'row breaks a new rule';

// CHECK constraints added NOT VALID are read from the migration files themselves, so this list cannot drift from
// them: the old rows stay, but every later update of such a row is refused.
function notValidChecks(dir = MIGRATIONS_DIR) {
  const out = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '');
    for (const m of sql.matchAll(/ALTER TABLE (\w+)\s+ADD CONSTRAINT (\w+)\s+CHECK \(([\s\S]*?)\)\s*NOT VALID;/g)) {
      out.push({ migration: file.slice(0, 4), table: m[1], name: m[2], expr: m[3] });
    }
    for (const m of sql.matchAll(/pg_temp\.add_check\('(\w+)',\s*'(\w+)',\s*(?:'((?:[^']|'')*)'|\$c\$([\s\S]*?)\$c\$)\)/g)) {
      out.push({ migration: file.slice(0, 4), table: m[1], name: m[2], expr: m[4] !== undefined ? m[4] : m[3].replace(/''/g, "'") });
    }
  }
  return out;
}

const unresolvedWorkPackage = (table) => `
  SELECT '${table}' AS table_name, t.id, t.project_id, t.work_package FROM ${table} t
   WHERE NULLIF(btrim(t.work_package), '') IS NOT NULL
     AND (SELECT count(*) FROM work_packages wp WHERE wp.project_id = t.project_id AND wp.code = btrim(t.work_package)) = 0
     AND (SELECT count(*) FROM work_packages wp WHERE wp.project_id = t.project_id AND wp.name = btrim(t.work_package)) <> 1`;

const UNIT_ENTRIES = `item_master i, jsonb_array_elements((CASE WHEN jsonb_typeof(i.unit_conversions) = 'array'
  THEN i.unit_conversions ELSE '[]'::jsonb END)) e`;

// Each query returns the offending rows. pendingOnly: the rule applies to the upgrade only, so it is not run once
// that migration is recorded (the application may legitimately write such rows afterwards).
const CHECKS = [
  { migration: '0013', severity: BLOCKS, title: 'more than one pending approval request for one record',
    sql: `SELECT module_name, request_type, request_id, array_agg(id ORDER BY id) AS approval_ids FROM approval_requests
           WHERE status = 'pending' GROUP BY 1, 2, 3 HAVING count(*) > 1` },
  { migration: '0013', severity: BLOCKS, title: 'more than one current version of a document',
    sql: `SELECT document_id, array_agg(id ORDER BY id) AS version_ids FROM document_versions
           WHERE is_current GROUP BY 1 HAVING count(*) > 1` },
  { migration: '0015', severity: INVALID, title: 'journal entry whose debits differ from its credits (editing its lines will be refused)',
    sql: `SELECT journal_entry_id, sum(debit) AS debit, sum(credit) AS credit FROM journal_entry_lines
           GROUP BY 1 HAVING COALESCE(sum(debit), 0) <> COALESCE(sum(credit), 0)` },
  { migration: '0017', severity: BLOCKS, title: 'approval request with more than one workflow instance',
    sql: `SELECT legacy_approval_id, array_agg(id ORDER BY id) AS instance_ids FROM workflow_instances
           WHERE legacy_approval_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1` },
  { migration: '0018', severity: BLOCKS, title: 'more than one project cost row for one source document',
    sql: `SELECT source_type, source_id, array_agg(id ORDER BY id) AS cost_ids FROM project_costs
           WHERE source_id IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1` },
  // Unique journal indexes of 0016, 0018, 0023, 0043 and 0045.
  { migration: '0018', severity: BLOCKS, title: 'more than one journal posting of the same kind for one document',
    sql: `SELECT reference_type, reference_id, array_agg(id ORDER BY id) AS entry_ids FROM journal_entries
           WHERE reference_type IN ('client_invoice', 'client_invoice_void', 'client_payment', 'client_payment_void',
             'grn_cost', 'supplier_invoice_cost', 'supplier_invoice_cost_void', 'supplier_payment', 'supplier_payment_void',
             'supplier_return_cost', 'subcontractor_certificate', 'subcontractor_certificate_void',
             'retention_release', 'retention_release_void')
             AND reference_id IS NOT NULL
           GROUP BY 1, 2 HAVING count(*) > 1` },
  { migration: '0024', severity: BLOCKS, title: 'two open purchase requisitions with the same source_key',
    sql: `SELECT source_key, array_agg(id ORDER BY id) AS request_ids FROM purchase_requests
           WHERE source_key IS NOT NULL AND status IN ('draft', 'submitted', 'budget_check', 'authority_approval')
           GROUP BY 1 HAVING count(*) > 1` },
  { migration: '0029', severity: BLOCKS, title: 'stock movement with quantity <= 0 in a type that must be positive',
    sql: `SELECT id, movement_type, quantity FROM stock_movements
           WHERE quantity <= 0 AND movement_type NOT IN ('adjustment', 'reversal')` },
  { migration: '0031', severity: BLOCKS, pendingOnly: true, title: 'a custom role already uses a new standard role key',
    sql: `SELECT id, key FROM roles WHERE is_system IS NOT TRUE AND key IN ('owner_ceo', 'coo', 'projects_director',
             'construction_manager', 'site_manager', 'planning_engineer', 'technical_office_engineer', 'commercial_manager',
             'contracts_manager', 'procurement_manager', 'procurement_officer', 'accountant_ar', 'accountant_ap',
             'qa_qc_manager', 'hse_manager', 'equipment_manager', 'hr_manager', 'business_development', 'client_executive',
             'client_reviewer', 'pmc_manager', 'consultant_coordinator', 'consultant_reviewer', 'subcontractor_manager',
             'subcontractor_site_engineer', 'supplier_sales', 'testing_lab')` },
  { migration: '0033', severity: BLOCKS, pendingOnly: true, title: 'work_package text that matches no single work package of its project',
    sql: ['itps', 'wirs', 'schedule_activities'].map(unresolvedWorkPackage).join(' UNION ALL ') },
  { migration: '0034', severity: BLOCKS, pendingOnly: true, title: 'item unit_conversions that is not a list',
    sql: `SELECT id FROM item_master WHERE unit_conversions IS NOT NULL AND jsonb_typeof(unit_conversions) <> 'array'
             AND unit_conversions <> '{}'::jsonb` },
  { migration: '0034', severity: BLOCKS, pendingOnly: true, title: 'incomplete, non-positive or self-referring unit conversion',
    sql: `SELECT i.id, e AS conversion FROM ${UNIT_ENTRIES}
           WHERE NULLIF(btrim(e->>'from_unit'), '') IS NULL OR NULLIF(btrim(e->>'to_unit'), '') IS NULL
              OR (e->>'factor') IS NULL
              OR (CASE WHEN (e->>'factor') ~ '^[0-9]*\\.?[0-9]+$' THEN (e->>'factor')::numeric <= 0 ELSE true END)
              OR lower(e->>'from_unit') = lower(e->>'to_unit')` },
  { migration: '0034', severity: BLOCKS, pendingOnly: true, title: 'one unit conversion declared twice with different factors',
    sql: `SELECT i.id, e->>'from_unit' AS from_unit, e->>'to_unit' AS to_unit FROM ${UNIT_ENTRIES}
           GROUP BY 1, 2, 3
          HAVING count(DISTINCT CASE WHEN (e->>'factor') ~ '^[0-9]*\\.?[0-9]+$' THEN (e->>'factor')::numeric END) > 1` },
  { migration: '0035', severity: BLOCKS, title: 'awarded RFQ pointing at a quotation that is not on that RFQ',
    sql: `SELECT r.id, r.awarded_quotation_id FROM rfqs r
            LEFT JOIN supplier_quotations q ON q.id = r.awarded_quotation_id AND q.rfq_id = r.id
           WHERE r.awarded_quotation_id IS NOT NULL AND q.id IS NULL` },
  { migration: '0066', severity: BLOCKS, pendingOnly: true, title: 'commitment whose purchase order or subcontract has no project',
    sql: `SELECT c.id, c.source_type, c.source_id FROM commitments c
            JOIN purchase_orders po ON c.source_type = 'purchase_order' AND po.id = c.source_id WHERE po.project_id IS NULL
          UNION ALL
          SELECT c.id, c.source_type, c.source_id FROM commitments c
            JOIN sub_contracts sc ON c.source_type = 'sub_contract' AND sc.id = c.source_id WHERE sc.project_id IS NULL` },
];

function allChecks() {
  const constraints = notValidChecks().map((c) => ({
    migration: c.migration, severity: INVALID, title: `${c.table}: ${c.name}`,
    sql: `SELECT * FROM ${c.table} WHERE NOT (${c.expr})`,
    // Only the id and the columns the rule reads are shown, not the whole record.
    show: (row) => Object.fromEntries(Object.entries(row).filter(([key]) => key === 'id' || new RegExp(`\\b${key}\\b`).test(c.expr))),
  }));
  return [...CHECKS, ...constraints].sort((a, b) => a.migration.localeCompare(b.migration));
}

// client: one connected pg client. Returns one result per check.
async function runPreflight(client, { limit = 20 } = {}) {
  const results = [];
  await client.query('BEGIN TRANSACTION READ ONLY');
  try {
    const ledger = (await client.query("SELECT to_regclass('schema_migrations') AS t")).rows[0].t;
    const applied = new Set(ledger
      ? (await client.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version.slice(0, 4)) : []);
    for (const check of allChecks()) {
      const result = { migration: check.migration, title: check.title, severity: check.severity, count: 0, rows: [] };
      results.push(result);
      if (check.pendingOnly && applied.has(check.migration)) { result.skipped = 'migration already applied'; continue; }
      await client.query('SAVEPOINT preflight_check');
      try {
        result.count = Number((await client.query(`SELECT count(*) AS n FROM (${check.sql}) offending`)).rows[0].n);
        if (result.count && limit > 0) {
          const rows = (await client.query(
            `SELECT row_to_json(offending) AS r FROM (${check.sql}) offending LIMIT ${Number(limit) | 0}`)).rows;
          result.rows = rows.map((x) => (check.show ? check.show(x.r) : x.r));
        }
        await client.query('RELEASE SAVEPOINT preflight_check');
      } catch (error) {
        // 42P01 / 42703: an earlier pending migration has not created the table or column yet, so no row can break it.
        if (error.code !== '42P01' && error.code !== '42703') throw new Error(`${check.migration} ${check.title}: ${error.message}`);
        await client.query('ROLLBACK TO SAVEPOINT preflight_check');
        result.skipped = `not created yet (${error.message})`;
      }
    }
  } finally {
    await client.query('ROLLBACK');
  }
  return results;
}

function formatReport(results) {
  const lines = [];
  for (const r of results) {
    const state = r.skipped ? 'SKIPPED' : (r.count ? 'PROBLEM' : 'OK     ');
    lines.push(`${state} ${r.migration}  ${r.title}${r.count ? `: ${r.count} row(s), ${r.severity}` : ''}${r.skipped ? ` - ${r.skipped}` : ''}`);
    for (const row of r.rows) lines.push(`          ${JSON.stringify(row)}`);
  }
  const problems = results.filter((r) => r.count);
  lines.push('');
  lines.push(`${results.length} checks: ${problems.length} with problems (${problems.filter((r) => r.severity === BLOCKS).length} would stop the upgrade), ${results.filter((r) => r.skipped).length} skipped. Nothing was changed.`);
  return lines.join('\n');
}

async function main(argv = process.argv.slice(2)) {
  const limitArg = argv.find((a) => a.startsWith('--limit='));
  const pool = new Pool({
    host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'construction_erp', user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  });
  try {
    const client = await pool.connect();
    try {
      const results = await runPreflight(client, { limit: limitArg ? parseInt(limitArg.split('=')[1], 10) : 20 });
      console.log(argv.includes('--json') ? JSON.stringify(results, null, 2) : formatReport(results));
      return results.some((r) => r.count) ? 2 : 0;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; })
    .catch((error) => { console.error(`[preflight] FAILED: ${error.message}`); process.exitCode = 1; });
}

module.exports = { runPreflight, notValidChecks, formatReport, main };
