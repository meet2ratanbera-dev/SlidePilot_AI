import { test, expect } from '@playwright/test';

const BASE_URL = process.env.SLIDEPILOT_URL || 'http://127.0.0.1:5173';

async function signUpLocalAccount(page, { name, email, password }) {
  await page.click('#enterDashboard');
  await expect(page.locator('#loginPanel')).toBeVisible();
  if (await page.locator('#authModeLocal').isVisible()) {
    await page.click('#authModeLocal');
  }
  if (await page.locator('#loginNameField').evaluate(el => el.classList.contains('hidden'))) {
    await page.click('#loginModeToggle');
  }
  await page.fill('#loginName', name);
  await page.fill('#loginEmail', email);
  await page.fill('#loginPassword', password);
  await page.click('#loginSubmit');
}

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
    await signUpLocalAccount(page, {
      name: 'Test Presenter',
      email: 'presenter@example.com',
      password: 'password123',
    });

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

  test('conversational NLU assistant handles clarification, negation, debug confidence badge, and shared voice text input', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.goto(BASE_URL);
    await signUpLocalAccount(page, {
      name: 'NLU Presenter',
      email: 'nlu@example.com',
      password: 'password123',
    });
    await expect(page.locator('#dashboardScreen')).toBeVisible();

    // Open AI Copilot & toggle NLU Debug inspector
    await page.click('.nav-item[data-page="aiPage"]');
    await page.click('#aiDebugToggleBtn');
    await expect(page.locator('#aiDebugToggleBtn')).toHaveText(/NLU Debug On/i);

    // 1. Ambiguous phrase triggers clarification instead of failing or executing blindly
    await page.fill('#aiPromptInput', 'Move it there');
    await page.click('#aiChatForm button[type="submit"]');
    await expect(page.locator('#aiMessagesList')).toContainText(/next slide, previous slide, or a specific slide number/i);
    await expect(page.locator('#aiPage')).toContainText(/Intent:\s*CLARIFICATION/i);

    // 2. Negated instruction does not execute
    await page.fill('#aiPromptInput', "Don't go to the next slide");
    await page.click('#aiChatForm button[type="submit"]');
    await expect(page.locator('#aiMessagesList')).toContainText(/will not execute that action/i);

    // 3. Shared Voice & Text NLU view processes multilingual Hinglish phrase & natural-language commands
    await page.click('.nav-item[data-page="voicePage"]');
    await page.fill('#voiceTextInput', 'Agla slide dikhao');
    await page.click('#voiceTextForm button[type="submit"]');
    await expect(page.locator('#voicePage')).toContainText('Agla slide dikhao');

    await page.fill('#voiceTextInput', 'Zoom in the page');
    await page.click('#voiceTextForm button[type="submit"]');
    await expect(page.locator('#voicePage')).toContainText('Zoom in the page');

    await page.fill('#voiceTextInput', 'Mute the microphone');
    await page.click('#voiceTextForm button[type="submit"]');
    await expect(page.locator('#voicePage')).toContainText('Mute the microphone');

    await page.fill('#voiceTextInput', 'Open settings');
    await page.click('#voiceTextForm button[type="submit"]');
    await expect(page.locator('#settingsPage')).toHaveClass(/active/);

    expect(errors).toEqual([]);
  });
});
