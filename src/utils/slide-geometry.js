/**
 * Pure coordinate-mapping and aspect-ratio containment helpers shared across
 * Projector Display, Presenter Console, and Smartphone Remote Touchpad.
 */

export function clamp01(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0.5;
  return Math.max(0, Math.min(1, num));
}

/**
 * Computes the rendered content rectangle inside a container box when content
 * is aspect-ratio fitted ("contain" / SVG preserveAspectRatio="xMidYMid meet").
 */
export function computeContainedRect(containerRect, contentAspectRatio) {
  const left = Number(containerRect?.left || 0);
  const top = Number(containerRect?.top || 0);
  const width = Math.max(1, Number(containerRect?.width || 1));
  const height = Math.max(1, Number(containerRect?.height || 1));
  const ratio = Number(contentAspectRatio);

  if (!Number.isFinite(ratio) || ratio <= 0) {
    return { left, top, width, height };
  }

  const boxRatio = width / height;
  if (Math.abs(boxRatio - ratio) < 0.002) {
    return { left, top, width, height };
  }

  if (boxRatio > ratio) {
    // Pillarbox (empty margins left/right)
    const renderedWidth = height * ratio;
    return {
      left: left + (width - renderedWidth) / 2,
      top,
      width: renderedWidth,
      height,
    };
  }

  // Letterbox (empty margins top/bottom)
  const renderedHeight = width / ratio;
  return {
    left,
    top: top + (height - renderedHeight) / 2,
    width,
    height: renderedHeight,
  };
}

/**
 * Extracts the intrinsic aspect ratio of a rendered slide element (<canvas>, <img>, or <svg>).
 */
export function getSlideElementAspectRatio(slideEl) {
  if (!slideEl) return 16 / 9;
  const tag = slideEl.tagName?.toLowerCase();
  if (tag === 'svg') {
    const vb = (slideEl.getAttribute('viewBox') || '').trim().split(/[ ,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      return vb[2] / vb[3];
    }
  }
  if (tag === 'img' && slideEl.naturalWidth > 0 && slideEl.naturalHeight > 0) {
    return slideEl.naturalWidth / slideEl.naturalHeight;
  }
  if (tag === 'canvas' && slideEl.clientWidth > 0 && slideEl.clientHeight > 0) {
    return slideEl.clientWidth / slideEl.clientHeight;
  }
  const rect = slideEl.getBoundingClientRect?.();
  if (rect?.width > 0 && rect?.height > 0) {
    return rect.width / rect.height;
  }
  return 16 / 9;
}

/**
 * Computes the exact viewport bounding box of the visible slide content inside a stage/frame.
 */
export function getRenderedSlideContentRect(containerEl, slideEl = null) {
  if (!containerEl) return { left: 0, top: 0, width: 1, height: 1 };
  const target = slideEl || containerEl.querySelector?.('canvas, svg, img');
  if (!target) {
    const r = containerEl.getBoundingClientRect();
    return { left: r.left, top: r.top, width: Math.max(1, r.width), height: Math.max(1, r.height) };
  }
  const tag = target.tagName?.toLowerCase();
  const targetRect = target.getBoundingClientRect();
  if (tag === 'canvas') {
    return {
      left: targetRect.left,
      top: targetRect.top,
      width: Math.max(1, targetRect.width),
      height: Math.max(1, targetRect.height),
    };
  }
  const aspect = getSlideElementAspectRatio(target);
  return computeContainedRect(targetRect, aspect);
}

/**
 * Maps client pointer coordinates (clientX, clientY) to normalized [0, 1] slide coordinates
 * against the rendered slide content box (ignoring letterbox/pillarbox margins).
 */
export function clientPointToNormalizedSlide(clientX, clientY, contentRect, calibration = null) {
  const rawX = (clientX - contentRect.left) / Math.max(1, contentRect.width);
  const rawY = (clientY - contentRect.top) / Math.max(1, contentRect.height);
  return applyCalibration(rawX, rawY, calibration);
}

/**
 * Applies optional two-point linear calibration to normalized [0, 1] coordinates.
 */
export function applyCalibration(nx, ny, calibration = null) {
  if (!calibration || typeof calibration !== 'object') {
    return { x: clamp01(nx), y: clamp01(ny) };
  }
  const scaleX = Number(calibration.scaleX || 1);
  const scaleY = Number(calibration.scaleY || 1);
  const offsetX = Number(calibration.offsetX || 0);
  const offsetY = Number(calibration.offsetY || 0);
  return {
    x: clamp01(nx * scaleX + offsetX),
    y: clamp01(ny * scaleY + offsetY),
  };
}

/**
 * Computes linear calibration parameters from two tapped calibration targets:
 * expected P1 = (0.15, 0.15), expected P2 = (0.85, 0.85).
 */
export function computeTwoPointCalibration(tappedP1, tappedP2, expected1 = { x: 0.15, y: 0.15 }, expected2 = { x: 0.85, y: 0.85 }) {
  const dxTap = Number(tappedP2?.x) - Number(tappedP1?.x);
  const dyTap = Number(tappedP2?.y) - Number(tappedP1?.y);
  if (!Number.isFinite(dxTap) || !Number.isFinite(dyTap) || Math.abs(dxTap) < 0.15 || Math.abs(dyTap) < 0.15) {
    return null;
  }
  const scaleX = Math.max(0.65, Math.min(1.5, (expected2.x - expected1.x) / dxTap));
  const scaleY = Math.max(0.65, Math.min(1.5, (expected2.y - expected1.y) / dyTap));
  const offsetX = Math.max(-0.25, Math.min(0.25, expected1.x - tappedP1.x * scaleX));
  const offsetY = Math.max(-0.25, Math.min(0.25, expected1.y - tappedP1.y * scaleY));
  return {
    scaleX: Number(scaleX.toFixed(4)),
    scaleY: Number(scaleY.toFixed(4)),
    offsetX: Number(offsetX.toFixed(4)),
    offsetY: Number(offsetY.toFixed(4)),
    calibratedAt: new Date().toISOString(),
  };
}
