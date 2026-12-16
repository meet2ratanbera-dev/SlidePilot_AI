import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_TYPES } from '../../src/utils/constants.js';
import { createPresentationManager } from '../../src/modules/presentation-manager.js';

test('presentation manager exchanges postMessage state and enforces origin checks', async () => {
  const listeners = [];
  const postedToPopup = [];
  const popupStub = {
    closed: false,
    postMessage(payload, origin) {
      postedToPopup.push({ payload, origin });
    },
    close() {
      this.closed = true;
    },
  };

  globalThis.window = {
    location: { origin: 'http://127.0.0.1:5173' },
    open: () => popupStub,
    addEventListener: (name, fn) => {
      if (name === 'message') listeners.push(fn);
    },
  };

  let latestState = null;
  let closedCalled = false;
  const mgr = createPresentationManager({
    onStateChange: st => { latestState = st; },
    onClosed: () => { closedCalled = true; },
  });

  const fakeFile = {
    name: 'demo.pptx',
    async arrayBuffer() {
      return new Uint8Array([1, 2, 3, 4]).buffer;
    },
  };

  await mgr.startPresentation(fakeFile, 'deck-1');

  // Foreign origin must be ignored
  await listeners[0]({
    source: popupStub,
    origin: 'https://evil.example',
    data: { type: MESSAGE_TYPES.STATE, current: 99, total: 100, title: 'Spoofed' },
  });
  assert.equal(latestState, null);

  // Valid READY triggers FILE transfer
  await listeners[0]({
    source: popupStub,
    origin: 'http://127.0.0.1:5173',
    data: { type: MESSAGE_TYPES.READY },
  });
  assert.equal(postedToPopup[0].payload.type, MESSAGE_TYPES.FILE);
  assert.equal(postedToPopup[0].payload.name, 'demo.pptx');
  assert.equal(postedToPopup[0].origin, 'http://127.0.0.1:5173');

  // Valid STATE updates presenter state
  await listeners[0]({
    source: popupStub,
    origin: 'http://127.0.0.1:5173',
    data: { type: MESSAGE_TYPES.STATE, current: 3, total: 10, title: 'Architecture', notes: 'Secret note' },
  });
  assert.equal(latestState.current, 3);
  assert.equal(latestState.title, 'Architecture');

  // Valid CLOSED cleans up session
  await listeners[0]({
    source: popupStub,
    origin: 'http://127.0.0.1:5173',
    data: { type: MESSAGE_TYPES.CLOSED },
  });
  assert.equal(closedCalled, true);

  mgr.endPresentation(true);
});
