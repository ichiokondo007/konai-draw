// The style panel: showing what is picked, applying colours, lines and fonts, and building the swatches.
import { DEFAULT_STYLE, canDropStroke, measureText, STYLE_SECTIONS, styleFor } from '../core/elements.ts';
import { DEFAULT_FONT, FONTS, fontStack } from '../core/fonts.ts';
import { listedFonts } from '../core/settings.ts';
import { CORNER_SLIDER_MAX, cornerPatch, cornerRadiusOf, hasCorners, hasFill, readFillAngle, readFillDensity, withCorner, USUAL_FILL_ANGLE } from '../core/look.ts';
import { DEFAULT_LABEL_SIZE, DEFAULT_LINE_LABEL_SIZE, canHoldLabels } from '../core/labels.ts';
import type { LabeledElement } from '../core/labels.ts';
import { createContextMenu } from '../contextMenu.ts';
import { keepTurnedCorner } from '../core/rotate.ts';
import { applyStyleTo } from '../core/clipboard.ts';
import { mermaidWrites, shownMermaid, wordsShown } from '../core/mermaidLook.ts';
import type { MermaidWrites } from '../core/mermaidLook.ts';
import { NOTE_COLORS, fitNote, readNoteStyle } from '../core/wrap.ts';
import { readBlurStyle } from '../core/blur.ts';
import { readBlockArrowStyle } from '../core/blockArrow.ts';
import { formToast, isFreeshapeForm, readFreeshapeStyle } from '../core/freeshapeForm.ts';
import { readPenStyle } from '../core/pen.ts';
import { readBraceStyle } from '../core/brace.ts';
import { isShaped, readLineStyle, unshaped } from '../core/route.ts';
import { isArrowhead } from '../core/arrowheads.ts';
import { FILLABLE_EFFECTS } from '../core/effects.ts';
import { HIGHLIGHT_COLORS, readHighlightStyle } from '../core/highlight.ts';
import { FILL_COLORS, readFillToolStyle } from '../core/fill.ts';
import { elementTypeOf, isShapeTool } from '../core/tools.ts';
import type { ShapeTool } from '../core/tools.ts';
import type { DrawElement, ElementStyle, ElementType, FillDensity, LinearElement, StyleProp, StylePatch, TableCell, TableElement } from '../core/types.ts';
import { TABLE_FONT_SIZE, cellFont, fitTable, rangeOf, tableBackground, tableBackgroundShown, updateCells } from '../core/table.ts';
import { $ } from './editor.ts';
import type { ColorProp, Editor } from './editor.ts';

export const STYLE_KEYS: readonly (keyof ElementStyle)[] = keysOf(DEFAULT_STYLE);
const isStyleProp = (v: unknown): v is StyleProp => v === 'fontFamily' || v === 'mode' || v === 'strength' || v === 'double' || v === 'tolerance' || v === 'form' || v === 'roundCorners' || v === 'smooth' || v === 'direction' || v === 'route' || v === 'corners' || v === 'startArrowhead' || v === 'endArrowhead' || v === 'arrowheadSize' || v === 'labelSize' || v === 'labelSide' || v === 'cellAlign' || v === 'cellBold' || v === 'cellItalic' || v === 'tableHeader' || STYLE_KEYS.some((k) => k === v);
/** The fields only a blur has: its way and its strength. */
const isBlurProp = (prop: StyleProp): prop is 'mode' | 'strength' => prop === 'mode' || prop === 'strength';

/** The keys of a style object. Boundary: Object.keys only knows they are strings. */
function keysOf(style: Readonly<ElementStyle>): (keyof ElementStyle)[] {
  return Object.keys(style) as (keyof ElementStyle)[];
}

/** The line colours; なし (transparent) is shown for shapes only (see updateUi). */
const STROKE_COLORS = ['transparent', '#1e1e1e', '#e03131', '#2f9e44', '#1971c2', '#f08c00'];
const BACKGROUND_COLORS = ['transparent', '#ffc9c9', '#b2f2bb', '#a5d8ff', '#ffec99'];
const COLOR_NAMES: Partial<Record<string, string>> = {
  '#1e1e1e': '黒', '#e03131': '赤', '#2f9e44': '緑', '#1971c2': '青', '#f08c00': 'オレンジ',
  transparent: 'なし', '#ffc9c9': 'うすい赤', '#b2f2bb': 'うすい緑', '#a5d8ff': 'うすい青', '#ffec99': 'うすい黄',
};
/** What the shapes button says for each shape: its name, and its keys. */
const SHAPE_NAMES: Readonly<Record<ShapeTool, { name: string; keys: string; number: string }>> = {
  rectangle: { name: '四角', keys: 'R または 2', number: '2' },
  diamond: { name: 'ひし形', keys: 'D または 3', number: '3' },
  circle: { name: '正円', keys: '', number: '' },
  ellipse: { name: '楕円', keys: 'O または 4', number: '4' },
  triangle: { name: '三角形', keys: '', number: '' },
  blockArrow: { name: 'ブロック矢印', keys: '', number: '' },
  freeshape: { name: '自由図形', keys: '', number: '' },
  brace: { name: '括弧', keys: '', number: '' },
};

/** The paper colours by name (two are shape colours too, named differently there). */
const NOTE_COLOR_NAMES: Partial<Record<string, string>> = {
  '#ffd43b': '黄', '#fcc2d7': 'ピンク', '#b2f2bb': '緑', '#a5d8ff': '水色', '#ffd8a8': 'オレンジ',
};

/** The highlighter colours by name. */
const HIGHLIGHT_COLOR_NAMES: Partial<Record<string, string>> = {
  '#ffd43b': '黄', '#8ce99a': '緑', '#74c0fc': '青', '#faa2c1': 'ピンク', '#ffc078': 'オレンジ',
};

