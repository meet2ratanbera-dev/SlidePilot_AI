import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateAnalytics, formatAnalyticsCsv } from '../../src/modules/analytics.js';

test('aggregateAnalytics returns genuine zeros with no sessions', () => {
  const summary = aggregateAnalytics([], 0, []);
  assert.equal(summary.totalPresentations, 0);
  assert.equal(summary.totalSessions, 0);
  assert.equal(summary.totalDurationSeconds, 0);
  assert.equal(summary.averageSlideDuration, 0);
  assert.equal(summary.voiceTotal, 0);
  assert.equal(summary.rehearsalSessions, 0);
  assert.equal(summary.averageRehearsalDuration, 0);
  assert.deepEqual(summary.mostVisitedSlides, []);
});

test('aggregateAnalytics accurately aggregates live and rehearsal session records', () => {
  const sessions = [
    {
      id: 's1',
      presentationName: 'AI Deck',
      slidesCovered: 5,
      durationSeconds: 300,
      voiceTotal: 10,
      voiceSuccess: 9,
      voiceFailed: 1,
      navigationHistory: [{ slide: 1 }, { slide: 2 }, { slide: 2 }],
    },
    {
      id: 's2',
      presentationName: 'AI Deck',
      slidesCovered: 3,
      durationSeconds: 180,
      voiceTotal: 5,
      voiceSuccess: 4,
      voiceFailed: 1,
      navigationHistory: [{ slide: 2 }],
    },
  ];
  const rehearsals = [
    { id: 'r1', presentationName: 'AI Deck', slidesPractised: 4, durationSeconds: 120 },
    { id: 'r2', presentationName: 'AI Deck', slidesPractised: 5, durationSeconds: 180 },
  ];
  const summary = aggregateAnalytics(sessions, 2, rehearsals);
  assert.equal(summary.totalPresentations, 2);
  assert.equal(summary.totalSessions, 2);
  assert.equal(summary.totalSlidesPresented, 8);
  assert.equal(summary.totalDurationSeconds, 480);
  assert.equal(summary.averageSlideDuration, 60);
  assert.equal(summary.voiceTotal, 15);
  assert.equal(summary.voiceSuccess, 13);
  assert.equal(summary.voiceFailed, 2);
  assert.equal(summary.rehearsalSessions, 2);
  assert.equal(summary.averageRehearsalDuration, 150);
  assert.equal(summary.mostVisitedSlides[0].label, 'AI Deck · #2');
  assert.equal(summary.mostVisitedSlides[0].count, 3);

  const csv = formatAnalyticsCsv(sessions, rehearsals);
  assert.ok(csv.includes('"presentation","s1","AI Deck"'));
  assert.ok(csv.includes('"rehearsal","r1","AI Deck"'));
});
