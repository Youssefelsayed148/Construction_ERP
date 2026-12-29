const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query } = require('../config/database');
const { queryPaginated } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { fireEvent } = require('../utils/activity');
const { auditedMutation } = require('../utils/auditedMutation');
const { routeFail } = require('../utils/typedRoute');

// Full CRUD over the project location tree: site/building/zone/floor/area/
// room — the allowed type set comes from location_types (seeded per the
// catalog) and project templates shape which nodes a project gets (Phase 5
// template_locations); this CRUD covers manual day-1 and later edits.

const ALLOWED_TYPE_CODES = ['site', 'zone', 'building', 'floor', 'area', 'room', 'block', 'wing'];

// Codes the system looks up by name: provisioning creates the project's root, measurements without a place use UNASSIGNED.
const SYSTEM_CODES = ['ROOT', 'UNASSIGNED'];
// Records that name a place. Most of these foreign keys are ON DELETE SET NULL or CASCADE, so a plain delete would silently
// take the place off an NCR or a drawing; a place in use is deactivated instead.
const REFERENCES = [
  ['boq_location_allocations'], ['quantity_measurements'], ['work_completions'], ['work_packages'], ['schedule_activities'],
  ['material_requirements'], ['buildings'], ['asset_register'], ['warranty_claims'], ['itps'], ['mock_ups'], ['ncrs'], ['near_misses'],
  ['permits'], ['punch_items'], ['wirs'], ['project_documents'], ['project_rfis'], ['observations', 'location_id'],
  ['photos', 'location_id'], ['action_items', 'location_id'], ['hse_inspections', 'location_id'],
  ['purchase_requests', 'location_id'], ['sticky_notes', 'location_id'], ['stock_reservations', 'location_id'],
];

const refuse = (status, error_code, message, error_params = {}) => Object.assign(new Error(message), { status, error_code, error_params });
const invalid = (error) => refuse(400, 'validation_error', error.details[0].message, { field: error.details[0].path.join('.') });

// One writer of a project's tree at a time, so two moves cannot build a loop between them.
const lockTree = (q, projectId) => q('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);

// The parent must be an active place of the same project, and never the node itself or something below it.
async function checkParent(q, { projectId, parentId, nodeId = null }) {
  if (parentId == null) return;
  const parent = (await q('SELECT id, project_id, is_active FROM project_locations WHERE id = $1', [parentId])).rows[0];
  if (!parent || Number(parent.project_id) !== Number(projectId)) throw refuse(400, 'location_parent_invalid', 'The parent location must belong to the same project');
  if (parent.is_active === false) throw refuse(409, 'location_parent_inactive', 'The parent location is inactive');
  if (nodeId != null && (await subtree(q, nodeId)).includes(Number(parentId))) {
    throw refuse(409, 'location_cycle', 'A location cannot be placed under itself or one of its own children');
  }
}

const subtree = async (q, id) => (await q(
  `WITH RECURSIVE tree AS (SELECT id FROM project_locations WHERE id = $1
     UNION SELECT c.id FROM project_locations c JOIN tree ON c.parent_id = tree.id) SELECT id FROM tree`, [id])).rows.map((row) => Number(row.id));

// The unique constraint does not see two top-level rows with one code (their parent is NULL), so the check is made here.
async function checkCode(q, { projectId, parentId, code, nodeId = null }) {
  const taken = (await q(
    `SELECT 1 FROM project_locations WHERE project_id = $1 AND parent_id IS NOT DISTINCT FROM $2::int AND lower(code) = lower($3) AND id IS DISTINCT FROM $4::int`,
    [projectId, parentId, code, nodeId])).rows.length > 0;
  if (taken) throw refuse(409, 'location_code_exists', 'A location with this code already exists at that level', { code });
}

async function inUse(q, id) {
  for (const [table, column = 'project_location_id'] of REFERENCES) {
    if ((await q(`SELECT 1 FROM ${table} WHERE ${column} = $1 LIMIT 1`, [id])).rows.length) return true;
  }
  return false;
}

async function typeIdForCode(code) {
  const r = await query('SELECT id FROM location_types WHERE code = $1', [code]);
  return r.rows[0] ? r.rows[0].id : null;
}

// GET /api/locations/project/:projectId — flat tree with resolved type codes.
router.get('/project/:projectId', authenticate, authorize(), async (req, res) => {
  try {
    const r = await queryPaginated(req, res, query, { sql: `SELECT pl.*, lt.code AS location_type_code, lt.name AS location_type_name
       FROM project_locations pl
       LEFT JOIN location_types lt ON lt.id = pl.location_type_id
       WHERE pl.project_id = $1
       ORDER BY pl.sort_order, pl.id`, params: [req.params.projectId], orderBy: [{"column":"sort_order","direction":"ASC"},{"column":"id","direction":"ASC"}] });
    res.json({ success: true, data: r.rows });
  } catch (e) { routeFail(res, e, 'locations.GET /project/:projectId', req); }
});

// GET /api/locations/:id — one node with its direct children.
router.get('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const r = await query(
      `SELECT pl.*, lt.code AS location_type_code, lt.name AS location_type_name
       FROM project_locations pl
       LEFT JOIN location_types lt ON lt.id = pl.location_type_id
       WHERE pl.id = $1`,
      [req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: 'Location not found', error_code: 'location_not_found', error_params: {} });
    const children = await query(
      `SELECT pl.*, lt.code AS location_type_code, lt.name AS location_type_name
       FROM project_locations pl
       LEFT JOIN location_types lt ON lt.id = pl.location_type_id
       WHERE pl.parent_id = $1 ORDER BY pl.sort_order, pl.id`,
      [req.params.id]
    );
    res.json({ success: true, data: { ...r.rows[0], children: children.rows } });
  } catch (e) { routeFail(res, e, 'locations.GET /:id', req); }
});

