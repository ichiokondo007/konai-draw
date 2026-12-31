// A Mermaid diagram released from its right-click menu: asked once, then its boxes, lines and texts take its place,
// chosen, as one undo step. How it is done is core/mermaidRelease.ts's, through the operations entry point.
import { loadMermaid, renderMermaid } from '../core/mermaidEngine.ts';
import { mermaidSet } from '../core/mermaidElement.ts';
import { releasedWords, unreleasedWords } from '../core/mermaidNotes.ts';
import { isLinear } from '../core/bindings.ts';
import type { DrawElement, LinearElement, MermaidElement } from '../core/types.ts';
import type { Editor } from './editor.ts';

/** A line from outside as a person knows it: by its label, else by what is at its other end; '' when neither says a word. */
function lineSaid(line: LinearElement, diagram: string, elements: readonly DrawElement[]): string {
  const short = (s: string): string => `「${s.split('\n')[0].slice(0, 20)}」`;
  if (line.label) return `${short(line.label)}の線`;
  const at = [line.startBinding, line.endBinding].find((b) => b && b.elementId !== diagram)?.elementId, other = elements.find((e) => e.id === at);
  const words = !other ? '' : other.type === 'text' || other.type === 'note' ? other.text : 'labels' in other && other.labels ? Object.values(other.labels)[0] ?? '' : '';
  return words ? `${short(words)}との線` : '';
}

export function installMermaidRelease(editor: Editor): void {
  const { state, api } = editor;
  const element = (id: string): MermaidElement | null => state.elements.find((el): el is MermaidElement => el.id === id && el.type === 'mermaid') ?? null;

  editor.releaseMermaid = async (id) => {
    const el = element(id);
    if (!el || editor.asking()) return;
    try {
      await loadMermaid([el.code]);
    } catch {
      // (Said below: the text cannot be drawn.)
    }
    // One that cannot be drawn is not asked about: it stays as it is.
    const drawn = renderMermaid(el.code, mermaidSet(el));
    if (!drawn.ok) {
      editor.toast(unreleasedWords(drawn));
      return;
    }
    const anew = drawn.kind !== 'state' && drawn.kind !== 'class';
    if (api && !(await editor.ask(() => api.confirmMermaid(anew ? 'release-anew' : 'release')))) return;
    if (!element(id)) return;
    const outside = state.elements.filter((e): e is LinearElement => isLinear(e) && [e.startBinding, e.endBinding].some((b) => b?.elementId === id)).map((e) => lineSaid(e, id, state.elements));
    const r = editor.applyOps([{ op: 'mermaid', key: id, release: true }]);
    if (!r.ok) {
      editor.toast(unreleasedWords(r.error));
      return;
    }
    editor.select(r.ids);
    editor.updateUi();
    editor.requestDraw();
    // (Drawn konai's way it may be larger than it was: all of it is to be seen.)
    editor.reveal(r.ids);
    editor.toast(releasedWords(r.warnings, outside));
  };
}
