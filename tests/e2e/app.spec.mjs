/**
 * Playwright End-to-End Test Suite for SlidePilot AI
 * Run after installing Playwright (`npm i -D @playwright/test && npx playwright install chromium`):
 *   npx playwright test tests/e2e/app.spec.mjs
 */
import { test, expect } from '@playwright/test';

const BASE_URL = process.env.SLIDEPILOT_URL || 'http://127.0.0.1:5173';

test.describe('SlidePilot AI E2E', () => {
  test('loads welcome screen, toggles theme, navigates all 8 dashboard sections, and checks console errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto(BASE_URL);
    await expect(page.locator('#welcomeScreen')).toBeVisible();

    // Theme toggle
    await page.click('#welcomeTheme');
    await expect(page.locator('body')).toHaveClass(/light/);
    await page.click('#welcomeTheme');

    // Dashboard must remain hidden until user signs up or logs in
    await expect(page.locator('#dashboardScreen')).toBeHidden();
    await page.click('#enterDashboard');
    await expect(page.locator('#loginPanel')).toBeVisible();
    await expect(page.locator('#dashboardScreen')).toBeHidden();

    // Sign up to unlock workspace
    await page.fill('#loginName', 'Test Presenter');
    await page.fill('#loginEmail', 'presenter@example.com');
    await page.fill('#loginPassword', 'password123');
    await page.click('#loginSubmit');
    await expect(page.locator('#dashboardScreen')).toBeVisible();
    await expect(page.locator('#sidebarUserName')).toHaveText('Test Presenter');

    // Navigate through all 8 sidebar sections
    const pages = [
      'presentationsPage',
      'recentPage',
      'aiPage',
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

    // Help search & shortcuts check
    await page.click('.nav-item[data-page="helpPage"]');
    await expect(page.locator('.shortcut-table')).toBeVisible();

    // Sign out locks workspace again
    await page.click('#sidebarSignOutBtn');
    await expect(page.locator('#dashboardScreen')).toBeHidden();
    await expect(page.locator('#welcomeScreen')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('projector and mobile remote pages render cleanly without runtime errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.goto(`${BASE_URL}/present.html`);
    await expect(page.locator('#stage')).toBeVisible();

    await page.goto(`${BASE_URL}/remote.html`);
    await expect(page.locator('#pairForm')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
