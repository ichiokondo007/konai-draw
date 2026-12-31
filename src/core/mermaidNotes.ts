// What is said of a Mermaid text that cannot be drawn: to an agent (the mermaid operation's refusal, the warnings)
// in its words. Pure. Mermaid is to be read first (mermaidEngine.ts): until then nothing is said.
import { renderMermaid } from './mermaidEngine.ts';
import type { MermaidFailure } from './mermaidEngine.ts';
import type { DrawElement } from './types.ts';

/** The first words of the texts that are drawn. */
export const MERMAID_HEADS = 'flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram, classDiagram';

/** Why the text is not drawn: with its line and column where Mermaid says them. */
export function unreadable(f: MermaidFailure): string {
  if (f.code === 'unsupported') return f.type ? `${f.type} is not drawn yet (${MERMAID_HEADS} are)` : `the text begins with none of ${MERMAID_HEADS}`;
  const at = [f.line === undefined ? '' : `line ${f.line}`, f.column === undefined ? '' : `column ${f.column}`].filter(Boolean).join(', ');
  return `${at ? `${at}: ` : ''}${f.reason}`;
}

/** A warning for each Mermaid diagram among these whose text cannot be drawn: a frame with the reason stands in its place. */
export function undrawnMermaid(elements: Iterable<DrawElement>): string[] {
  const out: string[] = [];
  for (const el of elements) {
    if (el.type !== 'mermaid') continue;
    const drawn = renderMermaid(el.code);
    if (drawn.ok || drawn.code === 'not-loaded') continue;
    out.push(`mermaid not drawn: ${el.key ?? el.id}: ${unreadable(drawn)} — give its text again, mended: {op:"mermaid", key:"${el.key ?? el.id}", text}`);
  }
  return out;
}