/** The fill colours by name. */
const FILL_COLOR_NAMES: Partial<Record<string, string>> = {
  '#4dabf7': '青', '#ff8787': '赤', '#69db7c': '緑', '#ffd43b': '黄', '#adb5bd': '灰',
};

/** The rows the fill tool's panel shows: its colour and its tolerance. */
const FILL_SECTIONS: readonly string[] = ['strokeColor', 'tolerance'];

/**
 * Which colours and widths the panel offers: a note's papers, the highlighter's colours and widths, the fill
 * tool's colours, or the shapes' (and a mix of kinds). Rows marked data-palette show for the palettes they list.
 */
type Palette = 'shape' | 'note' | 'highlight' | 'fill';

/** The first element under `root` matching `selector`; it must be there. */
function child(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) throw new Error(`${selector} is missing from the page`);
  return el;
}

/** The HTML elements under `root` matching `selector`. */
const allIn = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll(selector)].filter((el) => el instanceof HTMLElement);

export function buildSwatches(editor: Editor): void {
  const { panel } = editor;
  const fill = (selector: string, colors: readonly string[], names: Partial<Record<string, string>>) => {
    const row = child(panel, selector);
    for (const color of colors) {
      const btn = document.createElement('button');
      const name = names[color] ?? '';
      btn.dataset.value = color;
      btn.dataset.tip = name;
      btn.setAttribute('aria-label', name);
      if (color === 'transparent') btn.className = 'none';
      else btn.style.background = color;
      row.append(btn);
    }
  };
  fill('.swatches[data-prop="strokeColor"][data-palette~="shape"]', STROKE_COLORS, COLOR_NAMES);
  fill('.swatches[data-prop="strokeColor"][data-palette~="highlight"]', HIGHLIGHT_COLORS, HIGHLIGHT_COLOR_NAMES);
  fill('.swatches[data-prop="strokeColor"][data-palette="fill"]', FILL_COLORS, FILL_COLOR_NAMES);
  fill('.swatches[data-prop="backgroundColor"][data-palette="shape"]', BACKGROUND_COLORS, COLOR_NAMES);
  fill('.swatches[data-prop="backgroundColor"][data-palette="note"]', NOTE_COLORS, NOTE_COLOR_NAMES);
}

/** What each font in the font list writes, to show it: Latin, kana, a technical word and kanji. */
const FONT_SAMPLE = 'Aa あ API 認証';

/** The fields a palette set may carry, in the order they are set (the background before its fill). */
const PATCH_ORDER: readonly ('backgroundColor' | 'fillStyle' | 'strokeColor')[] = ['backgroundColor', 'fillStyle', 'strokeColor'];

