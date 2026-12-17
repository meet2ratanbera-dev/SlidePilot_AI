import { MESSAGE_TYPES } from './utils/constants.js';
import { escapeHtml } from './utils/helpers.js';
import { getRenderedSlideContentRect } from './utils/slide-geometry.js';

const stage = document.querySelector('#stage');
const title = document.querySelector('#title');
const loading = document.querySelector('#loading');
const controls = document.querySelector('#slideControls');
const pageCount = document.querySelector('#pageCount');
const projectorOverlays = document.querySelector('#projectorOverlays');
const laserDot = document.querySelector('#laserDot');
const spotlightLayer = document.querySelector('#spotlightLayer');
const annotationLayer = document.querySelector('#annotationLayer');
let lastAnnotationState = { strokes: [], draftStroke: null };

function syncProjectorOverlayBounds() {
  if (!projectorOverlays || !stage) return;
  const slideEl = stage.querySelector('canvas, svg');
  if (!slideEl) {
    projectorOverlays.style.left = '';
    projectorOverlays.style.top = '';
    projectorOverlays.style.width = '';
    projectorOverlays.style.height = '';
    return;
  }
  const rect = getRenderedSlideContentRect(stage, slideEl);
  projectorOverlays.style.left = `${Math.round(rect.left)}px`;
  projectorOverlays.style.top = `${Math.round(rect.top)}px`;
  projectorOverlays.style.width = `${Math.max(1, Math.round(rect.width))}px`;
  projectorOverlays.style.height = `${Math.max(1, Math.round(rect.height))}px`;
  projectorOverlays.style.right = 'auto';
  projectorOverlays.style.bottom = 'auto';

  if (annotationLayer) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(320, Math.round(rect.width * dpr));
    const targetH = Math.max(180, Math.round(rect.height * dpr));
    if (annotationLayer.width !== targetW || annotationLayer.height !== targetH) {
      annotationLayer.width = targetW;
      annotationLayer.height = targetH;
      if (annotationRenderer && (lastAnnotationState.strokes.length || lastAnnotationState.draftStroke)) {
        annotationRenderer.renderStrokesToCanvas(
          annotationLayer,
          lastAnnotationState.strokes,
          lastAnnotationState.draftStroke
        );
      }
    }
  }
}

let presentation = null;
let pdfDocument = null;
let pptEngine = null;
let annotationRenderer = null;
let slideIndex = 0;
let zoom = 1;
let panX = 0;
let panY = 0;
let navigationHistory = [];

async function getAnnotationRenderer() {
  if (!annotationRenderer) {
    annotationRenderer = await import('./modules/annotation-renderer.js');
  }
  return annotationRenderer;
}

async function getPptEngine() {
  if (!pptEngine) {
    pptEngine = await import('@web-ppt/core');
  }
  return pptEngine;
}

async function getPdfEngine() {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist/build/pdf.mjs'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  return pdfjsLib;
}

function targetOrigin() {
  return window.location.origin === 'null' ? '*' : window.location.origin;
}

function postToOpener(payload) {
  if (!window.opener || window.opener.closed) return;
  window.opener.postMessage(payload, targetOrigin());
}

if (window.opener) {
  postToOpener({ type: MESSAGE_TYPES.READY });
}

window.addEventListener('beforeunload', () => {
  postToOpener({ type: MESSAGE_TYPES.CLOSED });
});

