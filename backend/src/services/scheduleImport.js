// CSV import of schedule activities, and of the links between them in a second section of the same file.
//
// planImport reads and checks the whole file and writes nothing; applyImport writes a plan without errors. The preview
// and the import share the plan, so what the user saw is what is written, and one bad row stops the whole file.
'use strict';

const engine = require('./schedulingEngine');
const projectSetup = require('./projectSetupService');
const { nextNumber } = require('./numbering');
const { dateOnly } = require('../utils/validation');

const MAX_ROWS = 2000;
const LINK_TYPES = ['FS', 'SS', 'FF', 'SF'];
const TRUE = ['y', 'yes', 'true', '1'];
const FALSE = ['n', 'no', 'false', '0'];

const refuse = (code, message, params = {}) => Object.assign(new Error(message), { status: 400, error_code: code, error_params: params });

const text = (max, required) => (value) => (!value ? (required ? { error: 'required' } : { value: null })
  : value.length > max ? { error: 'too_long' } : { value });
const number = ({ max, whole, fallback = null }) => (value) => {
  if (!value) return { value: fallback };
  if (!/^\d+(\.\d+)?$/.test(value) || Number(value) > max || (whole && !/^\d+$/.test(value))) return { error: whole ? 'whole_number' : 'number' };
  return { value: Number(value) };
};
const date = (value) => (!value ? { value: null } : dateOnly().validate(value).error ? { error: 'date' } : { value });
const flag = (value) => {
  const word = value.toLowerCase();
  return !word || FALSE.includes(word) ? { value: false } : TRUE.includes(word) ? { value: true } : { error: 'yes_no' };
};

const ACTIVITY_COLUMNS = {
  activity_code: text(50), name: text(255, true), wbs_path: text(300), work_package: text(255),
  planned_start: date, planned_finish: date, original_duration: number({ max: 36500, whole: true, fallback: 0 }),
  planned_quantity: number({ max: 999999999999 }),
  percent_complete: (value) => { const read = number({ max: 100, fallback: 0 })(value); return read.error ? { error: 'percent' } : read; },
  is_milestone: flag,
};
const LINK_COLUMNS = {
  predecessor: text(50, true), successor: text(50, true),
  relationship_type: (value) => (!value ? { value: 'FS' } : LINK_TYPES.includes(value.toUpperCase()) ? { value: value.toUpperCase() } : { error: 'link_type' }),
  lag_days: (value) => (!value ? { value: 0 } : /^-?\d{1,4}$/.test(value) ? { value: Number(value) } : { error: 'whole_number' }),
};

