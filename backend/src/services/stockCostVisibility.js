// Stock costs are internal: a role sees them only with see_internal_cost or see_supplier_value (what the material
// was bought for). Everyone else, the storekeeper first of all, works with quantities.
'use strict';

const { stripFields, hideFieldsUnless } = require('./hiddenFields');

const isCostKey = (key) => /(?:^|_)(?:cost|price)$/.test(key) || key === 'stock_value' || key === 'total_value';
const stripStockCosts = (value) => stripFields(value, isCostKey);
const hideStockCosts = hideFieldsUnless([['inventory', 'see_supplier_value']], isCostKey);

module.exports = { hideStockCosts, stripStockCosts };
