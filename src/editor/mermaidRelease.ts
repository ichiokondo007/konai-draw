// A Mermaid diagram released from its right-click menu: asked once, then its boxes, lines and texts take its place,
// chosen, as one undo step. How it is done is core/mermaidRelease.ts's, through the operations entry point.
import { loadMermaid, renderMermaid } from '../core/mermaidEngine.ts';
import { releasedWords, unreadableWords } from '../core/mermaidNotes.ts';
import type { MermaidElement } from '../core/types.ts';
import type { Editor } from './editor.ts';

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
    const drawn = renderMermaid(el.code);
    if (!drawn.ok) {
      editor.toast(`解除できません。${unreadableWords(drawn)}`);
      return;
    }
    const anew = drawn.kind !== 'state' && drawn.kind !== 'class';
    if (api && !(await editor.ask(() => api.confirmMermaid(anew ? 'release-anew' : 'release')))) return;
    if (!element(id)) return;
    const r = editor.applyOps([{ op: 'mermaid', key: id, release: true }]);
    if (!r.ok) {
      editor.toast(`解除できませんでした: ${r.error}`);
      return;
    }
    editor.select(r.ids);
    editor.updateUi();
    editor.requestDraw();
    editor.toast(releasedWords(r.warnings));
  };
}
