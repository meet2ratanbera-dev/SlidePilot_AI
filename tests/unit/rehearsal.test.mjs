import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalRehearsalSuggestions,
  createRehearsalManager,
  evaluateSlideCoverage,
  extractSlideConcepts,
} from '../../src/modules/rehearsal.js';

test('extractSlideConcepts and evaluateSlideCoverage identify covered and missing slide concepts', () => {
  const concepts = extractSlideConcepts({
    title: 'Distributed Database Architecture',
    text: 'PostgreSQL replication, sharding, and latency optimization across clusters.',
  }, 'Remember to mention failover.');

  assert.ok(concepts.includes('postgresql'));
  assert.ok(concepts.includes('sharding'));

  const coverage = evaluateSlideCoverage(concepts, 'Today we cover PostgreSQL replication and latency.');
  assert.ok(coverage.covered.includes('postgresql'));
  assert.ok(coverage.missing.includes('sharding'));
  assert.ok(coverage.coveragePercent > 0 && coverage.coveragePercent < 100);
});

test('createRehearsalManager runs local rehearsal workflow without requiring AI API', async () => {
  const mgr = createRehearsalManager();
  const snap = mgr.start({
    ownerId: null,
    deckMeta: { id: 'deck-1', name: 'Architecture Review' },
    extractedDeck: {
      totalSlides: 2,
      slides: [
        { slideNumber: 1, title: 'Overview', text: 'Microservices gateway authentication caching' },
        { slideNumber: 2, title: 'Deployment', text: 'Containers autoscaling monitoring' },
      ],
    },
  });

  assert.equal(snap.currentSlide, 1);
  mgr.appendTranscript('This architecture uses microservices gateway and caching.');
  mgr.goToSlide(2);
  mgr.setSlideTranscript(2, 'We deploy containers with monitoring.');

  const report = await mgr.finish({ useAi: false });
  assert.equal(report.slidesPractised, 2);
  assert.ok(report.coveredConcepts.includes('microservices'));
  assert.ok(report.missingConcepts.includes('authentication'));
  assert.ok(report.aiSuggestions.includes('authentication'));

  const fallbackTips = buildLocalRehearsalSuggestions({
    slideReports: [{ slideNumber: 1, durationSeconds: 4 }],
    missingConcepts: ['authentication'],
    durationSeconds: 4,
  });
  assert.ok(fallbackTips.includes('authentication'));
});
