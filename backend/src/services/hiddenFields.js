// Drops fields from a JSON response when the caller's grants do not allow them. The screens hide the same values, but
// the API is what keeps them private. Place it after authorize() so the /api/v1 remount runs it too.
'use strict';

const policy = require('./policy');
const { routeFail } = require('../utils/typedRoute');

function stripFields(value, isHidden) {
  if (Array.isArray(value)) return value.map((item) => stripFields(item, isHidden));
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) if (!isHidden(key)) out[key] = stripFields(child, isHidden);
  return out;
}

// True when the caller holds see_internal_cost or any of `grants` ([module, action]).
async function seesMoney(req, grants) {
  if (req.policy?.flags?.see_internal_cost) return true;
  // A preview is judged as the previewed role, not as the person previewing it.
  const held = req.preview ? await policy.loadRoleGrants(req.user.role) : await policy.loadUserPolicy(req.user.id);
  return held.some((g) => grants.some(([module, action]) => policy.grantMatches(g.perm_module, g.perm_action, module, action)));
}

const hideFieldsUnless = (grants, isHidden) => async (req, res, next) => {
  try {
    if (!(await seesMoney(req, grants))) {
      const json = res.json.bind(res);
      res.json = (payload) => json(stripFields(payload, isHidden));
    }
  } catch (e) { return routeFail(res, e, 'HIDDEN_FIELDS', req); }
  return next();
};

module.exports = { stripFields, seesMoney, hideFieldsUnless };
