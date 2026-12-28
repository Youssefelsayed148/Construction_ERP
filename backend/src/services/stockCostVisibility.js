// Stock costs are internal: a role sees them only with see_internal_cost or see_supplier_value (what the material
// was bought for). Everyone else, the storekeeper first of all, works with quantities; the cost fields are dropped
// from the response. Placed after authorize() so the /api/v1 remount runs it too.
'use strict';

const policy = require('./policy');
const { routeFail } = require('../utils/typedRoute');

const isCostKey = (key) => /(?:^|_)(?:cost|price)$/.test(key) || key === 'stock_value' || key === 'total_value';

function stripStockCosts(value) {
  if (Array.isArray(value)) return value.map(stripStockCosts);
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) if (!isCostKey(key)) out[key] = stripStockCosts(child);
  return out;
}

async function canSeeStockCost(req) {
  if (req.policy?.flags?.see_internal_cost) return true;
  // A preview is judged as the previewed role, not as the person previewing it.
  const grants = req.preview ? await policy.loadRoleGrants(req.user.role) : await policy.loadUserPolicy(req.user.id);
  return grants.some((g) => policy.grantMatches(g.perm_module, g.perm_action, 'inventory', 'see_supplier_value'));
}

async function hideStockCosts(req, res, next) {
  try {
    if (!(await canSeeStockCost(req))) {
      const json = res.json.bind(res);
      res.json = (payload) => json(stripStockCosts(payload));
    }
  } catch (e) { return routeFail(res, e, 'STOCK_COST_VISIBILITY', req); }
  return next();
}

module.exports = { hideStockCosts, stripStockCosts };
