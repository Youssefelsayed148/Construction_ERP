'use strict';

// Net pay is worked out from the period's own lines, never taken as given: basic + allowances - deductions.
async function recalculatePeriod(q, periodId) {
  await q('UPDATE payroll_details SET net_salary = COALESCE(basic_salary, 0) + COALESCE(allowances, 0) - COALESCE(deductions, 0) WHERE payroll_id = $1', [periodId]);
  await q(
    `UPDATE payroll_periods p SET total_basic_salary = d.basic, total_net_salary = d.net
       FROM (SELECT SUM(COALESCE(basic_salary, 0)) AS basic, SUM(net_salary) AS net FROM payroll_details WHERE payroll_id = $1 HAVING COUNT(*) > 0) d
      WHERE p.id = $1`, [periodId]);
}

module.exports = { recalculatePeriod };
