'use strict';

// Moves live users to the roles the owner wrote in the sheet of `npm run report:legacy-roles -- --csv users.csv`.
//   npm run roles:move -- --file users.csv --by <owner user id>            preview: everything is tried, then rolled back
//   npm run roles:move -- --file users.csv --by <owner user id> --apply    all rows or none
//   npm run roles:move -- --undo <batch> --by <owner user id> [--apply]    puts the roles of one batch back
// Read from the sheet: user_id, current_role, decision, and optionally projects (ids or codes separated by spaces, to
// limit the person to those projects). An empty decision leaves the person as they are. Passwords do not change; a moved
// person signs in again. Every change is written to the audit log.
require('dotenv').config();
const fs = require('fs');
const { pool } = require('../config/database');
const { recordAuditEvent } = require('../services/policy');
const { OWNER_LEVEL_ROLES, isOwnerLevel } = require('../services/accountAuthority');
const { isExternalPortalRole } = require('../services/portalFamily');
const { rolesServedBy } = require('../services/roles');
const { RETIRED_ROLES, listSeats, addSeat, moveSeats } = require('../services/roleMove');

const PROJECT_ROLES = ['project_manager', 'construction_manager', 'site_manager', 'site_engineer'];
class Refused extends Error {}

// Excel saves with a comma or a semicolon, depending on the regional settings.
function parseSheet(text) {
  const src = text.replace(/^\uFEFF/, '');
  const sep = (src.split(/\r?\n/)[0].match(/;/g) || []).length > (src.split(/\r?\n/)[0].match(/,/g) || []).length ? ';' : ',';
  const rows = [[]]; let cell = ''; let quoted = false;
  const endCell = () => { rows[rows.length - 1].push(cell.trim()); cell = ''; };
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) endCell();
    else if (c === '\n') { endCell(); rows.push([]); } else if (c !== '\r') cell += c;
  }
  if (quoted) throw new Refused('The sheet is damaged: a quoted cell is never closed');
  endCell();
  const [head, ...body] = rows.filter((r) => r.some(Boolean));
  for (const name of ['user_id', 'current_role', 'decision']) {
    if (!head || !head.includes(name)) throw new Refused(`The sheet has no "${name}" column`);
  }
  return body.map((r) => Object.fromEntries(head.map((name, i) => [name, r[i] || ''])));
}

async function requireOwner(q, by) {
  const owner = (await q('SELECT id, role, is_active FROM users WHERE id = $1', [by])).rows[0];
  if (!owner || !owner.is_active || !isOwnerLevel(owner.role)) throw new Refused('--by must be the user id of an active owner or CEO');
  return owner;
}

const activeOwners = async (q) => (await q('SELECT COUNT(*)::int AS n FROM users WHERE is_active = true AND role = ANY($1::text[])', [OWNER_LEVEL_ROLES])).rows[0].n;

