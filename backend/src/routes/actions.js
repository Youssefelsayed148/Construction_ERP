const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { queryPaginated } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const actionService = require('../services/actionService');
const Joi = require('joi');
const { auditedTransaction } = require('../utils/auditedTransaction');
const { auditedMutation, auditedChange } = require('../utils/auditedMutation');
const { typedFail, typedBody, routeFail } = require('../utils/typedRoute');
const { isExternalPortalRole, PORTAL_FAMILY_BY_ROLE } = require('../services/portalFamily');
const { svcError } = require('../utils/serviceErrors');
const policy = require('../services/policy');

const delegateSchema = Joi.object({
  to_user_id: Joi.number().integer().positive().required(), comment: Joi.string().trim().max(1000).allow('', null),
}).unknown(true);

// A task goes only to an active colleague who could answer it: the grant of acknowledge/complete, on the task's project
// (a task without a project needs a company-wide seat, as the policy asks of the caller).
async function requireDelegate(q, itemId, toUserId) {
  const target = (await q('SELECT id, role, is_active FROM users WHERE id = $1', [toUserId])).rows[0];
  if (!target) throw svcError(404, 'user_not_found', 'Delegate target user not found');
  const item = (await q('SELECT project_id FROM action_items WHERE id = $1', [itemId])).rows[0];
  const projectId = item ? item.project_id : null;
  const may = await policy.evaluate({ user: target, module: 'actions', action: 'respond', projectId }, { query: q });
  if (target.is_active === false || isExternalPortalRole(target.role) || !may.allowed || (projectId == null && !may.company_wide)) {
    throw svcError(409, 'action_delegate_no_access', 'This person has no access to the task\'s project');
  }
}

router.get('/:id/comments', authenticate, authorize(), async (req, res) => {
  if (isExternalPortalRole(req.user.role)) return res.status(403).json({ success: false, error_code: 'action_comments_internal_only' });
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
  try {
    const result = await auditedTransaction(async (q) => {
      await actionService.requireInvolved(q, req.params.id, req.user.id);
      const comments = await q(
        `SELECT c.id, c.action_item_id, c.project_id, c.author_id, u.name AS author_name, c.body, c.created_at
         FROM (SELECT * FROM action_comments WHERE action_item_id = $1 AND visibility = 'internal'
                ORDER BY created_at DESC, id DESC LIMIT $2) c LEFT JOIN users u ON u.id = c.author_id
         ORDER BY c.created_at, c.id`, [req.params.id, limit]);
      return comments;
    }, () => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'read', module: 'actions',
      description: `Read action comments for #${req.params.id}`, entityId: req.params.id, entityType: 'action_item' }));
    res.json({ success: true, data: result.rows });
  } catch (error) { return typedFail(res, error, 'ACTION_COMMENTS_READ', req); }
});

router.post('/:id/comments', authenticate, authorize(), async (req, res) => {
  if (isExternalPortalRole(req.user.role)) return res.status(403).json({ success: false, error_code: 'action_comments_internal_only' });
  const { error, value } = Joi.object({ body: Joi.string().trim().min(1).max(5000).required() }).unknown(false).validate(req.body);
  if (error) return res.status(400).json({ success: false, error_code: 'invalid_action_comment' });
  try {
    const result = await auditedTransaction(async (q) => {
      const action = await actionService.requireInvolved(q, req.params.id, req.user.id, { lock: true });
      return q(
        `INSERT INTO action_comments (action_item_id, project_id, author_id, body)
         VALUES ($1,$2,$3,$4)
         RETURNING id, action_item_id, project_id, author_id, body, created_at`,
        [action.id, action.project_id, req.user.id, value.body]);
    }, (r) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'actions',
      description: `Added a comment to action #${req.params.id}`, entityId: r.rows[0].id, entityType: 'action_comment' }));
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { return typedFail(res, error, 'ACTION_COMMENTS_CREATE', req); }
});

// GET /api/actions/my — "My Actions" buckets for the logged-in user.
router.get('/my', authenticate, authorize(), async (req, res) => {
  try {
    const { buckets, total } = await actionService.listForUser(req.user.id);
    res.json({ success: true, buckets, total });
  } catch (e) {
    console.error('Error listing my actions:', e);
    routeFail(res, e, 'actions.GET /my', req);
  }
});

