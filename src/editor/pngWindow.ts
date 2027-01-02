// What a PNG is to hold, asked before its file is (PNG で書き出し…, and PNG として保存… of a selection): the picture
// alone, or the drawing with it — which whoever gets the file can then open and change. Asked every time, and the
// picture alone is what is chosen as the window comes: nothing is handed on that was not asked for (issue #95).
// A drawing with a blur in it goes in no picture (what the blur hides would go with it): that choice cannot be
// made then, and the window says why. It gives the choice back; what is written is the caller's (files.ts).
import { $ } from './editor.ts';
import type { Editor, PngBlur, PngHolds } from './editor.ts';

const WHY_NOT: Readonly<Record<Exclude<PngBlur, 'none'>, string>> = {
  there: 'ぼかしがあるので選べません（ぼかす前の中身まで渡ってしまうため）',
  unchosen: 'この図には、選んでいないぼかしがあるので選べません（ぼかしのある図は、一部だけでも入れません）',
};

export function installPngWindow(editor: Editor): void {
  const { canvas } = editor;
  const root = $('png-window');
  const backdrop = $('png-backdrop');
  const picture = $<HTMLInputElement>('png-picture');
  const drawing = $<HTMLInputElement>('png-drawing');
  const why = $('png-why');
  /** Who waits for the choice. */
  let settle: ((holds: PngHolds | null) => void) | null = null;

  function finish(holds: PngHolds | null) {
    if (root.hidden) return;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', outsideKey, true);
    canvas.focus();
    editor.updateUi();
    const done = settle;
    settle = null;
    done?.(holds);
  }
  const cancel = () => finish(null);
  const choose = () => finish(drawing.checked && !drawing.disabled ? 'drawing' : 'picture');

  /** What Tab goes through: ×, the choice (the one chosen: the arrows go between the two), the buttons. */
  const stops = (): HTMLElement[] => [...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input:checked')];
  const goRound = (e: KeyboardEvent) => {
    const all = stops(), at = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[at < 0 ? (e.shiftKey ? all.length - 1 : 0) : (at + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
  };

  /** A key pressed with the focus outside the window: Esc is still heard, Tab comes back into it, nothing else is heard. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Tab') goRound(e);
  }

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') return goRound(e);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      // (On a button, Enter is that button's.)
      e.preventDefault();
      choose();
    }
  });
  $('png-run').addEventListener('click', choose);
  $('png-cancel').addEventListener('click', cancel);
  $('png-close').addEventListener('click', cancel);
  backdrop.addEventListener('pointerdown', cancel);

  editor.pickPngHolds = (part, blur) => {
    if (!root.hidden) return Promise.resolve(null);
    $('png-title').textContent = part ? '選んだものを PNG で保存' : 'PNG で書き出し';
    picture.checked = true;
    drawing.disabled = blur !== 'none';
    why.textContent = blur === 'none' ? '' : WHY_NOT[blur];
    why.hidden = blur === 'none';
    root.hidden = false;
    backdrop.hidden = false;
    window.addEventListener('keydown', outsideKey, true);
    editor.updateUi();
    picture.focus();
    return new Promise((resolve) => { settle = resolve; });
  };
  editor.closePngWindow = cancel;
  editor.pngWindowShown = () => !root.hidden;
}
