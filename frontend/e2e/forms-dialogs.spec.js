// @playwright/test
// How every form behaves, against the real API: labels, empty save, a refused save, a double click, a click outside,
// Escape, a second "new", required fields only, and the Arabic version. Setup: see forms-live.spec.js.
const fs = require('fs');
const path = require('path');
const { test, expect, configured } = require('./support/forms-test');
const groups = require('./forms-live.data');
const engine = require('./support/forms-engine');

test.skip(!configured, 'live forms: set E2E_FORMS_PG (and E2E_FORMS_BUILD) to run against a throwaway database');
const reportDir = process.env.E2E_FORMS_REPORT && `${process.env.E2E_FORMS_REPORT}-dialogs`;
let sequence = 0;

for (const [group, forms] of Object.entries(groups)) {
  test.describe(`@${group}`, () => {
    for (const definition of forms.filter((form) => !form.existing)) {
      test(`${definition.id}: the form behaves`, async ({ backend, open }, info) => {
        sequence += 1;
        const form = { ...definition, mark: `Y${info.workerIndex}${sequence}q` };
        const { ids } = backend.fixtures;
        const problems = [];
        const report = { id: form.id };
        const count = async () => (await backend.sql(`SELECT count(*)::int AS n FROM ${form.table}`))[0].n;
        const page = await open();
        const read = (root) => root.evaluate(engine.describe);
        const isOpen = async (root) => root.isVisible();
        try {
          let root = await engine.openForm(page, form, ids, backend);
          const modal = await page.locator('.modal').last().isVisible();
          const blank = await read(root);
          report.labels = blank.map((f) => f.label);
          report.defaults = blank.map((f) => `${f.label}=${f.value}`);
          const unnamed = blank.filter((f) => !f.labelled || !f.visibleLabel).map((f) => f.label || f.type);
          if (unnamed.length) problems.push(`no visible label: ${unnamed.join(', ')}`);
          const raw = blank.filter((f) => /\bID\b|JSON/.test(f.label)).map((f) => f.label);
          if (raw.length) problems.push(`asks for a database id or JSON: ${raw.join(', ')}`);
          if (modal && !await page.evaluate(() => document.querySelector('.modal')?.contains(document.activeElement))) problems.push('focus stays outside the dialog');

          // Saving at once must say what is missing and store nothing.
          let before = await count();
          const required = blank.filter((f) => f.required && f.value === '');
          if (required.length) {
            const calls = await engine.submit(page, root, form);
            if (await count() !== before) problems.push('an empty form was saved');
            if (calls.length) problems.push(`empty save went to the server: ${JSON.stringify(calls[0].received.error || '')}`);
            const told = await root.evaluate((el) => [...el.querySelectorAll('input, select, textarea')].some((f) => f.willValidate && !f.validity.valid) || Boolean(el.querySelector('.alert, .form-error, [role=alert]')));
            if (!told) problems.push('an empty save says nothing');
          }
          // A refused save keeps every typed value and says why.
          root = await engine.openForm(page, form, ids, backend);
          await engine.fill(page, root, form);
          if (form.files === undefined) {
            const filled = (await read(root)).map((f) => f.value);
            const refuse = (route) => (route.request().method() === 'GET' ? route.fallback() : route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'RAW SERVER ENGLISH', error_code: 'database_conflict', error_params: {} }) }));
            await page.route('**/api/**', refuse);
            page.alerts.length = 0;
            await engine.submit(page, root, form);
            await page.unroute('**/api/**', refuse);
            if (page.alerts.length) problems.push(`a refusal opens a browser alert: ${page.alerts[0]}`);
            if (!await isOpen(root)) problems.push('a refused save closed the form');
            else {
              const kept = (await read(root)).map((f) => f.value);
              if (JSON.stringify(kept) !== JSON.stringify(filled)) problems.push('a refused save lost typed values');
              const text = await page.locator('body').innerText();
              if (text.includes('RAW SERVER ENGLISH')) problems.push('a refusal shows the raw server text');
              else if (!page.alerts.length && !await page.locator('.alert-danger, .form-error, [role=alert]').count()) problems.push('a refusal shows no message');
            }
            if (modal && await isOpen(root)) {
              await page.mouse.click(3, 450);
              await page.waitForTimeout(80);
              if (!await isOpen(root)) problems.push('a click outside discards typed data');
            }
          }
          if (!await isOpen(root)) { root = await engine.openForm(page, form, ids, backend); await engine.fill(page, root, form); }
          // Two quick clicks make one record.
          before = await count();
          const calls = await engine.submit(page, root, form, { twice: true });
          const made = await count() - before;
          const refused = calls.filter((call) => call.status >= 400);
          if (made > 1) problems.push(`a double click made ${made} records`);
          if (made < 1 && refused.length) problems.push(`not saved: ${JSON.stringify(refused[0].received).slice(0, 160)}`);
          else if (made < 1) problems.push('not saved');
          if (modal && made && await page.locator('.modal').isVisible()) problems.push('the dialog stays open after saving');
          if (made && !(await page.locator('main').first().innerText()).includes(form.mark) && !form.quiet) report.notListed = true;
          // The next new form starts clean.
          if (made && !form.setupOnce) {
            for (const step of (form.open || []).slice(-1)) await engine.press(page, step).catch(() => {});
            root = await engine.scopeOf(page, form).catch(() => null);
            if (root && await isOpen(root)) {
              const left = (await read(root)).filter((f) => typeof f.value === 'string' && f.value.includes(form.mark)).map((f) => f.label);
              if (left.length) problems.push(`a new form still holds the last record: ${left.join(', ')}`);
              if (modal) {
                await page.keyboard.press('Escape');
                await page.waitForTimeout(80);
                if (await page.locator('.modal').isVisible()) problems.push('Escape does not close');
              }
            }
          }
          // Required fields only.
          root = await engine.openForm(page, form, ids, backend);
          const optional = (await read(root)).filter((f) => !f.required && !/\*/.test(f.label)).map((f) => `^${f.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
          before = await count();
          await engine.fill(page, root, { ...form, mark: `${form.mark}r`, files: undefined, skip: [...(form.skip || []), ...optional] }, 20);
          page.alerts.length = 0;
          const short = await engine.submit(page, root, form);
          if (await count() !== before + 1) {
            const answer = short.find((call) => call.status >= 400)?.received;
            const shown = await page.locator('.alert-danger, .form-error').allInnerTexts();
            problems.push(`required fields only is not accepted: ${JSON.stringify(answer?.error || shown.join('; ') || page.alerts[0] || '')}`);
          }
          // Arabic: same fields, no English words.
          report.arabicChecked = await arabicForm(page, form, ids, backend, problems, blank);
        } catch (error) {
          problems.push(`runner: ${error.message.replace(/\x1b\[[0-9;]*m/g, '').split('\n').slice(0, 3).join(' ')}`); // eslint-disable-line no-control-regex
        } finally {
          report.problems = problems;
          if (reportDir) { fs.mkdirSync(reportDir, { recursive: true }); fs.writeFileSync(path.join(reportDir, `${form.id}.json`), JSON.stringify(report, null, 1)); }
        }
        if (!process.env.E2E_FORMS_COLLECT) expect(problems).toEqual([]);
      });
    }
  });
}

// Opens the form in English, then switches the page to Arabic by the user's own language button and reads it again.
async function arabicForm(page, form, ids, backend, problems, english) {
  await engine.openForm(page, form, ids, backend);
  const toggle = page.locator('button.locale-toggle').first();
  if (!await toggle.count()) return false;
  await toggle.evaluate((button) => button.click());
  await engine.settle(page);
  const root = await engine.scopeOf(page, form).catch(() => null);
  if (!root || !await root.isVisible()) return false;
  const fields = await root.evaluate(engine.describe);
  const latin = (text) => /[A-Za-z]{3,}/.test(text) && !/[\u0600-\u06ff]/.test(text);
  const labels = fields.map((f) => f.label).filter(latin);
  const known = /^(fixture|main|site|second|forms|other|raft|structure|itm|rm-|mat|zz|y\d|z\d|africa|asia|europe|egp|usd|eur|sar|aed|utc)/i;
  const options = fields.flatMap((f) => (f.options || []).map((o) => o.text)).filter((text) => latin(text) && !known.test(text) && !/^[A-Z0-9_-]+( —|$)/.test(text));
  if (labels.length) problems.push(`English label in Arabic: ${[...new Set(labels)].join(', ')}`);
  if (options.length) problems.push(`English option in Arabic: ${[...new Set(options)].slice(0, 8).join(', ')}`);
  const buttons = (await root.getByRole('button').allInnerTexts()).filter(latin);
  if (buttons.length) problems.push(`English button in Arabic: ${buttons.join(', ')}`);
  const foreign = english.map((f) => f.label).filter((label) => /[\u0600-\u06ff]/.test(label));
  if (foreign.length) problems.push(`Arabic label in English: ${foreign.join(', ')}`);
  return true;
}
