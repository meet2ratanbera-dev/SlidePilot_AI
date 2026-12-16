import { escapeHtml } from '../utils/helpers.js';
import { renderLucideIcon } from '../utils/icons.js';
import logoUrl from '../../slidepilotai-logo.svg';

export const NAV_ITEMS = [
  { id: 'dashboardPage', label: 'Dashboard', icon: 'dashboard' },
  { id: 'presentationsPage', label: 'My Presentations', icon: 'presentations' },
  { id: 'recentPage', label: 'Recent Files', icon: 'recent' },
  { id: 'aiPage', label: 'AI Copilot', icon: 'ai' },
  { id: 'rehearsalPage', label: 'Presentation Rehearsal', icon: 'rehearsal' },
  { id: 'analyticsPage', label: 'Analytics', icon: 'analytics' },
  { id: 'voicePage', label: 'Voice Commands', icon: 'voice' },
  { id: 'settingsPage', label: 'Settings', icon: 'settings' },
  { id: 'helpPage', label: 'Help Center', icon: 'help' },
];

export function renderSidebar(container, { user, storageMode, onNavigate, onBackHome, onSignOut }) {
  container.innerHTML = `
    <button class="brand sidebar-brand" id="sidebarBrandBtn" type="button">
      <img src="${logoUrl}" alt="SlidePilot AI" class="brand-logo" />
      <span>SlidePilot AI<small>v3.0 Copilot</small></span>
    </button>
    <nav class="side-nav" aria-label="Main navigation">
      ${NAV_ITEMS.map((item, idx) => `
        <button class="nav-item ${idx === 0 ? 'active' : ''}" data-page="${item.id}" type="button">
          ${renderLucideIcon(item.icon, { size: 17 })}
          <span>${escapeHtml(item.label)}</span>
        </button>
      `).join('')}
    </nav>
    <div class="side-promo">
      <div class="side-promo-title">${renderLucideIcon('ai', { size: 14 })} AI Slide Copilot</div>
      <p>Summarize decks, rehearse delivery &amp; answer audience Q&amp;A live.</p>
      <button class="btn btn-primary btn-sm" type="button" data-page="rehearsalPage">Practice Rehearsal →</button>
    </div>
    <div class="side-bottom">
      <div class="profile-card">
        <span class="profile-avatar" id="sidebarAvatar">${escapeHtml((user?.name || '?')[0].toUpperCase())}</span>
        <div class="profile-copy">
          <strong id="sidebarUserName">${escapeHtml(user?.name || '')}</strong>
          <small><i></i><span id="sidebarStorageLabel">${storageMode === 'cloud' ? 'Cloud Sync' : 'Local Mode'}</span></small>
        </div>
        <button class="btn btn-ghost btn-icon" type="button" data-page="settingsPage" aria-label="Open settings">${renderLucideIcon('settings', { size: 16 })}</button>
      </div>
      <button class="btn btn-sm" id="sidebarSignOutBtn" type="button" style="width:100%;">Sign out</button>
    </div>
  `;

  container.querySelector('#sidebarBrandBtn').addEventListener('click', onBackHome);
  container.querySelector('#sidebarSignOutBtn')?.addEventListener('click', () => onSignOut?.());
  container.querySelectorAll('[data-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      onNavigate(btn.dataset.page);
      container.classList.remove('open');
    });
  });
}

export function setActiveNav(container, pageId) {
  container.querySelectorAll('.nav-item[data-page]').forEach(item => {
    item.classList.toggle('active', item.dataset.page === pageId);
  });
}

export function updateSidebarUser(container, user, storageMode) {
  const avatar = container.querySelector('#sidebarAvatar');
  const name = container.querySelector('#sidebarUserName');
  const modeLabel = container.querySelector('#sidebarStorageLabel');
  if (avatar) avatar.textContent = (user?.name || '?')[0].toUpperCase();
  if (name) name.textContent = user?.name || '';
  if (modeLabel) modeLabel.textContent = storageMode === 'cloud' ? 'Cloud Sync' : 'Local Mode';
}
