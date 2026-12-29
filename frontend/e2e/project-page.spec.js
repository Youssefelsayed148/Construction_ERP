const { test, expect } = require('@playwright/test');

const token = () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode({ exp: Math.floor(Date.now() / 1000) + 3600 })}.test`;
};

async function open(page, { role, locale }) {
  await page.addInitScript(({ jwt, role, locale }) => {
    localStorage.setItem('token', jwt);
    localStorage.setItem('locale', locale);
    const grants = role === 'site_engineer'
      ? ['projects', 'locations', 'site', 'qhse', 'docs'].map((module) => ({ module, action: 'view', project_id: 1 }))
      : [{ module: '*', action: '*', project_id: null }];
    localStorage.setItem('user', JSON.stringify({ id: 1, name: 'Tester', role, policy_modules: ['*'], policy_permissions: grants }));
  }, { jwt: token(), role, locale });
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const project = { id: 1, code: 'P-001', name: 'Tower', name_en: 'Tower', status: 'active', project_type: 'residential',
      contract_value: 1000, budget: 800, completion_percentage: 10, phases: [], team: [], milestones: [] };
    const data = /\/api\/projects\/1(\?|$)/.test(url) ? project : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
  });
  await page.goto('/');
  await page.evaluate(() => { history.pushState({}, '', '/projects/1'); window.dispatchEvent(new PopStateEvent('popstate')); });
}

test('owner sees all seven groups; the second row shows the sections of the open group', async ({ page }) => {
  await open(page, { role: 'owner', locale: 'en' });
  const nav = page.getByRole('navigation', { name: 'Project sections' });
  for (const name of ['Overview', 'Plan', 'Site', 'Quality & Safety', 'Commercial', 'Documents', 'Handover']) {
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Tower' })).toBeVisible();
  await nav.getByRole('link', { name: 'Site', exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/1\/site\?tab=today$/);
  await expect(page.getByRole('navigation', { name: 'Site pages' }).getByRole('link', { name: 'Work orders' })).toBeVisible();

  await nav.getByRole('link', { name: 'Quality & Safety' }).click();
  const sections = page.getByRole('navigation', { name: 'Quality & Safety pages' });
  await expect(sections.getByRole('link', { name: 'NCRs' })).toHaveAttribute('aria-current', 'page');
  await expect(sections.getByRole('link', { name: 'Mock-ups' })).toHaveCount(0);
  await sections.getByRole('button', { name: 'More' }).click();
  await sections.getByRole('link', { name: 'Mock-ups' }).click();
  await expect(page).toHaveURL(/\/projects\/1\/qhse\?tab=mockups$/);
  await expect(sections.getByRole('link', { name: 'Mock-ups' })).toHaveAttribute('aria-current', 'page');
});

test('old links to site workspace and quality incidents still arrive', async ({ page }) => {
  await open(page, { role: 'owner', locale: 'en' });
  await page.goto('/projects/1/site-workspace');
  await expect(page).toHaveURL(/\/projects\/1\/site\?tab=today$/);
  await page.goto('/projects/1/qhse?tab=incidents');
  await expect(page).toHaveURL(/\/projects\/1\/hse\?tab=incidents$/);
});

test('a site engineer does not get commercial or handover groups', async ({ page }) => {
  await open(page, { role: 'site_engineer', locale: 'en' });
  const nav = page.getByRole('navigation', { name: 'Project sections' });
  await expect(nav.getByRole('link', { name: 'Site', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Commercial' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Handover' })).toHaveCount(0);
  await expect(page.getByText('Contract Value')).toHaveCount(0);
});

test('Arabic labels and RTL direction', async ({ page }) => {
  await open(page, { role: 'owner', locale: 'ar' });
  const nav = page.getByRole('navigation', { name: 'أقسام المشروع' });
  await expect(nav.getByRole('link', { name: 'التخطيط' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});
