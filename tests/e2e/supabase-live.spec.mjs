import { test, expect } from '@playwright/test';

const HAS_LIVE_ENV = Boolean(
  process.env.E2E_SUPABASE_URL &&
  process.env.E2E_SUPABASE_ANON_KEY &&
  process.env.E2E_TEST_EMAIL &&
  process.env.E2E_TEST_PASSWORD
);

test.describe('SlidePilot AI v3.0 Live Supabase E2E', () => {
  test.skip(!HAS_LIVE_ENV, 'Skipped: configure E2E_SUPABASE_URL, E2E_SUPABASE_ANON_KEY, E2E_TEST_EMAIL, and E2E_TEST_PASSWORD to run live Supabase E2E tests.');

  test('authenticates against live Supabase, persists session across refresh, and rejects unauthenticated API calls', async ({ page, request }) => {
    // 1. Protected backend route rejects unauthenticated calls when Supabase auth is active
    const unauthRes = await request.post('/api/ai/chat', {
      data: { message: 'Hello', stream: false },
    });
    expect([401, 403]).toContain(unauthRes.status());

    // 2. Enable Cloud Mode and test invalid credentials rejection
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('slidepilot-storage-mode', 'cloud'));
    await page.reload();

    await page.click('#showLogin');
    await page.fill('#loginEmail', process.env.E2E_TEST_EMAIL);
    await page.fill('#loginPassword', 'WrongPassword999!');
    await page.click('#loginSubmit');
    await expect(page.locator('#loginStatus')).not.toBeEmpty();

    // 3. Valid credentials sign in to Cloud Mode
    await page.fill('#loginPassword', process.env.E2E_TEST_PASSWORD);
    await page.click('#loginSubmit');
    await expect(page.locator('#dashboardScreen')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#topModeText')).toHaveText('Cloud Mode');

    // 4. Session persists across reload
    await page.reload();
    await expect(page.locator('#dashboardScreen')).toBeVisible({ timeout: 15_000 });

    // 5. Sign out ends Cloud session
    await page.click('#sidebarSignOutBtn');
    await expect(page.locator('#welcomeScreen')).toBeVisible();
  });
});
