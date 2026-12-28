const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { authenticate, authorize, createPreviewToken } = require('../middleware/auth');
const policy = require('../services/policy');
const passwords = require('../services/passwords');
const authLockout = require('../services/authLockout');
const { logActivity } = require('../utils/activity');
const { queryPaginated } = require('../utils/pagination');
const { routeFail } = require('../utils/typedRoute');
const { isExternalPortalRole } = require('../services/portalFamily');
const { OWNER_LEVEL_ROLES, isOwnerLevel, mayAdministerRole } = require('../services/accountAuthority');

// GET /api/users - list all users (owner/admin)
router.get('/', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const result = await queryPaginated(req, res, query, {
      sql: 'SELECT id, name, email, role, department, module_permissions, is_active, created_at FROM users',
      orderBy: [{ column: 'created_at', direction: 'DESC' }],
    });
    res.json({ success: true, data: result.rows });
  } catch (error) {
    routeFail(res, error, 'users.GET /', req);
  }
});

// GET /api/users/preview/roles — the roles an admin can preview.
// Registered before GET /:id so "preview" is not captured as an id.
router.get('/preview/roles', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const result = await query('SELECT key, name FROM roles WHERE is_system = true ORDER BY key');
    res.json({ success: true, data: result.rows });
  } catch (error) {
    routeFail(res, error, 'users.GET /preview/roles', req);
  }
});

// GET /api/users/preview/matrix — the roles x modules x actions grant matrix
// (G2 admin screen). Flattens roles -> role_permissions -> permissions into
// one row per (role, module, action) grant; read-only, no DB write.
// Registered before GET /:id for the same reason as /preview/roles above.
router.get('/preview/matrix', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const result = await query(
      `SELECT r.key AS role, r.name AS role_name, p.module, p.action
       FROM role_permissions rp
       JOIN roles r ON r.id = rp.role_id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE r.is_system = true
       ORDER BY r.key, p.module, p.action`
    );
    res.json({ success: true, data: result.rows.map((row, index) => ({ id: index + 1, ...row })) });
  } catch (error) {
    return routeFail(res, error, 'users', req);
  }
});

// GET /api/users/:id
router.get('/:id', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const result = await query(
      'SELECT id, name, email, role, department, module_permissions, is_active, created_at FROM users WHERE id = $1',
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'User not found' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    routeFail(res, error, 'users.GET /:id', req);
  }
});

// Guards shared by PUT and DELETE. Returns { status, error, error_code } or null.
//  - nobody changes their own role (no self-promotion, no self-lockout);
//  - only owner/owner_ceo change or deactivate an owner, owner_ceo, admin or coo account, or grant one of those
//    roles (own name/department excepted);
//  - the last active owner-level account (owner or owner_ceo) can be neither demoted nor deactivated.
async function accessChangeGuard(q, req, current, { newRole, deactivating }) {
  const roleChanging = newRole !== undefined && newRole !== current.role;
  const isSelf = Number(current.id) === Number(req.user.id);
  if (roleChanging && isSelf) {
    return { status: 403, error: 'You cannot change your own role', error_code: 'user_own_role_change' };
  }
  const touchesAccount = !isSelf || deactivating;
  if ((touchesAccount && !mayAdministerRole(req.user.role, current.role))
    || (roleChanging && !mayAdministerRole(req.user.role, newRole))) {
    return { status: 403, error: 'Only an owner or the CEO can change an owner, CEO, admin or COO account or grant those roles', error_code: 'user_owner_level_required' };
  }
  if (isOwnerLevel(current.role) && current.is_active && (deactivating || (roleChanging && !isOwnerLevel(newRole)))) {
    const others = (await q(
      'SELECT id FROM users WHERE role = ANY($2::text[]) AND is_active = true AND id <> $1 FOR UPDATE', [current.id, OWNER_LEVEL_ROLES]
    )).rows;
    if (others.length === 0) return { status: 409, error: 'The last active owner cannot be demoted or deactivated', error_code: 'user_last_owner' };
  }
  return null;
}