export function installPanel(editor: Editor): void {
  const { state, panel, history, canvas } = editor;

  /** An element with the look the panel shows of it: a Mermaid diagram's boxes', of a theme too. */
  const shownLook = (el: DrawElement): DrawElement => (el.type === 'mermaid' ? shownMermaid(el) : el);
  /** What the texts of the selected Mermaid diagrams write themselves (as far as they are drawn). */
  function written(): MermaidWrites {
    const all = editor.selected().flatMap((el) => {
      const drawn = el.type === 'mermaid' ? editor.mermaids.get(el) : null;
      return drawn && drawn !== 'loading' && drawn.ok ? [mermaidWrites(drawn)] : [];
    });
    return { colour: all.some((w) => w.colour), fill: all.some((w) => w.fill), size: all.some((w) => w.size) };
  }

  /** The element types the style panel is for, and the style it shows. */
  function styleContext(): { types: ElementType[]; style: StylePatch } | null {
    const sel = editor.selected();
    // A lone table: its cells' look and colour as the chosen cell has them (the first cell when none is chosen).
    if (sel.length === 1 && sel[0].type === 'table') {
      const table = sel[0];
      const cells = state.cellSelection?.id === table.id ? state.cellSelection : null;
      const at = cells?.focus ?? { row: 0, col: 0 };
      const f = cellFont(table, at.row, at.col);
      const background = cells ? table.cells[at.row]?.[at.col]?.fill ?? 'transparent' : tableBackgroundShown(table);
      const tableHeader = table.header ? (table.headerColumn ? 'both' : 'row') : table.headerColumn ? 'column' : 'none';
      return { types: ['table'], style: { ...table, backgroundColor: background, cellAlign: f.align, cellBold: f.bold, cellItalic: f.italic, tableHeader } };
    }
    if (sel.length) return { types: [...new Set(sel.map((el) => el.type))], style: shownLook(sel[0]) };
    const tool = state.tool;
    if (tool === 'note') return { types: ['note'], style: state.currentNoteStyle };
    if (tool === 'blur') return { types: ['blur'], style: state.currentBlurStyle };
    if (tool === 'highlight') return { types: ['highlight'], style: state.currentHighlightStyle };
    // The fill tool's colour shows in the colour row; it has no element type of its own.
    if (tool === 'fill') return { types: [], style: { strokeColor: state.currentFillStyle.color, tolerance: state.currentFillStyle.tolerance } };
    const kind = tool === 'selection' || tool === 'hand' || tool === 'eraser' ? null : elementTypeOf(tool);
    if (kind && STYLE_SECTIONS[kind]) {
      // A tool that cannot draw なし shows the line it will draw (see styleFor).
      return { types: [kind], style: { ...styleFor(kind, state.currentStyle), fontFamily: state.currentFont, ...state.currentBlockArrowStyle, ...state.currentFreeshapeStyle, ...state.currentPenStyle, ...state.currentBraceStyle, ...state.currentLineStyle } };
    }
    return null;
  }

  /**
   * The panel is for notes alone (notes selected and nothing else, or the note tool with nothing selected) or for
   * highlights alone (likewise). It then shows the paper colours, or the highlighter's colours and widths, and what
   * is picked becomes the next note's, or the next highlight's, style; otherwise (shapes, or a mix of kinds) the
   * shapes' colours and next style.
   */
  function palette(): Palette {
    const sel = editor.selected();
    if (!sel.length && state.tool === 'fill') return 'fill';
    const only = (type: 'note' | 'highlight') => (sel.length ? sel.every((el) => el.type === type) : state.tool === type);
    return only('note') ? 'note' : only('highlight') ? 'highlight' : 'shape';
  }
  const forNotes = (): boolean => palette() === 'note';

  /** The element whose text (a shape's or line's) is being typed now, or null. */
  const typedIn = (): DrawElement | null => {
    const id = editor.editing?.label ? editor.editing.id : null;
    return id === null ? null : state.elements.find((el) => el.id === id) ?? null;
  };
  /** A shape or line, which can have a text of its own. */
  const holdsLabel = (el: DrawElement): el is LabeledElement | LinearElement => canHoldLabels(el) || el.type === 'line' || el.type === 'arrow';
  /** Whether `el` has a shape's or line's text the font and size go to: written, or being typed now. */
  const takesLabelStyle = (el: DrawElement): boolean => {
    if (typedIn()?.id === el.id) return holdsLabel(el);
    return (canHoldLabels(el) && !!el.labels) || ((el.type === 'line' || el.type === 'arrow') && !!el.label);
  };
  /** The elements the font and size go to: the one whose text is being typed, else the selection. */
  const textTargets = (): ReadonlySet<string> => {
    const typed = typedIn();
    return typed ? new Set([typed.id]) : state.selectedIds;
  };
  /** After the font or size changed: while a text is typed, its box follows and nothing is recorded yet. */
  const afterTextStyle = (changed: readonly DrawElement[], record: boolean) => {
    if (editor.resumeTyping(record)) {
      editor.requestDraw();
      return;
    }
    if (record && changed.length) {
      editor.commit();
      editor.refitText(changed);
    }
  };

  // The font: one button showing the font in use in its own letters; its list shows each font's sample, so fonts
  // that differ only in their Latin letters (konai-font) can be told apart.
  const fontButton = $('font-button');
  const fontMenuRoot = $('font-menu');
  const fontMenu = createContextMenu(fontMenuRoot, {
    onClose: () => {
      fontButton.setAttribute('aria-expanded', 'false');
      // Back to the text being typed, if one is.
      if (!editor.resumeTyping(true)) canvas.focus();
    },
  });
  const fontSample = (id: string, text: string): HTMLElement => {
    const span = document.createElement('span');
    span.className = 'font-sample';
    span.textContent = text;
    span.style.fontFamily = fontStack(id);
    return span;
  };
  /** The font the panel shows: the first selected text's, note's or label's, else the next text's or note's. */
  const shownFont = (): string => {
    const typed = typedIn();
    for (const el of typed ? [typed] : editor.selected()) {
      if (el.type === 'text' || el.type === 'note') return el.fontFamily;
      if ((holdsLabel(el) && takesLabelStyle(el)) || el.type === 'table' || el.type === 'mermaid') return el.labelFont ?? DEFAULT_FONT;
    }
    if (!state.selectedIds.size && state.tool === 'note') return state.currentNoteStyle.fontFamily;
    return state.currentFont;
  };
  fontButton.addEventListener('click', () => {
    const now = shownFont();
    // The fonts in the user's order, the hidden ones left out (see the 設定 window).
    const items = listedFonts(state.settingsLayer).map((f) => ({
      id: f.id, label: `${f.id === now ? '✓ ' : ''}${f.label}`, keys: '', enabled: true, run: () => applyFont(f.id), icon: fontSample(f.id, FONT_SAMPLE),
    }));
    // Below the button; the menu keeps itself on screen.
    const r = fontButton.getBoundingClientRect();
    fontMenu.open(items, r.left, r.bottom + 4);
    fontButton.setAttribute('aria-expanded', 'true');
  });

  function updateUi() {
    for (const btn of allIn(document, '#toolbar button[data-tool]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.tool === state.tool));
    }
    $('tool-lock').setAttribute('aria-pressed', String(state.toolLocked));
    updateShapeButton();
    $<HTMLButtonElement>('undo').disabled = !history.canUndo();
    $<HTMLButtonElement>('redo').disabled = !history.canRedo();
    $('zoom-reset').textContent = `${Math.round(state.view.zoom * 100)}%`;

    const context = styleContext();
    {
      const font = shownFont();
      const info = FONTS.find((f) => f.id === font) ?? FONTS[0];
      child(fontButton, '.font-sample').style.fontFamily = fontStack(info.id);
      child(fontButton, '.font-name').textContent = info.label;
      fontButton.dataset.tip = `フォント：${info.label}（${info.families.join(' + ')}）`;
    }
    panel.hidden = !context;
    if (!context) return;
    const shown = palette();
    const visible = new Set<string | undefined>(shown === 'fill' ? FILL_SECTIONS : context.types.flatMap((t) => STYLE_SECTIONS[t] ?? []));
    // Effects take a background only when they have closed marks (a heart, not a tick).
    if (context.types.length && context.types.every((t) => t === 'effect')) {
      const chosen = editor.selected();
      const fillable = chosen.length
        ? chosen.some((el) => el.type === 'effect' && FILLABLE_EFFECTS.has(el.kind))
        : FILLABLE_EFFECTS.has(state.currentEffectKind);
      if (!fillable) { visible.delete('backgroundColor'); visible.delete('fillStyle'); }
    }
    // The fill pattern only matters when there is a background colour.
    // (A Mermaid diagram's frames may have one of the theme, and what its text fills is filled the way picked.)
    const writes = written();
    const filledFrames = editor.selected().some((el) => el.type === 'mermaid' && (el.look?.frame?.backgroundColor ?? 'transparent') !== 'transparent');
    if (context.style.backgroundColor === 'transparent' && !writes.fill && !filledFrames) visible.delete('fillStyle');
    $('mermaid-hint').hidden = !writes.colour && !writes.size;
    $('mermaid-hint').textContent = `文に書いた${!writes.size ? '色' : writes.colour ? '色と大きさ' : '文字の大きさ'}はそのままです`;
    // A label's size, place and font: for a selection with text in it, and while a shape's or line's text is typed.
    const typed = typedIn();
    const labelled = [...editor.selected(), ...(typed && !state.selectedIds.has(typed.id) ? [typed] : [])].filter(takesLabelStyle);
    // (A diagram's words are laid out again by Mermaid: not before it is read.)
    const diagrams = editor.selected().filter((el) => el.type === 'mermaid'), waiting = diagrams.length > 0 && diagrams.every((el) => editor.mermaids.get(el) === 'loading');
    const tables = editor.selected().some((el) => el.type === 'table' || (el.type === 'mermaid' && !waiting));
    if (waiting && !editor.selected().some((el) => el.type === 'text' || el.type === 'note' || el.type === 'table')) visible.delete('fontFamily');
    if (!labelled.length && !tables) { visible.delete('labelSize'); visible.delete('labelSide'); }
    else if (!labelled.length) visible.delete('labelSide');
    else {
      visible.add('fontFamily');
      if (!labelled.some((el) => el.type === 'line' || el.type === 'arrow')) visible.delete('labelSide');
    }
    // The text size slider: for anything selected that has text (a text's or note's own size too).
    if (editor.selected().some((el) => el.type === 'text' || el.type === 'note')) visible.add('labelSize');
    const sizeShown = shownTextSize();
    if (sizeShown !== null && document.activeElement !== textSize) textSize.value = String(sizeShown);
    textSizeValue.textContent = textSize.value;
    // なし for the line: only when everything the panel is for is a shape (an arrow or a text would vanish).
    const lineNone = context.types.length > 0 && context.types.every(canDropStroke);
    for (const btn of allIn(panel, '.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="transparent"]')) btn.hidden = !lineNone;
    // A freeshape's corners only matter when it has corners: straight, or level and upright (any one selected,
    // whichever was selected first; else the next freeshape's form).
    const cornered = (form: unknown) => form === 'straight' || form === 'orthogonal';
    const selected = editor.selected();
    const hasCorners = selected.length ? selected.some((el) => el.type === 'freeshape' && cornered(el.form)) : cornered(context.style.form);
    if (!hasCorners) visible.delete('roundCorners');
    // How a curve's points are changed, said while one is selected alone.
    const lone = selected.length === 1 ? selected[0] : null;
    $('outline-hint').hidden = !(lone?.type === 'freeshape' && lone.form === 'curve');
    $('curve-hint').hidden = !((lone?.type === 'line' || lone?.type === 'arrow') && lone.route === 'curve');
    // A line's corners: an elbow's, or a straight line's with waypoints; for the next line, unless a curve.
    // Arrowheads are a drawn line's own (not a next style).
    const turns = selected.length
      ? selected.some((el) => (el.type === 'line' || el.type === 'arrow') && (el.route === 'elbow' || (el.route === 'straight' && el.points.length > 2)))
      : context.style.route === 'elbow' || context.style.route === 'straight';
    if (!turns) visible.delete('corners');
    if (!selected.length) { visible.delete('startArrowhead'); visible.delete('endArrowhead'); }
    // The arrowheads' size: when a selected line has one, or for the next arrow (it starts with one).
    const headed = selected.length
      ? selected.some((el) => (el.type === 'line' || el.type === 'arrow') && (el.startArrowhead || el.endArrowhead))
      : state.tool === 'arrow';
    if (!headed) visible.delete('arrowheadSize');
    // 配置: for two or more things (a group is one); 均等 for three or more.
    const things = editor.layoutCount();
    if (things >= 2) visible.add('layout');
    for (const btn of allIn(panel, '[data-distribute]')) if (btn instanceof HTMLButtonElement) btn.disabled = things < 3;
    for (const btn of allIn(panel, '[data-space-dir]')) btn.setAttribute('aria-pressed', String(btn.dataset.spaceDir === state.layoutDirection));
    const gapInput = $<HTMLInputElement>('layout-gap');
    if (document.activeElement !== gapInput) gapInput.value = String(state.layoutGap);
    // 形: when everything chosen is a box shape; the shape they share is marked.
    const shape = editor.shapeChoice();
    if (shape !== null) visible.add('shape');
    for (const btn of allIn(panel, '[data-shape-name]')) btn.setAttribute('aria-pressed', String(btn.dataset.shapeName === shape));
    // A triangle's direction: under the shapes, while everything chosen is a triangle.
    $('triangle-direction-row').hidden = shape !== 'triangle';
    // A triangle's corners are always sharp: no 角 for triangles alone (chosen, or the next one).
    if (shape === 'triangle' || (!selected.length && state.tool === 'triangle')) visible.delete('rounded');
    const facing = new Set<string | null>(selected.map((el) => (el.type === 'rectangle' ? el.direction ?? 'up' : null)));
    for (const btn of allIn(panel, '#triangle-direction-row [data-direction]')) btn.setAttribute('aria-pressed', String(facing.size === 1 && facing.has(btn.dataset.direction ?? '')));
    for (const section of panel.querySelectorAll('section')) {
      section.hidden = !visible.has(section.dataset.section);
    }
    for (const row of allIn(panel, '[data-palette]')) row.hidden = !(row.dataset.palette ?? '').split(' ').includes(shown);
    // A heading named differently for notes (the line colour is a note's text colour), highlights and fills.
    for (const h of allIn(panel, 'h3[data-note-label], h3[data-highlight-label], h3[data-fill-label]')) {
      h.dataset.label ??= h.textContent ?? '';
      const alt = shown === 'note' ? h.dataset.noteLabel : shown === 'highlight' ? h.dataset.highlightLabel : shown === 'fill' ? h.dataset.fillLabel : undefined;
      h.textContent = alt || h.dataset.label;
    }
    for (const row of allIn(panel, '[data-prop]')) {
      const prop = row.dataset.prop;
      const raw = isStyleProp(prop) ? context.style[prop] : undefined;
      const first = editor.selected()[0];
      const lineish = first ? first.type === 'line' || first.type === 'arrow' : context.types.every((t) => t === 'line' || t === 'arrow');
      const value = prop === 'startArrowhead' || prop === 'endArrowhead' ? (isArrowhead(raw) ? raw : 'none')
        : prop === 'arrowheadSize' && raw === undefined ? 'medium'
        // A label with no size or place of its own shows the default.
        : prop === 'labelSize' && raw === undefined ? String(first?.type === 'table' ? TABLE_FONT_SIZE : lineish ? DEFAULT_LINE_LABEL_SIZE : DEFAULT_LABEL_SIZE)
        : prop === 'labelSide' && raw === undefined ? 'beside'
        // A pen stroke that says nothing is as drawn.
        : prop === 'smooth' ? String(raw === true)
        : String(raw);
      for (const btn of row.querySelectorAll('button')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
      }
    }
    if (context.style.opacity !== undefined) $<HTMLInputElement>('opacity').value = String(context.style.opacity);
    showCorner();
    showFillLines();
    // The current-colour buttons show the colour the panel shows.
    for (const btn of allIn(panel, 'button[data-picker]')) {
      const prop = btn.dataset.picker;
      const color = prop === 'strokeColor' || prop === 'backgroundColor' ? String(context.style[prop]) : '';
      const chip = child(btn, '.cp-chip');
      chip.classList.toggle('none', color === 'transparent');
      chip.style.background = color === 'transparent' ? '' : color;
    }
  }

  /** The colour the panel shows for `prop`, and whether it is for notes alone; null while the panel is hidden. */
  function panelColor(prop: ColorProp): { color: string; notes: boolean } | null {
    const context = styleContext();
    if (!context) return null;
    return { color: String(context.style[prop]), notes: forNotes() };
  }

  /** The shapes button: pressed while a shape is the tool, showing the last shape picked, named in its tip. */
  function updateShapeButton() {
    const button = $('shape-button');
    const shape = state.lastShape;
    button.setAttribute('aria-pressed', String(isShapeTool(state.tool)));
    for (const icon of button.querySelectorAll('svg[data-shape]')) icon.classList.toggle('shown', icon.getAttribute('data-shape') === shape);
    const { name, keys, number } = SHAPE_NAMES[shape];
    button.dataset.tip = keys ? `${name} — ${keys}` : name;
    button.setAttribute('aria-label', name);
    child(button, 'kbd').textContent = number;
  }

  /** Change the font of the selected texts and notes (other elements have none) and of the next text, or the next note. */
  function applyFont(fontId: string) {
    if (forNotes()) state.currentNoteStyle = { ...state.currentNoteStyle, fontFamily: fontId };
    else state.currentFont = fontId;
    editor.savePrefs();
    const changed: DrawElement[] = [];
    const targets = textTargets();
    const next = state.elements.map((el) => {
      if (!targets.has(el.id)) return el;
      let sized: DrawElement;
      if (el.type === 'text') {
        const withFont = { ...el, fontFamily: fontId };
        sized = keepTurnedCorner(el, { ...withFont, ...measureText(withFont, editor.measure) });
      } else if (el.type === 'note') {
        sized = fitNote({ ...el, fontFamily: fontId }, editor.measure);
      } else if (holdsLabel(el) && takesLabelStyle(el)) {
        // A shape's texts and a line's label take the font too.
        sized = { ...el, labelFont: fontId };
      } else if (el.type === 'table') {
        // A table's rows follow its text in the new font.
        sized = fitTable({ ...el, labelFont: fontId }, editor.measure);
      } else if (el.type === 'mermaid') {
        // A diagram is laid out again in it.
        sized = applyStyleTo(el, { fontFamily: fontId });
        if (sized === el) return el;
      } else {
        return el;
      }
      changed.push(sized);
      return sized;
    });
    if (changed.length) editor.setElements(next);
    afterTextStyle(changed, true);
    updateUi();
  }

  // ---- the corner's radius: とがり (sharp), まる (round as the size gives it), or a radius from the slider ----
  const cornerSlider = $<HTMLInputElement>('corner-radius');
  const cornerValue = $('corner-radius-value');
  /** The selected things whose corners can be rounded: plain rectangles, notes, tables. */
  const cornered = () => editor.selected().filter((el) => hasCorners(el.type) && !(el.type === 'rectangle' && el.shape));
  /** `radius`: a number (0: sharp), or undefined for round as it always was. On the selection, and the next shape's (or note's). */
  function applyCorner(radius: number | undefined, record: boolean) {
    const corner = cornerPatch(radius);
    if (forNotes()) state.currentNoteStyle = readNoteStyle({ ...state.currentNoteStyle, ...corner }, state.currentNoteStyle);
    else state.currentStyle = withCorner(state.currentStyle, corner);
    editor.savePrefs();
    const ids = new Set(cornered().map((el) => el.id));
    if (ids.size) {
      const next = state.elements.map((el) => (ids.has(el.id) && (el.rounded !== corner.rounded || el.cornerRadius !== corner.cornerRadius) ? withCorner(el, corner) : el));
      if (next.some((el, i) => el !== state.elements[i])) {
        editor.setElements(next);
        if (record) editor.commit();
        else editor.requestDraw();
      } else if (record) editor.commit();
    }
    updateUi();
  }
  /** The slider and its number as the selection (else the next style) has them. */
  function showCorner() {
    const first: { type: DrawElement['type']; width: number; height: number; rounded: boolean; cornerRadius?: number } = cornered()[0]
      ?? { type: forNotes() ? 'note' : 'rectangle', width: 160, height: 80, ...(forNotes() ? state.currentNoteStyle : state.currentStyle) };
    const drawn = Math.round(cornerRadiusOf(first.cornerRadius === undefined ? first : { ...first, width: 4000, height: 4000 }));
    if (document.activeElement !== cornerSlider) cornerSlider.value = String(Math.min(CORNER_SLIDER_MAX, drawn));
    cornerValue.textContent = !first.rounded ? '0' : first.cornerRadius === undefined ? '自動' : String(first.cornerRadius);
  }
  cornerSlider.addEventListener('input', () => applyCorner(Number(cornerSlider.value), false));
  cornerSlider.addEventListener('change', () => {
    applyCorner(Number(cornerSlider.value), true);
    canvas.focus();
  });

  // ---- a hatched or pencil fill's lines: how close they lie ----
  const fillLines = $('fill-lines');
  const densitySlider = $<HTMLInputElement>('fill-density');
  const densityValue = $('fill-density-value');
  const fillAngle = $('fill-angle');
  const DENSITY_NAMES = ['うすい', 'ややうすい', 'ふつう', 'ややこい', 'こい'];
  const field = (obj: object, key: string): unknown => Object.entries(obj).find(([k]) => k === key)?.[1];
  /** The selected things that are filled in a way one can pick. */
  const filled = () => editor.selected().filter((el) => hasFill(el.type) || el.type === 'mermaid');
  /** A fill's density (or, later, its direction) on the selection and the next shape. */
  function applyFillLines(patch: { fillDensity?: FillDensity; fillAngle?: number }, record: boolean) {
    state.currentStyle = { ...state.currentStyle, ...patch };
    editor.savePrefs();
    const ids = new Set(filled().map((el) => el.id));
    if (ids.size) {
      const next = state.elements.map((el) => (!ids.has(el.id) ? el : el.type === 'mermaid' ? applyStyleTo(el, patch) : Object.entries(patch).some(([k, v]) => field(el, k) !== v) ? { ...el, ...patch } : el));
      if (next.some((el, i) => el !== state.elements[i])) editor.setElements(next);
      if (record) editor.commit();
      else editor.requestDraw();
    }
    updateUi();
  }
  /** The density row as the selection (else the next style) has it: shown for fills that are made of lines. */
  function showFillLines() {
    const first: Pick<ElementStyle, 'fillStyle' | 'fillDensity' | 'fillAngle'> = filled().map(shownLook)[0] ?? state.currentStyle;
    fillLines.hidden = first.fillStyle === 'solid';
    const density = first.fillDensity ?? (first.fillStyle === 'pencil' ? 3 : 2);
    if (document.activeElement !== densitySlider) densitySlider.value = String(density);
    densityValue.textContent = DENSITY_NAMES[density - 1];
    // The direction: the button nearest the lines' angle (none written: the usual slant, ／).
    const angle = first.fillAngle ?? USUAL_FILL_ANGLE;
    const nearest = [-45, 45, 0, 90].reduce((a, b) => (Math.abs(b - angle) < Math.abs(a - angle) ? b : a));
    for (const b of fillAngle.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.angle) === nearest));
  }
  fillAngle.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    const angle = b instanceof HTMLElement ? readFillAngle(Number(b.dataset.angle)) : undefined;
    if (angle !== undefined) applyFillLines({ fillAngle: angle }, true);
    canvas.focus();
  });
  densitySlider.addEventListener('input', () => { const d = readFillDensity(Number(densitySlider.value)); if (d) applyFillLines({ fillDensity: d }, false); });
  densitySlider.addEventListener('change', () => {
    const d = readFillDensity(Number(densitySlider.value));
    if (d) applyFillLines({ fillDensity: d }, true);
    canvas.focus();
  });

  function applyStyle(prop: StyleProp, value: string | number | boolean, { record = true } = {}) {
    // とがり / まる: sharp, or round as the size gives it (a radius set before is gone).
    if (prop === 'rounded') return applyCorner(value === true ? undefined : 0, record);
    if (prop === 'fontFamily') {
      // The font row's values are font ids, never numbers or true / false.
      if (typeof value === 'string') applyFont(value);
      return;
    }
    const shown = palette();
    if (shown === 'fill' || prop === 'tolerance') {
      // The fill tool's colour and tolerance are the next fill's only (nothing is selected with it); a tolerance
      // never reaches an element.
      if (shown === 'fill') {
        const patch = prop === 'strokeColor' ? { color: value } : prop === 'tolerance' ? { tolerance: value } : {};
        state.currentFillStyle = readFillToolStyle({ ...state.currentFillStyle, ...patch }, state.currentFillStyle);
        editor.savePrefs();
      }
      updateUi();
      return;
    }
    // A table's cells: their alignment, weight and slant, and (with cells chosen) their colour. No next style.
    if (prop === 'cellAlign' || prop === 'cellBold' || prop === 'cellItalic' || (prop === 'backgroundColor' && state.cellSelection && typeof value === 'string')) {
      applyToCells(prop, value, record);
      return;
    }
    // Tables alone, no cells chosen: a background colour goes to their header cells (their background without one);
    // the header row says which headers they have. No next style.
    const onlyTables = state.selectedIds.size > 0 && editor.selected().every((el) => el.type === 'table');
    if ((prop === 'backgroundColor' && onlyTables && typeof value === 'string') || prop === 'tableHeader') {
      const next = state.elements.map((el) => {
        if (el.type !== 'table' || !state.selectedIds.has(el.id)) return el;
        if (prop === 'backgroundColor') return typeof value === 'string' ? tableBackground(el, value, editor.measure) : el;
        const { headerColumn: _old, ...rest } = el;
        const header = value === 'row' || value === 'both';
        const headed: TableElement = { ...rest, header };
        if (value !== 'column' && value !== 'both') return headed;
        const both: TableElement = { ...headed, headerColumn: true };
        return both;
      });
      if (next.some((el, i) => el !== state.elements[i])) {
        editor.setElements(next);
        if (record) editor.commit();
        else editor.requestDraw();
      }
      updateUi();
      return;
    }
    // An arrowhead row's なし is no arrowhead.
    const patch: StylePatch = prop === 'startArrowhead' || prop === 'endArrowhead' ? { [prop]: isArrowhead(value) ? value : null } : { [prop]: value };
    // A blur's way or strength: the next blur's. A block arrow's direction: the next block arrow's. Only notes:
    // the next note's style; only highlights: the next highlight's. Shapes, or a mix of kinds: the shapes' next style.
    const blurProp = isBlurProp(prop);
    const direction = prop === 'double';
    // A freeshape's form and corners: the next freeshape's; a form picked makes a freeshape again (see reform).
    const formProp = prop === 'form' || prop === 'roundCorners';
    // A brace's direction: the next brace's. A line's route, corners and arrowhead size: the next line's and
    // arrow's; its arrowheads are its own.
    const braceProp = prop === 'direction';
    // A label's size and place go to the labelled elements only, and are no next style.
    const labelProp = prop === 'labelSize' || prop === 'labelSide';
    const lineProp = prop === 'route' || prop === 'corners' || prop === 'arrowheadSize' || prop === 'startArrowhead' || prop === 'endArrowhead';
    // A pen stroke's なめらか: the next pen stroke's.
    const penProp = prop === 'smooth';
    if (labelProp) { /* the elements' own */ }
    else if (penProp) state.currentPenStyle = readPenStyle(patch, state.currentPenStyle);
    else if (formProp) state.currentFreeshapeStyle = readFreeshapeStyle({ ...state.currentFreeshapeStyle, ...patch }, state.currentFreeshapeStyle);
    else if (braceProp) state.currentBraceStyle = readBraceStyle(patch, state.currentBraceStyle);
    else if (lineProp) state.currentLineStyle = readLineStyle({ ...state.currentLineStyle, ...patch }, state.currentLineStyle);
    else if (blurProp) state.currentBlurStyle = readBlurStyle({ ...state.currentBlurStyle, ...patch }, state.currentBlurStyle);
    else if (direction) state.currentBlockArrowStyle = readBlockArrowStyle({ ...state.currentBlockArrowStyle, ...patch }, state.currentBlockArrowStyle);
    else if (shown === 'note') state.currentNoteStyle = readNoteStyle({ ...state.currentNoteStyle, ...patch }, state.currentNoteStyle);
    else if (shown === 'highlight') state.currentHighlightStyle = readHighlightStyle({ ...state.currentHighlightStyle, ...patch }, state.currentHighlightStyle);
    else state.currentStyle = { ...state.currentStyle, [prop]: value };
    editor.savePrefs();
    if (state.selectedIds.size) {
      // Notes, blurs, highlights and Mermaid diagrams take only the fields they have (a note's fill is always solid, a blur is never
      // see-through, a highlight's width is one of its three; see applyStyleTo); a blur's way and strength go to
      // blurs only, a direction to block arrows only.
      const styled = (el: DrawElement): DrawElement => {
        // 曲線 picked again on a curve shaped by hand: worked out from its ends again.
        if (prop === 'route' && value === 'curve' && (el.type === 'line' || el.type === 'arrow') && isShaped(el)) return unshaped(el);
        // A table's rows follow a new text size.
        if (el.type === 'table' && labelProp) return fitTable(applyStyleTo(el, patch), editor.measure);
        if (el.type === 'note' || el.type === 'blur' || el.type === 'highlight' || el.type === 'mermaid' || direction || formProp || penProp || braceProp || lineProp || labelProp) return applyStyleTo(el, patch);
        if (prop === 'strokeColor' && value === 'transparent' && !canDropStroke(el.type)) return el;
        return blurProp ? el : { ...el, [prop]: value };
      };
      const next = state.elements.map((el) => (state.selectedIds.has(el.id) ? styled(el) : el));
      editor.setElements(next);
      if (prop === 'form' && isFreeshapeForm(value)) {
        // A freeshape that could not take the form asked says so (one is enough).
        const missed = next.find((el) => state.selectedIds.has(el.id) && el.type === 'freeshape' && el.form !== value);
        const told = missed?.type === 'freeshape' ? formToast(value, missed.form) : null;
        if (told) editor.toast(told);
      }
      if (record) editor.commit();
      else editor.requestDraw();
    }
    updateUi();
  }

  /**
   * A cell field on the selected tables: on the chosen cells of the lone selected table, else on every cell of
   * each. Alignment, weight and slant; a colour (none: transparent) only with cells chosen.
   */
  function applyToCells(prop: 'cellAlign' | 'cellBold' | 'cellItalic' | 'backgroundColor', value: string | number | boolean, record: boolean) {
    const change: Partial<TableCell> = prop === 'cellAlign' ? { align: value === 'left' || value === 'center' || value === 'right' ? value : undefined }
      : prop === 'cellBold' ? { bold: value === true || undefined }
      : prop === 'cellItalic' ? { italic: value === true || undefined }
      : { fill: typeof value === 'string' && value !== 'transparent' ? value : undefined };
    const cells = state.cellSelection;
    const next = state.elements.map((el) => {
      if (!state.selectedIds.has(el.id) || el.type !== 'table') return el;
      const range = cells?.id === el.id ? rangeOf(cells.anchor, cells.focus) : { r0: 0, c0: 0, r1: el.cells.length - 1, c1: el.columnWidths.length - 1 };
      return updateCells(el, range, change, editor.measure);
    });
    if (next.some((el, i) => el !== state.elements[i])) {
      editor.setElements(next);
      if (record) editor.commit();
      else editor.requestDraw();
    }
    updateUi();
  }

  // ---------- the text size slider ----------

  const textSize = $<HTMLInputElement>('text-size');
  const textSizeValue = $('text-size-value');

  /** The size the slider shows: the first selected element's text size (a text's or note's, a label's, a table's, a diagram's). */
  function shownTextSize(): number | null {
    const typed = typedIn();
    for (const el of typed ? [typed] : editor.selected()) {
      if (el.type === 'text' || el.type === 'note') return el.fontSize;
      if (el.type === 'table') return el.labelSize ?? TABLE_FONT_SIZE;
      if (el.type === 'mermaid') return wordsShown(el).labelSize;
      if (!holdsLabel(el) || !takesLabelStyle(el)) continue;
      return el.labelSize ?? (el.type === 'line' || el.type === 'arrow' ? DEFAULT_LINE_LABEL_SIZE : DEFAULT_LABEL_SIZE);
    }
    return null;
  }

  /**
   * Every selected text set to `size`: a text's or note's own size (its box or height measured again), a shape's or
   * line's label size, a table's (its rows measured again). Recorded (one undo step) when `record`.
   */
  function applyTextSize(size: number, record: boolean) {
    const v = Math.max(8, Math.min(72, Math.round(size)));
    const changed: DrawElement[] = [];
    const targets = textTargets();
    const next = state.elements.map((el) => {
      if (!targets.has(el.id)) return el;
      let out: DrawElement = el;
      if (el.type === 'text') out = el.fontSize === v ? el : keepTurnedCorner(el, { ...el, fontSize: v, ...measureText({ ...el, fontSize: v }, editor.measure) });
      else if (el.type === 'note') out = el.fontSize === v ? el : fitNote({ ...el, fontSize: v }, editor.measure);
      else if (el.type === 'table') out = el.labelSize === v ? el : fitTable({ ...el, labelSize: v }, editor.measure);
      else if (el.type === 'mermaid') out = applyStyleTo(el, { labelSize: v });
      else if (holdsLabel(el) && takesLabelStyle(el)) out = el.labelSize === v ? el : { ...el, labelSize: v };
      if (out !== el) changed.push(out);
      return out;
    });
    textSizeValue.textContent = String(v);
    if (changed.length) editor.setElements(next);
    if (editor.resumeTyping(record)) editor.requestDraw();
    else if (record && next.some((el, i) => el !== history.current()[i])) editor.commit();
    else editor.requestDraw();
    if (record) {
      if (!editor.editing) editor.refitText(changed);
      updateUi();
    }
  }
  // Dragging the slider previews; letting go records one undo step.
  textSize.addEventListener('input', () => applyTextSize(Number(textSize.value), false));
  // Let go without a change (no change event): the caret still goes back to the text being typed.
  textSize.addEventListener('pointerup', () => editor.resumeTyping(true));
  textSize.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editor.editing?.label) {
      e.preventDefault();
      editor.finishEditing();
      canvas.focus();
    }
  });
  textSize.addEventListener('change', () => {
    applyTextSize(Number(textSize.value), true);
    // The caret goes back to the text being typed, if one is.
    if (!editor.editing) canvas.focus();
  });

  editor.updateUi = updateUi;
  editor.applyStyle = (prop, value) => applyStyle(prop, value);
  editor.applyStyles = (patch) => {
    // Each field as the panel sets it, recorded once at the end.
    let any = false;
    for (const prop of PATCH_ORDER) {
      const value = patch[prop];
      if (value === undefined || value === null) continue;
      applyStyle(prop, value, { record: false });
      any = true;
    }
    // A fill's density comes with a way to colour (the palette's 色鉛筆).
    const density = readFillDensity(patch.fillDensity);
    if (density !== undefined) { applyFillLines({ fillDensity: density }, false); any = true; }
    if (any && state.selectedIds.size) editor.commit();
  };
  editor.panelColor = panelColor;

  panel.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button[data-value]') : null;
    if (!(btn instanceof HTMLElement)) return;
    const row = btn.closest('[data-prop]');
    // Every value button sits in a row of the page's panel, and every row names a style field.
    if (!(row instanceof HTMLElement)) return;
    const raw = btn.dataset.value ?? '';
    const value = row.dataset.type === 'number' ? Number(raw) : row.dataset.type === 'boolean' ? raw === 'true' : raw;
    const prop = row.dataset.prop;
    if (isStyleProp(prop)) applyStyle(prop, value);
    canvas.focus();
  });
  // Dragging the slider previews; releasing it records one undo step.
  const opacity = $<HTMLInputElement>('opacity');
  opacity.addEventListener('input', () => applyStyle('opacity', Number(opacity.value), { record: false }));
  opacity.addEventListener('change', () => {
    applyStyle('opacity', Number(opacity.value));
    canvas.focus();
  });
}
