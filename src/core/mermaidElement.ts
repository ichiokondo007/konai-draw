// The Mermaid element: a diagram kept as its text (`code`), drawn by core/mermaidEngine.ts and mermaidParts.ts.
// What it is in a file, and how one is made. Pure, and free of Mermaid itself: files are read without it.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §4.
import { newElement } from './elements.ts';
import type { Rng } from './elements.ts';
import { keepTurnedCorner } from './rotate.ts';
import type { ElementBase, MermaidElement } from './types.ts';

/** The kinds of diagram that are drawn. */
export const MERMAID_KINDS = ['flowchart', 'sequence', 'er', 'mindmap', 'state', 'class'] as const;
export type MermaidKind = (typeof MERMAID_KINDS)[number];

/** The box of a diagram whose file gives it no size. */
const UNKNOWN_SIZE = { width: 320, height: 200 };

/** What renderMermaid says of a text that an element keeps. */
type MermaidDrawnSize = { kind: MermaidKind; width: number; height: number };

/** A diagram at x, y, as big as it is drawn at 1:1 (`drawn`: what renderMermaid says of `code`). */
export function createMermaidElement(
  code: string, drawn: MermaidDrawnSize, x: number, y: number, rng: Rng = Math.random,
): MermaidElement {
  const { kind, width, height } = drawn;
  return { ...newElement('mermaid', x, y, {}, rng), width, height, code, kind, naturalWidth: width, naturalHeight: height };
}

/** A diagram whose text cannot be drawn, at x, y: its text is kept, and can be mended in the editor. */
export function createUndrawnMermaid(code: string, x: number, y: number, rng: Rng = Math.random): MermaidElement {
  const { width, height } = UNKNOWN_SIZE;
  return { ...newElement('mermaid', x, y, {}, rng), width, height, code, naturalWidth: width, naturalHeight: height };
}

/**
 * The element with another text: its top left corner stays where it is seen, and so does its scale. `drawn`: what
 * renderMermaid says of `code`; null: it cannot be drawn — the box stays as it is until it can.
 */
export function withMermaidCode(el: MermaidElement, code: string, drawn: MermaidDrawnSize | null): MermaidElement {
  const { kind: _kind, ...rest } = el;
  if (!drawn) return { ...rest, code };
  // (As it is drawn: in a box of other proportions the diagram is as big as fits.)
  const scale = Math.min(el.width / el.naturalWidth, el.height / el.naturalHeight);
  return keepTurnedCorner<MermaidElement>(el, { ...rest, code, kind: drawn.kind, width: drawn.width * scale, height: drawn.height * scale, naturalWidth: drawn.width, naturalHeight: drawn.height });
}

/**
 * The element as a file has it. Its text is kept whatever it says (one that cannot be drawn shows why, see
 * render/mermaid.ts); null only when there is no text. A size that is missing is mended.
 */
export function readMermaid(raw: Record<string, unknown>, base: ElementBase & { type: 'mermaid' }): MermaidElement | null {
  if (typeof raw.code !== 'string') return null;
  const size = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const naturalWidth = size(raw.naturalWidth) || base.width || UNKNOWN_SIZE.width;
  const naturalHeight = size(raw.naturalHeight) || base.height || UNKNOWN_SIZE.height;
  const kind = MERMAID_KINDS.find((k) => k === raw.kind);
  return { ...base, width: base.width || naturalWidth, height: base.height || naturalHeight, code: raw.code, ...(kind ? { kind } : {}), naturalWidth, naturalHeight };
}
