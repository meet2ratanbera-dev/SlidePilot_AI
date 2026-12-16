import test from 'node:test';
import assert from 'node:assert/strict';
import { createLaserController } from '../../src/modules/laser-pointer.js';
import { createAnnotationController } from '../../src/modules/annotations.js';
import { createSpotlightController } from '../../src/modules/spotlight.js';

test('laser controller toggles, clamps coordinates, and changes size', () => {
  let latest = null;
  const laser = createLaserController(st => { latest = st; });
  assert.equal(laser.toggle(true), true);
  laser.setSize('lg');
  laser.move(1.5, -0.2);
  assert.equal(latest.x, 1);
  assert.equal(latest.y, 0);
  assert.equal(latest.pxSize, 24);
  assert.equal(latest.visible, true);
  laser.hide();
  assert.equal(latest.visible, false);
});

test('annotation controller records strokes, supports undo/eraser/clear', () => {
  let latest = null;
  const ann = createAnnotationController(st => { latest = st; });
  ann.toggle(true, 1);
  ann.setTool('arrow', 1);
  ann.beginStroke(1, 0.1, 0.2);
  ann.extendStroke(1, 0.5, 0.6);
  ann.endStroke(1);
  assert.equal(latest.strokes.length, 1);
  assert.equal(latest.strokes[0].tool, 'arrow');

  ann.setTool('eraser', 1);
  ann.beginStroke(1, 0.1, 0.2);
  assert.equal(latest.strokes.length, 0);

  ann.setTool('freehand', 1);
  ann.beginStroke(1, 0.3, 0.3);
  ann.endStroke(1);
  assert.equal(latest.strokes.length, 1);
  ann.undo(1);
  assert.equal(latest.strokes.length, 0);
});

test('spotlight controller clamps position and radius', () => {
  let latest = null;
  const spot = createSpotlightController(st => { latest = st; });
  spot.toggle(true);
  spot.move(0.99, 0.01);
  spot.setRadius(0.5);
  assert.equal(latest.active, true);
  assert.equal(latest.x, 0.95);
  assert.equal(latest.y, 0.05);
  assert.equal(latest.radius, 0.35);
});
