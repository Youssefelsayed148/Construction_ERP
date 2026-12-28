'use strict';

// The project list of the invoice and expense forms (owner approval of 2026-12-28): id, code and name, nothing else
// (no budget, contract value or client), so that the accountants pick a project without projects:view. Each router
// mounts it as GET /projects, judged as that module's 'create' (ACTION_OVERRIDES in services/policy.js), and it lists
// only the projects that grant covers. Keep the columns to these five.
const { query } = require('../config/database');
const { queryPaginated } = require('../utils/pagination');
const { routeFail } = require('../utils/typedRoute');

const projectPicker = (context) => async (req, res) => {
  try {
    const params = req.accessScope.companyWide ? [] : [req.accessScope.projectIds];
    const data = await queryPaginated(req, res, query, {
      sql: `SELECT p.id, p.code, p.name, p.name_en, p.name_ar FROM projects p ${params.length ? 'WHERE p.id = ANY($1::int[])' : ''}`,
      params, orderBy: [{ column: 'p.code' }, { column: 'p.id' }],
    });
    res.json({ success: true, data: data.rows });
  } catch (e) { return routeFail(res, e, context, req); }
};

module.exports = { projectPicker };