// POST /api/actions — raise an action item directly.
router.post('/', authenticate, authorize(), async (req, res) => {
  try {
    const { source_type, source_id, project_id, location_id, title, description,
      assigned_user_id, assigned_role, assigned_organization_id, priority, due_date } = req.body;
    const item = await auditedChange(req, { action: 'create', module: 'actions', entityType: 'action_item' }, {
      table: 'action_items',
      run: (q) => actionService.createActionItem({
        source_type: source_type || 'manual',
        source_id,
        project_id,
        location_id,
        title,
        description,
        assigned_user_id,
        assigned_role,
        assigned_organization_id,
        priority,
        due_date: due_date ? new Date(due_date) : null,
        created_by: req.user.id,
      }, { query: q }),
      describe: (row) => `Created action item "${title}"`,
    });
    res.status(201).json({ success: true, data: item });
  } catch (e) {
    routeFail(res, e, 'actions.POST /', req);
  }
});

// POST /api/actions/:id/acknowledge — stops the escalation ladder rung 1.
router.post('/:id/acknowledge', authenticate, authorize(), async (req, res) => {
  try {
    const itemId = parseInt(req.params.id, 10);
    const r = await auditedChange(req, { action: 'acknowledge', module: 'actions', entityType: 'action_item' }, {
      table: 'action_items', id: itemId, run: (q) => actionService.acknowledge(itemId, req.user.id, { query: q }),
      describe: (row) => `Acknowledged action item #${itemId}`,
    });
    if (!r.ok) return res.status(r.statusCode).json({ success: false, error: r.error, ...(r.error_code ? { error_code: r.error_code, error_params: r.error_params } : {}) });
    res.json({ success: true });
  } catch (e) {
    routeFail(res, e, 'actions.POST /:id/acknowledge', req);
  }
});

// POST /api/actions/:id/complete
router.post('/:id/complete', authenticate, authorize(), async (req, res) => {
  try {
    const itemId = parseInt(req.params.id, 10);
    const r = await auditedChange(req, { action: 'complete', module: 'actions', entityType: 'action_item' }, {
      table: 'action_items', id: itemId, run: (q) => actionService.complete(itemId, req.user.id, { query: q }),
      describe: (row) => `Completed action item #${itemId}`,
    });
    if (!r.ok) return res.status(r.statusCode).json({ success: false, error: r.error, ...(r.error_code ? { error_code: r.error_code, error_params: r.error_params } : {}) });
    res.json({ success: true, data: r.item });
  } catch (e) {
    routeFail(res, e, 'actions.POST /:id/complete', req);
  }
});

// Who this task may be handed to: id, name and role only, and only for the person who holds it. The same rule as
// requireDelegate above, which decides again.
router.get('/:id/delegates', authenticate, authorize(), async (req, res) => {
  try {
    const item = await actionService.requireDelegable(query, req.params.id, req.user.id);
    const data = await queryPaginated(req, res, query, {
      sql: `SELECT u.id, u.name, u.role FROM users u
             WHERE u.is_active = TRUE AND u.id <> $2 AND NOT (u.role = ANY($3))
               AND EXISTS (SELECT 1 FROM user_project_roles upr
                             JOIN role_permissions rp ON rp.role_id = upr.role_id JOIN permissions p ON p.id = rp.permission_id
                            WHERE upr.user_id = u.id AND (upr.project_id IS NULL OR upr.project_id = $1)
                              AND (upr.expires_at IS NULL OR upr.expires_at >= CURRENT_DATE)
                              AND p.module IN ('actions', '*') AND p.action IN ('respond', '*'))`,
      params: [item.project_id, req.user.id, Object.keys(PORTAL_FAMILY_BY_ROLE)],
      orderBy: [{ column: 'name' }, { column: 'id' }],
    });
    res.json({ success: true, data: data.rows });
  } catch (e) { return routeFail(res, e, 'actions.GET /:id/delegates', req); }
});

// POST /api/actions/:id/delegate — body: { to_user_id, comment }
router.post('/:id/delegate', authenticate, authorize(), async (req, res) => {
  try {
    const value = typedBody(delegateSchema, req, res);
    if (!value) return;
    const toUserId = value.to_user_id;
    const itemId = parseInt(req.params.id, 10);
    const r = await auditedChange(req, { action: 'delegate', module: 'actions', entityType: 'action_item' }, {
      table: 'action_items', id: itemId, run: async (q) => {
        await requireDelegate(q, itemId, toUserId);
        return actionService.delegate(itemId, req.user.id, toUserId, { comment: value.comment, query: q });
      },
      describe: (row) => `Delegated action item #${itemId} to user ${toUserId}`,
    });
    if (!r.ok) return res.status(r.statusCode).json({ success: false, error: r.error, error_code: r.error_code, error_params: r.error_params || {} });
    res.json({ success: true });
  } catch (e) {
    routeFail(res, e, 'actions.POST /:id/delegate', req);
  }
});

module.exports = router;
