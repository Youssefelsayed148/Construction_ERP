'use strict';
// Drives one form the way a person does and compares what was typed with what the database holds.
// A form is described by data only (forms-live.data.js); fields are found by their accessible label.
const TODAY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

// Runs in the page: every visible field of the form with its label as assistive technology reads it.
function describe(root) {
  const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim();
  const shown = (el) => el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
  return [...root.querySelectorAll('input, select, textarea')].map((el, index) => ({ el, index }))
    .filter(({ el }) => (shown(el) || el.type === 'file') && el.type !== 'hidden')
    .map(({ el, index }) => {
      const own = clean(el.getAttribute('aria-label')) || clean((el.getAttribute('aria-labelledby') || '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' '))
        || clean([...(el.labels || [])].map((label) => {
          // The words of the label only, not the text of the field inside it.
          const words = (label.querySelector('.form-label') || label).cloneNode(true);
          words.querySelectorAll('input, select, textarea').forEach((inner) => inner.remove());
          return words.textContent;
        }).join(' '));
      const near = clean(el.closest('.form-group')?.querySelector('label')?.textContent);
      const hint = clean(el.placeholder) || clean(el.title);
      return {
        index, tag: el.tagName.toLowerCase(), type: el.type, label: own || near || hint || clean(el.options?.[0]?.text), labelled: Boolean(own),
        visibleLabel: Boolean(own ? el.labels?.length : near), required: el.required || el.getAttribute('aria-required') === 'true',
        value: el.type === 'checkbox' ? el.checked : el.value, disabled: el.disabled || el.readOnly, step: el.step, min: el.min, max: el.max, maxLength: el.maxLength,
        options: el.options ? [...el.options].map((option) => ({ value: option.value, text: clean(option.text), disabled: option.disabled })) : undefined,
      };
    });
}

function valueFor(field, form, n) {
  const label = field.label.toLowerCase();
  const chosen = Object.entries(form.set || {}).find(([name, value]) => value !== undefined && new RegExp(name, 'i').test(field.label));
  if (chosen) return chosen[1];
  if (field.type === 'checkbox') return !field.value;
  if (field.tag === 'select') {
    const options = field.options.filter((option) => option.value && !option.disabled);
    return (options.find((option) => option.value !== field.value) || options[0])?.value;
  }
  if (field.type === 'number') {
    const whole = !field.step || (field.step !== 'any' && Number(field.step) >= 1); // the browser refuses decimals without a step
    let value = whole || /days|month|floor|count|persons|attend/.test(label) ? 6 + n : /%|percent|pct/.test(label) ? 10.5 + n : 1500.75 + n;
    if (field.max !== '' && value > Number(field.max)) value = Number(field.max);
    return value;
  }
  if (field.type === 'date') return `2027-03-${String(Math.min(28, 1 + n)).padStart(2, '0')}`;
  if (field.type === 'datetime-local') return `2027-03-${String(Math.min(28, 1 + n)).padStart(2, '0')}T01:30`;
  if (field.type === 'time') return '01:30';
  if (field.type === 'email') return `${form.mark.toLowerCase()}${n}@example.com`;
  if (field.type === 'url') return `https://example.com/${form.mark}${n}`;
  if (/phone|mobile/.test(label)) return `0100${String(1000000 + n)}`;
  const text = `${form.mark} ${n}`;
  return field.maxLength > 0 ? text.slice(0, field.maxLength) : text;
}

const same = (typed, stored) => {
  if (stored == null) return typed === '' || typed === false;
  if (typeof typed === 'boolean') return typed === stored || String(typed) === String(stored);
  if (stored !== '' && typed !== '' && !Number.isNaN(Number(typed)) && !Number.isNaN(Number(stored))) return Math.abs(Number(typed) - Number(stored)) < 0.005;
  if (/^\d{4}-\d\d-\d\dT.*Z$/.test(typed)) return Math.abs(new Date(typed) - new Date(stored)) < 1000;
  if (typeof stored === 'object') return JSON.stringify(stored).includes(String(typed));
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(typed)) return /^\d{4}-/.test(stored) && Math.abs(new Date(typed) - new Date(stored)) < 60000;
  if (/^\d{4}-\d\d-\d\d$/.test(typed)) return String(stored).slice(0, 10) === typed || (/^\d{4}-\d\d-\d\dT/.test(stored) && new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(stored)) === typed);
  return String(stored).trim() === String(typed).trim() || String(stored).includes(String(typed).trim());
};
const holds = (value, typed) => (value && typeof value === 'object' ? Object.values(value).some((inner) => holds(inner, typed)) : same(typed, value) && value != null);

async function openForm(page, form, ids, { baseURL }) {
  const url = form.url.replace(':id', ids.project);
  await page.goto(baseURL + url);
  await settle(page);
  for (const step of [].concat(form.open || [])) await press(page, step, ids);
  const root = await scopeOf(page, form);
  await root.waitFor({ state: 'visible', timeout: 5000 });
  await settle(page);
  return root;
}
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(60); };

