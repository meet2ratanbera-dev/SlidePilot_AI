import test from 'node:test';
import assert from 'node:assert/strict';
import { createId, formatBytes, formatDuration, renderSafeMarkdown, retrieveRelevantSlides } from '../../src/utils/helpers.js';
import { validatePresentationFile } from '../../src/utils/validators.js';

test('createId generates unique UUID v4 strings', () => {
  const a = createId();
  const b = createId();
  assert.notEqual(a, b);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
});

test('validatePresentationFile accepts pptx/pdf and rejects invalid files', () => {
  assert.deepEqual(validatePresentationFile({ name: 'deck.pptx', size: 1024 }), { valid: true, fileType: 'pptx' });
  assert.deepEqual(validatePresentationFile({ name: 'report.PDF', size: 2048 }), { valid: true, fileType: 'pdf' });
  assert.equal(validatePresentationFile({ name: 'notes.docx', size: 100 }).valid, false);
  assert.equal(validatePresentationFile({ name: 'empty.pdf', size: 0 }).valid, false);
});

test('retrieveRelevantSlides prioritizes matching slides and current slide context', () => {
  const slides = [
    { slideNumber: 1, title: 'Welcome', text: 'Introduction to company goals', notes: '' },
    { slideNumber: 2, title: 'Database Architecture', text: 'PostgreSQL RLS and Supabase storage', notes: '' },
    { slideNumber: 3, title: 'Machine Learning Pipeline', text: 'Neural network training and inference', notes: '' },
    { slideNumber: 4, title: 'Conclusion', text: 'Summary and Q&A', notes: '' },
  ];
  const picked = retrieveRelevantSlides(slides, 'Explain the machine learning training pipeline', 1, 2);
  assert.equal(picked.length, 2);
  assert.ok(picked.some(s => s.slideNumber === 3));
});

test('renderSafeMarkdown escapes XSS payloads while rendering formatting', () => {
  const html = renderSafeMarkdown('**Bold** <script>alert(1)</script>\n- Item 1');
  assert.ok(html.includes('<strong>Bold</strong>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('<li>Item 1</li>'));
});

test('formatDuration and formatBytes format cleanly', () => {
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2 KB');
});
