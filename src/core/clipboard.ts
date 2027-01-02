// Copied shapes as clipboard text, and style copy. Pure, no DOM.
import { STYLE_SECTIONS, canDropStroke, randomId, randomSeed } from './elements.ts';
import type { Rng } from './elements.ts';
import { unionOuterBounds } from './rotate.ts';
import { move } from './hit.ts';
import { parse, isRecord, withoutKey, FILE_TYPE } from './scene.ts';
import { pruneFiles } from './images.ts';
import { datedNow } from './wrap.ts';
import { highlightWidth, shapeWidthOf } from './highlight.ts';
import { reform } from './freeshapeForm.ts';
import { withRoute } from './route.ts';
import { DEFAULT_FONT, isFontId } from './fonts.ts';
import { mermaidStyle, pickedMermaid, shownMermaid, withMermaidStyle, wordsShown } from './mermaidLook.ts';
import { readKinds } from './kindBase.ts';
import type { KindRecord } from './kindBase.ts';
import type { DrawElement, ElementType, Files, Point, StyleProp, StylePatch } from './types.ts';

export const CLIPBOARD_TYPE = 'konai-draw/clipboard';
const CLIPBOARD_VERSION = 1;

/** Clipboard text for the elements, carrying the pictures they use, and the diagrams that lie whole in them (see kindCopies.ts). */
export function makeClipboard(elements: readonly DrawElement[], files: Files, kinds: readonly KindRecord[] = []): string {
  return JSON.stringify({ type: CLIPBOARD_TYPE, version: CLIPBOARD_VERSION, elements, files: pruneFiles(files, elements), ...(kinds.length ? { kinds } : {}) });
}

/** The elements and pictures in clipboard text, checked like a file; null when it is not ours or holds nothing. */
export function readClipboard(text: string): { elements: DrawElement[]; files: Files; kinds?: KindRecord[] } | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.type !== CLIPBOARD_TYPE || !Array.isArray(data.elements)) return null;
  const read = parse(JSON.stringify({ type: FILE_TYPE, elements: data.elements, files: data.files }));
  if (!read.ok || !read.elements.length) return null;
  const kinds = readKinds(data.kinds);
  return { elements: read.elements, files: read.files, ...(kinds.length ? { kinds } : {}) };
}

/** Copies centred on `center` as a group, each with a new id and seed and no key; notes are dated `now` (see datedNow). */
export function placePasted<T extends DrawElement>(elements: readonly T[], [cx, cy]: Point, rng: Rng = Math.random, now: number = Date.now()): T[] {
  const box = unionOuterBounds(elements);
  // NOTE(types): an empty list has no box; this threw a TypeError reading `box.x` before, and still throws one.
  // Callers only paste what readClipboard returned, which is never empty.
  if (!box) throw new TypeError('placePasted: nothing to place');
  const dx = cx - (box.x + box.width / 2), dy = cy - (box.y + box.height / 2);
  // A copy is another element: it does not take the original's key.
  return elements.map((el) => datedNow({ ...move(withoutKey(el), dx, dy), id: randomId(rng), seed: randomSeed(rng) }, now));
}

/** A table's cell looks: shown in the panel, set on cells, never a field of an element. */
const CELL_PROPS: readonly StyleProp[] = ['cellAlign', 'cellBold', 'cellItalic', 'tableHeader'];

/** Copy one style field; the key ties the two value types together. */
function copyProp<K extends StyleProp>(to: StylePatch, from: StylePatch, key: K): void {
  to[key] = from[key];
}

/** `next` is the same kind of element as `el` (a freeshape made again from a freeshape). */
const sameType = <T extends DrawElement>(el: T, next: DrawElement): next is T => next.type === el.type;

/** The style-panel fields the element's type shows (a picture's hidden colours are not its style); a Mermaid diagram's own look too, for another diagram. */
export function pickStyle(given: DrawElement): StylePatch {
  const el = given.type === 'mermaid' ? shownMermaid(given) : given;
  const fields: StylePatch = el;
  const style: StylePatch = given.type === 'mermaid' ? { mermaid: mermaidStyle(given), ...wordsShown(given) } : {};
  for (const p of STYLE_SECTIONS[el.type] ?? []) if (p in el) copyProp(style, fields, p);
  // A pen stroke that says nothing is as drawn, and passes that on (it takes なめらか off another).
  if (el.type === 'freedraw') style.smooth = el.smooth === true;
  // A line without a size has the usual one, and passes it on as such.
  if ((el.type === 'line' || el.type === 'arrow') && !el.arrowheadSize) style.arrowheadSize = 'medium';
  return style;
}

