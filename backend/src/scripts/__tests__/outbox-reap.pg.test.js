// Real PostgreSQL. The dispatcher recovers rows stuck in 'dispatching' while it runs (not only at the next restart), and
// neither the reaper nor a slow delivery makes an event reach its consumer twice.
process.env.OUTBOX_INTERVAL_MS = '40';
process.env.OUTBOX_REAP_INTERVAL_MS = '80';
process.env.OUTBOX_DISPATCH_BUDGET_MS = '60';

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describePg('outbox: periodic recovery without double delivery (real PostgreSQL)', () => {
  let db; let outbox;
  const tag = String(Date.now()).slice(-7);
  const row = async (id) => (await db.query('SELECT status, attempts FROM event_outbox WHERE id = $1', [id])).rows[0];
  const seed = async (type, n) => (await db.query(
    "INSERT INTO event_outbox (event_type, entity_type, payload, event_id) VALUES ($1, 'test_entity', '{}', $2) RETURNING id", [type, `${type}-${n}`])).rows[0].id;
  const goStale = (id) => db.query("UPDATE event_outbox SET next_attempt_at = now() - interval '1 hour' WHERE id = $1", [id]);

  beforeAll(async () => {
    db = require('../../config/database'); outbox = require('../../services/outboxDispatcher');
    // The suites share one database: events left by earlier suites would use up this dispatcher's small time budget.
    await db.query("UPDATE event_outbox SET next_attempt_at = now() + interval '1 day' WHERE status = 'pending'");
  });
  afterAll(async () => { outbox.stopOutboxDispatcher(); await sleep(150); await db.pool.end(); });

  test('rows left over when the time budget ends go straight back to the queue, their attempt not counted', async () => {
    const type = `reap.budget.${tag}`;
    const ids = []; for (let i = 0; i < 3; i += 1) ids.push(await seed(type, i));
    const seen = [];
    const handlers = { [type]: async (evt) => { seen.push(evt.outboxId); await sleep(90); } };
    await outbox.dispatchOnce(null, { types: [type], handlers });
    expect(seen).toHaveLength(1);
    expect(await Promise.all(ids.map(row))).toEqual([{ status: 'delivered', attempts: 1 }, { status: 'pending', attempts: 0 }, { status: 'pending', attempts: 0 }]);
    await outbox.dispatchOnce(null, { types: [type], handlers }); await outbox.dispatchOnce(null, { types: [type], handlers });
    expect(seen).toEqual(ids);
  });

  test('a claimed batch comes back in the order the events were written', async () => {
    const type = `reap.order.${tag}`;
    const ids = []; for (let i = 0; i < 6; i += 1) ids.push(await seed(type, i));
    // Rewriting the first rows moves them behind the others in the table, as a retry does.
    for (const id of ids.slice(0, 3)) await db.query('UPDATE event_outbox SET updated_at = now() WHERE id = $1', [id]);
    expect((await outbox.claim(db.query, 25, [type])).map((r) => r.id)).toEqual(ids);
    await db.query('DELETE FROM event_outbox WHERE event_type = $1', [type]);
  });

  test('a row this process is still delivering is not reaped, however long it takes', async () => {
    const type = `reap.slow.${tag}`;
    const id = await seed(type, 0);
    let calls = 0; let release;
    const handlers = { [type]: async () => { calls += 1; await new Promise((resolve) => { release = resolve; }); } };
    const running = outbox.dispatchOnce(null, { types: [type], handlers });
    while (!release) await sleep(5);
    await goStale(id);
    await outbox.reap(null, { staleMinutes: 1 });
    expect((await row(id)).status).toBe('dispatching');
    expect(await outbox.dispatchOnce(null, { types: [type], handlers })).toMatchObject({ claimed: 0 });
    release(); await running;
    expect(calls).toBe(1);
    expect((await row(id)).status).toBe('delivered');
  });

  test('a claim that was reaped and taken by another instance is not delivered by the first', async () => {
    const type = `reap.taken.${tag}`;
    const id = await seed(type, 0);
    const seen = [];
    const handlers = (who) => ({ handlers: { [type]: async () => { seen.push(who); } } });
    const first = await outbox.claim(db.query, 25, [type]);
    await goStale(id);
    expect((await outbox.reap(null, { staleMinutes: 1 })).reaped).toBe(1);
    const second = await outbox.claim(db.query, 25, [type]);
    expect(await outbox.deliverClaimed(db.query, first, handlers('first'))).toEqual({ delivered: 0, failed: 0 });
    expect(await outbox.deliverClaimed(db.query, second, handlers('second'))).toEqual({ delivered: 1, failed: 0 });
    expect(seen).toEqual(['second']);
  });

  test('the running dispatcher recovers a row that gets stuck after startup', async () => {
    const type = `reap.running.${tag}`;
    outbox.initOutboxDispatcher();
    await sleep(300); // past the startup reap
    const id = (await db.query(
      `INSERT INTO event_outbox (event_type, entity_type, payload, event_id, status, attempts, next_attempt_at)
       VALUES ($1, 'test_entity', '{}', $1, 'dispatching', 1, now() - interval '1 hour') RETURNING id`, [type])).rows[0].id;
    for (let i = 0; i < 60 && (await row(id)).status !== 'delivered'; i += 1) await sleep(50);
    expect(await row(id)).toEqual({ status: 'delivered', attempts: 2 });
  });
});