// PUT /api/users/:id
// A role change is an access change: in one transaction it updates users.role, replaces the user's grants
// for the old role (user_project_roles, company-wide and per-project) with the new role's, and bumps
// token_version so sessions issued under the old role stop working. Explicit grants of other roles are kept.
// External roles (consultant, client, subcontractor, supplier) are project-bound: they get no company-wide row.
router.put('/:id', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const schema = Joi.object({
      name: Joi.string(),
      role: Joi.string().pattern(/^[a-z][a-z0-9_]*$/),
      department: Joi.string().allow(''),
      module_permissions: Joi.array().items(Joi.string()),
      is_active: Joi.boolean()
    });

    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    if (Object.keys(value).length === 0) return res.status(400).json({ success: false, error: 'No fields to update' });

    const outcome = await transaction(async (client) => {
      const q = (text, params) => client.query(text, params);
      const current = (await q('SELECT id, role, is_active FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!current) return { status: 404, error: 'User not found' };

      const roleChanging = value.role !== undefined && value.role !== current.role;
      if (roleChanging) {
        const known = (await q('SELECT 1 FROM roles WHERE key = $1', [value.role])).rows.length > 0;
        if (!known) return { status: 400, error: `Unknown role: ${value.role}` };
      }
      const refused = await accessChangeGuard(q, req, current, {
        newRole: value.role, deactivating: value.is_active === false && current.is_active,
      });
      if (refused) return refused;

      const sets = [];
      const params = [];
      for (const [k, v] of Object.entries(value)) {
        sets.push(`${k} = $${params.length + 1}`);
        params.push(v);
      }
      if (roleChanging) sets.push('token_version = token_version + 1');
      params.push(id);
      const updated = await q(
        `UPDATE users SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING id, name, email, role, department, module_permissions, is_active`,
        params
      );

      if (roleChanging) {
        await q(
          'DELETE FROM user_project_roles WHERE user_id = $1 AND role_id IN (SELECT id FROM roles WHERE key = $2)',
          [id, current.role]
        );
        if (!isExternalPortalRole(value.role)) {
          await q(
            `INSERT INTO user_project_roles (user_id, project_id, role_id, granted_by)
             SELECT $1, NULL, r.id, $3 FROM roles r
              WHERE r.key = $2
                AND NOT EXISTS (SELECT 1 FROM user_project_roles x WHERE x.user_id = $1 AND x.project_id IS NULL AND x.role_id = r.id)`,
            [id, value.role, req.user.id]
          );
        }
        await policy.recordAuditEvent({
          entity: 'user', entityId: Number(id), action: 'role_change',
          before: { role: current.role }, after: { role: value.role }, userId: req.user.id,
        }, { query: q });
      }
      await logActivity({
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        action: 'update', module: 'users', description: `Updated user ${updated.rows[0].name}`,
        entityId: id, entityType: 'user',
      }, { query: q });
      return { row: updated.rows[0] };
    });
    if (outcome.error) return res.status(outcome.status).json({ success: false, error: outcome.error, ...(outcome.error_code ? { error_code: outcome.error_code, error_params: {} } : {}) });

    res.json({ success: true, data: outcome.row });
  } catch (error) {
    routeFail(res, error, 'users.PUT /:id', req);
  }
});

// DELETE /api/users/:id (soft-deactivate)
router.delete('/:id', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const outcome = await transaction(async (client) => {
      const q = (text, params) => client.query(text, params);
      const current = (await q('SELECT id, name, role, is_active FROM users WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!current) return { status: 404, error: 'User not found' };
      const refused = await accessChangeGuard(q, req, current, { deactivating: current.is_active });
      if (refused) return refused;
      await q('UPDATE users SET is_active = false, updated_at = NOW() WHERE id = $1', [current.id]);
      await logActivity({
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        action: 'deactivate', module: 'users', description: `Deactivated user ${current.name}`,
        entityId: req.params.id, entityType: 'user',
      }, { query: q });
      return { name: current.name };
    });
    if (outcome.error) return res.status(outcome.status).json({ success: false, error: outcome.error, ...(outcome.error_code ? { error_code: outcome.error_code, error_params: {} } : {}) });

    res.json({ success: true, message: 'User deactivated' });
  } catch (error) {
    routeFail(res, error, 'users.DELETE /:id', req);
  }
});

