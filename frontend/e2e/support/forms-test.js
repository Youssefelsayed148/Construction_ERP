'use strict';
// The live forms fixtures: one throwaway backend per worker, a signed-in browser page per call of open(locale).
const { test: base, expect } = require('@playwright/test');
const startForms = require('./forms-runtime');

const configured = Boolean(process.env.E2E_FORMS_PG);

const test = base.extend({
  backend: [async ({}, use) => { // eslint-disable-line no-empty-pattern
    if (!configured) return use(null);
    const backend = await startForms();
    await use(backend);
    return backend.stop();
  }, { scope: 'worker', timeout: 90000 }],
  session: [async ({ backend, browser }, use) => {
    if (!backend) return use(null);
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${backend.baseURL}/login`);
    await page.fill('input[type="email"]', backend.fixtures.email);
    await page.fill('input[type="password"]', backend.fixtures.password);
    await page.click('button[type="submit"]');
    await page.waitForURL((url) => !url.pathname.includes('login'));
    const state = await context.storageState();
    await context.close();
    return use(state);
  }, { scope: 'worker' }],
  open: async ({ browser, session }, use) => {
    const contexts = [];
    await use(async (locale = 'en') => {
      const context = await browser.newContext({ storageState: session, timezoneId: 'Africa/Cairo', viewport: { width: 1366, height: 900 } });
      contexts.push(context);
      await context.addInitScript((value) => { localStorage.setItem('locale', value); localStorage.setItem('language', value); }, locale);
      const page = await context.newPage();
      page.alerts = [];
      page.on('dialog', (dialog) => { page.alerts.push(dialog.message()); dialog.accept(); });
      page.on('pageerror', (error) => page.alerts.push(`crash: ${error.message}`));
      return page;
    });
    for (const context of contexts) await context.close();
  },
});

module.exports = { test, expect, configured };
