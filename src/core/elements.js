// Element model. Pure functions, no DOM.
import { DEFAULT_FONT } from './fonts.js';

export const DEFAULT_STYLE = Object.freeze({
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  rounded: true,
  opacity: 100,
});

export const SHAPE_TYPES = ['rectangle', 'diamond', 'ellipse'];
export const LINEAR_TYPES = ['line', 'arrow'];
export const ELEMENT_TYPES = [...SHAPE_TYPES, ...LINEAR_TYPES, 'freedraw', 'text', 'image'];
/** Which style-panel fields make sense for which element types. */
export const STYLE_SECTIONS = Object.freeze({
  rectangle: ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'opacity'],
  diamond: ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity'],
  ellipse: ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity'],
  arrow: ['strokeColor', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity'],
  line: ['strokeColor', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity'],
  freedraw: ['strokeColor', 'strokeWidth', 'strokeStyle', 'opacity'],
  text: ['strokeColor', 'fontFamily', 'opacity'],
  image: ['opacity'],
});
export const LINE_HEIGHT = 1.25;
export const DEFAULT_FONT_SIZE = 20;
const MIN_SIZE = 3;

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function randomId(rng = Math.random) {
  let id = '';
  for (let i = 0; i < 16; i++) id += ID_CHARS[Math.floor(rng() * ID_CHARS.length)];
  return id;
}

export function randomSeed(rng = Math.random) {
  return 1 + Math.floor(rng() * (2 ** 31 - 1));
}

export function hasPoints(el) {
  return el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw';
}

export function createElement(type, x, y, style = {}, rng = Math.random) {
  const el = {
    id: randomId(rng),
    type,
    x,
    y,
    width: 0,
    height: 0,
    angle: 0,
    seed: randomSeed(rng),
    ...DEFAULT_STYLE,
    ...style,
  };
  if (type === 'line' || type === 'arrow' || type === 'freedraw') el.points = [[0, 0]];
  if (type === 'arrow') el.endArrowhead = 'arrow';
  if (type === 'text') {
    el.text = '';
    el.fontSize = DEFAULT_FONT_SIZE;
    el.textAlign = 'left';
    el.fontFamily = DEFAULT_FONT;
  }
  return el;
}

/** An image placed at x, y with the given size; the picture itself lives in the file store under `fileId`. */
export function createImageElement(fileId, x, y, width, height, rng = Math.random) {
  return { ...createElement('image', x, y, {}, rng), fileId, width, height };
}

function pointsExtent(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [px, py] of points) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  return { minX, minY, maxX, maxY };
}

export function sizeFromDrag(el, x0, y0, x1, y1) {
  if (el.type === 'line' || el.type === 'arrow') {
    return {
      ...el,
      x: x0,
      y: y0,
      points: [[0, 0], [x1 - x0, y1 - y0]],
      width: Math.abs(x1 - x0),
      height: Math.abs(y1 - y0),
    };
  }
  return {
    ...el,
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

export function addPoint(el, x, y) {
  const points = [...el.points, [x - el.x, y - el.y]];
  const e = pointsExtent(points);
  return { ...el, points, width: e.maxX - e.minX, height: e.maxY - e.minY };
}

export function isTooSmall(el) {
  if (el.type === 'text') return el.text.trim() === '';
  if (el.type === 'freedraw') return el.points.length < 2;
  if (el.type === 'line' || el.type === 'arrow') {
    const [ax, ay] = el.points[0];
    const [bx, by] = el.points[el.points.length - 1];
    return Math.hypot(bx - ax, by - ay) < MIN_SIZE;
  }
  return el.width < MIN_SIZE && el.height < MIN_SIZE;
}

export function bounds(el) {
  if (hasPoints(el) && el.points && el.points.length) {
    const e = pointsExtent(el.points);
    return { x: el.x + e.minX, y: el.y + e.minY, width: e.maxX - e.minX, height: e.maxY - e.minY };
  }
  return { x: el.x, y: el.y, width: el.width, height: el.height };
}

export function unionBounds(elements) {
  if (!elements.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of elements) {
    const b = bounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function measureText(el, measure) {
  const lines = el.text.split('\n');
  let width = 0;
  for (const line of lines) width = Math.max(width, measure(line, el.fontSize, el.fontFamily));
  return { width, height: lines.length * el.fontSize * LINE_HEIGHT };
}

/**
 * Re-measure every text; boxes off by half a pixel or more get the measured size. `adjust(before, after)`
 * may move the resized text (a turned text keeps its turned corner).
 * Returns the new list, or null when nothing changed.
 */
export function refitTexts(elements, measure, adjust = (before, after) => after) {
  let changed = false;
  const next = elements.map((el) => {
    if (el.type !== 'text') return el;
    const size = measureText(el, measure);
    if (Math.abs(size.width - el.width) < 0.5 && Math.abs(size.height - el.height) < 0.5) return el;
    changed = true;
    return adjust(el, { ...el, ...size });
  });
  return changed ? next : null;
}

export function placeText(clickX, clickY, fontSize) {
  return { x: clickX, y: clickY - (fontSize * LINE_HEIGHT) / 2 };
}
