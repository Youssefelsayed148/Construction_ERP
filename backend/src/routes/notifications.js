const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const notificationService = require('../services/notificationService');
const { query, transaction } = require('../config/database');
const { queryPaginated } = require('../utils/pagination');
const { logActivity } = require('../utils/activity');
const { auditedMutation } = require('../utils/auditedMutation');
const Joi = require('joi');
const { typedFail, routeFail } = require('../utils/typedRoute');
const entityLinks = require('../services/entityLinks');
const { NOTIFY_RULES, PATTERN_RULES } = require('../services/eventDispatcher');

// GET /api/notifications/rules — read-only admin view of the code-defined
// event -> notified-roles routing (services/eventDispatcher.js NOTIFY_RULES
// and PATTERN_RULES). There is no persisted per-role override table for this
// (deliberately, per the closeout decision log); per-user channel overrides
// already exist at GET/PUT /api/notifications/preferences. Registered before
// '/:id/read' is irrelevant here since this is its own path, not a param.
router.get('/rules', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const rows = [
      ...Object.entries(NOTIFY_RULES).map(([eventType, rule]) => ({
        id: `event:${eventType}`, rule_type: 'event', key: eventType, label: rule.label, roles: (rule.roles || []).join(', '),
      })),
      ...PATTERN_RULES.map(([prefix, rule]) => ({
        id: `pattern:${prefix}`, rule_type: 'pattern', key: `${prefix}*`, label: rule.label, roles: (rule.roles || []).join(', '),
      })),
    ];
    res.json({ success: true, data: rows });
  } catch (e) { return routeFail(res, e, 'NOTIFICATIONS', req); }
});

// GET /api/notifications — the in-app inbox (frontend polls).
router.get('/', authenticate, authorize(), async (req, res) => {
  try {
    const unreadOnly = req.query.unread === 'true';
    const page = await queryPaginated(req, res, query, {
      sql: `SELECT * FROM notifications WHERE user_id = $1${unreadOnly ? " AND status = 'unread'" : ''}`,
      params: [req.user.id],
      orderBy: [{ column: 'created_at', direction: 'DESC' }, { column: 'id', direction: 'DESC' }],
    });
    const count = await notificationService.unreadCount(req.user.id);
    const data = await entityLinks.linkNotifications(query, page.rows, req.user.id);
    res.json({ success: true, data, unread: count });
  } catch (e) {
    console.error('Error listing notifications:', e);
    return routeFail(res, e, 'NOTIFICATIONS', req);
  }
});

// POST /api/notifications/:id/read
router.post('/:id/read', authenticate, authorize(), async (req, res) => {
  try {
    const r = await auditedMutation(req, { action: 'read', module: 'notifications', entityType: 'notification' }, async (q) => {
      const result = await notificationService.markRead(parseInt(req.params.id, 10), req.user.id, { query: q });
      if (!result.updated) return { data: result, skipAudit: true };
      return { data: result, entityId: parseInt(req.params.id, 10), after: { status: 'read' }, newStatus: 'read', description: `Marked notification #${req.params.id} read` };
    });
    res.json({ success: r.data.ok });
  } catch (e) {
    return routeFail(res, e, 'NOTIFICATIONS', req);
  }
});

// POST /api/notifications/read-all — every unread notification of the caller, nobody else's.
router.post('/read-all', authenticate, authorize(), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'read_all', module: 'notifications', entityType: 'notification' }, async (q) => {
      const data = await notificationService.markAllRead(req.user.id, { query: q });
      if (!data.updated) return { data, skipAudit: true };
      return { data, entityId: null, after: { status: 'read', updated: data.updated }, newStatus: 'read', description: `Marked ${data.updated} notification(s) read` };
    });
    res.json({ success: true, data: out.data });
  } catch (e) { return routeFail(res, e, 'NOTIFICATIONS', req); }
});

// GET /api/notifications/deliveries — delivery status for the signed-in user.
router.get('/deliveries', authenticate, authorize(), async (req, res) => {
  try {
    const page = await queryPaginated(req, res, query, {
      sql: `SELECT id, user_id, channel, event_type, entity_type, entity_id, action_item_id, provider, status,
            attempts, max_attempts, last_error_code, next_retry_at, created_at, updated_at
       FROM notification_deliveries WHERE user_id = $1`,
      params: [req.user.id],
      orderBy: [{ column: 'created_at', direction: 'DESC' }, { column: 'id', direction: 'DESC' }],
    });
    res.json({ success: true, data: page.rows });
  } catch (error) { return typedFail(res, error, 'NOTIFICATION_DELIVERY_LIST', req); }
});

// POST /api/notifications/deliveries/:id/retry — retry one of the user's failed or undelivered items.
router.post('/deliveries/:id/retry', authenticate, authorize(), async (req, res) => {
  try {
    const result = await transaction(async (client) => {
      const delivery = await notificationService.retryDelivery(req.params.id, req.user.id, { client });
      await logActivity({
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        action: 'retry',
        module: 'notifications',
        description: `Retried notification delivery #${req.params.id}`,
        entityId: req.params.id,
        entityType: 'notification_delivery',
      }, { query: client.query.bind(client) });
      return delivery;
    });
    res.json({ success: true, data: result });
  } catch (error) { return typedFail(res, error, 'NOTIFICATION_DELIVERY_RETRY', req); }
});

// GET /api/notifications/preferences
router.get('/preferences', authenticate, authorize(), async (req, res) => {
  try {
    const prefs = await notificationService.getPreferences(req.user.id);
    res.json({ success: true, data: prefs });
  } catch (e) {
    return routeFail(res, e, 'NOTIFICATIONS', req);
  }
});

// PUT /api/notifications/preferences — body: { event_type, channel, enabled }
router.put('/preferences', authenticate, authorize(), async (req, res) => {
  try {
    const { error, value } = Joi.object({
      event_type: Joi.string().trim().min(1).max(255).required(),
      channel: Joi.string().valid(...notificationService.CHANNELS).required(),
      enabled: Joi.boolean().default(true),
    }).unknown(false).validate(req.body);
    if (error) return res.status(400).json({ success: false, error: 'Invalid notification preference', error_code: 'invalid_notification_preference', error_params: { field: error.details[0].path.join('.') } });
    const r = await auditedMutation(req, { action: 'update', module: 'notifications', entityType: 'notification_preference' }, async (q) => {
      const result = await notificationService.setPreference(req.user.id, value.event_type, value.channel, value.enabled, { query: q });
      return { data: result, entityId: req.user.id, after: value, description: `Notification preference ${value.event_type}/${value.channel} ${value.enabled ? 'on' : 'off'}` };
    });
    res.json({ success: r.data.ok });
  } catch (error) {
    return typedFail(res, error, 'NOTIFICATION_PREFERENCE_UPDATE', req);
  }
});

module.exports = router;
