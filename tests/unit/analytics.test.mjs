import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateAnalytics } from '../../src/modules/analytics.js';

test('aggregateAnalytics returns genuine zeros with no sessions', () => {
  const summary = aggregateAnalytics([], 0);
  assert.equal(summary.totalPresentations, 0);
  assert.equal(summary.totalSessions, 0);
  assert.equal(summary.totalDurationSeconds, 0);
  assert.equal(summary.averageSlideDuration, 0);
  assert.equal(summary.voiceTotal, 0);
  assert.deepEqual(summary.mostVisitedSlides, []);
});

test('aggregateAnalytics accurately aggregates real session records', () => {
  const sessions = [
    {
      presentationName: 'AI Deck',
      slidesCovered: 5,
      durationSeconds: 300,
      voiceTotal: 10,
      voiceSuccess: 9,
      voiceFailed: 1,
      navigationHistory: [{ slide: 1 }, { slide: 2 }, { slide: 2 }],
    },
    {
      presentationName: 'AI Deck',
      slidesCovered: 3,
      durationSeconds: 180,
      voiceTotal: 5,
      voiceSuccess: 4,
      voiceFailed: 1,
      navigationHistory: [{ slide: 2 }],
    },
  ];
  const summary = aggregateAnalytics(sessions, 2);
  assert.equal(summary.totalPresentations, 2);
  assert.equal(summary.totalSessions, 2);
  assert.equal(summary.totalSlidesPresented, 8);
  assert.equal(summary.totalDurationSeconds, 480);
  assert.equal(summary.averageSlideDuration, 60);
  assert.equal(summary.voiceTotal, 15);
  assert.equal(summary.voiceSuccess, 13);
  assert.equal(summary.voiceFailed, 2);
  assert.equal(summary.mostVisitedSlides[0].label, 'AI Deck · #2');
  assert.equal(summary.mostVisitedSlides[0].count, 3);
});
