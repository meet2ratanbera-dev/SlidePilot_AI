import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyIntent } from '../../src/services/nlu/intent-classifier.js';
import { buildActionPlan } from '../../src/services/nlu/action-planner.js';
import { createNluEngine } from '../../src/services/nlu/nlu-engine.js';
import { createConversationManager } from '../../src/services/nlu/conversation-manager.js';
import { createAnnotationController } from '../../src/modules/annotations.js';
import {
  applyCalibration,
  clientPointToNormalizedSlide,
  computeContainedRect,
  computeTwoPointCalibration,
} from '../../src/utils/slide-geometry.js';

test('Module 1: Natural-language zoom, navigation, annotation, highlight, and control commands', async () => {
  const cases = [
    ['Zoom in the page.', 'ZOOM_IN', 'SLIDEPILOT_ZOOM'],
    ['Make the presentation bigger.', 'ZOOM_IN', 'SLIDEPILOT_ZOOM'],
    ['Enlarge the presentation.', 'ZOOM_IN', 'SLIDEPILOT_ZOOM'],
    ['Make everything smaller.', 'ZOOM_OUT', 'SLIDEPILOT_ZOOM'],
    ['Reset zoom.', 'ZOOM_RESET', 'SLIDEPILOT_ZOOM_RESET'],
    ['Go to the next slide.', 'NEXT_SLIDE', 'SLIDEPILOT_NAV'],
    ['Move forward.', 'NEXT_SLIDE', 'SLIDEPILOT_NAV'],
    ['Go back one slide.', 'NAV_OFFSET', 'SLIDEPILOT_NAV'],
    ['Jump to slide number five.', 'GO_TO_SLIDE', 'SLIDEPILOT_GOTO'],
    ['Take me to the beginning.', 'FIRST_SLIDE', 'SLIDEPILOT_GOTO'],
    ['Enter presentation mode.', 'START_PRESENTATION', 'SLIDEPILOT_START_PRESENT'],
    ['Exit presentation mode.', 'END_PRESENTATION', 'SLIDEPILOT_END_PRESENT'],
    ['End the slideshow.', 'END_PRESENTATION', 'SLIDEPILOT_END_PRESENT'],
    ['Activate the red pen.', 'TOGGLE_PEN', 'SLIDEPILOT_PEN_TOOL'],
    ['Change the pen colour to red.', 'TOGGLE_PEN', 'SLIDEPILOT_PEN_TOOL'],
    ['Make the pen thicker.', 'SET_PEN_WIDTH', 'SLIDEPILOT_PEN_WIDTH'],
    ['Highlight this area.', 'ACTIVATE_HIGHLIGHTER', 'SLIDEPILOT_PEN_TOOL'],
    ['Change the highlight colour to yellow.', 'ACTIVATE_HIGHLIGHTER', 'SLIDEPILOT_PEN_TOOL'],
    ['Make the highlight thicker.', 'SET_PEN_WIDTH', 'SLIDEPILOT_PEN_WIDTH'],
    ['Activate the eraser.', 'ACTIVATE_ERASER', 'SLIDEPILOT_PEN_TOOL'],
    ['Clear all drawings.', 'CLEAR_ANNOTATIONS', 'SLIDEPILOT_CLEAR_ANNOTATIONS'],
    ['Mute the microphone.', 'MUTE_MIC', 'SLIDEPILOT_MIC'],
    ['Unmute the microphone.', 'UNMUTE_MIC', 'SLIDEPILOT_MIC'],
    ['Open settings.', 'OPEN_SETTINGS', 'SLIDEPILOT_OPEN_PAGE'],
    ['Show the presentation controls.', 'SHOW_CONTROLS', 'SLIDEPILOT_SHOW_CONTROLS'],
  ];

  for (const [text, expectedIntent, expectedType] of cases) {
    const res = classifyIntent(text, { isPresenting: true, hasDeck: true });
    assert.equal(res.intent, expectedIntent, `Intent mismatch on "${text}": got ${res.intent}`);
    assert.equal(res.actions[0]?.type, expectedType, `Action mismatch on "${text}": got ${res.actions[0]?.type}`);
  }

  const redPen = classifyIntent('Activate the red pen.', { isPresenting: true, hasDeck: true });
  assert.equal(redPen.actions[0].tool, 'freehand');
  assert.equal(redPen.actions[0].color, '#f43f5e');

  const yellowHl = classifyIntent('Change the highlight colour to yellow.', { isPresenting: true, hasDeck: true });
  assert.equal(yellowHl.actions[0].tool, 'highlighter');
  assert.equal(yellowHl.actions[0].color, '#facc15');
});

