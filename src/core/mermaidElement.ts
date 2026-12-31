// The Mermaid element: a diagram kept as its text (`code`), drawn by core/mermaidEngine.ts and mermaidParts.ts.
// What it is in a file, and how one is made. Pure, and free of Mermaid itself: files are read without it.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §4.
import { newElement } from './elements.ts';
import type { Rng } from './elements.ts';
import type { ElementBase, MermaidElement } from './types.ts';

/** The kinds of diagram that are drawn. */
export const MERMAID_KINDS = ['flowchart', 'sequence', 'er', 'mindmap', 'state', 'class'] as const;
export type MermaidKind = (typeof MERMAID_KINDS)[number];

/** The box of a diagram whose file gives it no size. */
const UNKNOWN_SIZE = { width: 320, height: 200 };

/** A diagram at x, y, as big as it is drawn at 1:1 (`drawn`: what renderMermaid says of `code`). */
export function createMermaidElement(
  code: string, drawn: { kind: MermaidKind; width: number; height: number }, x: number, y: number, rng: Rng = Math.random,
): MermaidElement {
  const { kind, width, height } = drawn;
  return { ...newElement('mermaid', x, y, {}, rng), width, height, code, kind, naturalWidth: width, naturalHeight: height };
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