window.addEventListener('message', async event => {
  if (window.location.origin !== 'null' && event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data?.type) return;

  if (data.type === MESSAGE_TYPES.GOTO) {
    const total = pdfDocument?.numPages || presentation?.slides.length || 0;
    if (total && (Number.isFinite(data.page) || data.page === 'last')) {
      await navigateTo(data.page === 'last' ? total - 1 : data.page - 1);
    }
    return;
  }
  if (data.type === MESSAGE_TYPES.HISTORY_BACK) {
    const fallback = Math.max(0, slideIndex - 1);
    await navigateTo(navigationHistory.length ? navigationHistory.pop() : fallback, false);
    return;
  }
  if (data.type === MESSAGE_TYPES.FIND_SLIDE) {
    const match = await findSlideByText(data.query);
    if (match >= 0) {
      await navigateTo(match);
      postToOpener({ type: MESSAGE_TYPES.FIND_RESULT, found: true, query: data.query, current: slideIndex + 1 });
    } else {
      postToOpener({ type: MESSAGE_TYPES.FIND_RESULT, found: false, query: data.query });
    }
    return;
  }
  if (data.type === MESSAGE_TYPES.FOCUS_IMAGE) {
    const total = pdfDocument?.numPages || presentation?.slides.length || 0;
    if (!total) return;
    if (Number.isFinite(data.page)) await navigateTo(data.page - 1, true, false);
    zoom = 1;
    panX = 0;
    panY = 0;
    stage.style.setProperty('--slide-zoom', zoom);
    await renderCurrentSlide();
    requestAnimationFrame(() => focusImage());
    return;
  }
  if (data.type === MESSAGE_TYPES.ZOOM) {
    zoom = Math.max(0.6, Math.min(2.5, zoom * data.value));
    if (data.value === 1) {
      zoom = 1;
      panX = 0;
      panY = 0;
    }
    stage.style.setProperty('--slide-zoom', zoom);
    if (pdfDocument) await renderCurrentSlide();
    else applyPptxZoom();
    return;
  }
  if (data.type === MESSAGE_TYPES.ZOOM_RESET) {
    zoom = 1;
    panX = 0;
    panY = 0;
    stage.style.setProperty('--slide-zoom', '1');
    await renderCurrentSlide();
    return;
  }
  if (data.type === MESSAGE_TYPES.PAN) {
    panView(data.x || 0, data.y || 0);
    return;
  }
  if (data.type === MESSAGE_TYPES.PAUSE) {
    document.querySelector('#pausedOverlay').classList.toggle('hidden', !data.paused);
    postToOpener({ type: MESSAGE_TYPES.PAUSED, paused: Boolean(data.paused) });
    return;
  }
  if (data.type === MESSAGE_TYPES.SCREEN_MODE) {
    const overlay = document.querySelector('#screenBlankOverlay');
    if (overlay) {
      overlay.classList.remove('mode-black', 'mode-white');
      if (data.mode === 'black') {
        overlay.classList.add('mode-black');
        overlay.classList.remove('hidden');
      } else if (data.mode === 'white') {
        overlay.classList.add('mode-white');
        overlay.classList.remove('hidden');
      } else {
        overlay.classList.add('hidden');
      }
    }
    return;
  }
  if (data.type === MESSAGE_TYPES.NAV) {
    await moveSlide(data.delta);
    return;
  }
  if (data.type === MESSAGE_TYPES.LASER) {
    syncProjectorOverlayBounds();
    laserDot.classList.toggle('hidden', !(data.active && data.visible));
    laserDot.classList.toggle('cursor-preview', Boolean(data.cursorOnly));
    laserDot.style.left = `${(data.x ?? 0.5) * 100}%`;
    laserDot.style.top = `${(data.y ?? 0.5) * 100}%`;
    const size = data.cursorOnly ? 14 : (data.pxSize || 16);
    laserDot.style.width = `${size}px`;
    laserDot.style.height = `${size}px`;
    if (data.cursorOnly && data.color) {
      laserDot.style.background = data.color;
      laserDot.style.boxShadow = `0 0 0 3px rgba(255,255,255,0.85), 0 0 12px ${data.color}`;
    } else {
      laserDot.style.background = '';
      laserDot.style.boxShadow = '';
    }
    return;
  }
  if (data.type === MESSAGE_TYPES.SPOTLIGHT) {
    syncProjectorOverlayBounds();
    spotlightLayer.classList.toggle('hidden', !data.active);
    if (data.active) {
      const xPct = (data.x ?? 0.5) * 100;
      const yPct = (data.y ?? 0.5) * 100;
      const rPct = (data.radius ?? 0.16) * 100;
      spotlightLayer.style.background = `radial-gradient(circle at ${xPct}% ${yPct}%, transparent ${rPct}%, rgba(4, 7, 18, ${data.dimOpacity ?? 0.72}) ${rPct + 7}%)`;
    }
    return;
  }
  if (data.type === MESSAGE_TYPES.ANNOTATION) {
    syncProjectorOverlayBounds();
    const strokes = data.strokes || [];
    lastAnnotationState = { strokes, draftStroke: data.draftStroke || null };
    if (!strokes.length && !data.draftStroke && !annotationRenderer) return;
    const { renderStrokesToCanvas } = await getAnnotationRenderer();
    renderStrokesToCanvas(annotationLayer, strokes, data.draftStroke || null);
    return;
  }

  if (data.type !== MESSAGE_TYPES.FILE) return;
  title.textContent = data.name;
  loading.classList.remove('hidden');
  try {
    presentation?.dispose?.();
    if (data.name.toLowerCase().endsWith('.pdf')) await showPdf(data.bytes);
    else await showPowerPoint(data.bytes);
  } catch (error) {
    stage.classList.remove('pptx-stage');
    stage.innerHTML = `<div class="empty"><h1>Could not open this presentation</h1><p>${escapeHtml(error.message || 'This file may be damaged or use unsupported slide content.')}</p></div>`;
    controls.classList.add('hidden');
  } finally {
    loading.classList.add('hidden');
  }
});

