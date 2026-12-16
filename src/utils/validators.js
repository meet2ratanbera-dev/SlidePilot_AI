import { getFileExtension } from './helpers.js';

export const ALLOWED_PRESENTATION_EXTENSIONS = ['pptx', 'pdf'];
export const MAX_PRESENTATION_BYTES = 150 * 1024 * 1024; // 150 MB client safety limit

export function validatePresentationFile(file) {
  if (!file || typeof file.name !== 'string') {
    return { valid: false, error: 'No presentation file was provided.' };
  }
  const ext = getFileExtension(file.name);
  if (!ALLOWED_PRESENTATION_EXTENSIONS.includes(ext)) {
    return { valid: false, error: 'Unsupported format. Please select a PowerPoint (.pptx) or PDF (.pdf) file.' };
  }
  if (typeof file.size === 'number' && file.size <= 0) {
    return { valid: false, error: 'This file appears to be empty.' };
  }
  if (typeof file.size === 'number' && file.size > MAX_PRESENTATION_BYTES) {
    return { valid: false, error: 'File exceeds the 150 MB browser storage limit.' };
  }
  return { valid: true, fileType: ext };
}

export function sanitizePresentationName(name) {
  const cleaned = String(name || '').trim().replace(/\s+/g, ' ');
  return cleaned.slice(0, 120);
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}