async function scopeOf(page, form) {
  if (form.scope) return page.locator(form.scope).last();
  const modal = page.locator('.modal').last();
  await modal.or(page.locator('main form').last()).first().waitFor({ state: 'visible', timeout: 5000 });
  return await modal.isVisible() ? modal : page.locator('main form').last();
}

// A step is a button or tab name, {row, button} for a row action, {select, value} or {choose, option}.
async function press(page, step) {
  if (step.select) {
    await page.getByLabel(step.select).selectOption(step.value);
  } else if (step.choose) {
    const list = page.locator(step.choose);
    await list.selectOption(await list.locator('option').filter({ hasText: step.option }).first().getAttribute('value'));
  } else if (step.fill) {
    await page.getByLabel(step.fill).fill(String(step.value));
  } else if (step.css) {
    await page.locator(step.css).first().click({ timeout: 4000 });
  } else if (step.row) {
    const row = page.locator('tr, .card, [data-item-id]').filter({ hasText: step.row }).last();
    await (step.button ? row.getByRole('button', { name: step.button }).first() : row.locator('button:has(svg.lucide-square-pen), button:has(svg.lucide-pen)').first()).click({ timeout: 4000 });
  } else {
    const name = new RegExp(`^\\s*${step.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\d+|\\(\\d+\\))?\\s*$`, 'i');
    const main = await page.locator('.modal').last().isVisible() ? page.locator('.modal').last() : page.locator('main').first();
    let target = main.getByRole('tab', { name }).or(main.getByRole('button', { name })).or(main.getByRole('link', { name }));
    if (!await target.count()) {
      const more = main.getByRole('button', { name: /^more/i });
      if (await more.count()) { await more.first().click(); target = page.getByRole('menuitem', { name }).or(page.getByRole('tab', { name })).or(page.getByRole('button', { name })); }
    }
    await target.first().click({ timeout: 4000 });
  }
  await settle(page);
}

async function put(root, field, value) {
  const control = root.locator('input, select, textarea').nth(field.index);
  if (field.type === 'checkbox') return control.setChecked(Boolean(value));
  if (field.type === 'file') return control.setInputFiles(value);
  if (field.tag === 'select') return control.selectOption(String(value));
  return control.fill(String(value));
}

async function fill(page, root, form, start = 0) {
  const typed = [];
  const done = new Set();
  for (let round = 0; round < 60; round += 1) {
    // Choosing one field may reveal or reset others, so the form is read again after each.
    const fields = await root.evaluate(describe);
    const field = fields.find((f) => !done.has(`${f.index}|${f.label}`) && !f.disabled && f.type !== 'file' && f.type !== 'radio' && f.type !== 'search');
    if (!field) break;
    done.add(`${field.index}|${field.label}`);
    if ((form.skip || []).some((name) => new RegExp(name, 'i').test(field.label))) continue;
    const value = valueFor(field, form, start + typed.length + 1);
    if (value === 'keep') continue;
    if (value === undefined) { typed.push({ label: field.label, empty: true, value: '' }); continue; }
    try { await put(root, field, value); typed.push({ label: field.label, type: field.type, value, labelled: field.labelled, required: field.required }); }
    catch (error) { typed.push({ label: field.label, value, failed: error.message.split('\n')[0] }); }
    if (field.tag === 'select') await settle(page);
  }
  if (form.files) for (const input of await root.locator('input[type=file]').all()) { await input.setInputFiles(form.files); await settle(page); }
  return typed;
}

async function submit(page, root, form, { twice = false } = {}) {
  const button = form.submit ? root.getByRole('button', { name: new RegExp(form.submit, 'i') }).last() : root.locator('.modal-footer .btn-primary, .form-actions .btn-primary, button[type=submit], .btn-primary').last();
  const calls = [];
  const onResponse = async (response) => {
    const request = response.request();
    if (request.method() === 'GET' || !/\/api\//.test(response.url()) || /preferences|reset-token/.test(response.url())) return;
    let sent = {}; let received = {};
    try { sent = request.postDataJSON() || {}; } catch { sent = {}; }
    try { received = await response.json(); } catch { received = {}; }
    calls.push({ method: request.method(), path: new URL(response.url()).pathname, status: response.status(), sent, received });
  };
  page.on('response', onResponse);
  try {
    if (twice) await button.dblclick({ delay: 5, timeout: 4000 }); else await button.click({ timeout: 4000 });
    await page.waitForTimeout(150);
    await settle(page);
  } finally { page.off('response', onResponse); }
  return calls;
}

module.exports = { TODAY, describe, fill, holds, openForm, press, put, same, scopeOf, settle, submit };