/**
 * A style copied from an element of type `from` as a shape's style: a highlight's width (8, 16, 28) becomes a
 * shape's (1, 2, 4; see shapeWidthOf). Any other style is the same object.
 */
export function styleForShapes(style: StylePatch, from: ElementType | null): StylePatch {
  if (from !== 'highlight' || style.strokeWidth === undefined) return style;
  return { ...style, strokeWidth: shapeWidthOf(style.strokeWidth) };
}

/**
 * The element with those style fields its type shows in the style panel; the same object when nothing changes.
 * A highlight's width is kept to the highlighter's three (the nearest one); a style copied from a highlight
 * (`from`) gives any other element a shape's width (see styleForShapes).
 */
export function applyStyleTo<T extends DrawElement>(el: T, style: StylePatch, from: ElementType | null = null): T {
  // A diagram's: picked over its theme's (mermaidLook.ts); of another diagram, all of it.
  if (el.type === 'mermaid') {
    const next = style.mermaid ? withMermaidStyle(el, style.mermaid) : pickedMermaid(el, styleForShapes(style, from));
    return sameType<T>(el, next) ? next : el;
  }
  const fields: StylePatch = el;
  const wanted: StylePatch = el.type === 'highlight'
    ? (style.strokeWidth !== undefined ? { ...style, strokeWidth: highlightWidth(style.strokeWidth, el.strokeWidth) } : style)
    : styleForShapes(style, from);
  // A table's cells' looks are set on its cells (see the style panel), never as fields; its font is its text font.
  const table = el.type === 'table';
  const font = table && typeof wanted.fontFamily === 'string' && isFontId(wanted.fontFamily) && wanted.fontFamily !== (el.labelFont ?? DEFAULT_FONT) ? { labelFont: wanted.fontFamily } : {};
  // なし for the line reaches the shapes only (anything else would vanish).
  // (A pen stroke that says nothing of なめらか is as drawn: そのまま changes nothing on it.)
  // (The size a line's heads have already, picked: still another where they were made bigger or smaller. Not by a style pasted.)
  const unscaled = (p: StyleProp): boolean => p === 'arrowheadSize' && from === null && el.pxScale !== undefined;
  const props = (STYLE_SECTIONS[el.type] ?? []).filter((p) => p in wanted && (fields[p] !== wanted[p] || unscaled(p)) && !(p === 'smooth' && wanted.smooth !== true && fields.smooth !== true) && !CELL_PROPS.includes(p) && !(table && p === 'fontFamily'))
    .filter((p) => p !== 'strokeColor' || wanted.strokeColor !== 'transparent' || canDropStroke(el.type));
  if (!props.length && !Object.keys(font).length) return el;
  const patch: StylePatch = {};
  for (const p of props) copyProp(patch, wanted, p);
  const styled = { ...el, ...patch, ...font };
  // A size picked for the heads is that size, however big the line's were before (see ElementBase.pxScale).
  if (patch.arrowheadSize !== undefined) delete styled.pxScale;
  // そのまま is the field left out, as a file writes it (never smooth: false).
  const pen: DrawElement = styled;
  if (pen.type === 'freedraw' && 'smooth' in pen && pen.smooth !== true) {
    const { smooth: _smooth, ...plain } = pen;
    if (sameType(el, plain)) return plain;
  }
  // A line made straight again keeps only its ends (see withRoute).
  if ((styled.type === 'line' || styled.type === 'arrow') && patch.route && (el.type === 'line' || el.type === 'arrow')) {
    const routed = { ...withRoute(el, patch.route), ...patch };
    if (sameType(el, routed)) return routed;
  }
  // A freeshape's form is its points made again from its hand points, not a field alone.
  if (styled.type === 'freeshape' && patch.form) {
    // Made from its form as it was: a form that does not fit (an ellipse) leaves it as it was.
    const reformed = reform({ ...styled, form: fields.form ?? styled.form }, patch.form).el;
    if (sameType(el, reformed)) return reformed;
  }
  return styled;
}
