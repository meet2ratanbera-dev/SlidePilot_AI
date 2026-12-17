export const PEN_TOOLS = ['freehand', 'highlighter', 'arrow', 'circle', 'underline', 'eraser'];
export const PEN_COLORS = ['#f43f5e', '#38bdf8', '#facc15', '#34d399', '#c084fc'];

export const PEN_COLOR_NAMES = {
  red: '#f43f5e',
  crimson: '#f43f5e',
  rose: '#f43f5e',
  pink: '#f43f5e',
  blue: '#38bdf8',
  sky: '#38bdf8',
  cyan: '#38bdf8',
  yellow: '#facc15',
  amber: '#facc15',
  gold: '#facc15',
  green: '#34d399',
  emerald: '#34d399',
  purple: '#c084fc',
  violet: '#c084fc',
  orange: '#fb923c',
  white: '#f8fafc',
  black: '#0f172a',
};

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
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.tool === 'highlighter') {
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = Math.max(10, (stroke.width || 3) * 4.8 * (w / 960));
    } else {
      ctx.lineWidth = Math.max(2, (stroke.width || 3) * (w / 960));
    }

    if (stroke.tool === 'freehand' || stroke.tool === 'highlighter') {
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
