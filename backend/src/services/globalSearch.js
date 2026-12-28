'use strict';

// The search box of the top bar: records found by name, code or number. Each type is asked for only when the caller
// holds that module's view grant, and reads through the same project scope as the module's own list
// (services/projectReadScope.js). No amounts are returned.

const policy = require('./policy');
const { scopedQuery } = require('./projectReadScope');
const { accessFrom, linkFor } = require('./entityLinks');

const PER_TYPE = 5;
const name = (alias) => ({
  en: `COALESCE(NULLIF(${alias}.name_en, ''), ${alias}.name_ar)`, ar: `COALESCE(NULLIF(${alias}.name_ar, ''), ${alias}.name_en)`,
});
const both = (sql) => ({ en: sql, ar: sql });
const inProject = "NULLIF(CONCAT_WS(' · ', p.code, COALESCE(p.name_en, p.name)), '')";
const inProjectAr = "NULLIF(CONCAT_WS(' · ', p.code, COALESCE(p.name_ar, p.name)), '')";

// title/subtitle per language; `match` are the columns searched; `project` is the record's project.
const TYPES = [
  { type: 'project', module: 'projects', from: 'projects r', project: 'r.id', match: ['r.code', 'r.name', 'r.name_en', 'r.name_ar'],
    title: { en: 'COALESCE(r.name_en, r.name, r.name_ar)', ar: 'COALESCE(r.name_ar, r.name, r.name_en)' }, subtitle: both('r.code') },
  { type: 'client', module: 'clients', from: 'clients r', match: ['r.code', 'r.name_en', 'r.name_ar'], title: name('r'), subtitle: both('r.code') },
  { type: 'supplier', module: 'suppliers', from: 'suppliers r', where: 'r.deleted_at IS NULL', match: ['r.code', 'r.name_en', 'r.name_ar'],
    title: name('r'), subtitle: both('r.code') },
  { type: 'item', module: 'items', from: 'item_master r', where: 'r.deleted_at IS NULL', match: ['r.code', 'r.name_en', 'r.name_ar'],
    title: name('r'), subtitle: both('r.code') },
  { type: 'invoice', module: 'invoices', from: 'invoices r LEFT JOIN projects p ON p.id = r.project_id', project: 'r.project_id',
    match: ['r.invoice_number', 'r.description'], title: both('r.invoice_number'), subtitle: { en: inProject, ar: inProjectAr } },
  { type: 'purchase_order', module: 'procurement', from: 'purchase_orders r JOIN projects p ON p.id = r.project_id', project: 'r.project_id',
    match: ['r.order_number'], title: both('r.order_number'), subtitle: { en: inProject, ar: inProjectAr } },
  { type: 'work_order', module: 'work-orders', from: 'work_orders r JOIN projects p ON p.id = r.project_id', project: 'r.project_id',
    match: ['r.title', 'r.title_en', 'r.title_ar'], subtitle: { en: inProject, ar: inProjectAr },
    title: { en: 'COALESCE(r.title_en, r.title, r.title_ar)', ar: 'COALESCE(r.title_ar, r.title, r.title_en)' } },
  { type: 'document', module: 'docs', entity: 'project_document', from: 'project_documents r JOIN projects p ON p.id = r.project_id',
    project: 'r.project_id', match: ['r.title', 'r.doc_number'], title: both('r.title'),
    subtitle: { en: `CONCAT_WS(' · ', r.doc_number, ${inProject})`, ar: `CONCAT_WS(' · ', r.doc_number, ${inProjectAr})` } },
  { type: 'employee', module: 'hr', from: 'employees r', match: ['r.code', 'r.name', 'r.name_en', 'r.name_ar'],
    title: { en: 'COALESCE(r.name_en, r.name, r.name_ar)', ar: 'COALESCE(r.name_ar, r.name, r.name_en)' },
    subtitle: both("CONCAT_WS(' · ', r.code, r.designation)") },
];

const escapeLike = (text) => text.replace(/[\\%_]/g, '\\$&');

function sqlFor(spec, locale) {
  const matches = (n) => spec.match.map((column) => `${column} ILIKE $${n}`).join(' OR ');
  return `SELECT r.id, ${spec.project || 'NULL::int'} AS record_project, ${spec.title[locale]} AS title, ${spec.subtitle[locale]} AS subtitle
    FROM ${spec.from} WHERE (${matches(1)})${spec.where ? ` AND ${spec.where}` : ''}
    ORDER BY (${matches(2)}) IS TRUE DESC, r.id DESC LIMIT ${PER_TYPE}`;
}

// Types are read one after the other: a search must not take half of the connection pool.
async function search(req, query, text, locale = 'en') {
  const rows = req.preview ? await policy.loadRoleGrants(req.user.role, query) : await policy.loadUserPolicy(req.user.id, query);
  const may = accessFrom(rows);
  const term = escapeLike(text);
  const found = [];
  for (const spec of TYPES) {
    const grant = policy.decide({ rows, module: spec.module, action: 'view', projectId: null });
    if (!grant.allowed) continue;
    const scoped = await scopedQuery({ query: {}, accessScope: { companyWide: grant.company_wide, projectIds: grant.scoped_project_ids } }, query);
    for (const row of (await scoped(sqlFor(spec, locale), [`%${term}%`, `${term}%`])).rows) {
      found.push({ type: spec.type, id: row.id, title: row.title || `#${row.id}`, subtitle: row.subtitle || null,
        link: linkFor({ type: spec.entity || spec.type, id: row.id, projectId: row.record_project }, may) });
    }
  }
  return found;
}

module.exports = { search, escapeLike, PER_TYPE, TYPES };
