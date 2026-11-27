// File format: { type: "konai-draw", version: 2, elements, appState, files }. Pure, no DOM.
// Version 1 had no `files`; it reads the same way.
import { DEFAULT_STYLE, ELEMENT_TYPES, DEFAULT_FONT_SIZE, randomId, randomSeed } from './elements.js';
import { clampZoom } from './view.js';
import { isImageMime, pruneFiles } from './images.js';
import { DEFAULT_FONT, isFontId } from './fonts.js';

export const FILE_TYPE = 'konai-draw';
export const FILE_VERSION = 2;
export const DEFAULT_APP_STATE = Object.freeze({ viewBackgroundColor: '#ffffff', zoom: 1, scrollX: 0, scrollY: 0 });

const FILL_STYLES = ['hachure', 'cross-hatch', 'solid'];
const STROKE_STYLES = ['solid', 'dashed', 'dotted'];
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v, fallback) => (typeof v === 'string' && v ? v : fallback);

/** `files` maps fileId to { mimeType, dataURL }; only the entries some image uses are written. */
export function serialize(elements, appState, files = {}) {
  return JSON.stringify({
    type: FILE_TYPE,
    version: FILE_VERSION,
    elements,
    appState: { ...DEFAULT_APP_STATE, ...appState },
    files: pruneFiles(files, elements),
  }, null, 2);
}

function cleanFiles(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const files = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    const { mimeType, dataURL } = entry;
    if (!isImageMime(mimeType) || typeof dataURL !== 'string') continue;
    // The data must be inline and of the type it claims.
    if (!dataURL.startsWith(`data:${mimeType};base64,`) && !dataURL.startsWith(`data:${mimeType},`)) continue;
    files[id] = { mimeType, dataURL };
  }
  return files;
}

function cleanElement(raw) {
  if (!raw || typeof raw !== 'object' || !ELEMENT_TYPES.includes(raw.type)) return null;
  if (typeof raw.x !== 'number' || typeof raw.y !== 'number' || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
  const el = {
    id: str(raw.id, randomId()),
    type: raw.type,
    x: raw.x,
    y: raw.y,
    width: Math.abs(num(raw.width, 0)),
    height: Math.abs(num(raw.height, 0)),
    angle: num(raw.angle, 0),
    seed: num(raw.seed, 0) > 0 ? Math.floor(raw.seed) : randomSeed(),
    strokeColor: str(raw.strokeColor, DEFAULT_STYLE.strokeColor),
    backgroundColor: str(raw.backgroundColor, DEFAULT_STYLE.backgroundColor),
    fillStyle: FILL_STYLES.includes(raw.fillStyle) ? raw.fillStyle : DEFAULT_STYLE.fillStyle,
    strokeWidth: num(raw.strokeWidth, 0) > 0 ? Math.min(raw.strokeWidth, 64) : DEFAULT_STYLE.strokeWidth,
    strokeStyle: STROKE_STYLES.includes(raw.strokeStyle) ? raw.strokeStyle : DEFAULT_STYLE.strokeStyle,
    roughness: [0, 1, 2].includes(raw.roughness) ? raw.roughness : DEFAULT_STYLE.roughness,
    rounded: typeof raw.rounded === 'boolean' ? raw.rounded : DEFAULT_STYLE.rounded,
    opacity: num(raw.opacity, -1) >= 0 && raw.opacity <= 100 ? raw.opacity : DEFAULT_STYLE.opacity,
  };
  if (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') {
    if (!Array.isArray(raw.points)) return null;
    el.points = raw.points
      .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && typeof p[0] === 'number' && typeof p[1] === 'number')
      .map((p) => [p[0], p[1]]);
    if (el.points.length < 2) return null;
    if (el.type === 'arrow') el.endArrowhead = raw.endArrowhead === null ? null : 'arrow';
  }
  if (el.type === 'text') {
    if (typeof raw.text !== 'string' || raw.text.trim() === '') return null;
    el.text = raw.text;
    el.fontSize = num(raw.fontSize, 0) > 0 ? raw.fontSize : DEFAULT_FONT_SIZE;
    el.textAlign = ['left', 'center', 'right'].includes(raw.textAlign) ? raw.textAlign : 'left';
    el.fontFamily = isFontId(raw.fontFamily) ? raw.fontFamily : DEFAULT_FONT;
  }
  if (el.type === 'image') {
    if (typeof raw.fileId !== 'string' || raw.fileId === '' || !(el.width > 0) || !(el.height > 0)) return null;
    el.fileId = raw.fileId;
  }
  return el;
}

export function parse(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSON として読めません' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'ファイルの形式が違います' };
  if (data.type !== FILE_TYPE) return { ok: false, error: 'konai-draw のファイルではありません' };
  if (!Array.isArray(data.elements)) return { ok: false, error: '要素の一覧がありません' };
  const raw = data.appState && typeof data.appState === 'object' ? data.appState : {};
  return {
    ok: true,
    elements: data.elements.map(cleanElement).filter(Boolean),
    appState: {
      viewBackgroundColor: str(raw.viewBackgroundColor, DEFAULT_APP_STATE.viewBackgroundColor),
      zoom: clampZoom(num(raw.zoom, 1)),
      scrollX: num(raw.scrollX, 0),
      scrollY: num(raw.scrollY, 0),
    },
    files: cleanFiles(data.files),
  };
}