async function showPdf(bytes) {
  pdfDocument?.destroy?.();
  presentation?.dispose?.();
  navigationHistory = [];
  presentation = null;
  const pdfjsLib = await getPdfEngine();
  pdfDocument = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
  slideIndex = 0;
  zoom = 1;
  panX = 0;
  panY = 0;
  stage.style.setProperty('--slide-zoom', zoom);
  stage.classList.add('pptx-stage');
  controls.classList.remove('hidden');
  await renderCurrentSlide();
}

async function showPowerPoint(bytes) {
  pdfDocument?.destroy?.();
  navigationHistory = [];
  pdfDocument = null;
  const { parse } = await getPptEngine();
  presentation = await parse(bytes);
  if (!presentation.slides.length) throw new Error('No slides were found in this PowerPoint file.');
  slideIndex = 0;
  zoom = 1;
  panX = 0;
  panY = 0;
  stage.style.setProperty('--slide-zoom', zoom);
  stage.classList.add('pptx-stage');
  controls.classList.remove('hidden');
  await renderCurrentSlide();
}

async function renderCurrentSlide() {
  if (pdfDocument) {
    const page = await pdfDocument.getPage(slideIndex + 1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min((stage.clientWidth - 50) / base.width, (stage.clientHeight - 95) / base.height);
    const viewport = page.getViewport({ scale: Math.max(0.1, scale) * zoom });
    const canvas = document.createElement('canvas');
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewport.width * ratio);
    canvas.height = Math.round(viewport.height * ratio);
    canvas.className = 'faithful-slide pdf-slide slide-enter';
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    canvas.style.transform = `translate(${panX}px, ${panY}px)`;
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    await page.render({ canvasContext: context, viewport }).promise;
    stage.replaceChildren(canvas);
    pageCount.textContent = `${slideIndex + 1} / ${pdfDocument.numPages}`;
    postToOpener({
      type: MESSAGE_TYPES.STATE,
      current: slideIndex + 1,
      total: pdfDocument.numPages,
      title: `Page ${slideIndex + 1}`,
      notes: '',
    });
    document.querySelector('#previous').disabled = slideIndex === 0;
    document.querySelector('#next').disabled = slideIndex === pdfDocument.numPages - 1;
    requestAnimationFrame(syncProjectorOverlayBounds);
    return;
  }

  if (!presentation) return;
  const { renderSlideToSvg, slideText } = await getPptEngine();
  const slide = presentation.slides[slideIndex];
  stage.innerHTML = renderSlideToSvg(presentation, slide, { textMode: 'html', media: 'badge' });
  const svg = stage.querySelector('svg');
  if (svg) {
    svg.classList.add('faithful-slide', 'slide-enter');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.dataset.baseViewBox = svg.getAttribute('viewBox') || `0 0 ${presentation.width} ${presentation.height}`;
    applyPptxZoom();
  }
  pageCount.textContent = `${slideIndex + 1} / ${presentation.slides.length}`;
  const textLines = slideText(slide).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  postToOpener({
    type: MESSAGE_TYPES.STATE,
    current: slideIndex + 1,
    total: presentation.slides.length,
    title: textLines[0] || `Slide ${slideIndex + 1}`,
    notes: slide.notes || '',
  });
  document.querySelector('#previous').disabled = slideIndex === 0;
  document.querySelector('#next').disabled = slideIndex === presentation.slides.length - 1;
  requestAnimationFrame(syncProjectorOverlayBounds);
}

async function moveSlide(delta) {
  const total = pdfDocument?.numPages || presentation?.slides.length || 0;
  if (!total) return;
  await navigateTo(slideIndex + delta);
}

