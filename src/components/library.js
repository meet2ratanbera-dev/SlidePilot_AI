import { PRESENTATION_CATEGORIES } from '../utils/constants.js';
import { escapeHtml, formatBytes, formatRelativeDate } from '../utils/helpers.js';

export function renderLibraryView(container, {
  title = 'My Presentations',
  subtitle = 'Upload, organize, favourite, and present your PPTX and PDF files.',
  showUpload = true,
  presentations = [],
  activeDeckId = null,
  filterState = { search: '', fileType: 'all', category: 'all', favouritesOnly: false, sortBy: 'lastOpened' },
  loading = false,
  cloudError = '',
  onFilterChange,
  onFileSelected,
  onPresent,
  onSelectForConsole,
  onOpenAi,
  onToggleFavourite,
  onRename,
  onDuplicate,
  onDelete,
}) {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        <p>${escapeHtml(subtitle)}</p>
      </div>
      <span class="badge">${presentations.length} ${presentations.length === 1 ? 'deck' : 'decks'}</span>
    </div>

    ${showUpload ? `
      <section class="card" style="margin-bottom:20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div>
            <h3 style="margin:0;font-size:15px;">Upload a presentation</h3>
            <small style="color:var(--muted);">Stored locally in IndexedDB with UUID tracking (and synced if Cloud Mode is enabled).</small>
          </div>
          <select class="select" id="uploadCategorySelect" style="width:auto;" aria-label="Category for uploaded file">
            ${PRESENTATION_CATEGORIES.map(cat => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`).join('')}
          </select>
        </div>
        <label class="drop-zone" id="libraryDropZone" for="libraryFileInput">
          <strong style="font-size:14px;">⇧ Drop a PPTX or PDF file here</strong>
          <span style="color:var(--muted);font-size:12px;">or <u>browse your computer</u> (up to 150 MB)</span>
        </label>
        <input id="libraryFileInput" type="file" accept=".pptx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation" hidden />
      </section>
    ` : ''}

    ${cloudError ? `
      <div class="card" style="margin-bottom:16px;border-color:rgba(244,63,94,0.45);background:rgba(244,63,94,0.08);font-size:13px;">
        <strong style="color:var(--danger);">Cloud Synchronization Issue:</strong>
        <span>${escapeHtml(cloudError)}</span>
      </div>
    ` : ''}

    <section class="card">
      <div class="library-toolbar">
        <input class="input" id="libSearch" type="search" placeholder="Search by name or category…" value="${escapeHtml(filterState.search)}" aria-label="Search presentations" />
        <select class="select" id="libTypeFilter" aria-label="Filter by file type">
          <option value="all" ${filterState.fileType === 'all' ? 'selected' : ''}>All formats</option>
          <option value="pptx" ${filterState.fileType === 'pptx' ? 'selected' : ''}>PowerPoint (.pptx)</option>
          <option value="pdf" ${filterState.fileType === 'pdf' ? 'selected' : ''}>PDF (.pdf)</option>
        </select>
        <select class="select" id="libCategoryFilter" aria-label="Filter by category">
          <option value="all" ${filterState.category === 'all' ? 'selected' : ''}>All categories</option>
          ${PRESENTATION_CATEGORIES.map(cat => `<option value="${escapeHtml(cat)}" ${filterState.category === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
        </select>
        <select class="select" id="libSort" aria-label="Sort presentations">
          <option value="lastOpened" ${filterState.sortBy === 'lastOpened' ? 'selected' : ''}>Recently opened</option>
          <option value="uploadedAt" ${filterState.sortBy === 'uploadedAt' ? 'selected' : ''}>Newest uploaded</option>
          <option value="name" ${filterState.sortBy === 'name' ? 'selected' : ''}>Name (A–Z)</option>
          <option value="size" ${filterState.sortBy === 'size' ? 'selected' : ''}>File size</option>
        </select>
        <button class="btn ${filterState.favouritesOnly ? 'btn-primary' : ''}" id="libFavFilter" type="button">★ Favourites</button>
      </div>

      ${loading ? `
        <div class="presentation-list">
          <div class="skeleton" style="height:68px;"></div>
          <div class="skeleton" style="height:68px;"></div>
          <div class="skeleton" style="height:68px;"></div>
        </div>
      ` : presentations.length ? `
        <div class="presentation-list">
          ${presentations.map(deck => `
            <div class="deck-row ${deck.id === activeDeckId ? 'is-selected' : ''}" style="${deck.id === activeDeckId ? 'border-color:var(--primary);' : ''}">
              <span class="deck-type-badge ${deck.fileType === 'pdf' ? 'pdf' : ''}">${escapeHtml((deck.fileType || 'pptx').toUpperCase())}</span>
              <div class="deck-info" style="cursor:pointer;" data-select-deck="${escapeHtml(deck.id)}">
                <strong>${escapeHtml(deck.name)} ${deck.storageLocation === 'synced' ? '<span class="badge badge-success" style="font-size:10px;padding:1px 6px;">Synced</span>' : deck.storageLocation === 'cloud' ? '<span class="badge badge-accent" style="font-size:10px;padding:1px 6px;">Cloud</span>' : ''}</strong>
                <div class="deck-meta">
                  <span>${escapeHtml(deck.category || 'General')}</span>
                  <span>•</span>
                  <span>${deck.slideCount ? `${deck.slideCount} slides` : escapeHtml(deck.originalName)}</span>
                  <span>•</span>
                  <span>${formatBytes(deck.fileSize)}</span>
                  <span>•</span>
                  <span>Opened ${formatRelativeDate(deck.lastOpened)}</span>
                </div>
              </div>
              <div class="deck-actions">
                <button class="btn btn-sm fav-btn ${deck.isFavourite ? 'is-fav' : ''}" type="button" data-fav="${escapeHtml(deck.id)}" title="Favourite">${deck.isFavourite ? '★' : '☆'}</button>
                <button class="btn btn-sm" type="button" data-ai="${escapeHtml(deck.id)}" title="Ask AI about this deck">✦ AI</button>
                <button class="btn btn-sm" type="button" data-rename="${escapeHtml(deck.id)}" title="Rename & Category">Rename</button>
                <button class="btn btn-sm" type="button" data-duplicate="${escapeHtml(deck.id)}" title="Duplicate">Duplicate</button>
                <button class="btn btn-danger btn-sm" type="button" data-delete="${escapeHtml(deck.id)}" title="Delete">Delete</button>
                <button class="btn btn-primary btn-sm" type="button" data-present="${escapeHtml(deck.id)}">Present ▶</button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="empty-block">
          <strong>No matching presentations</strong>
          <span>Try clearing your search filters or upload a .pptx / .pdf file above.</span>
        </div>
      `}
    </section>
  `;

  if (showUpload) {
    const fileInput = container.querySelector('#libraryFileInput');
    const dropZone = container.querySelector('#libraryDropZone');
    const getCat = () => container.querySelector('#uploadCategorySelect')?.value || 'General';

    fileInput.addEventListener('change', e => {
      if (e.target.files?.[0]) onFileSelected(e.target.files[0], getCat());
      e.target.value = '';
    });
    for (const ev of ['dragenter', 'dragover']) {
      dropZone.addEventListener(ev, e => { e.preventDefault(); dropZone.classList.add('dragover'); });
    }
    for (const ev of ['dragleave', 'drop']) {
      dropZone.addEventListener(ev, e => { e.preventDefault(); dropZone.classList.remove('dragover'); });
    }
    dropZone.addEventListener('drop', e => {
      if (e.dataTransfer.files?.[0]) onFileSelected(e.dataTransfer.files[0], getCat());
    });
  }

  container.querySelector('#libSearch').addEventListener('input', e => onFilterChange({ ...filterState, search: e.target.value }));
  container.querySelector('#libTypeFilter').addEventListener('change', e => onFilterChange({ ...filterState, fileType: e.target.value }));
  container.querySelector('#libCategoryFilter').addEventListener('change', e => onFilterChange({ ...filterState, category: e.target.value }));
  container.querySelector('#libSort').addEventListener('change', e => onFilterChange({ ...filterState, sortBy: e.target.value }));
  container.querySelector('#libFavFilter').addEventListener('click', () => onFilterChange({ ...filterState, favouritesOnly: !filterState.favouritesOnly }));

  container.querySelectorAll('[data-select-deck]').forEach(el => el.addEventListener('click', () => onSelectForConsole(el.dataset.selectDeck)));
  container.querySelectorAll('[data-present]').forEach(el => el.addEventListener('click', () => onPresent(el.dataset.present)));
  container.querySelectorAll('[data-ai]').forEach(el => el.addEventListener('click', () => onOpenAi(el.dataset.ai)));
  container.querySelectorAll('[data-fav]').forEach(el => el.addEventListener('click', () => onToggleFavourite(el.dataset.fav)));
  container.querySelectorAll('[data-rename]').forEach(el => el.addEventListener('click', () => onRename(el.dataset.rename)));
  container.querySelectorAll('[data-duplicate]').forEach(el => el.addEventListener('click', () => onDuplicate(el.dataset.duplicate)));
  container.querySelectorAll('[data-delete]').forEach(el => el.addEventListener('click', () => onDelete(el.dataset.delete)));
}
