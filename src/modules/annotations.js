import { createId } from '../utils/helpers.js';
import { PEN_COLORS, PEN_TOOLS, renderStrokesToCanvas } from './annotation-renderer.js';

export { PEN_COLORS, PEN_TOOLS, renderStrokesToCanvas };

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
      width: state.width,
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
        width: state.width,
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
      if (color) {
        state.color = color;
        emit(slideNumber);
      }
    },
    setWidth(width, slideNumber = 1) {
      const next = Math.max(1, Math.min(18, Number(width) || 3));
      state.width = next;
      emit(slideNumber);
      return state.width;
    },
    adjustWidth(delta, slideNumber = 1) {
      return this.setWidth(state.width + Number(delta || 0), slideNumber);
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
      if (state.draftStroke.tool === 'freehand' || state.draftStroke.tool === 'highlighter') {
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
