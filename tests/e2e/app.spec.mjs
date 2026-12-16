import { test, expect } from '@playwright/test';

const BASE_URL = process.env.SLIDEPILOT_URL || 'http://127.0.0.1:5173';

test.describe('SlidePilot AI v3.0 Local Mode E2E', () => {
  test('welcome, theme persistence, local auth, 9 views, preferences, rehearsal, and sign out work offline', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto(BASE_URL);
    await expect(page.locator('#welcomeScreen')).toBeVisible();

    // Theme toggle & reload persistence
    await page.click('#welcomeTheme');
    await expect(page.locator('body')).toHaveClass(/light/);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/light/);
    await page.click('#welcomeTheme');
    await expect(page.locator('body')).not.toHaveClass(/light/);

    // Dashboard stays locked until local sign-up/login
    await expect(page.locator('#dashboardScreen')).toBeHidden();
    await page.click('#enterDashboard');
    await expect(page.locator('#loginPanel')).toBeVisible();

    await page.fill('#loginName', 'Test Presenter');
    await page.fill('#loginEmail', 'presenter@example.com');
    await page.fill('#loginPassword', 'password123');
    await page.click('#loginSubmit');

    await expect(page.locator('#dashboardScreen')).toBeVisible();
    await expect(page.locator('#sidebarUserName')).toHaveText('Test Presenter');
    await expect(page.locator('#topModeText')).toHaveText('Local Mode');

    // Navigate all 9 sidebar views
    const pages = [
      'presentationsPage',
      'recentPage',
      'aiPage',
      'rehearsalPage',
      'analyticsPage',
      'voicePage',
      'settingsPage',
      'helpPage',
      'dashboardPage',
    ];
    for (const id of pages) {
      await page.click(`.nav-item[data-page="${id}"]`);
      await expect(page.locator(`#${id}`)).toHaveClass(/active/);
    }

    // Verify centralized preferences in Settings
    await page.click('.nav-item[data-page="settingsPage"]');
    await page.check('#prefReducedMotion');
    await expect(page.locator('body')).toHaveClass(/reduced-motion/);
    await page.uncheck('#prefReducedMotion');

    // Verify Help Center shortcuts table
    await page.click('.nav-item[data-page="helpPage"]');
    await expect(page.locator('.shortcut-table')).toBeVisible();

    // Sign out locks workspace again
    await page.click('#sidebarSignOutBtn');
    await expect(page.locator('#dashboardScreen')).toBeHidden();
    await expect(page.locator('#welcomeScreen')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('projector and mobile remote pages load cleanly without runtime errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.goto(`${BASE_URL}/present.html`);
    await expect(page.locator('#stage')).toBeVisible();

    await page.goto(`${BASE_URL}/remote.html`);
    await expect(page.locator('#pairForm')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
