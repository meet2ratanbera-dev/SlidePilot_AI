import { createId } from '../utils/helpers.js';

export const PEN_TOOLS = ['freehand', 'arrow', 'circle', 'underline', 'eraser'];
export const PEN_COLORS = ['#f43f5e', '#38bdf8', '#facc15', '#34d399', '#c084fc'];

export function createAnnotationController(onChange) {
  const state = {
    active: false,
    tool: 'freehand',
    color: PEN_COLORS[0],
    width: 3,
    strokesBySlide: new Map(), // slideNumber -> Stroke[]
    draftStroke: null,
  };

  function getStrokes(slideNumber) {
    return state.strokesBySlide.get(slideNumber) || [];
  }

  function emit(slideNumber) {
    onChange?.({
      active: state.active,
      tool: state.tool,
      color: state.color,
      slideNumber,
      strokes: getStrokes(slideNumber),
      draftStroke: state.draftStroke,
    });
  }

  return {
    getState(slideNumber) {
      return {
        active: state.active,
        tool: state.tool,
        color: state.color,
        strokes: getStrokes(slideNumber),
        draftStroke: state.draftStroke,
      };
    },
    toggle(force, slideNumber = 1) {
      state.active = typeof force === 'boolean' ? force : !state.active;
      state.draftStroke = null;
      emit(slideNumber);
      return state.active;
    },
    setTool(tool, slideNumber = 1) {
      if (PEN_TOOLS.includes(tool)) {
        state.tool = tool;
        emit(slideNumber);
      }
    },
    setColor(color, slideNumber = 1) {
      state.color = color;
      emit(slideNumber);
    },
    beginStroke(slideNumber, x, y) {
      if (!state.active) return;
      const nx = clamp01(x);
      const ny = clamp01(y);
      if (state.tool === 'eraser') {
        this.eraseAt(slideNumber, nx, ny);
        return;
      }
      state.draftStroke = {
        id: createId(),
        tool: state.tool,
        color: state.color,
        width: state.width,
        points: [{ x: nx, y: ny }],
      };
      emit(slideNumber);
    },
    extendStroke(slideNumber, x, y) {
      if (!state.active) return;
      const nx = clamp01(x);
      const ny = clamp01(y);
      if (state.tool === 'eraser') {
        this.eraseAt(slideNumber, nx, ny);
        return;
      }
      if (!state.draftStroke) return;
      if (state.draftStroke.tool === 'freehand') {
        state.draftStroke.points.push({ x: nx, y: ny });
      } else {
        state.draftStroke.points = [state.draftStroke.points[0], { x: nx, y: ny }];
      }
      emit(slideNumber);
    },
    endStroke(slideNumber) {
      if (!state.draftStroke) return;
      const existing = getStrokes(slideNumber);
      state.strokesBySlide.set(slideNumber, [...existing, state.draftStroke]);
      state.draftStroke = null;
      emit(slideNumber);
    },
    eraseAt(slideNumber, x, y, threshold = 0.035) {
      const existing = getStrokes(slideNumber);
      const remaining = existing.filter(stroke => !strokeIntersects(stroke, x, y, threshold));
      if (remaining.length !== existing.length) {
        state.strokesBySlide.set(slideNumber, remaining);
        emit(slideNumber);
      }
    },
    undo(slideNumber) {
      const existing = getStrokes(slideNumber);
      if (!existing.length) return;
      state.strokesBySlide.set(slideNumber, existing.slice(0, -1));
      emit(slideNumber);
    },
    clearSlide(slideNumber) {
      state.strokesBySlide.delete(slideNumber);
      state.draftStroke = null;
      emit(slideNumber);
    },
    clearAll(currentSlide = 1) {
      state.strokesBySlide.clear();
      state.draftStroke = null;
      emit(currentSlide);
    },
    syncSlide(slideNumber) {
      emit(slideNumber);
    },
  };
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function strokeIntersects(stroke, x, y, threshold) {
  const pts = stroke.points || [];
  if (!pts.length) return false;
  if (stroke.tool === 'circle' && pts.length >= 2) {
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;
    const rx = Math.max(0.02, Math.abs(pts[1].x - pts[0].x) / 2);
    const ry = Math.max(0.02, Math.abs(pts[1].y - pts[0].y) / 2);
    const normDist = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return Math.abs(normDist - 1) <= 0.35;
  }
  return pts.some(pt => Math.hypot(pt.x - x, pt.y - y) <= threshold);
}

/**
 * Renders normalized strokes onto a <canvas> element of arbitrary dimensions.
 */
export function renderStrokesToCanvas(canvas, strokes = [], draftStroke = null) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const list = draftStroke ? [...strokes, draftStroke] : strokes;
  for (const stroke of list) {
    const pts = stroke.points || [];
    if (!pts.length) continue;
    ctx.save();
    ctx.strokeStyle = stroke.color || '#f43f5e';
    ctx.fillStyle = stroke.color || '#f43f5e';
    ctx.lineWidth = Math.max(2, (stroke.width || 3) * (w / 960));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.tool === 'freehand') {
      ctx.beginPath();
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * w, pts[i].y * h);
      }
      ctx.stroke();
    } else if (stroke.tool === 'underline' && pts.length >= 2) {
      const start = pts[0];
      const end = pts[pts.length - 1];
      ctx.beginPath();
      ctx.moveTo(start.x * w, start.y * h);
      ctx.lineTo(end.x * w, start.y * h);
      ctx.stroke();
    } else if (stroke.tool === 'circle' && pts.length >= 2) {
      const p0 = pts[0];
      const p1 = pts[pts.length - 1];
      const cx = ((p0.x + p1.x) / 2) * w;
      const cy = ((p0.y + p1.y) / 2) * h;
      const rx = Math.max(6, Math.abs(p1.x - p0.x) * w * 0.5);
      const ry = Math.max(6, Math.abs(p1.y - p0.y) * h * 0.5);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (stroke.tool === 'arrow' && pts.length >= 2) {
      const p0 = { x: pts[0].x * w, y: pts[0].y * h };
      const p1 = { x: pts[pts.length - 1].x * w, y: pts[pts.length - 1].y * h };
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const headLen = Math.max(10, ctx.lineWidth * 4.2);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p1.x - headLen * Math.cos(angle - Math.PI / 6), p1.y - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(p1.x - headLen * Math.cos(angle + Math.PI / 6), p1.y - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}
