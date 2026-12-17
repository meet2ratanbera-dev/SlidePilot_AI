import { test, expect } from '@playwright/test';

const BASE_URL = process.env.SLIDEPILOT_URL || 'http://127.0.0.1:5173';

test.describe('SlidePilot AI Smartphone Remote End-to-End', () => {
  test('laptop presenter pairs, approves, and syncs live controls with mobile remote browser', async ({ browser }) => {
    const laptopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const phoneCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });

    const laptop = await laptopCtx.newPage();
    const phone = await phoneCtx.newPage();

    try {
      // 1. Laptop signs up locally and opens a presentation session via Presenter Console
      await laptop.goto(BASE_URL);
      await laptop.click('#enterDashboard');
      await expect(laptop.locator('#loginPanel')).toBeVisible();
      if (await laptop.locator('#authModeLocal').isVisible()) {
        await laptop.click('#authModeLocal');
      }
      if (await laptop.locator('#loginNameField').evaluate(el => el.classList.contains('hidden'))) {
        await laptop.click('#loginModeToggle');
      }
      await laptop.fill('#loginName', 'Remote Host');
      await laptop.fill('#loginEmail', 'remotehost@example.com');
      await laptop.fill('#loginPassword', 'password123');
      await laptop.click('#loginSubmit');
      await expect(laptop.locator('#dashboardScreen')).toBeVisible();

      // Create a live host remote session directly from the browser page context via API and open the modal flow
      // Test the real UI flow by visiting /remote.html on the phone while host session runs on laptop
      const hostCreated = await laptop.evaluate(async () => {
        const res = await fetch('/api/remote/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requireApproval: true,
            state: {
              current: 1,
              total: 5,
              title: 'Quarterly Engineering Sync',
              notes: 'Highlight latency drop by 40 percent.',
              paused: false,
              screenMode: 'normal',
              totalElapsedSec: 12,
              currentPreview: { slideNumber: 1, title: 'Executive Summary', text: 'Latency reduced across clusters.' },
              nextPreview: { slideNumber: 2, title: 'Architecture', text: 'WebSocket relay overview.' },
            },
          }),
        });
        return res.json();
      });

      expect(hostCreated.pairingCode).toMatch(/^\d{6}$/);

      // Connect laptop WS listener on page to verify real commands arrive and broadcast state back
      await laptop.evaluate(async ({ sessionId, hostToken }) => {
        window.__remoteCommands = [];
        const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${wsProto}//${location.host}/ws/remote`);
        window.__hostWs = ws;
        await new Promise(resolve => {
          ws.onopen = () => {
            ws.send(JSON.stringify({ type: 'AUTH', role: 'host', sessionId, token: hostToken }));
          };
          ws.onmessage = e => {
            const msg = JSON.parse(e.data);
            if (msg.type === 'AUTH_OK') resolve();
            if (msg.type === 'command') {
              window.__remoteCommands.push(msg.command);
              if (msg.command.type === 'SLIDEPILOT_NAV') {
                ws.send(JSON.stringify({
                  type: 'STATE_UPDATE',
                  state: { current: 2, notes: 'Explain WebSocket handshake on slide 2.' },
                }));
              }
            }
          };
        });
      }, { sessionId: hostCreated.sessionId, hostToken: hostCreated.hostToken });

      // 2. Smartphone opens /remote on mobile viewport and enters 6-digit pairing code
      await phone.goto(`${BASE_URL}/remote`);
      await expect(phone.locator('#pairCodeInput')).toBeVisible();
      await phone.fill('#pairCodeInput', hostCreated.pairingCode);
      await phone.click('button[type="submit"]');

      // Phone waits for presenter approval
      await expect(phone.getByText('Approve on Laptop')).toBeVisible();

      // 3. Laptop approves the connected phone
      await laptop.evaluate(async ({ sessionId, hostToken }) => {
        const list = await fetch(`/api/remote/devices?sessionId=${sessionId}`, {
          headers: { Authorization: `Bearer ${hostToken}` },
        }).then(r => r.json());
        const pending = list.devices[0];
        await fetch('/api/remote/devices/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hostToken}` },
          body: JSON.stringify({ sessionId, deviceId: pending.deviceId, approved: true }),
        });
      }, { sessionId: hostCreated.sessionId, hostToken: hostCreated.hostToken });

      // 4. Smartphone enters Presenter Controller UI and displays slide preview & speaker notes
      await expect(phone.getByText('Slide 1 / 5')).toBeVisible({ timeout: 10_000 });
      await expect(phone.getByText('Highlight latency drop by 40 percent.')).toBeVisible();

      // 5. Smartphone taps Next Slide -> Laptop receives command & broadcasts Slide 2 -> Phone updates
      await phone.click('#remNext');
      await expect(phone.getByText('Slide 2 / 5')).toBeVisible({ timeout: 10_000 });
      await expect(phone.getByText('Explain WebSocket handshake on slide 2.')).toBeVisible();

      // 6. Smartphone toggles Pen, Color, Thickness, Highlighter, draws on touchpad, and toggles Black Screen
      await phone.click('[data-pad-mode="freehand"]');
      await expect(phone.locator('#remWidthSlider')).toBeVisible();
      await phone.click('[data-rem-width="8"]');
      await phone.click('[data-rem-color="#38bdf8"]');

      await phone.locator('#remTouchpad').scrollIntoViewIfNeeded();
      const padBox = await phone.locator('#remTouchpad').boundingBox();
      await phone.mouse.move(padBox.x + padBox.width * 0.2, padBox.y + padBox.height * 0.5);
      await phone.mouse.down();
      await phone.mouse.move(padBox.x + padBox.width * 0.75, padBox.y + padBox.height * 0.5, { steps: 5 });
      await phone.mouse.up();

      await expect.poll(async () => {
        return laptop.evaluate(() => window.__remoteCommands.map(c => c.type));
      }).toContain('SLIDEPILOT_PEN_STROKE');

      await phone.click('[data-pad-mode="highlighter"]');
      await phone.click('#remPenUndo');
      await phone.click('#remPenClear');

      // Test landscape viewport & calibration overlay open/cancel
      await phone.setViewportSize({ width: 844, height: 390 });
      await phone.click('#remCalibrateBtn');
      await expect(phone.locator('#remCalibOverlay')).toBeVisible();
      await phone.click('#remCalibCancelBtn');

      await phone.click('#remBlackBtn');
      await expect.poll(async () => {
        return laptop.evaluate(() => window.__remoteCommands.map(c => c.type));
      }).toContain('SLIDEPILOT_SCREEN_MODE');

      // 7. Laptop disconnects all devices -> Phone loses session cleanly
      await laptop.evaluate(async ({ sessionId, hostToken }) => {
        await fetch('/api/remote/devices/disconnect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hostToken}` },
          body: JSON.stringify({ sessionId, all: true }),
        });
      }, { sessionId: hostCreated.sessionId, hostToken: hostCreated.hostToken });

      await expect(phone.locator('#pairCodeInput')).toBeVisible({ timeout: 10_000 });
    } finally {
      await laptopCtx.close();
      await phoneCtx.close();
    }
  });
});
