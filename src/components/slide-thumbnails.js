import { escapeHtml } from '../utils/helpers.js';

export function renderSlideThumbnails(container, {
  slides = [],
  currentSlide = 1,
  searchQuery = '',
  onSearch,
  onSelectSlide,
}) {
  const query = searchQuery.trim().toLowerCase();
  const filtered = query
    ? slides.filter(s =>
        s.title.toLowerCase().includes(query) ||
        s.text.toLowerCase().includes(query) ||
        String(s.slideNumber).includes(query)
      )
    : slides;

  container.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
      <div>
        <strong style="font-size:14px;">Slide Overview</strong>
        <span style="color:var(--muted);font-size:12px;margin-left:8px;">${filtered.length} of ${slides.length} slides</span>
      </div>
      <input class="input" id="thumbSearchInput" type="search" value="${escapeHtml(searchQuery)}" placeholder="Search slide title or content…" style="max-width:280px;" aria-label="Search slide thumbnails" />
    </div>
    ${filtered.length ? `
      <div class="thumbnail-grid">
        ${filtered.map(slide => `
          <button class="thumb-card ${slide.slideNumber === currentSlide ? 'active' : ''}" type="button" data-goto-slide="${slide.slideNumber}">
            <div class="thumb-canvas">
              ${slide.thumbnailHtml || `<span style="color:#94a3b8;font-size:11px;">Slide ${slide.slideNumber}</span>`}
            </div>
            <div class="thumb-caption"><strong>#${slide.slideNumber}</strong> ${escapeHtml(slide.title || 'Untitled')}</div>
          </button>
        `).join('')}
      </div>
    ` : `
      <div class="empty-block" style="margin-top:12px;">
        <strong>No slides match "${escapeHtml(searchQuery)}"</strong>
      </div>
    `}
  `;

  container.querySelector('#thumbSearchInput').addEventListener('input', e => {
    onSearch?.(e.target.value);
  });
  container.querySelectorAll('[data-goto-slide]').forEach(btn => {
    btn.addEventListener('click', () => onSelectSlide?.(Number(btn.dataset.gotoSlide)));
  });
}
