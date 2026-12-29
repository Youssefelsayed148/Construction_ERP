const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { authenticate, authorize, authorizeSelfSession } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');
const policy = require('../services/policy');

const tokens = require('../services/tokens');
const passwords = require('../services/passwords');
const authLockout = require('../services/authLockout');
const { routeFail } = require('../utils/typedRoute');
const { isExternalPortalRole } = require('../services/portalFamily');
const { isProjectStaff } = require('../services/roles');
const { assignTeamMember } = require('../services/teamService');
const { mayAdministerRole } = require('../services/accountAuthority');

// POST /api/auth/register
router.post('/register', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const schema = Joi.object({
      name: Joi.string().required(),
      email: Joi.string().email().required(),
      password: Joi.string().min(passwords.MIN_LENGTH).required(),
      // Any key in `roles`; new accounts default to the least-privilege role, not a working role.
      role: Joi.string().pattern(/^[a-z][a-z0-9_]*$/).default('viewer'),
      department: Joi.string().optional(),
      module_permissions: Joi.array().items(Joi.string()).optional(),
      project_ids: Joi.array().items(Joi.number().integer().positive()).unique().default([]),
      all_projects: Joi.boolean(),
    });

    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const existing = await query('SELECT id FROM users WHERE email = $1', [value.email]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, error: 'Email already registered' });
    }
    const knownRole = await query('SELECT 1 FROM roles WHERE key = $1', [value.role]);
    if (knownRole.rows.length === 0) return res.status(400).json({ success: false, error: `Unknown role: ${value.role}` });
    if (!mayAdministerRole(req.user.role, value.role)) {
      return res.status(403).json({ success: false, error: 'Only an owner or the CEO can create an owner, CEO, admin or COO account', error_code: 'user_owner_level_required', error_params: {} });
    }

    const hashedPassword = await passwords.hashPassword(value.password);

    // The administrator knows this password, so the user replaces it at the first sign-in, as after a reset.
    // The user and their company-wide role assignment are created together: a user without a
    // user_project_roles row has no access at all (Phase 1.2).
    const result = await transaction(async (client) => {
      const created = await client.query(
        `INSERT INTO users (name, email, password, role, department, module_permissions, is_active, must_change_password)
         VALUES ($1, $2, $3, $4, $5, $6, true, true) RETURNING id, name, email, role, department, module_permissions, is_active, must_change_password, created_at`,
        [value.name, value.email, hashedPassword, value.role, value.department || null, value.module_permissions || []]
      );
      // Portal roles and site/project staff are assigned per project; head-office roles reach every project unless
      // projects are named. A project staff account without a choice starts with no project (owner decision 2026-12-29).
      const q = client.query.bind(client);
      const everywhere = !isExternalPortalRole(value.role)
        && (value.all_projects ?? (!isProjectStaff(value.role) && !value.project_ids.length));
      if (everywhere) {
        await q(
          `INSERT INTO user_project_roles (user_id, project_id, role_id, granted_by)
           SELECT $1, NULL, id, $3 FROM roles WHERE key = $2`,
          [created.rows[0].id, value.role, req.user.id]
        );
      } else {
        for (const project_id of value.project_ids) {
          await assignTeamMember(q, { project_id, user_id: created.rows[0].id, role_key: value.role, granted_by: req.user.id });
        }
      }
      await logActivity({
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        action: 'create', module: 'users',
        description: `Created user ${value.name} (${value.email}) with role ${value.role}`,
        entityId: created.rows[0].id, entityType: 'user'
      }, { query: client.query.bind(client) });
      return created;
    });

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Registration error:', error);
    routeFail(res, error, 'auth.POST /register', req);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const schema = Joi.object({
      email: Joi.string().email().required(),
      password: Joi.string().required()
    });

    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const result = await query(
      'SELECT id, name, email, password, role, department, module_permissions, is_active, token_version, must_change_password FROM users WHERE email = $1',
      [value.email]
    );
    const user = result.rows[0];
    const emailKey = value.email.trim().toLowerCase();
    const attempt = await authLockout.getAttempt(query, emailKey);
    // Always pay for one asynchronous password comparison, including unknown and disabled accounts,
    // then return one generic denial to avoid identity/account-state disclosure.
    const validPassword = await passwords.verifyPassword(
      value.password,
      user && user.is_active && user.password ? user.password : passwords.DUMMY_HASH
    );
    if (!user || !user.is_active || !validPassword || authLockout.isLocked(attempt)) {
      if (!authLockout.isLocked(attempt)) await authLockout.recordFailure(query, emailKey);
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    const upgradedHash = passwords.needsRehash(user.password) ? await passwords.hashPassword(value.password) : null;
    const token = tokens.signSession({ userId: user.id, tokenVersion: user.token_version });
    await transaction(async (client) => {
      const q = client.query.bind(client);
      await authLockout.clearAttempt(q, emailKey);
      if (upgradedHash) await q('UPDATE users SET password = $1, updated_at = NOW() WHERE id = $2', [upgradedHash, user.id]);
      await logActivity({
        userId: user.id, userName: user.name, userRole: user.role,
        action: 'login', module: 'auth',
        description: `User ${user.name} logged in`
      }, { query: q });
    });

    const grants = await sessionGrants(user);

    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          department: user.department,
          module_permissions: user.module_permissions,
          ...grants,
          must_change_password: Boolean(user.must_change_password),
        }
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    routeFail(res, error, 'auth.POST /login', req);
  }
});

