// A text being written in the Mermaid editor and not yet put into the drawing, as the app keeps it with the
// drawing's work (main/works.ts: `appState.mermaidDraft` of the work's drawing.konai) — an app that dies leaves it,
// and the editor is there again with it when the work is opened. Never in a file of the person's: scene.ts reads none.
// See docs/superpowers/specs/2026-12-31-mermaid-stage2-design.md §6. Pure.
import type { DrawElement } from './types.ts';

export interface MermaidDraft {
  /** The diagram that is changed; none: a new one. */
  element?: string;
  text: string;
  /** The text the editor was opened with. */
  from: string;
}

/** `v` (of a work's drawing) when it is one; else null. */
export function readMermaidDraft(v: unknown): MermaidDraft | null {
  if (!v || typeof v !== 'object' || !('text' in v) || !('from' in v) || typeof v.text !== 'string' || typeof v.from !== 'string') return null;
  return { ...('element' in v && typeof v.element === 'string' ? { element: v.element } : {}), text: v.text, from: v.from };
}

/** A text as a text box has it. */
const lines = (text: string): string => text.replace(/\r\n?/g, '\n');

/**
 * The diagram among `elements` the text goes on as a change of: the one it was begun on, as long as that has the
 * text it was begun with. Null: a new diagram (the other was changed or taken away since: it is not written over).
 */
export function draftElement(draft: MermaidDraft, elements: readonly DrawElement[]): string | null {
  const el = elements.find((e) => e.id === draft.element);
  return el?.type === 'mermaid' && lines(el.code) === lines(draft.from) ? el.id : null;
}
