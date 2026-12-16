import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretPresentationCommand, parseSpokenNumber } from '../../src/modules/command-nlp.js';

test('parseSpokenNumber handles digits, teens, and compound tens up to 99', () => {
  assert.equal(parseSpokenNumber('5'), 5);
  assert.equal(parseSpokenNumber('fourteenth'), 14);
  assert.equal(parseSpokenNumber('twenty-four'), 24);
  assert.equal(parseSpokenNumber('forty two'), 42);
  assert.equal(parseSpokenNumber('ninety-nine'), 99);
  assert.equal(parseSpokenNumber('unknown'), null);
});

test('interpretPresentationCommand handles navigation and multi-step commands', () => {
  assert.deepEqual(interpretPresentationCommand('Next slide')?.action, { type: 'SLIDEPILOT_NAV', delta: 1 });
  assert.deepEqual(interpretPresentationCommand('Previous slide')?.action, { type: 'SLIDEPILOT_NAV', delta: -1 });
  assert.deepEqual(interpretPresentationCommand('Go to slide 12')?.action, { type: 'SLIDEPILOT_GOTO', page: 12 });
  assert.deepEqual(interpretPresentationCommand('Open slide thirty five')?.action, { type: 'SLIDEPILOT_GOTO', page: 35 });
  assert.deepEqual(interpretPresentationCommand('Go to first slide')?.action, { type: 'SLIDEPILOT_GOTO', page: 1 });
  assert.deepEqual(interpretPresentationCommand('Go to the last slide')?.action, { type: 'SLIDEPILOT_GOTO', page: 'last' });
  assert.deepEqual(interpretPresentationCommand('Move back two slides')?.action, { type: 'SLIDEPILOT_NAV', delta: -2 });
  assert.deepEqual(interpretPresentationCommand('Go forward 3 slides')?.action, { type: 'SLIDEPILOT_NAV', delta: 3 });
  assert.deepEqual(interpretPresentationCommand('Return to where I was')?.action, { type: 'SLIDEPILOT_HISTORY_BACK' });
});

test('interpretPresentationCommand handles search, zoom, focus, pan, and lifecycle', () => {
  assert.deepEqual(interpretPresentationCommand('Find slide about machine learning')?.action, {
    type: 'SLIDEPILOT_FIND_SLIDE',
    query: 'machine learning',
  });
  assert.deepEqual(interpretPresentationCommand('Open architecture slide')?.action, {
    type: 'SLIDEPILOT_FIND_SLIDE',
    query: 'architecture',
  });
  assert.deepEqual(interpretPresentationCommand('Zoom in')?.action, { type: 'SLIDEPILOT_ZOOM', value: 1.25 });
  assert.deepEqual(interpretPresentationCommand('Zoom out')?.action, { type: 'SLIDEPILOT_ZOOM', value: 0.8 });
  assert.deepEqual(interpretPresentationCommand('Reset zoom')?.action, { type: 'SLIDEPILOT_ZOOM_RESET' });
  assert.deepEqual(interpretPresentationCommand('Focus on diagram')?.action, { type: 'SLIDEPILOT_FOCUS_IMAGE', page: null });
  assert.deepEqual(interpretPresentationCommand('Show the left side')?.action, { type: 'SLIDEPILOT_PAN', x: -1, y: 0 });
  assert.deepEqual(interpretPresentationCommand('Pause presentation')?.action, { type: 'SLIDEPILOT_PAUSE', paused: true });
  assert.deepEqual(interpretPresentationCommand('Resume', { isPaused: true })?.action, { type: 'SLIDEPILOT_PAUSE', paused: false });
  assert.deepEqual(interpretPresentationCommand('End presentation')?.action, { type: 'SLIDEPILOT_END_PRESENT' });
});

test('interpretPresentationCommand handles AI copilot and multilingual cues', () => {
  assert.equal(interpretPresentationCommand('Explain this slide')?.action.mode, 'explain');
  assert.equal(interpretPresentationCommand('Summarize this slide')?.action.mode, 'summarize');
  assert.equal(interpretPresentationCommand('What is this diagram?')?.action.mode, 'diagram');
  assert.equal(interpretPresentationCommand('What should I explain next?')?.action.mode, 'delivery');
  assert.deepEqual(interpretPresentationCommand('Ask AI about revenue growth')?.action, {
    type: 'SLIDEPILOT_AI_COMMAND',
    mode: 'chat',
    prompt: 'revenue growth',
  });
  assert.deepEqual(interpretPresentationCommand('अगला')?.action, { type: 'SLIDEPILOT_NAV', delta: 1 });
  assert.deepEqual(interpretPresentationCommand('পরের')?.action, { type: 'SLIDEPILOT_NAV', delta: 1 });
  assert.deepEqual(interpretPresentationCommand('Activate laser pointer')?.action, { type: 'SLIDEPILOT_TOGGLE_LASER' });
  assert.deepEqual(interpretPresentationCommand('Activate digital pen')?.action, { type: 'SLIDEPILOT_TOGGLE_PEN' });
  assert.deepEqual(interpretPresentationCommand('Clear annotations')?.action, { type: 'SLIDEPILOT_CLEAR_ANNOTATIONS' });
  assert.deepEqual(interpretPresentationCommand('Activate spotlight')?.action, { type: 'SLIDEPILOT_TOGGLE_SPOTLIGHT' });
  assert.deepEqual(interpretPresentationCommand('Generate speaker notes')?.action, { type: 'SLIDEPILOT_GENERATE_NOTES' });
  assert.equal(interpretPresentationCommand('Our quarterly revenue grew twenty percent this year'), null);
});
