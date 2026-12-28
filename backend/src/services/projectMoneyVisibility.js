// Budgets, contract values, profit and collections of a project belong to the people who run its money: whoever may
// view costing or finance, or create commercial records. Site, safety, HR, stock and procurement roles open the same
// projects and dashboards without the figures. Mirrored by canSeeProjectMoney in frontend/src/utils/access.js.
'use strict';

const { seesMoney, hideFieldsUnless } = require('./hiddenFields');

const GRANTS = [['costing', 'view'], ['finance', 'view'], ['commercial', 'create']];
const isMoneyKey = (key) => /budget|contract_value|margin|revenue|profit|outstanding|collected|invoiced|spent|_total_cost|total_actual_cost/.test(key)
  || ['portfolio_actual', 'portfolio_variance', 'total_expenses', 'month_total', 'total_value', 'amount'].includes(key);

const hideProjectMoney = hideFieldsUnless(GRANTS, isMoneyKey);
const seesProjectMoney = (req) => seesMoney(req, GRANTS);

module.exports = { hideProjectMoney, seesProjectMoney };
