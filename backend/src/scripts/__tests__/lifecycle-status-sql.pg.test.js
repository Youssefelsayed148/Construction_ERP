// The invoice list is filtered in SQL by the status it shows, which JavaScript works out: both must always agree.
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('invoice status in SQL and in JavaScript (real PostgreSQL)', () => {
  let db;
  beforeAll(() => { db = require('../../config/database'); });
  afterAll(() => db.pool.end());

  test('every stored status, due date, payment and credit gives the same answer', async () => {
    const { computeLifecycleStatus, lifecycleStatusSql } = require('../../services/financeEngine');
    const cases = [];
    for (const status of ['draft', 'approved', 'sent', 'issued', 'partially_paid', 'paid', 'overdue', 'void', 'credited']) {
      for (const due_date of [null, '2020-01-01', '2999-01-01']) {
        for (const [amount, net_amount, credited_amount] of [['100.50', null, '0'], ['120', '100.50', '0'], ['100.50', null, '40'], ['50', '50', '50']]) {
          for (const paid of ['0', '30', '60.50', '100.50']) cases.push({ status, due_date, amount, net_amount, credited_amount, paid });
        }
      }
    }
    const { rows } = await db.query(
      `SELECT ${lifecycleStatusSql('i', 'i.paid')} AS shown
         FROM ROWS FROM (jsonb_to_recordset($1::jsonb) AS (status text, due_date date, amount numeric, net_amount numeric, credited_amount numeric, paid numeric))
              WITH ORDINALITY AS i(status, due_date, amount, net_amount, credited_amount, paid, n) ORDER BY n`, [JSON.stringify(cases)]);
    const js = cases.map((c) => computeLifecycleStatus({ ...c, due_date: c.due_date && new Date(c.due_date) }, c.paid));
    expect(rows.map((row, i) => ({ ...cases[i], shown: row.shown }))).toEqual(cases.map((c, i) => ({ ...c, shown: js[i] })));
    expect(new Set(js)).toEqual(new Set(['draft', 'approved', 'sent', 'issued', 'partially_paid', 'paid', 'overdue', 'void', 'credited']));
  });
});
