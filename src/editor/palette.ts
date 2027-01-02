// The colour palette beside the style panel: Infographic Pastel's eight colours in five steps, and the way a
// click colours (one colour, or a container / card / badge / icon set). A click colours the selection, and the
// next element, as the style panel does (see editor.applyStyles).
import { STYLE_SECTIONS } from '../core/elements.ts';
import { cellsScheme, rangeOf, tableScheme } from '../core/table.ts';
import { FILLABLE_EFFECTS } from '../core/effects.ts';
import { PALETTE, PALETTE_MODES, paletteColor, paletteStyle } from '../core/palette.ts';
import type { PaletteMode } from '../core/palette.ts';
import type { ElementType } from '../core/types.ts';
import { $ } from './editor.ts';
import { elementTypeOf } from '../core/tools.ts';
import type { Editor } from './editor.ts';

/** What each way is called, and what it does, for its button and tooltip. */
const MODE_NAMES: Readonly<Record<PaletteMode, { name: string; tip: string }>> = {
  single: { name: '1色', tip: '1〜3 は背景、4〜5 は線の色' },
  container: { name: '外枠', tip: '背景 1・線 2（ベタ）' },
  card: { name: 'カード', tip: '背景 2・線 4（ベタ）' },
  badge: { name: 'バッジ', tip: '背景 4・線 4（ベタ）' },
  icon: { name: 'アイコン', tip: '背景 3・線 5（ベタ）' },
  pencil: { name: '色鉛筆', tip: '線なし・選んだ色の色鉛筆塗り（範囲を塗って目立たせるときに）' },
};

export function installPalette(editor: Editor): void {
  const { state, canvas } = editor;
  const panel = $('palette');
  const button = $('palette-button');
  const modes = $('palette-modes');
  const grid = $('palette-grid');

  for (const mode of PALETTE_MODES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.mode = mode;
    b.textContent = MODE_NAMES[mode].name;
    b.dataset.tip = MODE_NAMES[mode].tip;
    b.addEventListener('click', () => {
      state.paletteMode = mode;
      editor.savePrefs();
      show();
      canvas.focus();
    });
    modes.append(b);
  }
  for (const hue of PALETTE.hues) {
    const row = document.createElement('div');
    row.className = 'palette-row';
    const label = document.createElement('div');
    label.className = 'palette-name';
    const en = document.createElement('span');
    en.textContent = hue.name;
    const ja = document.createElement('small');
    ja.textContent = hue.label;
    label.append(en, ja);
    row.append(label);
    hue.levels.forEach((color, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'palette-swatch';
      b.dataset.hue = hue.id;
      b.dataset.level = String(i + 1);
      b.style.background = color;
      b.dataset.tip = `${hue.name} Lv${i + 1} ${color.toUpperCase()}`;
      b.setAttribute('aria-label', `${hue.label} ${i + 1}`);
      b.addEventListener('click', () => pick(hue.id, i + 1));
      row.append(b);
    });
    grid.append(row);
  }

  /** The kinds a click goes to: the selection, else the tool's kind (none for the selection tool: shapes). */
  function targets(): ElementType[] {
    const sel = editor.selected();
    if (sel.length) return sel.map((el) => el.type);
    const tool = state.tool;
    return tool === 'selection' || tool === 'hand' || tool === 'eraser' || tool === 'fill' ? ['rectangle'] : [elementTypeOf(tool)];
    // (The fill tool is handled before this is asked; see pick.)
  }

  function pick(hue: string, level: number) {
    canvas.focus();
    // The fill tool with nothing selected takes one colour (its next fill's): the clicked one, or a set's background.
    if (state.tool === 'fill' && !state.selectedIds.size) {
      const color = paletteColor(state.paletteMode, hue, level);
      if (color) editor.applyStyles({ strokeColor: color });
      return;
    }
    // Tables alone: the chosen cells take the colour, or, with none chosen, the header cells and the lines (see
    // tableScheme). One undo step.
    const chosen = editor.selected();
    if (chosen.length && chosen.every((el) => el.type === 'table')) {
      const cells = state.cellSelection;
      const next = state.elements.map((el) => {
        if (el.type !== 'table' || !state.selectedIds.has(el.id)) return el;
        const done = cells?.id === el.id ? cellsScheme(el, rangeOf(cells.anchor, cells.focus), state.paletteMode, hue, level, editor.measure) : tableScheme(el, state.paletteMode, hue, level, editor.measure);
        return done ?? el;
      });
      if (next.some((el, i) => el !== state.elements[i])) {
        editor.setElements(next);
        editor.commit();
      }
      editor.updateUi();
      editor.requestDraw();
      return;
    }
    const kinds = targets();
    const sections = (t: ElementType) => STYLE_SECTIONS[t] ?? [];
    // Pictures and blurs take no colour: nothing to do (not even the next shapes' style).
    if (!kinds.some((t) => sections(t).includes('strokeColor') || sections(t).includes('backgroundColor'))) return;
    // An effect without closed marks (a tick, focus lines) has no background to take: its colour goes to the line.
    const sel = editor.selected();
    const hasBackground = sel.length
      ? sel.some((el) => sections(el.type).includes('backgroundColor') && (el.type !== 'effect' || FILLABLE_EFFECTS.has(el.kind)))
      : state.tool === 'effect' ? FILLABLE_EFFECTS.has(state.currentEffectKind) : kinds.some((t) => sections(t).includes('backgroundColor'));
    editor.applyStyles(paletteStyle(state.paletteMode, hue, level, hasBackground));
  }

  function show() {
    panel.hidden = !state.paletteOpen;
    button.setAttribute('aria-pressed', String(state.paletteOpen));
    for (const b of modes.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === state.paletteMode));
  }

  function toggle(open: boolean) {
    state.paletteOpen = open;
    editor.savePrefs();
    show();
    editor.placeWindows();
    // (The draw looks at what is chosen: the window may lie over it — navigator.ts.)
    editor.requestDraw();
    canvas.focus();
  }
  button.addEventListener('click', () => toggle(!state.paletteOpen));
  panel.querySelector('.float-close')?.addEventListener('click', () => toggle(false));

  editor.showPalette = show;
}