test('Module 1: Context-aware zoom executes in preview mode when not presenting and logs executions', async () => {
  const executed = [];
  const conv = createConversationManager({ maxMessages: 10 });
  conv.updatePresentationState({ currentSlide: 2, totalSlides: 6, isPresenting: false, hasDeck: true });

  const engine = createNluEngine({
    conversationManager: conv,
    getPresentationState: () => ({
      currentSlide: conv.getState().currentSlide,
      totalSlides: 6,
      isPresenting: false,
      hasDeck: true,
    }),
    executeAction: async act => {
      executed.push(act);
      return { ok: true, current: 2, target: 'preview' };
    },
  });

  // Zoom in while NOT presenting -> allowed on preview!
  const zoomRes = await engine.processInput('Zoom in the page.', { inputType: 'voice' });
  assert.equal(zoomRes.plan.status, 'execute');
  assert.equal(executed[0].type, 'SLIDEPILOT_ZOOM');
  assert.match(zoomRes.responseText, /Zoom increased/i);

  // Live projector pen tool while NOT presenting -> blocked honestly
  const penBlocked = await engine.processInput('Activate the red pen.', { inputType: 'voice' });
  assert.equal(penBlocked.plan.status, 'blocked');
  assert.equal(executed.length, 1);

  const logs = engine.getExecutionLogs();
  assert.equal(logs.length, 2);
  assert.equal(logs[0].intent, 'TOGGLE_PEN');
  assert.equal(logs[1].intent, 'ZOOM_IN');
});

test('Module 3: Slide geometry containment, pointer mapping, calibration, and stroke width', () => {
  // 16:9 slide inside a taller 1000x800 padded stage -> letterboxed vertically (1000x562.5)
  const rect = computeContainedRect({ left: 40, top: 80, width: 1000, height: 800 }, 16 / 9);
  assert.equal(rect.left, 40);
  assert.equal(rect.width, 1000);
  assert.ok(Math.abs(rect.height - 562.5) < 0.01);
  assert.ok(Math.abs(rect.top - (80 + (800 - 562.5) / 2)) < 0.01);

  // Center of contained slide maps cleanly to (0.5, 0.5)
  const center = clientPointToNormalizedSlide(rect.left + rect.width / 2, rect.top + rect.height / 2, rect);
  assert.ok(Math.abs(center.x - 0.5) < 0.001);
  assert.ok(Math.abs(center.y - 0.5) < 0.001);

  // Two-point calibration compensates systematic tap offset
  const calib = computeTwoPointCalibration({ x: 0.18, y: 0.12 }, { x: 0.88, y: 0.82 });
  assert.ok(calib);
  const corrected1 = applyCalibration(0.18, 0.12, calib);
  const corrected2 = applyCalibration(0.88, 0.82, calib);
  assert.ok(Math.abs(corrected1.x - 0.15) < 0.005);
  assert.ok(Math.abs(corrected1.y - 0.15) < 0.005);
  assert.ok(Math.abs(corrected2.x - 0.85) < 0.005);
  assert.ok(Math.abs(corrected2.y - 0.85) < 0.005);

  // Annotation controller width controls clamp cleanly
  const ann = createAnnotationController();
  ann.toggle(true, 1);
  assert.equal(ann.setWidth(8, 1), 8);
  assert.equal(ann.adjustWidth(50, 1), 18);
  assert.equal(ann.adjustWidth(-50, 1), 1);
});