// POST /api/locations — create a node (parent resolved from parent_id or
// parent_code for template-driven callers).
router.post('/', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      parent_id: Joi.number().integer().optional().allow(null),
      parent_code: Joi.string().optional(),
      location_type_code: Joi.string().valid(...ALLOWED_TYPE_CODES).required(),
      code: Joi.string().trim().max(50).required(),
      name: Joi.string().trim().max(255).required(),
      name_en: Joi.string().trim().max(255).allow(''),
      name_ar: Joi.string().trim().max(255).allow(''),
      sort_order: Joi.number().integer().default(0),
    });
    const { error, value } = schema.validate(req.body);
    if (error) throw invalid(error);
    authorizeProjectPayload(req, value);

    let parentId = value.parent_id ?? null;
    if (value.parent_code && parentId == null) {
      const parent = await query(
        'SELECT id FROM project_locations WHERE project_id = $1 AND code = $2 LIMIT 1',
        [authorizedProjectId(req, value), value.parent_code]
      );
      if (!parent.rows[0]) throw refuse(400, 'location_parent_invalid', 'The parent location must belong to the same project');
      parentId = parent.rows[0].id;
    }
    const typeId = await typeIdForCode(value.location_type_code);
    if (typeId == null) throw refuse(400, 'location_type_unknown', `Unknown location type: ${value.location_type_code}`);

    const created = await auditedMutation(req, { action: 'create', module: 'locations', entityType: 'project_location' }, async (q) => {
      const projectId = authorizedProjectId(req, value);
      await lockTree(q, projectId);
      await checkParent(q, { projectId, parentId });
      await checkCode(q, { projectId, parentId, code: value.code });
      const r = await q(
        `INSERT INTO project_locations (project_id, parent_id, location_type_id, code, name, name_en, name_ar, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [authorizedProjectId(req, value), parentId, typeId, value.code, value.name, value.name_en || value.name, value.name_ar || value.name_en || value.name, value.sort_order]
      );
      await fireEvent({
        eventType: 'location.created', entityType: 'project_location', entityId: r.rows[0].id,
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        payload: { project_id: authorizedProjectId(req, value), location_type_code: value.location_type_code },
      }, { query: q });
      return { data: r.rows[0], entityId: r.rows[0].id, projectId: r.rows[0].project_id, after: r.rows[0], description: `Created location ${r.rows[0].code}` };
    });

    res.status(201).json({ success: true, data: created.data });
  } catch (e) { routeFail(res, e, 'locations.POST /', req); }
});

// PUT /api/locations/:id — deactivating a place takes everything below it out of the pickers too.
router.put('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      code: Joi.string().trim().max(50), name: Joi.string().trim().max(255), name_en: Joi.string().trim().max(255).allow(''),
      name_ar: Joi.string().trim().max(255).allow(''), sort_order: Joi.number().integer(),
      parent_id: Joi.number().integer().optional().allow(null),
      location_type_code: Joi.string().valid(...ALLOWED_TYPE_CODES),
      is_active: Joi.boolean(),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) throw invalid(error);

    if (value.location_type_code) {
      const typeId = await typeIdForCode(value.location_type_code);
      delete value.location_type_code;
      if (typeId == null) throw refuse(400, 'location_type_unknown', 'Unknown location type');
      value.location_type_id = typeId;
    }

    const sets = []; const p = []; let i = 1;
    for (const [k, v] of Object.entries(value)) { if (v !== undefined) { sets.push(`${k} = $${i++}`); p.push(v); } }
    p.push(req.params.id);
    const out = await auditedMutation(req, { action: 'update', module: 'locations', entityType: 'project_location' }, async (q) => {
      await lockTree(q, req.policy.project_id);
      const before = (await q('SELECT * FROM project_locations WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!before) return { skipAudit: true };
      const node = { projectId: before.project_id, nodeId: before.id };
      const parentId = value.parent_id === undefined ? before.parent_id : value.parent_id;
      const code = value.code ?? before.code;
      const moved = parentId !== before.parent_id;
      if (SYSTEM_CODES.includes(before.code) && (code !== before.code || moved || value.is_active === false)) {
        throw refuse(409, 'location_system', 'This location is used by the system: only its names and order can change');
      }
      if (moved || (value.is_active === true && before.is_active === false)) {
        await checkParent(q, { ...node, parentId });
      }
      if (moved || code !== before.code) await checkCode(q, { ...node, parentId, code });
      if (value.is_active === false) await q('UPDATE project_locations SET is_active = false WHERE id = ANY($1::int[])', [await subtree(q, before.id)]);
      const r = await q(`UPDATE project_locations SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`, p);
      return { data: r.rows[0], entityId: before.id, projectId: before.project_id, before, after: r.rows[0], description: `Updated location ${before.code}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Location not found', error_code: 'location_not_found', error_params: {} });
    res.json({ success: true, data: out.data });
  } catch (e) { routeFail(res, e, 'locations.PUT /:id', req); }
});

// DELETE /api/locations/:id — only a place nothing hangs on: no children, no record naming it.
router.delete('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'delete', module: 'locations', entityType: 'project_location' }, async (q) => {
      const before = (await q('SELECT * FROM project_locations WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!before) return { skipAudit: true };
      if (SYSTEM_CODES.includes(before.code)) throw refuse(409, 'location_system', 'This location is used by the system and cannot be deleted');
      if ((await q('SELECT 1 FROM project_locations WHERE parent_id = $1 LIMIT 1', [before.id])).rows.length) {
        throw refuse(409, 'location_has_children', 'Location has child locations: delete or move them first');
      }
      if (await inUse(q, before.id)) throw refuse(409, 'location_in_use', 'Other records name this location: deactivate it instead');
      await q('DELETE FROM project_locations WHERE id = $1', [before.id]);
      return { data: before, entityId: before.id, projectId: before.project_id, before, description: `Deleted location ${before.code}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Location not found', error_code: 'location_not_found', error_params: {} });
    res.json({ success: true, message: 'Deleted' });
  } catch (e) { routeFail(res, e, 'locations.DELETE /:id', req); }
});

module.exports = router;
