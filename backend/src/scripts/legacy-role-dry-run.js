'use strict';

// Read-only. One line per user for the owner to decide each person's new role: current role, suggested role,
// permissions gained and lost, and a note. Nothing is changed (it runs in a READ ONLY transaction).
//   npm run report:legacy-roles [-- --csv users.csv] [--json out.json] [--seats-csv seats.csv]
// users.csv has empty "decision" and "projects" columns (npm run roles:move applies them) and the full permission lists; it opens in Excel.
require('dotenv').config();
const fs = require('fs');
const { pool } = require('../config/database');
const { buildReport, expandGrants, toCsv } = require('../services/legacyRoleDryRun');
const { LEGACY_FOR } = require('../services/roles');
const { isExternalPortalRole } = require('../services/portalFamily');

const GENERIC = ['staff', 'manager'];
const FULL_ACCESS = ['owner', 'admin'];

async function buildUserReport(q) {
  const catalog = (await q("SELECT DISTINCT module, action FROM permissions WHERE module <> '*' AND action <> '*'"))
    .rows.map((r) => `${r.module}|${r.action}`);
  const aliases = new Map((await q('SELECT legacy_role_key, canonical_role_key FROM user_legacy_role_aliases')).rows
    .map((r) => [r.legacy_role_key, r.canonical_role_key]));
  const grants = new Map();
  for (const g of (await q(`SELECT r.key, p.module, p.action FROM roles r JOIN role_permissions rp ON rp.role_id = r.id
                              JOIN permissions p ON p.id = rp.permission_id`)).rows) {
    if (!grants.has(g.key)) grants.set(g.key, []);
    grants.get(g.key).push(g);
  }
  // Module permissions plus the visibility flags (module '*', e.g. see_internal_cost), over several roles.
  const effective = (roleKeys) => {
    const held = roleKeys.flatMap((key) => grants.get(key) || []);
    const out = new Set([...expandGrants(held, catalog)].map((pair) => pair.replace('|', '.')));
    for (const g of held) if (g.module === '*' && g.action !== '*') out.add(`visibility.${g.action}`);
    return out;
  };

  const users = (await q('SELECT id, name, role, is_active FROM users ORDER BY is_active DESC, id')).rows;
  const seats = (await q(`SELECT upr.user_id, upr.project_id, r.key FROM user_project_roles upr JOIN roles r ON r.id = upr.role_id
                           WHERE upr.expires_at IS NULL OR upr.expires_at > NOW() ORDER BY upr.id`)).rows;

  return users.map((u) => {
    const mine = seats.filter((s) => s.user_id === u.id);
    const suggested = aliases.get(u.role) || u.role;
    const before = effective(mine.map((s) => s.key));
    const after = effective(mine.map((s) => aliases.get(s.key) || s.key));
    const gained = [...after].filter((p) => !before.has(p)).sort();
    const lost = [...before].filter((p) => !after.has(p)).sort();

    const notes = [];
    if (!u.is_active) notes.push('Inactive account.');
    if (!mine.length) notes.push('No role assignment: this account has no access today.');
    if (isExternalPortalRole(u.role)) notes.push('External portal account: not part of the switch.');
    else if (suggested === u.role && !lost.length && !gained.length) notes.push('No change needed.');
    if (GENERIC.includes(u.role)) notes.push('Generic role: the suggestion is a guess, choose by the actual job.');
    if (FULL_ACCESS.includes(u.role) && lost.length) notes.push('Keeping the current role (full access) is an option.');
    const others = Object.keys(LEGACY_FOR).filter((key) => key !== suggested && LEGACY_FOR[key].includes(u.role));
    // The single legacy accountant covered both ledgers.
    if (u.role === 'accountant') notes.push(`Choose by duty: ${others.concat(suggested).sort().join(' or ')}.`);
    const otherSeats = [...new Set(mine.map((s) => s.key))].filter((key) => key !== u.role);
    if (otherSeats.length) notes.push(`Also assigned: ${otherSeats.map((key) => `${key} -> ${aliases.get(key) || key}`).join(', ')}.`);
    if (mine.some((s) => s.project_id !== null)) notes.push('Has project-specific assignments (they stay on their project).');

    return {
      user_id: u.id, name: u.name, is_active: u.is_active, current_role: u.role, suggested_role: suggested,
      gained_count: gained.length, lost_count: lost.length, gained, lost, note: notes.join(' '),
    };
  });
}

const byModule = (pairs) => {
  const counts = {};
  for (const pair of pairs) { const m = pair.split('.')[0]; counts[m] = (counts[m] || 0) + 1; }
  return Object.entries(counts).map(([m, n]) => `${m}(${n})`).join(' ');
};

function usersToCsv(rows) {
  const head = ['user_id', 'name', 'is_active', 'current_role', 'suggested_role', 'decision', 'projects', 'gained_count', 'lost_count',
    'permissions_gained', 'permissions_lost', 'note'];
  // A leading = + - @ would be run as a formula by a spreadsheet.
  const esc = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
  const lines = rows.map((r) => [r.user_id, r.name, r.is_active, r.current_role, r.suggested_role, '', '', r.gained_count,
    r.lost_count, r.gained.join(' '), r.lost.join(' '), r.note].map(esc).join(','));
  return `\uFEFF${[head.join(','), ...lines].join('\r\n')}\r\n`;    // BOM: Excel reads Arabic names correctly
}

async function main(args = process.argv.slice(2)) {
  const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const client = await pool.connect();
  let users; let report;
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const q = (text, params) => client.query(text, params);
    users = await buildUserReport(q);
    report = await buildReport(q);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
  }
  if (report.unmapped_legacy_roles.length) console.log(`UNMAPPED legacy roles (alias points at a role that does not exist): ${report.unmapped_legacy_roles.join(', ')}`);
  for (const u of users) {
    console.log(`\n#${u.user_id}  ${u.name}${u.is_active ? '' : ' (inactive)'}\n  current: ${u.current_role}   suggested: ${u.suggested_role}`
      + `\n  gained ${u.gained_count}${u.gained_count ? `: ${byModule(u.gained)}` : ''}\n  lost ${u.lost_count}${u.lost_count ? `: ${byModule(u.lost)}` : ''}`
      + `\n  note: ${u.note || '-'}`);
  }
  console.log(`\n${users.length} users. Suggestions are provisional: the owner decides. Nothing was changed.`);
  console.log('Full permission lists and a decision column: add -- --csv users.csv');
  if (arg('--csv')) fs.writeFileSync(arg('--csv'), usersToCsv(users));
  if (arg('--seats-csv')) fs.writeFileSync(arg('--seats-csv'), toCsv(report));
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify({ users, ...report }, null, 2));
}

if (require.main === module) {
  main()
    .catch((error) => { console.error('[FAIL]', error.message); process.exitCode = 1; })
    .finally(() => pool.end());
}

module.exports = { buildUserReport, usersToCsv };