// Rows with the line they start on. Spreadsheets of some countries separate with ";" instead of ",".
function parseCsv(source) {
  const csv = source.replace(/^\uFEFF/, '');
  const firstLine = csv.trimStart().split(/\r?\n/, 1)[0];
  const separator = [',', ';', '\t'].find((mark) => firstLine.includes(mark)) || ',';
  const rows = [];
  let fields = []; let field = ''; let quoted = false; let line = 1; let start = 1;
  const endRow = () => {
    fields.push(field.trim());
    if (fields.some(Boolean)) rows.push({ line: start, fields });
    fields = []; field = '';
  };
  for (let i = 0; i < csv.length; i += 1) {
    const char = csv[i];
    if (char === '\n') line += 1;
    if (quoted) {
      if (char !== '"') field += char;
      else if (csv[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
    } else if (char === '"' && !field.trim()) { quoted = true; field = ''; }
    else if (char === separator) { fields.push(field.trim()); field = ''; }
    else if (char === '\n') { endRow(); start = line; }
    else field += char;
  }
  if (quoted) throw refuse('schedule_import_unclosed_quote', `The quoted text that starts on line ${start} is not closed`);
  endRow();
  return rows;
}

async function planImport(q, projectId, csv, { replace = false } = {}) {
  const errors = [];
  const fail = (line, column, code) => errors.push({ line, column, code });
  const activities = []; const links = [];
  let section = null; let header = [];
  for (const { line, fields } of parseCsv(csv)) {
    const first = fields[0].toLowerCase();
    if (first === 'activity_code' || first === 'predecessor') {
      section = first === 'activity_code' ? { columns: ACTIVITY_COLUMNS, rows: activities } : { columns: LINK_COLUMNS, rows: links };
      header = fields.map((name) => name.toLowerCase());
      header.forEach((name) => { if (name && !section.columns[name]) fail(line, name, 'unknown_column'); });
      (section.rows === activities ? ['name'] : ['successor']).forEach((name) => { if (!header.includes(name)) fail(line, name, 'missing_column'); });
      continue;
    }
    if (!section) throw refuse('schedule_import_header', 'The first row must hold the column names, starting with activity_code');
    const row = { line, bad: false };
    header.forEach((name, index) => {
      if (!section.columns[name]) return;
      const read = section.columns[name](fields[index] || '');
      if (read.error) { fail(line, name, read.error); row.bad = true; } else row[name] = read.value;
    });
    if (fields.slice(header.length).some(Boolean)) { fail(line, '', 'too_many_fields'); row.bad = true; }
    section.rows.push(row);
  }
  if (!activities.length && !links.length) throw refuse('schedule_import_empty', 'The file holds no activity');
  if (activities.length + links.length > MAX_ROWS) throw refuse('schedule_import_too_many', `The file holds more than ${MAX_ROWS} rows`);

  const current = (await q('SELECT id, activity_code FROM schedule_activities WHERE project_id = $1 ORDER BY id DESC', [projectId])).rows;
  const kept = replace ? [] : current;
  // Code -> key in the link graph: the id of a stored activity (the oldest when a code repeats), or the code of a new one.
  const keyOf = new Map(kept.filter((row) => row.activity_code).map((row) => [row.activity_code, String(row.id)]));
  const inFile = new Set();
  const packages = new Map();
  for (const row of activities) {
    const code = row.activity_code;
    if (code) {
      if (inFile.has(code)) fail(row.line, 'activity_code', 'repeated_code');
      inFile.add(code);
      row.id = keyOf.has(code) ? Number(keyOf.get(code)) : null;
      if (!row.id) keyOf.set(code, `new:${code}`);
    }
    if (row.planned_start && row.planned_finish && row.planned_finish < row.planned_start) fail(row.line, 'planned_finish', 'finish_before_start');
    if (row.is_milestone) row.original_duration = 0;
    if (row.work_package) {
      if (!packages.has(row.work_package)) {
        packages.set(row.work_package, await projectSetup.resolveWorkPackage(q, projectId, { work_package: row.work_package }).catch((error) => {
          if (error.error_code !== 'work_package_unmatched') throw error;
          return null;
        }));
      }
      const found = packages.get(row.work_package);
      if (!found) fail(row.line, 'work_package', 'work_package_unmatched');
      else { row.work_package = found.text; row.work_package_id = found.id; }
    }
  }

  const stored = replace ? [] : (await q('SELECT id, predecessor_id, successor_id, relationship_type FROM activity_relationships WHERE project_id = $1', [projectId])).rows;
  const graph = engine.linkGraph(stored);
  const pairKey = (from, to, type) => `${from}>${to}>${type}`;
  const storedLinks = new Map(stored.map((rel) => [pairKey(rel.predecessor_id, rel.successor_id, rel.relationship_type), rel.id]));
  const linksInFile = new Set();
  for (const link of links.filter((row) => !row.bad)) {
    link.relationship_type = link.relationship_type || 'FS';
    const from = keyOf.get(link.predecessor); const to = keyOf.get(link.successor);
    if (!from) fail(link.line, 'predecessor', 'unknown_activity');
    if (!to) fail(link.line, 'successor', 'unknown_activity');
    if (!from || !to) continue;
    const pair = pairKey(from, to, link.relationship_type);
    if (from === to) fail(link.line, 'successor', 'link_self');
    else if (linksInFile.has(pair)) fail(link.line, 'successor', 'link_repeated');
    else if (storedLinks.has(pair)) link.id = storedLinks.get(pair);
    else if (graph.closesCircle(from, to)) fail(link.line, 'successor', 'link_circle');
    else graph.add(from, to);
    linksInFile.add(pair);
  }

  const updated = activities.filter((row) => row.id).length;
  return {
    activities, links, errors: errors.sort((a, b) => a.line - b.line),
    counts: { created: activities.length - updated, updated, links: links.length, removed: replace ? current.length : 0 },
  };
}

function assertImportable(plan) {
  if (!plan.errors.length) return;
  const { line, column, code } = plan.errors[0];
  // Callers of the API know an unknown work package by its own code.
  const onlyPackages = plan.errors.every((error) => error.code === 'work_package_unmatched');
  throw refuse(onlyPackages ? 'work_package_unmatched' : 'schedule_import_invalid',
    `The file has ${plan.errors.length} error(s); the first is on line ${line} (${column}): ${code}`, { rows: plan.errors.slice(0, 100) });
}

// An imported or typed code can already hold the number that comes next.
async function nextActivityCode(q, projectId) {
  for (;;) {
    const code = await nextNumber(q, { table: 'schedule_activities', column: 'activity_code', prefix: 'A', sep: '', pad: 4, where: { project_id: projectId } });
    if (!(await q('SELECT 1 FROM schedule_activities WHERE project_id = $1 AND activity_code = $2 LIMIT 1', [projectId, code])).rows.length) return code;
  }
}

const statusFor = (percent) => (percent >= 100 ? 'completed' : percent > 0 ? 'in_progress' : 'planned');

async function applyImport(q, projectId, plan, { replace = false, userId }) {
  if (replace) await q('DELETE FROM schedule_activities WHERE project_id = $1', [projectId]);
  const idOf = new Map();
  // Rows with a code first, so that a generated code never takes one that the file holds.
  for (const row of [...plan.activities].sort((a, b) => Number(!a.activity_code) - Number(!b.activity_code))) {
    if (row.id) {
      // Columns that the file does not have stay as they are. Progress is recorded with its own history, not by import.
      const names = ['name', 'wbs_path', 'planned_start', 'planned_finish', 'original_duration', 'planned_quantity', 'is_milestone'].filter((name) => row[name] !== undefined);
      if (row.work_package !== undefined) { names.push('work_package', 'work_package_id'); row.work_package_id = row.work_package_id || null; }
      await q(`UPDATE schedule_activities SET ${names.map((name, index) => `${name} = $${index + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`,
        [row.id, ...names.map((name) => row[name])]);
    } else {
      row.activity_code = row.activity_code || await nextActivityCode(q, projectId);
      const percent = row.percent_complete || 0;
      row.id = (await q(
        `INSERT INTO schedule_activities (project_id, activity_code, name, wbs_path, work_package, work_package_id, planned_start, planned_finish,
           original_duration, planned_quantity, percent_complete, status, is_milestone, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [projectId, row.activity_code, row.name, row.wbs_path || null, row.work_package || null, row.work_package_id || null,
          row.planned_start || null, row.planned_finish || null, row.original_duration || 0, row.planned_quantity ?? null, percent,
          statusFor(percent), Boolean(row.is_milestone), userId]
      )).rows[0].id;
    }
    idOf.set(row.activity_code, row.id);
  }
  if (plan.links.length) {
    const stored = (await q('SELECT id, activity_code FROM schedule_activities WHERE project_id = $1 AND activity_code IS NOT NULL ORDER BY id DESC', [projectId])).rows;
    const all = new Map([...stored.map((row) => [row.activity_code, row.id]), ...idOf]);
    for (const link of plan.links) {
      const lag = link.lag_days || 0;
      if (link.id) await q('UPDATE activity_relationships SET lag_days = $1 WHERE id = $2', [lag, link.id]);
      else {
        await q('INSERT INTO activity_relationships (project_id, predecessor_id, successor_id, relationship_type, lag_days, created_by) VALUES ($1,$2,$3,$4,$5,$6)',
          [projectId, all.get(link.predecessor), all.get(link.successor), link.relationship_type, lag, userId]);
      }
    }
  }
  return plan.counts;
}

module.exports = { planImport, assertImportable, applyImport, nextActivityCode, LINK_TYPES };