// The grants the menu and the route guards read; the same shape at login and on refresh.
async function sessionGrants(user) {
  const access = await policy.listGrants(user);
  const policyModules = [...new Set(access.grants.map((grant) => grant.perm_module).filter(Boolean))];
  const policyPermissions = [...new Map(access.grants
    .filter((grant) => grant.perm_module && grant.perm_action)
    .map((grant) => [`${grant.perm_module}:${grant.perm_action}:${grant.project_id ?? '*'}`, {
      module: grant.perm_module, action: grant.perm_action, project_id: grant.project_id,
    }])).values()];
  return { policy_modules: policyModules, policy_permissions: policyPermissions };
}

// GET /api/auth/me — self-service for every signed-in account; the app calls it to refresh its grants without a new login.
router.get('/me', authenticate, authorizeSelfSession(), async (req, res) => {
  try {
    const { id, name, email, role, department } = req.user;
    res.json({ success: true, data: { id, name, email, role, department, ...(await sessionGrants(req.user)) } });
  } catch (error) { routeFail(res, error, 'auth.GET /me', req); }
});

// POST /api/auth/change-password — self-service for every signed-in account, whatever its role (portal users too).
// It changes only req.user.id and needs the current password; authenticate already refuses preview sessions.
router.post('/change-password', authenticate, authorizeSelfSession(), async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const refuse = (error_code, error, error_params = {}) => res.status(400).json({ success: false, error, error_code, error_params });
    if (!currentPassword || !passwords.isAcceptable(newPassword)) {
      return refuse('password_too_short', `Current password and new password (min ${passwords.MIN_LENGTH} chars) required`, { min: passwords.MIN_LENGTH });
    }

    const account = (await query('SELECT password, must_change_password FROM users WHERE id = $1', [req.user.id])).rows[0];
    const valid = await passwords.verifyPassword(currentPassword, account.password);
    if (!valid) return refuse('password_current_incorrect', 'Current password is incorrect');
    if (account.must_change_password && newPassword === currentPassword) {
      return refuse('password_unchanged', 'Choose a password different from the temporary one');
    }

    const hashed = await passwords.hashPassword(newPassword);
    // Bumping token_version signs the user out everywhere; the response carries a fresh session token.
    const updated = await transaction(async (client) => {
      const q = client.query.bind(client);
      const changed = await q(
        `UPDATE users SET password = $1, must_change_password = false, token_version = token_version + 1, updated_at = NOW()
          WHERE id = $2 AND token_version = $3 RETURNING token_version`,
        [hashed, req.user.id, req.user.token_version]
      );
      // An administrator reset the password (or the user signed out everywhere) in the meantime: that one wins.
      if (!changed.rows.length) return null;
      await logActivity({
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        action: 'password_change', module: 'auth', description: `User ${req.user.name} changed their password`,
      }, { query: q });
      return changed;
    });
    if (!updated) return res.status(401).json({ success: false, error: 'Session expired' });

    res.json({
      success: true, message: 'Password changed successfully',
      data: { token: tokens.signSession({ userId: req.user.id, tokenVersion: updated.rows[0].token_version }) },
    });
  } catch (error) {
    routeFail(res, error, 'auth.POST /change-password', req);
  }
});

// POST /api/auth/logout-all — revoke every session and delegated token issued to this user.
router.post('/logout-all', authenticate, authorizeSelfSession(), async (req, res) => {
  try {
    await transaction(async (client) => {
      const q = client.query.bind(client);
      await q('UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1', [req.user.id]);
      await logActivity({
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        action: 'logout_all', module: 'auth', description: `User ${req.user.name} revoked all sessions`,
      }, { query: q });
    });
    res.json({ success: true });
  } catch (error) {
    routeFail(res, error, 'auth.POST /logout-all', req);
  }
});

module.exports = router;
