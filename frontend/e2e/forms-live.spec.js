// @playwright/test
// Every form of the product filled in a real browser against the real API and a throwaway database: what is typed is
// what is stored, editing shows what was stored, a change is stored, and the dialog behaves.
//   E2E_FORMS_PG=127.0.0.1:55432 E2E_FORMS_PG_USER=postgres E2E_FORMS_BUILD=../build-or-path \
//     npx playwright test -c e2e/forms-live.config.js -g "@site"
// The server must be a loopback PostgreSQL whose user may create databases; only qdb_forms_* databases are made and dropped.
const fs = require('fs');
const path = require('path');
const { test, expect, configured } = require('./support/forms-test');
const groups = require('./forms-live.data');
const engine = require('./support/forms-engine');

const reportDir = process.env.E2E_FORMS_REPORT;

test.skip(!configured, 'live forms: set E2E_FORMS_PG (and E2E_FORMS_BUILD) to run against a throwaway database');

let sequence = 0;
const writes = (calls) => calls.filter((call) => call.method !== 'GET' && !/documents\/upload$/.test(call.path));
const failed = (calls) => writes(calls).filter((call) => call.status >= 400).map((call) => `${call.method} ${call.path} ${call.status} ${JSON.stringify(call.received).slice(0, 200)}`);

for (const [group, forms] of Object.entries(groups)) {
  test.describe(`@${group}`, () => {
    for (const definition of forms) {
      test(`${definition.id}: what is typed is stored, reopened and changed`, async ({ backend, open }, info) => {
        sequence += 1;
        const form = { ...definition, mark: `Z${info.workerIndex}${sequence}q` };
        const { ids } = backend.fixtures;
        const report = { id: form.id, table: form.table };
        const problems = [];
        const page = await open();
        const row = async (id) => (await backend.sql(`SELECT to_jsonb(t) AS row FROM ${form.table} t WHERE id = $1`, [id]))[0]?.row;
        const related = async () => Object.assign({}, ...await Promise.all((form.also || []).map(async (table) => ({ [table]: (await backend.sql(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY 1 DESC LIMIT 400`)).map((r) => r.row) }))));
        const missing = async (typed, id) => {
          const stored = await row(id);
          const children = await related();
          return typed.filter((field) => field.value !== '' && !(form.unchecked || []).some((name) => new RegExp(name, 'i').test(field.label)) && !engine.holds(stored, field.value) && !engine.holds(children, field.value))
            .map((field) => `${field.label} = ${field.value}`);
        };
        try {
          const max = async () => (await backend.sql(`SELECT COALESCE(max(id), 0)::int AS id FROM ${form.table}`))[0].id;
          const before = await max();
          let root = await engine.openForm(page, form, ids, backend);
          report.fields = await root.evaluate(engine.describe);
          const typed = await engine.fill(page, root, form);
          const next = form.wizard && root.getByRole('button', { name: form.wizard });
          while (next && await next.isVisible() && await next.isEnabled()) {
            await next.click();
            typed.push(...await engine.fill(page, root, form, typed.length));
          }
          report.typed = typed;
          const calls = await engine.submit(page, root, form);
          report.calls = writes(calls);
          problems.push(...failed(calls).map((text) => `refused: ${text}`));
          problems.push(...page.alerts.map((text) => `browser alert: ${text}`));
          if (!writes(calls).length) problems.push(`nothing was sent (${(await root.locator('.alert, .form-error').allInnerTexts()).join('; ')})`);
          const id = form.existing ? ids[form.existing] : await max();
          expect(problems, 'saving').toEqual([]);
          if (!form.existing) expect(id, 'a new record').toBeGreaterThan(before);
          report.stored = await row(id);
          const lost = await missing(typed, id);
          report.lost = lost;
          for (const [key, value] of Object.entries(report.calls.at(-1).sent)) {
            if (value !== '' && value !== null && typeof value !== 'object' && report.stored && key in report.stored && !engine.same(value, report.stored[key])) problems.push(`sent ${key} = ${value}, stored ${report.stored[key]}`);
          }
          problems.push(...lost.map((text) => `typed but not stored: ${text}`));
          report.stillOpen = await page.locator('.modal').isVisible().catch(() => false);

          if (form.edit) {
            const reopen = form.existing && !form.rowText ? form.open : [...(form.reopen || (form.open || []).slice(0, -1)), { row: form.editRow ? form.editRow : form.rowText ? String(report.stored[form.rowText]) : `${form.mark} `, button: form.edit === true ? undefined : form.edit }];
            root = await engine.openForm(page, { ...form, open: reopen }, ids, backend);
            const shown = await root.evaluate(engine.describe);
            report.reopened = shown.map(({ label, value }) => ({ label, value }));
            for (const field of typed.filter((entry) => entry.value !== '' && !entry.failed)) {
              const match = shown.find((entry) => entry.label === field.label);
              if (match && !engine.same(field.value, match.value)) problems.push(`edit does not show ${field.label}: typed ${field.value}, shows ${JSON.stringify(match.value)}`);
            }
            const second = { ...form, mark: `${form.mark}b`, set: { ...form.set, ...form.change } };
            const changed = await engine.fill(page, root, second, 11);
            const update = await engine.submit(page, root, form);
            report.updateCalls = writes(update);
            problems.push(...failed(update).map((text) => `change refused: ${text}`));
            problems.push(...page.alerts.map((text) => `browser alert: ${text}`));
            if (!writes(update).length) problems.push('the change was not sent');
            problems.push(...(await missing(changed, id)).map((text) => `changed but not stored: ${text}`));
            report.updated = await row(id);
            if (!failed(update).length && !form.existing) {
              root = await engine.openForm(page, { ...form, open: [...(form.reopen || (form.open || []).slice(0, -1)), { row: form.editRow ? form.editRow : form.rowText ? String(report.updated[form.rowText]) : `${form.mark}b `, button: form.edit === true ? undefined : form.edit }] }, ids, backend);
              const optional = (await root.evaluate(engine.describe)).filter((field) => !field.required && !field.disabled && field.value && ['text', 'textarea', 'date', 'email', 'tel', 'number'].includes(field.type) && !/\*|name|code/i.test(field.label));
              for (const field of optional) await engine.put(root, field, '');
              const cleared = await engine.submit(page, root, form);
              problems.push(...failed(cleared).map((text) => `clearing refused: ${text}`));
              const after = await row(id);
              const left = optional.filter((field) => engine.holds(after, field.value) && !(field.type === 'number' && Number(field.value) === 0)).map((field) => field.label);
              report.cleared = optional.map((field) => field.label);
              if (left.length) problems.push(`cleared but still stored: ${left.join(', ')}`);
            }
          }
        } catch (error) {
          if (!problems.length) problems.push(error.message.replace(/\x1b\[[0-9;]*m/g, '').split('\n').slice(0, 4).join(' ')); // eslint-disable-line no-control-regex
          report.screen = (await page.locator('main').first().innerText().catch(() => '')).slice(0, 600);
        } finally {
          report.problems = problems;
          if (reportDir) { fs.mkdirSync(reportDir, { recursive: true }); fs.writeFileSync(path.join(reportDir, `${form.id}.json`), JSON.stringify(report, null, 1)); }
        }
        if (!process.env.E2E_FORMS_COLLECT) expect(problems).toEqual([]);
      });
    }
  });
}
