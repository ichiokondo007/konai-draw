// Copied shapes as clipboard text, and style copy. Pure, no DOM.
import { STYLE_SECTIONS, unionBounds, randomId, randomSeed } from './elements.js';
import { move } from './hit.js';
import { parse, FILE_TYPE } from './scene.js';
import { pruneFiles } from './images.js';

export const CLIPBOARD_TYPE = 'konai-draw/clipboard';
const CLIPBOARD_VERSION = 1;
const STYLE_PROPS = ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'opacity', 'fontFamily'];

/** Clipboard text for the elements, carrying the pictures they use. */
export function makeClipboard(elements, files) {
  return JSON.stringify({ type: CLIPBOARD_TYPE, version: CLIPBOARD_VERSION, elements, files: pruneFiles(files, elements) });
}

/** The elements and pictures in clipboard text, checked like a file; null when it is not ours or holds nothing. */
export function readClipboard(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || data.type !== CLIPBOARD_TYPE || !Array.isArray(data.elements)) return null;
  const read = parse(JSON.stringify({ type: FILE_TYPE, elements: data.elements, files: data.files }));
  if (!read.ok || !read.elements.length) return null;
  return { elements: read.elements, files: read.files };
}

/** Copies centred on `center` as a group, each with a new id and seed. */
export function placePasted(elements, [cx, cy], rng = Math.random) {
  const box = unionBounds(elements);
  const dx = cx - (box.x + box.width / 2), dy = cy - (box.y + box.height / 2);
  return elements.map((el) => ({ ...move(el, dx, dy), id: randomId(rng), seed: randomSeed(rng) }));
}

/** The style-panel fields the element has. */
export function pickStyle(el) {
  return Object.fromEntries(STYLE_PROPS.filter((p) => p in el).map((p) => [p, el[p]]));
}

/** The element with those style fields its type shows in the style panel; the same object when nothing changes. */
export function applyStyleTo(el, style) {
  const props = (STYLE_SECTIONS[el.type] ?? []).filter((p) => p in style && el[p] !== style[p]);
  if (!props.length) return el;
  return { ...el, ...Object.fromEntries(props.map((p) => [p, style[p]])) };
}
