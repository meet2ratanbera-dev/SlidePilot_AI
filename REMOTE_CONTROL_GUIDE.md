# SlidePilot AI — Smartphone Remote Control Guide

Turn any smartphone or tablet browser (Android Chrome, iPhone Safari, iPadOS, Desktop) into a real-time wireless presentation clicker and pocket presenter console — **with no mobile app installation and no paid cloud subscription**.

---

## 1. How to Start a Presentation & Connect a Smartphone

1. Start SlidePilot AI on your laptop:
   ```bash
   npm run dev
   ```
2. Log in, select a `.pptx` or `.pdf` deck in **My Presentations**, and click **Present ▶**.
3. In the **Presenter Console** top bar, click **📱 Connect Smartphone**.
4. A dialog opens showing:
   - A **6-digit single-use pairing code** (e.g., `482 916`, valid for 5 minutes).
   - A **QR code** encoding the local `/remote` URL (never any secret tokens).
   - The reachable local network URL (e.g., `http://192.168.1.10:5173/remote`).

---

## 2. How to Connect via QR Code or 6-Digit Code

### Using the QR Code
1. Connect your smartphone to the **same Wi-Fi network** as your laptop.
2. Scan the QR code with your phone's camera app (or tap **📷 Scan QR** on `/remote`).
3. Your phone opens the SlidePilot Remote web page.
4. Type the 6-digit pairing code shown on the laptop and tap **Connect →**.

### Using the 6-Digit Code Manually
1. Open `http://<laptop-ip>:5173/remote` (or `:8787/remote` in production) in your smartphone browser.
2. Enter the 6-digit code and optional device name, then tap **Connect →**.
3. On your laptop, click **Approve** next to the pairing request in the **Connect Smartphone** dialog.

> **Pairing additional devices:** Each pairing code is **single-use**. To pair a second phone or tablet, click **↻ Generate New Code** in the laptop dialog.

---

## 3. Smartphone Controls & Mobile UX

Once approved, your phone shows:
- **Presenter View:** Live current slide preview, next slide preview, progress bar, timer, and private **Speaker Notes**.
- **Touch Navigation:** Large thumb-friendly **First**, **Prev**, **Next**, **Last**, and **Jump to slide #** controls, plus **swipe left** (next slide) and **swipe right** (previous slide) on the slide preview.
- **Pointer & Annotation Touchpad:** Drag to move the **Laser Pointer**, draw with **Digital Pen** or **Highlighter**, or erase with **Eraser** in real time on the laptop & projector.
- **Screen & Playback Controls:** **Black Screen**, **White Screen**, **Pause/Resume**, and double-confirmed **End Presentation**.
- **Haptics & Wake Lock:** Subtle vibration feedback on taps/swipes and automatic Screen Wake Lock (`navigator.wakeLock`) when supported by the browser.

---

## 4. Local Wi-Fi Mode vs Internet Mode

### Local Wi-Fi Mode (Default — Free & Offline)
- The SlidePilot API server (`server/index.js`) and Vite dev server bind to your local network interface (`0.0.0.0`) when `REMOTE_LAN_ENABLED` is enabled (default `true`).
- Works completely offline on your home/office Wi-Fi without Supabase or any online server.
- **Important:** Local Wi-Fi HTTP traffic is unencrypted; use trusted private Wi-Fi networks only.

### Internet Mode (Optional — Future-Ready HTTPS/WSS)
- When your laptop and smartphone are on different networks (e.g., cellular + campus Wi-Fi), host the Node.js backend (`server/index.js`) behind an **HTTPS + WSS** reverse proxy (for example, Render, Fly.io, Railway, or a Cloudflare Tunnel).
- Deploying only the static frontend (`dist/`) does **not** put the local Node.js WebSocket/API server online.
- In the **Connect Smartphone** dialog, switch to **Internet Mode (HTTPS)** and enter your `https://...` backend URL (plain `http://` is rejected for non-local internet URLs). Both laptop and phone establish outbound TLS connections (`HTTPS` + `WSS`) through the relay.
- Free-tier hosting providers may impose idle sleep timeouts or concurrent WebSocket connection limits; Local Wi-Fi Mode has no such limits.

---

## 5. Security & Device Management

- **Cryptographic Random Single-Use Codes:** Generated via `node:crypto.randomInt`, expire after 5 minutes, and are consumed immediately on first pairing.
- **Rate Limiting:** Incorrect pairing attempts are strictly rate-limited (`429 Too Many Requests`).
- **Presenter Approval & Token Separation:** Pairing codes grant zero access until approved on the laptop. After pairing, a separate 256-bit `remoteToken` authenticates WebSocket (`/ws/remote`) via an initial `AUTH` frame (never exposed in URLs).
- **Scoped Access on LAN:** Smartphone clients can only access remote pairing/state/command endpoints for their paired session; unrelated host endpoints (`/api/ai/*`, `/api/remote/sessions`) remain restricted to authenticated/host requests.
- **Instant Revocation:** Click **Disconnect**, **Disconnect All**, toggle **Remote Enabled** off, or click **End Remote Session** (or end the presentation) to revoke all tokens immediately.

---

## 6. Troubleshooting Connection Failures

1. **Phone cannot reach `http://<laptop-ip>:5173/remote`:**
   - Verify both devices are on the **same Wi-Fi network** (not cellular data or a separate guest SSID).
   - **Guest / Campus / Corporate Wi-Fi Isolation:** Many public or guest Wi-Fi routers enable *AP Isolation / Client Isolation*, which blocks devices from talking directly to each other. Use a trusted private Wi-Fi network, a personal mobile hotspot, or Internet Mode.
   - **Windows Firewall:** Allow Node.js / port `5173` and `8787` on **Private networks** in Windows Defender Firewall when prompted.
2. **Code rejected or expired:**
   - Pairing codes expire after 5 minutes and are single-use. Click **↻ Generate New Code** on the laptop.
3. **WebSocket blocked on restrictive networks:**
   - SlidePilot automatically falls back to authenticated HTTP state polling/commands if WebSocket upgrades are blocked.
