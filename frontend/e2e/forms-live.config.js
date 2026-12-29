// Configuration of the live forms run: it starts its own backend, so there is no web server here.
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: /forms-(live|dialogs)\.spec\.js/,
  timeout: 45000,
  workers: Number(process.env.E2E_FORMS_WORKERS || 2),
  reporter: 'list',
  outputDir: '../test-results/forms',
  use: { ...devices['Desktop Chrome'], channel: process.env.E2E_FORMS_CHANNEL || undefined, trace: 'off' },
});