async function navigateTo(index, remember = true, render = true) {
  const total = pdfDocument?.numPages || presentation?.slides.length || 0;
  if (!total) return;
  const nextIndex = Math.max(0, Math.min(total - 1, index));
  if (nextIndex !== slideIndex && remember) {
    navigationHistory.push(slideIndex);
    if (navigationHistory.length > 100) navigationHistory.shift();
  }
  slideIndex = nextIndex;
  zoom = 1;
  panX = 0;
  panY = 0;
  stage.style.setProperty('--slide-zoom', '1');
  if (render) await renderCurrentSlide();
}

async function findSlideByText(query) {
  const normalizedQuery = normalizeSearchText(query);
  const queryTokens = normalizedQuery.split(' ').filter(word => word.length > 1 && !['the', 'and', 'for', 'with', 'from', 'about'].includes(word));
  if (!queryTokens.length) return -1;
  const candidates = [];
  if (presentation) {
    const { slideText } = await getPptEngine();
    for (let i = 0; i < presentation.slides.length; i++) {
      const text = slideText(presentation.slides[i]);
      candidates.push({ index: i, title: text.split(/\r?\n/).map(line => line.trim()).find(Boolean) || '', text });
    }
  } else if (pdfDocument) {
    for (let i = 0; i < pdfDocument.numPages; i++) {
      const page = await pdfDocument.getPage(i + 1);
      const content = await page.getTextContent();
      const text = content.items.map(item => item.str || '').join(' ');
      candidates.push({ index: i, title: text.slice(0, 120), text });
    }
  }
  let bestIndex = -1;
  let bestScore = 0;
  for (const candidate of candidates) {
    const titleStr = normalizeSearchText(candidate.title);
    const body = normalizeSearchText(candidate.text);
    const titleScore = titleStr.includes(normalizedQuery) ? 1 : tokenMatchScore(queryTokens, titleStr);
    const bodyScore = body.includes(normalizedQuery) ? 1 : tokenMatchScore(queryTokens, body);
    const score = Math.max(titleScore, bodyScore * 0.78);
    if (score > bestScore) { bestScore = score; bestIndex = candidate.index; }
  }
  return bestScore >= 0.58 ? bestIndex : -1;
}

function normalizeSearchText(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function tokenMatchScore(queryTokens, target) {
  const words = target.split(' ');
  let matched = 0;
  for (const queryWord of queryTokens) {
    const found = words.some(word => word === queryWord || (queryWord.length > 3 && word.startsWith(queryWord)) || (queryWord.length > 4 && levenshtein(queryWord, word) <= 1));
    if (found) matched++;
  }
  return matched / queryTokens.length;
}

function levenshtein(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const previous = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = previous;
    }
  }
  return row[b.length];
}

function panView(horizontal, vertical) {
  if (pdfDocument) {
    const canvas = stage.querySelector('canvas');
    if (!canvas) return;
    panX -= horizontal * canvas.clientWidth * 0.18;
    panY -= vertical * canvas.clientHeight * 0.18;
    const maxX = Math.max(0, (canvas.clientWidth - stage.clientWidth + 50) / 2);
    const maxY = Math.max(0, (canvas.clientHeight - stage.clientHeight + 50) / 2);
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
    canvas.style.transform = `translate(${panX}px, ${panY}px)`;
    requestAnimationFrame(syncProjectorOverlayBounds);
    return;
  }
  const svg = stage.querySelector('svg');
  if (!svg) return;
  const current = svg.getAttribute('viewBox').split(/[ ,]+/).map(Number);
  const base = readBaseViewBox(svg);
  const stepX = current[2] * 0.2 * horizontal;
  const stepY = current[3] * 0.2 * vertical;
  const x = Math.max(base.x, Math.min(base.x + base.width - current[2], current[0] + stepX));
  const y = Math.max(base.y, Math.min(base.y + base.height - current[3], current[1] + stepY));
  svg.setAttribute('viewBox', `${x} ${y} ${current[2]} ${current[3]}`);
  requestAnimationFrame(syncProjectorOverlayBounds);
}

