// Real PostgreSQL. The frontend role/tab tests (frontend/src/utils/roleTabs.test.js) run against an exported copy of
// the migrated grants. This suite fails when a migration changes a grant and the copy was not refreshed:
//   UPDATE_ROLE_GRANTS=1 npx jest --config jest.pg.config.js frontend-role-grants
const fs = require('fs');
const path = require('path');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;
const FIXTURE = path.resolve(__dirname, '../../../../frontend/src/testUtils/roleGrants.json');

describePg('frontend role-grant fixture', () => {
  let db;
  beforeAll(() => { db = require('../../config/database'); });
  afterAll(() => db.pool.end());

  test('matches the grants of the migrated database', async () => {
    const rows = (await db.query(`SELECT r.key, p.module, p.action FROM roles r
      LEFT JOIN role_permissions rp ON rp.role_id = r.id LEFT JOIN permissions p ON p.id = rp.permission_id
      WHERE r.is_system = true`)).rows;
    const byRole = {};
    for (const { key, module, action } of rows) {
      byRole[key] ??= [];
      if (module) byRole[key].push(`${module}:${action}`);
    }
    // Sorted here, not in SQL: database collations differ between machines.
    const roles = Object.fromEntries(Object.keys(byRole).sort().map((key) => [key, byRole[key].sort()]));
    const aliasRows = (await db.query('SELECT legacy_role_key AS legacy, canonical_role_key AS canonical FROM user_legacy_role_aliases')).rows
      .sort((a, b) => (a.legacy < b.legacy ? -1 : 1));
    const actual = { roles, aliases: Object.fromEntries(aliasRows.map((row) => [row.legacy, row.canonical])) };
    if (process.env.UPDATE_ROLE_GRANTS === '1') fs.writeFileSync(FIXTURE, `${JSON.stringify(actual, null, 1)}\n`);
    expect(JSON.parse(fs.readFileSync(FIXTURE, 'utf8'))).toEqual(actual);
  });
});
