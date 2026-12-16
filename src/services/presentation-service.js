import { getFileExtension } from '../utils/helpers.js';

let pdfJsPromise = null;
let webPptPromise = null;

export async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = Promise.all([
      import('pdfjs-dist/build/pdf.mjs'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]).then(([pdfjsLib, workerMod]) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
      return pdfjsLib;
    });
  }
  return pdfJsPromise;
}

export async function loadWebPpt() {
  if (!webPptPromise) {
    webPptPromise = import('@web-ppt/core');
  }
  return webPptPromise;
}

/**
 * Extracts slide text, titles, speaker notes, and lightweight thumbnails
 * directly in the browser without modifying the source file.
 * Heavy engines (@web-ppt/core and pdfjs-dist) are lazy-loaded only when needed.
 */
export async function extractPresentationDeck(file) {
  const ext = getFileExtension(file.name);
  const buffer = await file.arrayBuffer();

  if (ext === 'pdf') {
    const pdfjsLib = await loadPdfJs();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
    const slides = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const lines = textContent.items.map(item => item.str || '').join(' ').replace(/\s+/g, ' ').trim();
      const title = lines.slice(0, 90) || `Page ${i}`;
      const thumbnailDataUrl = await renderPdfThumbnail(page);
      slides.push({
        slideNumber: i,
        title,
        text: lines,
        notes: '',
        hasDiagramOrImage: false,
        thumbnailHtml: thumbnailDataUrl ? `<img src="${thumbnailDataUrl}" alt="Page ${i} thumbnail" loading="lazy" />` : '',
      });
    }
    await pdf.destroy();
    return {
      fileType: 'pdf',
      totalSlides: slides.length,
      slides,
    };
  }

  const { parse, renderSlideToSvg, slideText } = await loadWebPpt();
  const pres = await parse(buffer);
  const slides = [];
  for (let i = 0; i < pres.slides.length; i++) {
    const slide = pres.slides[i];
    const rawText = slideText(slide) || '';
    const lines = rawText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const svg = renderSlideToSvg(pres, slide, { textMode: 'html', media: 'badge' });
    const hasVisual = /<(?:image|foreignObject|path|rect|circle|polygon)/i.test(svg);
    slides.push({
      slideNumber: i + 1,
      title: lines[0] || `Slide ${i + 1}`,
      text: rawText.trim(),
      notes: slide.notes || '',
      hasDiagramOrImage: hasVisual,
      thumbnailHtml: svg,
    });
  }
  pres.dispose?.();
  return {
    fileType: 'pptx',
    totalSlides: slides.length,
    slides,
  };
}

async function renderPdfThumbnail(page) {
  try {
    const viewport = page.getViewport({ scale: 0.28 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(120, Math.round(viewport.width));
    canvas.height = Math.max(68, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.75);
  } catch {
    return '';
  }
}