function panByPixels(dx, dy) {
  if (pdfDocument) {
    const canvas = stage.querySelector('canvas');
    if (!canvas) return;
    const maxX = Math.max(0, (canvas.clientWidth - stage.clientWidth + 50) / 2);
    const maxY = Math.max(0, (canvas.clientHeight - stage.clientHeight + 50) / 2);
    panX = Math.max(-maxX, Math.min(maxX, panX + dx));
    panY = Math.max(-maxY, Math.min(maxY, panY + dy));
    canvas.style.transform = `translate(${panX}px, ${panY}px)`;
    return;
  }
  const svg = stage.querySelector('svg');
  if (!svg) return;
  const current = svg.getAttribute('viewBox').split(/[ ,]+/).map(Number);
  const base = readBaseViewBox(svg);
  const x = Math.max(base.x, Math.min(base.x + base.width - current[2], current[0] - dx * current[2] / stage.clientWidth));
  const y = Math.max(base.y, Math.min(base.y + base.height - current[3], current[1] - dy * current[3] / stage.clientHeight));
  svg.setAttribute('viewBox', `${x} ${y} ${current[2]} ${current[3]}`);
}

async function focusImage() {
  if (pdfDocument) {
    zoom = 1.6;
    stage.style.setProperty('--slide-zoom', zoom);
    await renderCurrentSlide();
    return;
  }
  const svg = stage.querySelector('svg');
  const image = stage.querySelector('svg image, svg foreignObject');
  if (svg && image) {
    try {
      const base = readBaseViewBox(svg);
      const bounds = image.getBBox();
      if (bounds.width > 0 && bounds.height > 0) {
        const aspect = base.width / base.height;
        let width = Math.min(base.width, Math.max(bounds.width * 2.2, bounds.height * 2.2 * aspect));
        let height = width / aspect;
        if (height > base.height) { height = base.height; width = height * aspect; }
        const x = Math.max(base.x, Math.min(base.x + base.width - width, bounds.x + bounds.width / 2 - width / 2));
        const y = Math.max(base.y, Math.min(base.y + base.height - height, bounds.y + bounds.height / 2 - height / 2));
        svg.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
        return;
      }
    } catch {
      // Fallback to center zoom below
    }
  }
  zoom = 1.5;
  stage.style.setProperty('--slide-zoom', zoom);
  applyPptxZoom();
}

function readBaseViewBox(svg) {
  const fallback = presentation ? `0 0 ${presentation.width} ${presentation.height}` : '0 0 960 540';
  const values = (svg.dataset.baseViewBox || svg.getAttribute('viewBox') || fallback).trim().split(/[ ,]+/).map(Number);
  return { x: values[0], y: values[1], width: values[2], height: values[3] };
}

function applyPptxZoom() {
  const svg = stage.querySelector('svg');
  if (!svg) return;
  const base = readBaseViewBox(svg);
  const width = base.width / zoom;
  const height = base.height / zoom;
  svg.setAttribute('viewBox', `${base.x + (base.width - width) / 2} ${base.y + (base.height - height) / 2} ${width} ${height}`);
}

document.querySelector('#previous').addEventListener('click', () => moveSlide(-1));
document.querySelector('#next').addEventListener('click', () => moveSlide(1));
document.querySelector('#fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { /* Fullscreen requires a user gesture */ }
});
document.querySelector('#close').addEventListener('click', () => window.close());
document.addEventListener('fullscreenchange', () => {
  document.body.classList.toggle('fullscreen', Boolean(document.fullscreenElement));
  requestAnimationFrame(() => renderCurrentSlide());
});
window.addEventListener('resize', () => requestAnimationFrame(() => renderCurrentSlide()));

let dragPoint = null;
stage.addEventListener('pointerdown', event => {
  const svg = stage.querySelector('svg');
  const view = svg?.getAttribute('viewBox')?.split(/[ ,]+/).map(Number);
  const base = svg ? readBaseViewBox(svg) : null;
  const isZoomed = pdfDocument ? zoom > 1 : view && base && (view[2] < base.width || view[3] < base.height);
  if (!isZoomed) return;
  dragPoint = { x: event.clientX, y: event.clientY };
  stage.setPointerCapture(event.pointerId);
  stage.classList.add('panning');
});
stage.addEventListener('pointermove', event => {
  if (!dragPoint) return;
  panByPixels(event.clientX - dragPoint.x, event.clientY - dragPoint.y);
  dragPoint = { x: event.clientX, y: event.clientY };
});
for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  stage.addEventListener(eventName, () => {
    dragPoint = null;
    stage.classList.remove('panning');
  });
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.fullscreenElement) document.exitFullscreen();
  if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
    event.preventDefault();
    moveSlide(1);
  }
  if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
    event.preventDefault();
    moveSlide(-1);
  }
  if (event.key.toLowerCase() === 'f') {
    document.querySelector('#fullscreen').click();
  }
});
