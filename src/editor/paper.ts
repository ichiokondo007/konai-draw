// 紙の色 (… menu): the drawing's paper colour — four colours by name and any other from the colour input. The
// colour is the drawing's own (kept in its file, drawn under everything, written into a PNG); it is no element
// and not part of undo, as a theme's paper is not.
import { PAPER_COLORS, paperColor } from '../core/look.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

export function installPaper(editor: Editor): void {
  const { state, canvas } = editor;
  const root = $('paper');
  const colors = $('paper-colors');
  const custom = $<HTMLInputElement>('paper-custom');

  function show() {
    const now = state.background.toLowerCase();
    for (const b of colors.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.color === now));
    if (document.activeElement !== custom) custom.value = paperColor(now) ?? '#ffffff';
  }
  function set(color: string | null) {
    if (!color || color === state.background) return;
    state.background = color;
    // The drawing changed (its file holds the paper), though no element did.
    editor.markChanged();
    editor.scheduleAutosave();
    editor.updateTitle();
    editor.requestDraw();
    show();
  }
  function close() {
    if (root.hidden) return;
    root.hidden = true;
    canvas.focus();
  }

  colors.replaceChildren(...PAPER_COLORS.map((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.color = p.color;
    b.dataset.tip = `${p.name} ${p.color.toUpperCase()}`;
    b.textContent = p.name;
    b.style.background = p.color;
    b.addEventListener('click', () => set(p.color));
    return b;
  }));
  custom.addEventListener('input', () => set(paperColor(custom.value)));
  $('paper-close').addEventListener('click', close);
  // Keys typed here are the window's own; Escape closes it.
  root.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });

  editor.openPaper = () => {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    root.hidden = false;
    show();
    colors.querySelector<HTMLElement>('button[aria-pressed="true"]')?.focus();
  };
}
