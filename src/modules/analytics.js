import { createId } from '../utils/helpers.js';
import { databaseService } from '../services/database-service.js';

export function createAnalyticsTracker() {
  let activeSession = null;
  let lastSlideChangeAt = 0;

  function startSession({ ownerId, presentationId, presentationName, totalSlides }) {
    const now = Date.now();
    activeSession = {
      id: createId(),
      ownerId: ownerId || null,
      presentationId: presentationId || null,
      presentationName: presentationName || 'Untitled',
      totalSlides: totalSlides || 1,
      visitedSlides: [1],
      slideDurations: {}, // slideNumber -> seconds
      navigationHistory: [{ slide: 1, at: new Date(now).toISOString() }],
      voiceTotal: 0,
      voiceSuccess: 0,
      voiceFailed: 0,
      startedAt: new Date(now).toISOString(),
      endedAt: null,
      currentSlide: 1,
    };
    lastSlideChangeAt = now;
  }

  function flushCurrentSlideTime(now = Date.now()) {
    if (!activeSession) return;
    const elapsedSec = Math.max(0, Math.round((now - lastSlideChangeAt) / 1000));
    const key = String(activeSession.currentSlide);
    activeSession.slideDurations[key] = (activeSession.slideDurations[key] || 0) + elapsedSec;
    lastSlideChangeAt = now;
  }

  function recordSlideVisit(slideNumber, totalSlides) {
    if (!activeSession) return;
    const now = Date.now();
    flushCurrentSlideTime(now);
    if (totalSlides) activeSession.totalSlides = totalSlides;
    activeSession.currentSlide = slideNumber;
    if (!activeSession.visitedSlides.includes(slideNumber)) {
      activeSession.visitedSlides.push(slideNumber);
    }
    activeSession.navigationHistory.push({ slide: slideNumber, at: new Date(now).toISOString() });
    if (activeSession.navigationHistory.length > 250) {
      activeSession.navigationHistory.shift();
    }
  }

  function recordVoiceCommand(success) {
    if (!activeSession) return;
    activeSession.voiceTotal += 1;
    if (success) activeSession.voiceSuccess += 1;
    else activeSession.voiceFailed += 1;
  }

  async function finishSession(overrideDurationSec = null) {
    if (!activeSession) return null;
    const now = Date.now();
    flushCurrentSlideTime(now);
    const computedDuration = Math.max(
      1,
      Math.round((now - new Date(activeSession.startedAt).getTime()) / 1000)
    );
    const durationSeconds = Number.isFinite(overrideDurationSec) && overrideDurationSec > 0
      ? Math.round(overrideDurationSec)
      : computedDuration;

    const completed = {
      id: activeSession.id,
      ownerId: activeSession.ownerId,
      presentationId: activeSession.presentationId,
      presentationName: activeSession.presentationName,
      totalSlides: activeSession.totalSlides,
      slidesCovered: activeSession.visitedSlides.length,
      durationSeconds,
      averageSlideSeconds: activeSession.visitedSlides.length
        ? Math.round(durationSeconds / activeSession.visitedSlides.length)
        : durationSeconds,
      slideDurations: activeSession.slideDurations,
      navigationHistory: activeSession.navigationHistory,
      voiceTotal: activeSession.voiceTotal,
      voiceSuccess: activeSession.voiceSuccess,
      voiceFailed: activeSession.voiceFailed,
      startedAt: activeSession.startedAt,
      endedAt: new Date(now).toISOString(),
    };
    const ownerId = activeSession.ownerId;
    activeSession = null;
    if (ownerId) {
      await databaseService.saveAnalyticsSession(completed, ownerId);
    }
    return completed;
  }

  return {
    startSession,
    recordSlideVisit,
    recordVoiceCommand,
    finishSession,
    getActiveSession: () => activeSession,
  };
}

export function aggregateAnalytics(sessions = [], totalDecks = 0) {
  const totalSessions = sessions.length;
  const totalDurationSeconds = sessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
  const totalSlidesPresented = sessions.reduce((acc, s) => acc + (s.slidesCovered || 0), 0);
  const voiceTotal = sessions.reduce((acc, s) => acc + (s.voiceTotal || 0), 0);
  const voiceSuccess = sessions.reduce((acc, s) => acc + (s.voiceSuccess || 0), 0);
  const voiceFailed = sessions.reduce((acc, s) => acc + (s.voiceFailed || 0), 0);
  const averageSlideDuration = totalSlidesPresented > 0
    ? Math.round(totalDurationSeconds / totalSlidesPresented)
    : 0;

  const slideVisitCounts = new Map();
  for (const session of sessions) {
    for (const entry of session.navigationHistory || []) {
      const label = `${session.presentationName} · #${entry.slide}`;
      slideVisitCounts.set(label, (slideVisitCounts.get(label) || 0) + 1);
    }
  }

  const mostVisitedSlides = Array.from(slideVisitCounts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return {
    totalPresentations: totalDecks,
    totalSessions,
    totalSlidesPresented,
    totalDurationSeconds,
    averageSlideDuration,
    voiceTotal,
    voiceSuccess,
    voiceFailed,
    mostVisitedSlides,
  };
}
