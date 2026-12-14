// The 配置 section of the style panel: align (6 ways), distribute (left–right, up–down) and fixed spacing of the
// chosen units, and 自動 (auto layout by the lines that connect them; see core/autoLayout.ts), through the
// operations entry point (one undo step each; see core/layout.ts). The gap and its direction are remembered in
// the preferences.
import { MAX_LAYOUT_GAP, layoutTargets } from '../core/layout.ts';
import type { AlignTo, Direction } from '../core/layout.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

const NO_ROOM = '均等に並べる余白がありません（重なってしまいます）';
const BAD_GAP = `間隔は 0〜${MAX_LAYOUT_GAP} の数で入れてください`;
const NO_AUTO = '自動で並べられませんでした';

const isAlign = (v: unknown): v is AlignTo => v === 'left' || v === 'center' || v === 'right' || v === 'top' || v === 'middle' || v === 'bottom';
const isDirection = (v: unknown): v is Direction => v === 'horizontal' || v === 'vertical';

export function installLayoutTools(editor: Editor): void {
  const { state, canvas } = editor;
  const section = $('style-panel').querySelector('[data-section="layout"]');
  const gapInput = $<HTMLInputElement>('layout-gap');

  /** The things laid out: the chosen units (a group is one), inside the entered group when there is one. */
  const targets = () => layoutTargets(state.elements, state.selectedIds, state.editingGroupId);
  const within = () => (state.editingGroupId !== null ? { within: state.editingGroupId } : {});

  function run(op: Record<string, unknown>, failed: string) {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    const r = editor.applyOps([{ ...op, ids: [...state.selectedIds], ...within() }]);
    if (!r.ok) editor.toast(failed);
    editor.updateUi();
    editor.requestDraw();
  }

  /** The gap typed, or null when it is not a number from 0 to MAX_LAYOUT_GAP. */
  function typedGap(): number | null {
    const v = gapInput.valueAsNumber;
    return Number.isFinite(v) && v >= 0 && v <= MAX_LAYOUT_GAP ? v : null;
  }

  section?.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button') : null;
    if (!(btn instanceof HTMLButtonElement) || btn.disabled) return;
    const { align, distribute, spaceDir, autoLayout } = btn.dataset;
    if (isAlign(align)) run({ op: 'align', to: align }, '揃えられませんでした');
    // A person's drawing stands where it belongs, so frames are read from where things are.
    else if (autoLayout === 'TB' || autoLayout === 'LR') run({ op: 'layout', direction: autoLayout, frames: 'auto' }, NO_AUTO);
    else if (isDirection(distribute)) run({ op: 'distribute', direction: distribute }, NO_ROOM);
    else if (isDirection(spaceDir)) {
      state.layoutDirection = spaceDir;
      editor.savePrefs();
      editor.updateUi();
    } else if (btn.id === 'layout-apply') {
      const gap = typedGap();
      if (gap === null) {
        editor.toast(BAD_GAP);
        return;
      }
      run({ op: 'space', direction: state.layoutDirection, gap }, '並べられませんでした');
    }
    // Keys go back to the canvas, except after picking the direction (the gap may be typed next).
    if (!spaceDir) canvas.focus();
  });

  // A gap typed is remembered once it is a good one; Enter applies it.
  gapInput.addEventListener('change', () => {
    const gap = typedGap();
    if (gap === null) return;
    state.layoutGap = gap;
    editor.savePrefs();
  });
  gapInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    gapInput.dispatchEvent(new Event('change'));
    $('layout-apply').click();
  });

  /** Called by the panel when it updates: how many things there are decides what can be pressed. */
  editor.layoutCount = () => targets().length;
}
