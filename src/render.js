// Canvas rendering with rough.js. Needs a 2D context; no application state.
import { bounds, LINE_HEIGHT } from './core/elements.js';
import { handlePositions } from './core/hit.js';

export const TEXT_FONT = '"Comic Sans MS", "Chalkboard SE", "Segoe Print", "Comic Neue", cursive';
export const ACCENT = '#0f766e';

/** Drawables are cached per element object. Elements are replaced, never mutated. */
const cache = new WeakMap();

export function fontFor(fontSize) {
  return `${fontSize}px ${TEXT_FONT}`;
}

function roughOptions(el) {
  const opts = {
    seed: el.seed,
    roughness: el.roughness,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    fillStyle: el.fillStyle,
    fillWeight: Math.max(0.5, el.strokeWidth / 2),
    hachureGap: el.strokeWidth * 4,
    // Keep corners where the user put them, even when the line wobbles.
    preserveVertices: true,
  };
  if (el.backgroundColor && el.backgroundColor !== 'transparent') opts.fill = el.backgroundColor;
  if (el.strokeStyle === 'dashed') opts.strokeLineDash = [8, 8];
  if (el.strokeStyle === 'dotted') opts.strokeLineDash = [1.5, 6];
  return opts;
}

function roundedRectPath(x, y, w, h) {
  const r = Math.min(32, Math.min(w, h) * 0.25);
  return `M ${x + r} ${y} L ${x + w - r} ${y} Q ${x + w} ${y} ${x + w} ${y + r} L ${x + w} ${y + h - r} `
    + `Q ${x + w} ${y + h} ${x + w - r} ${y + h} L ${x + r} ${y + h} Q ${x} ${y + h} ${x} ${y + h - r} `
    + `L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}

function arrowheadLines(el) {
  const pts = el.points;
  const [tx, ty] = pts[pts.length - 1];
  const [fx, fy] = pts[pts.length - 2];
  const len = Math.hypot(tx - fx, ty - fy);
  if (len === 0) return [];
  const size = Math.min(30, len / 2);
  const angle = Math.atan2(ty - fy, tx - fx);
  const spread = (20 * Math.PI) / 180;
  return [angle + Math.PI - spread, angle + Math.PI + spread].map((a) => [
    el.x + tx, el.y + ty, el.x + tx + Math.cos(a) * size, el.y + ty + Math.sin(a) * size,
  ]);
}

function buildDrawables(rc, el) {
  const g = rc.generator;
  const o = roughOptions(el);
  const { x, y, width: w, height: h } = el;
  switch (el.type) {
    case 'rectangle':
      return [el.rounded ? g.path(roundedRectPath(x, y, w, h), o) : g.rectangle(x, y, w, h, o)];
    case 'diamond':
      return [g.polygon([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]], o)];
    case 'ellipse':
      return [g.ellipse(x + w / 2, y + h / 2, w, h, o)];
    case 'line':
    case 'arrow': {
      const lineOpts = { ...o, fill: undefined };
      const list = [g.linearPath(el.points.map(([px, py]) => [x + px, y + py]), lineOpts)];
      if (el.type === 'arrow' && el.endArrowhead === 'arrow') {
        const headOpts = { ...lineOpts, strokeLineDash: undefined };
        for (const [x1, y1, x2, y2] of arrowheadLines(el)) list.push(g.line(x1, y1, x2, y2, headOpts));
      }
      return list;
    }
    default:
      return [];
  }
}

function drawFreedraw(ctx, el) {
  const pts = el.points.map(([px, py]) => [el.x + px, el.y + py]);
  ctx.save();
  ctx.strokeStyle = el.strokeColor;
  ctx.lineWidth = el.strokeWidth * 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (el.strokeStyle === 'dashed') ctx.setLineDash([8, 8]);
  if (el.strokeStyle === 'dotted') ctx.setLineDash([1.5, 6]);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
  } else {
    // Smooth the stroke: curve through the midpoints, using the samples as control points.
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
  }
  ctx.stroke();
  ctx.restore();
}

function drawText(ctx, el) {
  ctx.save();
  ctx.font = fontFor(el.fontSize);
  ctx.fillStyle = el.strokeColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const lineHeight = el.fontSize * LINE_HEIGHT;
  el.text.split('\n').forEach((line, i) => {
    ctx.fillText(line, el.x, el.y + i * lineHeight + lineHeight / 2);
  });
  ctx.restore();
}

function drawImage(ctx, el, images) {
  const img = images ? images.get(el.fileId) : 'missing';
  if (img === 'loading') return;
  if (img !== 'missing') {
    ctx.drawImage(img, el.x, el.y, el.width, el.height);
    return;
  }
  // The picture's data is gone: show where it was so it can still be selected and deleted.
  ctx.strokeStyle = '#868e96';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(el.x, el.y, el.width, el.height);
  ctx.setLineDash([]);
  ctx.fillStyle = '#868e96';
  ctx.font = '12px system-ui, "Noto Sans CJK JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('画像が見つかりません', el.x + el.width / 2, el.y + el.height / 2, el.width);
}

/** `images` resolves an image element's fileId: { get(fileId) → HTMLImageElement | 'loading' | 'missing' }. */
export function drawElement(ctx, rc, el, images) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, el.opacity / 100));
  if (el.type === 'image') {
    drawImage(ctx, el, images);
  } else if (el.type === 'freedraw') {
    drawFreedraw(ctx, el);
  } else if (el.type === 'text') {
    drawText(ctx, el);
  } else {
    let drawables = cache.get(el);
    if (!drawables) {
      drawables = buildDrawables(rc, el);
      cache.set(el, drawables);
    }
    for (const d of drawables) rc.draw(d);
  }
  ctx.restore();
}

function drawSelection(ctx, view, selected, selectionBounds, dpr) {
  const scale = view.zoom * dpr;
  const toPx = (x, y) => [(x + view.scrollX) * scale, (y + view.scrollY) * scale];
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = dpr;
  if (selected.length > 1) {
    ctx.setLineDash([4 * dpr, 4 * dpr]);
    for (const el of selected) {
      const b = bounds(el);
      const [x, y] = toPx(b.x, b.y);
      ctx.strokeRect(x - 2 * dpr, y - 2 * dpr, b.width * scale + 4 * dpr, b.height * scale + 4 * dpr);
    }
    ctx.setLineDash([]);
  }
  if (selectionBounds) {
    const pad = 4 * dpr;
    const [x, y] = toPx(selectionBounds.x, selectionBounds.y);
    ctx.strokeRect(x - pad, y - pad, selectionBounds.width * scale + pad * 2, selectionBounds.height * scale + pad * 2);
    const half = 4 * dpr;
    ctx.fillStyle = '#ffffff';
    for (const [hx, hy] of Object.values(handlePositions(selectionBounds))) {
      const [px, py] = toPx(hx, hy);
      ctx.fillRect(px - half, py - half, half * 2, half * 2);
      ctx.strokeRect(px - half, py - half, half * 2, half * 2);
    }
  }
  ctx.restore();
}

/**
 * Draw everything. `opts`: background, selected (elements), selectionBounds, selectionBox
 * (rubber band, scene coordinates), dpr, skipId (element hidden while its text is edited), images.
 */
export function drawScene(ctx, rc, elements, view, opts = {}) {
  const dpr = opts.dpr ?? 1;
  const canvas = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = opts.background ?? '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const scale = view.zoom * dpr;
  ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
  for (const el of elements) {
    if (el.id !== opts.skipId) drawElement(ctx, rc, el, opts.images);
  }

  if (opts.selected?.length) drawSelection(ctx, view, opts.selected, opts.selectionBounds, dpr);

  if (opts.selectionBox) {
    const b = opts.selectionBox;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const x = (b.x + view.scrollX) * scale, y = (b.y + view.scrollY) * scale;
    ctx.fillStyle = 'rgba(15, 118, 110, 0.08)';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = dpr;
    ctx.fillRect(x, y, b.width * scale, b.height * scale);
    ctx.strokeRect(x, y, b.width * scale, b.height * scale);
    ctx.restore();
  }
}
