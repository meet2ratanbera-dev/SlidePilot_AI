import { escapeHtml, formatDurationHuman, formatRelativeDate, renderSafeMarkdown } from '../utils/helpers.js';
import { aggregateAnalytics } from '../modules/analytics.js';
import { renderBarChartSvg, renderVoiceDonutSvg } from './analytics-charts.js';

export function renderAnalyticsView(container, {
  sessions = [],
  totalDecks = 0,
  selectedSessionId = null,
  aiRecommendations = {},
  onSelectSession,
  onGenerateAiReport,
}) {
  const summary = aggregateAnalytics(sessions, totalDecks);
  const activeReport = sessions.find(s => s.id === selectedSessionId) || sessions[0] || null;
  const sessionBars = sessions.slice(0, 6).map(s => ({
    label: s.presentationName,
    value: s.durationSeconds || 0,
    displayValue: formatDurationHuman(s.durationSeconds || 0),
  }));
  const topSlidesBars = summary.mostVisitedSlides.map(item => ({
    label: item.label,
    value: item.count,
    displayValue: `${item.count} visits`,
  }));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Presentation Analytics</h2>
        <p>Measured from real presentation sessions, slide durations, and voice command logs stored in Supabase.</p>
      </div>
      <span class="badge">${summary.totalSessions} recorded ${summary.totalSessions === 1 ? 'session' : 'sessions'}</span>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <small>Total Presentations</small>
        <strong>${summary.totalPresentations}</strong>
        <span>Decks in your library</span>
      </div>
      <div class="stat-card">
        <small>Slides Presented</small>
        <strong>${summary.totalSlidesPresented}</strong>
        <span>Across ${summary.totalSessions} sessions</span>
      </div>
      <div class="stat-card">
        <small>Total Duration</small>
        <strong>${formatDurationHuman(summary.totalDurationSeconds)}</strong>
        <span>Avg ${formatDurationHuman(summary.averageSlideDuration)} / slide</span>
      </div>
      <div class="stat-card">
        <small>Voice Commands</small>
        <strong>${summary.voiceTotal}</strong>
        <span>${summary.voiceSuccess} succeeded · ${summary.voiceFailed} failed</span>
      </div>
    </div>

    <div class="dashboard-split" style="margin-bottom:20px;">
      <section class="card">
        <h3 style="margin:0 0 14px;font-size:15px;">Recent Session Durations</h3>
        ${renderBarChartSvg(sessionBars, { emptyText: 'Present a deck to record duration metrics.' })}
      </section>
      <section class="card">
        <h3 style="margin:0 0 14px;font-size:15px;">Voice Command Accuracy</h3>
        ${renderVoiceDonutSvg({ success: summary.voiceSuccess, failed: summary.voiceFailed })}
      </section>
    </div>

    <div class="dashboard-split">
      <section class="card">
        <h3 style="margin:0 0 14px;font-size:15px;">Most Frequently Visited Slides</h3>
        ${renderBarChartSvg(topSlidesBars, { emptyText: 'Slide visit frequencies appear after presenting.' })}
      </section>

      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0;font-size:15px;">Presentation Completion Report</h3>
            <small style="color:var(--muted);">Select a completed session to inspect metrics</small>
          </div>
          ${sessions.length ? `
            <select class="select" id="analyticsSessionSelect" style="width:auto;max-width:220px;">
              ${sessions.map(s => `<option value="${escapeHtml(s.id)}" ${s.id === activeReport?.id ? 'selected' : ''}>${escapeHtml(s.presentationName)} (${formatRelativeDate(s.endedAt || s.startedAt)})</option>`).join('')}
            </select>
          ` : ''}
        </div>

        ${activeReport ? `
          <div style="display:grid;gap:8px;padding:14px;border-radius:12px;background:var(--bg-elevated);border:1px solid var(--border);font-size:13px;">
            <div style="display:flex;justify-content:space-between;"><span>Presentation:</span><strong>${escapeHtml(activeReport.presentationName)}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>Slides Covered:</span><strong>${activeReport.slidesCovered} / ${activeReport.totalSlides}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>Duration:</span><strong>${formatDurationHuman(activeReport.durationSeconds)}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>Average Time Per Slide:</span><strong>${formatDurationHuman(activeReport.averageSlideSeconds)}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>Voice Commands:</span><strong>${activeReport.voiceSuccess} / ${activeReport.voiceTotal} successful</strong></div>
          </div>

          <div style="margin-top:14px;display:grid;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:13px;">AI Coaching Recommendations</strong>
              <button class="btn btn-sm btn-primary" id="genReportAiBtn" type="button">✦ Generate Insights</button>
            </div>
            ${aiRecommendations[activeReport.id]
              ? `<div class="ai-markdown" style="font-size:13px;padding:12px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border);">${renderSafeMarkdown(aiRecommendations[activeReport.id])}</div>`
              : `<p style="margin:0;font-size:12px;color:var(--muted);">Click “Generate Insights” to get AI recommendations based strictly on this session’s recorded metrics.</p>`}
          </div>
        ` : `
          <div class="empty-block">
            <strong>No completed sessions yet</strong>
            <span>Run a presentation from My Presentations and end it to view your completion report.</span>
          </div>
        `}
      </section>
    </div>
  `;

  container.querySelector('#analyticsSessionSelect')?.addEventListener('change', e => {
    onSelectSession?.(e.target.value);
  });
  container.querySelector('#genReportAiBtn')?.addEventListener('click', () => {
    if (activeReport) onGenerateAiReport?.(activeReport);
  });
}