// POST /api/users/:id/reset-password — an administrator sets a temporary password for someone who lost theirs.
// In one transaction: every session and delegated token of the account ends (token_version), a login lock is lifted,
// and the account must choose its own password at the next sign-in. The password is never logged or returned.
router.post('/:id/reset-password', authenticate, authorize('owner', 'admin', 'owner_ceo', 'coo'), async (req, res) => {
  const refuse = (status, error_code, error, error_params = {}) => res.status(status).json({ success: false, error, error_code, error_params });
  try {
    const requested = Number(req.params.id);
    const id = Number.isInteger(requested) && requested > 0 && requested <= 2147483647 ? requested : null;
    if (id === Number(req.user.id)) return refuse(400, 'user_self_password_reset', 'Change your own password with your current one');
    const temporary = (req.body || {}).temporary_password;
    if (!passwords.isAcceptable(temporary)) {
      return refuse(400, 'password_too_short', `A temporary password of at least ${passwords.MIN_LENGTH} characters is required`, { min: passwords.MIN_LENGTH });
    }
    const hashed = await passwords.hashPassword(temporary);
    const outcome = await transaction(async (client) => {
      const q = (text, params) => client.query(text, params);
      const target = id && (await q('SELECT id, name, email, role FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!target) return [404, 'user_not_found', 'User not found'];
      if (!mayAdministerRole(req.user.role, target.role)) {
        return [403, 'user_owner_level_required', 'Only an owner or the CEO can reset the password of an owner, CEO, admin or COO account'];
      }
      await q('UPDATE users SET password = $1, must_change_password = true, token_version = token_version + 1, updated_at = NOW() WHERE id = $2', [hashed, id]);
      await authLockout.clearAttempt(q, target.email.trim().toLowerCase());
      await policy.recordAuditEvent({
        entity: 'user', entityId: id, action: 'password_reset', before: null, after: { must_change_password: true }, userId: req.user.id,
      }, { query: q });
      await logActivity({
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        action: 'password_reset', module: 'users', description: `Set a temporary password for user ${target.name}`,
        entityId: id, entityType: 'user',
      }, { query: q });
      return null;
    });
    if (outcome) return refuse(...outcome);
    res.json({ success: true, data: { id, must_change_password: true } });
  } catch (error) {
    routeFail(res, error, 'users.POST /:id/reset-password', req);
  }
});

// POST /api/users/preview/:role — "preview as role" demo mode (Phase 4).
// An authorized admin can view any screen as if logged in with a different
// role. The issued preview token is read-only (enforced in authenticate) and
// every preview start writes an audit_events row.
router.post('/preview/:role', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const { role } = req.params;

    const roleRow = await query('SELECT id, name FROM roles WHERE key = $1', [role]);
    if (roleRow.rows.length === 0) {
      return res.status(400).json({ success: false, error: `Unknown role: ${role}` });
    }

    const token = createPreviewToken({ user: req.user, role });
    if (!token) {
      return res.status(500).json({ success: false, error: 'Failed to create preview token' });
    }

    await policy.recordAuditEvent({
      entity: 'user',
      entityId: req.user.id,
      action: 'preview_as_role',
      before: null,
      after: { preview_role: role, role_name: roleRow.rows[0].name },
      userId: req.user.id,
      projectId: null,
    });

    res.json({ success: true, preview_role: role, token, expires_in: '30m' });
  } catch (error) {
    console.error('Error starting preview:', error);
    routeFail(res, error, 'users.POST /preview/:role', req);
  }
});

module.exports = router;
