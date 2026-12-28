const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query, rawQuery } = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');
const { search } = require('../services/globalSearch');
const { routeFail } = require('../utils/typedRoute');

const QUERY = Joi.object({
  q: Joi.string().trim().min(2).max(100).required(),
  locale: Joi.string().valid('en', 'ar').default('en'),
}).unknown(true);

// GET /api/search?q=&locale= — any internal user; portal roles are confined to their portal by authorize().
router.get('/', authenticate, authorize(), async (req, res) => {
  const { error, value } = QUERY.validate(req.query);
  if (error) return res.status(400).json({ success: false, error: 'Type at least 2 characters to search', error_code: 'validation_error', error_params: { field: 'q' } });
  try {
    res.json({ success: true, data: await search(req, rawQuery || query, value.q, value.locale) });
  } catch (e) { return routeFail(res, e, 'SEARCH', req); }
});

module.exports = router;
