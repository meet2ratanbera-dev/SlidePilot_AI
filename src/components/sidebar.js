import { escapeHtml } from '../utils/helpers.js';

export const NAV_ITEMS = [
  { id: 'dashboardPage', label: 'Dashboard', icon: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>' },
  { id: 'presentationsPage', label: 'My Presentations', icon: '<path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M12 17v4m-4 0h8"/>' },
  { id: 'recentPage', label: 'Recent Files', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' },
  { id: 'aiPage', label: 'AI Assistant', icon: '<path d="M12 3l2.2 5.3L19.5 10l-5.3 2.2L12 17.5l-2.2-5.3L4.5 10l5.3-1.7z"/>' },
  { id: 'analyticsPage', label: 'Presentation Analytics', icon: '<path d="M4 20V10m6 10V4m6 16v-7m4 7H2"/>' },
  { id: 'voicePage', label: 'Voice Commands', icon: '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0m-7 7v4m-4 0h8"/>' },
  { id: 'settingsPage', label: 'Settings', icon: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>' },
  { id: 'helpPage', label: 'Help Center', icon: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-.9.7-1.5 1.2-1.5 2.5m0 3.5h.01"/>' },
];

export function renderSidebar(container, { user, onNavigate, onBackHome, onSignOut }) {
  container.innerHTML = `
    <button class="brand sidebar-brand" id="sidebarBrandBtn" type="button">
      <img src="slidepilotai-logo.svg" alt="SlidePilot AI" class="brand-logo" />
      <span>SlidePilot AI<small>Presentation Copilot</small></span>
    </button>
    <nav class="side-nav" aria-label="Main navigation">
      ${NAV_ITEMS.map((item, idx) => `
        <button class="nav-item ${idx === 0 ? 'active' : ''}" data-page="${item.id}" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true">${item.icon}</svg>
          <span>${escapeHtml(item.label)}</span>
        </button>
      `).join('')}
    </nav>
    <div class="side-promo">
      <div class="side-promo-title">✦ AI Slide Copilot</div>
      <p>Summarize decks, generate speaker notes &amp; answer audience Q&amp;A live.</p>
      <button class="btn btn-primary btn-sm" type="button" data-page="aiPage">Open AI Assistant →</button>
    </div>
    <div class="side-bottom">
      <div class="profile-card">
        <span class="profile-avatar" id="sidebarAvatar">${escapeHtml((user?.name || '?')[0].toUpperCase())}</span>
        <div class="profile-copy">
          <strong id="sidebarUserName">${escapeHtml(user?.name || '')}</strong>
          <small><i></i><span id="sidebarStorageLabel">Supabase Cloud</span></small>
        </div>
        <button class="btn btn-ghost btn-icon" type="button" data-page="settingsPage" aria-label="Open settings">⚙</button>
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

export function updateSidebarUser(container, user) {
  const avatar = container.querySelector('#sidebarAvatar');
  const name = container.querySelector('#sidebarUserName');
  const modeLabel = container.querySelector('#sidebarStorageLabel');
  if (avatar) avatar.textContent = (user?.name || '?')[0].toUpperCase();
  if (name) name.textContent = user?.name || '';
  if (modeLabel) modeLabel.textContent = 'Supabase Cloud';
}
