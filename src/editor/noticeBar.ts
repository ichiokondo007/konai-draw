// The bar that tells of changes that were not saved the time before (docs/architecture.md §5.10.2): a file was
// opened with them ("前回、保存されなかった変更を戻しました" — with 保存済みの中身に戻す), or it was opened as it is
// now and they are a draft from here on (with その下書きを開く), or they came as a draft, their file not with them.
// It stays — a message that goes by itself after a few seconds is missed, and then nothing says that the drawing
// holds more than its file —, until 閉じる, until another drawing comes into the window, or (the first kind) until
// something is drawn or the drawing is saved: from then on it is the person's drawing as any other.
// It takes no focus as it comes: the drawing is drawn in at once. With the focus on one of its buttons, keys are
// the bar's own (Enter and Space press the button, Esc closes the bar) and never the drawing's (keyboard.ts).
import { $ } from './editor.ts';
import type { Editor, Notice } from './editor.ts';

export function installNoticeBar(editor: Editor): void {
  const { state, canvas } = editor;
  const root = $('notice-bar'), words = $('notice-words'), actions = $('notice-actions');
  /** What is shown: its kind, and `state.edits` when it came (null: nothing is shown). */
  let shown: { kind: Notice['kind']; untilChanged: boolean; edits: number } | null = null;

  /** The messages that go by themselves (the toast) lie under the bar, not over it. */
  const place = () => document.documentElement.style.setProperty('--notice-height', root.hidden ? '0px' : `${Math.ceil(root.getBoundingClientRect().height) + 8}px`);

  function hide() {
    if (!shown) return;
    const inside = root.contains(document.activeElement);
    shown = null;
    root.hidden = true;
    delete root.dataset.kind;
    actions.replaceChildren();
    place();
    if (inside) canvas.focus();
  }

  function show(notice: Notice) {
    shown = { kind: notice.kind, untilChanged: notice.untilChanged === true, edits: state.edits };
    words.textContent = notice.text;
    root.dataset.kind = notice.kind;
    actions.replaceChildren(...(notice.actions ?? []).map(({ id, label, run }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.dataset.notice = id;
      // (The focus goes back to the drawing: left on the button, the keys would stay the bar's — after a question
      // that was cancelled, until the canvas is pressed.)
      button.addEventListener('click', () => { canvas.focus(); void Promise.resolve().then(run).catch(() => undefined); });
      return button;
    }));
    root.hidden = false;
    place();
  }

  /** What the bar speaks of is over: something was drawn, or the drawing is saved. */
  function watch() {
    if (shown?.untilChanged && (state.edits !== shown.edits || !state.dirty)) hide();
  }

  $('notice-close').addEventListener('click', hide);
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    hide();
  });
  window.addEventListener('resize', place);

  editor.showNotice = show;
  editor.hideNotice = hide;
  editor.watchNotice = watch;
}