async function moveUsers(q, rows, { by, batch }) {
  await q("SELECT pg_advisory_xact_lock(hashtext('move-user-roles'))");
  await requireOwner(q, by);
  const known = new Set((await q('SELECT key FROM roles')).rows.map((r) => r.key));
  const projects = (await q('SELECT id, code FROM projects')).rows;
  const problems = []; const moved = []; const warnings = []; const seen = new Set();

  for (const row of rows) {
    const id = /^\d{1,9}$/.test(row.user_id) ? Number(row.user_id) : null;
    const to = row.decision.toLowerCase();
    const refuse = (why) => problems.push(`user ${row.user_id || '(empty)'}: ${why}`);
    if (id == null) { refuse('user_id is not a number'); continue; }
    if (seen.has(id)) { refuse('listed twice'); continue; }
    seen.add(id);
    if (!to) continue;
    const user = (await q('SELECT id, name, role, is_active FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!user) { refuse('does not exist'); continue; }
    if (user.role !== row.current_role) { refuse(`has the role ${user.role} now, the sheet says ${row.current_role}; make a new sheet`); continue; }
    if (!known.has(to)) { refuse(`"${to}" is not a role`); continue; }
    if (isExternalPortalRole(user.role) || isExternalPortalRole(to)) {
      if (to !== user.role) refuse('portal accounts are not moved here');
      continue;
    }
    if (RETIRED_ROLES.includes(to)) { refuse(`"${to}" is an old role that opens almost everything; choose a current one`); continue; }
    if (id === Number(by) && to !== user.role) { refuse('the owner running this cannot change their own role'); continue; }
    const wanted = (row.projects || '').split(/[\s,;|]+/).filter(Boolean);
    const projectIds = wanted.map((w) => projects.find((p) => String(p.id) === w || (p.code || '').toLowerCase() === w.toLowerCase())?.id);
    if (projectIds.includes(undefined)) { refuse(`unknown project in "${row.projects}"`); continue; }

    const before = await listSeats(q, id);
    const from = [...new Set([user.role, ...RETIRED_ROLES])];
    const leftovers = before.some((s) => RETIRED_ROLES.includes(s.role));
    if (to === user.role && !leftovers && !projectIds.length) continue;
    await moveSeats(q, { userId: id, from, to, projectIds: [...new Set(projectIds)], grantedBy: by });
    await q('UPDATE users SET role = $1, token_version = token_version + 1, updated_at = NOW() WHERE id = $2', [to, id]);
    const after = await listSeats(q, id);
    await recordAuditEvent({
      entity: 'user', entityId: id, action: 'role_change', userId: by,
      before: { role: user.role, seats: before }, after: { role: to, seats: after, batch },
    }, { query: q });
    moved.push({ id, name: user.name, from: user.role, to, projects: after.filter((s) => s.role === to).map((s) => s.project_id) });
    if (PROJECT_ROLES.includes(to) && after.some((s) => s.role === to && s.project_id == null)) {
      warnings.push(`user ${id} (${to}) will work on every project; fill in "projects" to limit them`);
    }
  }
  if (!(await activeOwners(q))) problems.push('no active owner or CEO would be left');
  if (problems.length) throw Object.assign(new Refused(`Nothing was changed. Fix these rows first:\n  ${problems.join('\n  ')}`), { problems });

  const left = (await q(
    `SELECT DISTINCT u.id, u.role FROM users u LEFT JOIN user_project_roles x ON x.user_id = u.id LEFT JOIN roles r ON r.id = x.role_id
      WHERE u.is_active = true AND (u.role = ANY($1::text[]) OR r.key = ANY($1::text[])) ORDER BY u.id`, [RETIRED_ROLES])).rows;
  for (const u of left) warnings.push(`user ${u.id} (${u.role}) still has an old role that opens almost everything, payroll included`);
  // Every approval step needs somebody who can take it, or requests stop there.
  const held = rolesServedBy((await q('SELECT DISTINCT role FROM users WHERE is_active = true')).rows.map((r) => r.role));
  const steps = (await q(
    `SELECT s.resolver_value AS role, string_agg(DISTINCT t.key, ', ' ORDER BY t.key) AS chains
       FROM workflow_steps s JOIN workflow_templates t ON t.id = s.template_id
      WHERE s.resolver_type = 'role' AND t.is_active IS NOT FALSE GROUP BY 1 ORDER BY 1`)).rows;
  for (const s of steps) if (!held.includes(s.role) && !isExternalPortalRole(s.role)) warnings.push(`nobody holds ${s.role}, an approval step of: ${s.chains}`);
  return { moved, warnings };
}

const seatKey = (seats) => JSON.stringify(seats.map((s) => [s.role, s.project_id, s.organization_id]).sort());

async function undoMove(q, { by, batch }) {
  await q("SELECT pg_advisory_xact_lock(hashtext('move-user-roles'))");
  await requireOwner(q, by);
  const events = (await q(
    `SELECT entity_id, "before", "after" FROM audit_events
      WHERE entity = 'user' AND action = 'role_change' AND "after"->>'batch' = $1 ORDER BY id`, [batch])).rows;
  if (!events.length) throw new Refused(`No role move with the batch name ${batch}`);
  const moved = []; const problems = [];
  for (const e of events) {
    const user = (await q('SELECT id, name, role FROM users WHERE id = $1 FOR UPDATE', [e.entity_id])).rows[0];
    if (!user || user.role !== e.after.role || seatKey(await listSeats(q, e.entity_id)) !== seatKey(e.after.seats)) {
      problems.push(`user ${e.entity_id}: changed again since this move`); continue;
    }
    await q('DELETE FROM user_project_roles WHERE user_id = $1', [user.id]);
    for (const seat of e.before.seats) await addSeat(q, user.id, seat);
    await q('UPDATE users SET role = $1, token_version = token_version + 1, updated_at = NOW() WHERE id = $2', [e.before.role, user.id]);
    await recordAuditEvent({ entity: 'user', entityId: user.id, action: 'role_change', userId: by, before: e.after, after: { ...e.before, undo_of: batch } }, { query: q });
    moved.push({ id: user.id, name: user.name, from: user.role, to: e.before.role, projects: [] });
  }
  if (problems.length) throw Object.assign(new Refused(`Nothing was changed:\n  ${problems.join('\n  ')}`), { problems });
  return { moved, warnings: [] };
}

// Runs the whole move in one transaction; a preview is the same work, rolled back.
async function run({ rows = null, undo = null, by, apply = false }) {
  const batch = undo || `move-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const q = (text, params) => client.query(text, params);
    const result = undo ? await undoMove(q, { by, batch }) : await moveUsers(q, rows, { by, batch });
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    return { ...result, batch };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

async function main(args = process.argv.slice(2)) {
  const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const by = Number(arg('--by')); const apply = args.includes('--apply'); const undo = arg('--undo');
  if (!Number.isInteger(by) || by < 1 || !(arg('--file') || undo)) throw new Refused('Usage: npm run roles:move -- --file users.csv --by <owner user id> [--apply]');
  const rows = undo ? null : parseSheet(fs.readFileSync(arg('--file'), 'utf8'));
  const { moved, warnings, batch } = await run({ rows, undo, by, apply });
  for (const m of moved) {
    const where = m.projects.length && !m.projects.includes(null) ? `  (projects ${m.projects.join(', ')})` : '';
    console.log(`#${m.id}  ${m.name}: ${m.from} -> ${m.to}${where}`);
  }
  for (const w of warnings) console.log(`WARNING ${w}`);
  console.log(apply
    ? `\n${moved.length} users moved. They sign in again with the same password.${undo ? '' : ` To put them back: npm run roles:move -- --undo ${batch} --by ${by} --apply`}`
    : `\nPreview: ${moved.length} users would move. Nothing was changed. Add --apply to do it.`);
}

if (require.main === module) {
  main()
    .catch((error) => { console.error(error instanceof Refused ? error.message : `[FAIL] Nothing was changed: ${error.message}`); process.exitCode = 1; })
    .finally(() => pool.end());
}

module.exports = { parseSheet, run };
