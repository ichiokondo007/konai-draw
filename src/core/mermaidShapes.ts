// A Mermaid text as konai's own shapes: the operation that draws it as ordinary boxes and lines, laid out konai's
// way — a flowchart as a diagram (mermaid.ts reads it), a sequenceDiagram, an erDiagram or a mindmap by its kind
// (mermaidKinds.ts). For releasing a Mermaid diagram (mermaidRelease.ts). Not what
// places one: that keeps the text as one element, drawn by Mermaid. Pure, no DOM.
import { MAX_MERMAID_TEXT, parseMermaid } from './mermaid.ts';
import { parseMermaidKind } from './mermaidKinds.ts';

/** `op`: for applyOps, a place (x, y) still to be added where one is wanted. `notes`: what the text says that is left out. `names`: what the text calls its things → their keys, where the picture does not tell (a mind map). */
export type MermaidShapes = { ok: true; op: Record<string, unknown>; notes: string[]; names?: [string, string][] } | { ok: false; error: string };

export function mermaidShapes(text: string): MermaidShapes {
  if (text.length > MAX_MERMAID_TEXT) return { ok: false, error: `the text is at most ${MAX_MERMAID_TEXT} characters` };
  const kind = parseMermaidKind(text);
  if (kind) return kind;
  const flow = parseMermaid(text);
  return flow.ok ? { ok: true, op: { ...flow.diagram, op: 'diagram' }, notes: flow.notes } : flow;
}
