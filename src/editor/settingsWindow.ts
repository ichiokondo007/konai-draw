// The 設定 window (… menu, or ファイル → 設定…): what a new drawing starts as, the themes (the ones that come with
// konai-draw and the user's own: use, lay on this drawing, copy, change, remove, make from this drawing), the
// templates, the asset libraries in their order, the fonts in the user's order, joining an AI of the person's (the
// line to paste, and a try; main/aiConnect.ts), how an AI draws, and handing
// settings on (written out to a file or into a folder; a file taken in with a choice per item).
// The settings themselves are core/settings.ts; the main process reads and writes the file (main/settings.ts).
// Its words are for people who know no technical ones: no ids, no "render", no tokens.
// A change is written at once (the theme's form and the AI's pane: with 保存), only what was
// changed (see `save`); the folder's own settings (konai-draw.settings.json beside the drawing) go over the user's
// and are only shown here.
import { plainReason } from '../core/kindBase.ts';
import { DEFAULT_STYLE } from '../core/elements.ts';
import { DEFAULT_FONT, FONTS, fontStack } from '../core/fonts.ts';
import { RENDER_SIDE, MAX_INSTRUCTIONS, emptySettings, layeredSettings, overruled, readSettings } from '../core/settings.ts';
import type { LayeredItem, Settings } from '../core/settings.ts';
import { applyImport, exportContent, importPlan } from '../core/settingsExchange.ts';
import type { ImportChoices, ImportPlan, ThemeChoice } from '../core/settingsExchange.ts';
import { BUILTIN_THEMES, THEME_ROLES, allThemes, copyTheme, freeThemeId, readTheme, roleStyle, themeFromDrawing, themeNamed } from '../core/theme.ts';
import type { RoleStyle, Theme, ThemeRole } from '../core/theme.ts';
import type { FlowDirection } from '../core/types.ts';
import type { AiPlace, AiTried, LibraryInfo, SettingsLoaded } from '../konai-api.ts';
import { TRY_WORDS, addLine, desktopEntry, desktopFile, removeLine } from '../core/aiConnect.ts';
import type { AiName, Shell } from '../core/aiConnect.ts';
import { readFillDensity } from '../core/look.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

type Tab = 'defaults' | 'themes' | 'templates' | 'libraries' | 'fonts' | 'connect' | 'ai' | 'handon';
const AI_LABEL = 'AI の描き方';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'defaults', label: '基本' }, { id: 'themes', label: 'テーマ' }, { id: 'templates', label: 'テンプレート' }, { id: 'libraries', label: '素材' },
  { id: 'fonts', label: 'フォント' }, { id: 'connect', label: 'AI とつなぐ' }, { id: 'ai', label: AI_LABEL }, { id: 'handon', label: '書き出し・読み込み' },
];
/** The sizes of the picture an AI looks at (its long side), by name; another one a settings file says is kept as it is. */
const RENDER_SIZES: readonly { side: number; label: string }[] = [{ side: 1000, label: '小' }, { side: RENDER_SIDE.usual, label: 'ふつう' }, { side: RENDER_SIDE.max, label: '大' }];
const sizeName = (side: number, other = ''): string => { const name = RENDER_SIZES.find((s) => s.side === side)?.label ?? other; return name ? `${name}（${side}）` : String(side); };
const ROLE_LABELS: Readonly<Record<ThemeRole, string>> = { box: '箱', frame: '囲み枠', line: '線・矢印', text: '文字', note: '付箋', accent: '強調' };
const DIRECTIONS: readonly { id: FlowDirection; label: string }[] = [{ id: 'TB', label: '上から下' }, { id: 'LR', label: '左から右' }, { id: 'BT', label: '下から上' }, { id: 'RL', label: '右から左' }];
const AIS: readonly { id: AiName; label: string }[] = [{ id: 'claude-code', label: 'Claude Code' }, { id: 'codex', label: 'Codex' }, { id: 'claude-desktop', label: 'Claude Desktop' }];
const SVG_NS = 'http://www.w3.org/2000/svg';

type Child = Node | string | null | undefined | false;
/** An element with attributes (`class`, `text`, `data-…`, any other attribute) and children. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Readonly<Record<string, string | boolean | undefined>> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'text') el.textContent = String(v);
    else if (k === 'class') el.className = String(v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}
const button = (label: string, attrs: Readonly<Record<string, string | boolean | undefined>> = {}) => h('button', { type: 'button', text: label, ...attrs });
function select(options: readonly { value: string; label: string }[], value: string, attrs: Readonly<Record<string, string | boolean | undefined>> = {}): HTMLSelectElement {
  const s = h('select', attrs, ...options.map((o) => h('option', { value: o.value, text: o.label })));
  s.value = value;
  return s;
}

/** A small picture of a theme: a frame, two boxes joined by a line, and one stressed box, on its paper. */
function themeSample(theme: Theme): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 132 60');
  svg.setAttribute('class', 'st-sample');
  const look = (role: ThemeRole) => ({ ...DEFAULT_STYLE, ...roleStyle(theme, role) });
  const add = (name: string, attrs: Readonly<Record<string, string | number>>) => {
    const el = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
  };
  const dash = (s: string) => (s === 'dashed' ? '5 3' : s === 'dotted' ? '1.5 3' : '');
  const box = (role: ThemeRole, x: number, y: number, w: number, hgt: number) => {
    const s = look(role);
    // The corners as the role rounds them (as a share of this small picture), sharp when it says so.
    const rx = s.rounded === false ? 0 : s.cornerRadius === undefined ? 3 : Math.min(hgt / 2, s.cornerRadius / 4);
    add('rect', { x, y, width: w, height: hgt, rx, fill: s.backgroundColor === 'transparent' ? 'none' : s.backgroundColor, stroke: s.strokeColor, 'stroke-width': Math.min(3, s.strokeWidth), 'stroke-dasharray': dash(s.strokeStyle) });
  };
  add('rect', { x: 0, y: 0, width: 132, height: 60, fill: theme.background ?? '#ffffff' });
  box('frame', 5, 5, 78, 50);
  box('box', 12, 20, 26, 20);
  box('box', 50, 20, 26, 20);
  const line = look('line');
  add('path', { d: 'M38 30H50', fill: 'none', stroke: line.strokeColor, 'stroke-width': Math.min(3, line.strokeWidth) });
  add('path', { d: 'M76 30H96', fill: 'none', stroke: line.strokeColor, 'stroke-width': Math.min(3, line.strokeWidth) });
  box('accent', 96, 20, 30, 20);
  return svg;
}

export function installSettingsWindow(editor: Editor): void {
  const { state, canvas, api } = editor;
  const root = $('settings');
  const backdrop = $('settings-backdrop');
  const tabsEl = $('settings-tabs');
  const pane = $('settings-pane');
  const message = $('settings-message');
  const projectNote = $('settings-project');

  let tab: Tab = 'defaults';
  /** The folder's settings file that goes over the user's, when the open drawing lies in such a folder. */
  let projectFile: string | null = null;
  let projectThemes: Theme[] = [];
  /** The theme being changed (a copy; written on 保存), and how it was when the form opened. */
  let editing: { theme: Theme; was: string; fresh: boolean } | null = null;
  /** `fresh`: a new theme, not one the user has. */
  const edit = (theme: Theme, fresh: boolean) => { editing = { theme, was: JSON.stringify(theme), fresh }; };
  /** What is written in the AI's form (written to the settings on 保存), and how it was when the form opened. */
  interface AiForm { direction: FlowDirection; side: string; folders: string; words: string }
  let ai: { form: AiForm; was: AiForm } | null = null;
  /** What the last save had to say beside that it is saved. */
  let warned = '';
  /** Why one of the changes under way could not be written; '' for none. */
  let notSaved = '';
  /** A form is asked about or being saved: it is not left meanwhile. */
  let leaving = false;
  /** The person gave up what is in the form as the app's window was to close (leaveSettings). */
  let givenUp = false;
  /** A file picked to take in, and what it holds. */
  let incoming: { name: string; raw: Record<string, unknown>; plan: ImportPlan } | null = null;
  let libraries: LibraryInfo[] = [];

  /** What is said under the field of the AI's folders: the names that are nowhere. */
  let notFound = '';
  /** Counts what was said: an answer that comes late (addMissing) is added only to what it is about. */
  let saidNo = 0;
  const say = (words: string, bad = false) => {
    saidNo++;
    notFound = '';
    message.textContent = words;
    message.hidden = words === '';
    message.classList.toggle('st-bad', bad);
  };
  const themes = () => allThemes(state.settingsLayer.themes);
  const isBuiltin = (id: string) => BUILTIN_THEMES.some((t) => t.id === id);
  const isOwn = (id: string) => state.settings.themes.some((t) => t.id === id);

  /** The settings as they were last read from the file. */
  let read = emptySettings();
  /** The writes of the settings that are not done yet, and when they all are. */
  let pending = 0, writes: Promise<unknown> = Promise.resolve();

  /** Read the settings again: the user's, and the folder's of the open drawing — once what was changed here is written. */
  async function loadSettings() {
    if (!api) {
      state.settingsLayer = state.settings;
      state.ownThemes = state.settings.themes;
      return;
    }
    let r: SettingsLoaded;
    do {
      await writes;
      r = await api.settingsLoad(state.filePath);
    } while (pending);
    state.settings = read = r.user;
    state.settingsLayer = layeredSettings(r.user, r.project?.settings ?? null);
    state.ownThemes = state.settingsLayer.themes;
    // Another folder's settings: its asset libraries are other ones (the main process lists them: see library.ts).
    const libsChanged = (r.project?.file ?? null) !== projectFile;
    projectFile = r.project?.file ?? null;
    if (libsChanged) editor.reloadLibrary();
    projectThemes = r.project?.settings.themes ?? [];
    if (!root.hidden) {
      const errors = [r.userError ? `設定のファイル（settings.json）を読めません（${r.userError}）。直すまで、この画面からは書き込みません。` : '', r.projectError ? `フォルダの設定を読めません（${r.projectError}）` : ''].filter(Boolean);
      if (errors.length) say(errors.join(' '), true);
    }
  }

  /** (What an arrangement runs in when nothing says: from top to bottom.) */
  const direction = (id: FlowDirection | null) => DIRECTIONS.find((d) => d.id === id)?.label ?? DIRECTIONS[0].label;
  /** Names in one line that stays short: the first three (a long one cut), and how many more. */
  const someNames = (names: readonly string[]) => names.slice(0, 3).map((n) => (n.length > 40 ? `${n.slice(0, 39)}…` : n)).join('、') + (names.length > 3 ? `、ほか ${names.length - 3} 個` : '');
  /** The items of `items` the folder's settings go over, said in one line with what is in force; '' for none. */
  function inForce(items: readonly LayeredItem[]): string {
    const { defaults: d, mcp } = state.settingsLayer;
    const words: Record<LayeredItem, () => string> = {
      theme: () => `テーマ「${themeNamed(themes(), d.theme ?? '')?.name ?? d.theme ?? 'なし'}」`,
      direction: () => `箱を並べる向き「${direction(d.direction)}」`,
      template: () => `テンプレート「${state.templates.find((t) => t.id === d.template)?.name ?? d.template ?? 'なし'}」`,
      fonts: () => 'フォントの並び',
      renderMaxSide: () => `確かめる絵の大きさ「${sizeName(mcp.renderMaxSide)}」`,
      iconFolders: () => `使わせる素材のフォルダ「${someNames(mcp.iconFolders)}」`,
    };
    const over = overruled(state.settings, state.settingsLayer, items);
    return over.length ? `この図ではフォルダの設定が効いています：${over.map((i) => words[i]()).join('、')}` : '';
  }
  /**
   * The lines of the AI's icon folders that name nothing there is, added to what is said now. Nothing waits for it: a
   * library's folder may not answer (a network drive that is gone). Said under the field too, while it is there.
   * Once something else is said, or the window is
   * closed, the answer is out of date, and not said.
   */
  async function addMissing(): Promise<void> {
    const lines = state.settings.mcp.iconFolders, about = saidNo;
    const missing = api && lines.length ? await api.libraryMissingFolders(lines).catch(() => []) : [];
    if (!missing.length || about !== saidNo || root.hidden) return;
    const words = `素材に無いフォルダがあります：${someNames(missing)}${missing.length === lines.length ? '（このままでは、AI が使える素材は 0 個です）' : ''}`;
    message.append(message.hidden ? '' : '。', h('span', { class: 'st-bad', text: words }));
    message.hidden = false;
    notFound = `「${someNames(missing)}」というフォルダは素材にありません。`;
    const line = document.getElementById('settings-icon-missing');
    if (line) { line.textContent = notFound; line.hidden = false; }
  }

  /**
   * Write the user's settings and read them back; false when it could not be written. `next` is made from
   * state.settings: what differs from it is what the person changed, and only that is written — another window may
   * have changed the rest since it was read here (core/settings.ts `mergedSettings`). It is state.settings from here
   * on, before it is written: what is changed next is made from it. Of several under way, the last reads the file
   * back and draws the window. `about`: the items the person
   * changed — it is said when they do not take effect here. `written`: called once it is written.
   */
  async function save(next: Settings, done = '', about: readonly LayeredItem[] = [], written: () => void = () => undefined): Promise<boolean> {
    if (api) {
      const was = state.settings;
      state.settings = next;
      pending++;
      const asked = api.settingsSave(next, was).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
      writes = asked;
      const res = await asked;
      pending--;
      if (!res.ok) {
        notSaved = `保存できませんでした: ${res.error}`;
        // (As the file has it, as far as is known: nothing is shown as chosen that is not kept.)
        if (!pending) { state.settings = read; render(); }
        say(notSaved, true);
        if (!pending) notSaved = '';
        return false;
      }
      written();
      if (pending) return true;
    } else {
      state.settings = readSettings(next);
      written();
    }
    await loadSettings();
    // (Changed once more meanwhile: that one draws the window.)
    if (pending) return true;
    warned = inForce(about);
    // (Of several changes, one that could not be written is not covered by the last one's word.)
    if (notSaved) say(notSaved, true); else say([done, warned].filter(Boolean).join('。'));
    notSaved = '';
    if (about.includes('iconFolders')) void addMissing();
    render();
    editor.updateUi();
    return true;
  }

  /** The next shapes, lines and texts take a theme's look, and the drawing is said to be in it. */
  function useTheme(id: string, quiet = false) {
    const theme = themeNamed(themes(), id);
    if (!theme) return;
    const was = [state.theme, state.background];
    state.theme = theme.id;
    state.currentStyle = { ...DEFAULT_STYLE, ...roleStyle(theme, 'box') };
    state.currentFont = theme.font ?? DEFAULT_FONT;
    if (theme.background) state.background = theme.background;
    // The theme and the paper are the drawing's own (kept in its file): another one is a change to save, though
    // no element changed. (`quiet`: a new drawing given the settings' usual theme has nothing to save.)
    if (!quiet && (was[0] !== state.theme || was[1] !== state.background)) {
      editor.markChanged();
      editor.scheduleAutosave();
      editor.updateTitle();
    }
    editor.savePrefs();
    editor.updateUi();
    editor.requestDraw();
    if (!quiet) editor.toast(`次に描くものが「${theme.name}」の見た目になります`);
  }

  // ---- open and closed ----

  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) {
      // Keys typed in the window are its own; Escape closes it (or leaves the form it is in).
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); if (editing) void leaveTheme(); else void leave(); }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') void leave();
  }

  /** What is written in a form and not saved: what it is, or null. */
  function unsaved(): 'theme' | 'ai' | null {
    if (editing && JSON.stringify(editing.theme) !== editing.was) return 'theme';
    return ai && JSON.stringify(ai.form) !== JSON.stringify(ai.was) ? 'ai' : null;
  }
  /**
   * The form is to be left (another pane, × or Esc, the app's window closing): what is written in it is asked about.
   * 'stay': the person goes on writing (or it could not be saved); 'saved'; 'gone': there was nothing, or it may go.
   */
  async function leaveForm(): Promise<'stay' | 'saved' | 'gone'> {
    if (leaving || editor.asking()) return 'stay';
    const what = unsaved();
    if (!api || !what) return 'gone';
    const focused = document.activeElement;
    leaving = root.inert = true;
    try {
      const choice = await editor.ask(() => api.confirmSettings(what === 'theme' ? `テーマ「${editing?.theme.name ?? ''}」` : `「${AI_LABEL}」`));
      if (choice === 'discard') return 'gone';
      return choice === 'save' && await (what === 'theme' ? saveTheme() : saveAi()) ? 'saved' : 'stay';
    } finally {
      leaving = root.inert = false;
      if (focused instanceof HTMLElement && focused.isConnected && root.contains(focused)) focused.focus();
    }
  }
  /** Esc in the theme's form: back to the list. */
  async function leaveTheme() {
    if (await leaveForm() !== 'gone') return;
    editing = null;
    render();
  }
  /** ×, Esc, a press beside the window. */
  async function leave() {
    const left = await leaveForm();
    if (left === 'stay') return;
    close();
    // (What the save had to say would go with the window.)
    if (left === 'saved' && warned) editor.toast(warned);
  }
  async function show(id: Tab) {
    // (The form's own tab: it is there.)
    if (id === tab && ai) return;
    const left = await leaveForm();
    if (left === 'stay') return;
    tab = id;
    editing = ai = null;
    if (left === 'gone') say('');
    render();
    if (left === 'gone' && tab === 'ai') void addMissing();
    if (tab === 'connect') void askPlace();
  }

  async function open() {
    if (editor.action || !root.hidden) return;
    if (editor.editing) editor.finishEditing();
    editing = ai = null;
    incoming = null;
    root.hidden = false;
    backdrop.hidden = false;
    say('');
    window.addEventListener('keydown', outsideKey, true);
    await loadSettings();
    // (The templates are read only when something asks for them: the list here is one that does.)
    [libraries] = await Promise.all([api ? api.libraryLibraries() : [], editor.loadTemplates().catch(() => undefined)]);
    render();
    editor.updateUi();
    tabsEl.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    if (tab === 'ai') void addMissing();
    if (tab === 'connect') void askPlace();
  }

  function close() {
    if (root.hidden) return;
    editing = ai = null;
    saidNo++;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', outsideKey, true);
    canvas.focus();
    editor.updateUi();
  }

  // ---- drawing the window ----

  function render() {
    projectNote.hidden = !projectFile;
    projectNote.textContent = projectFile ? `このフォルダの設定が効いています（こちらが優先されます）：${projectFile}　※ この画面で変わるのは自分の設定です` : '';
    tabsEl.replaceChildren(...TABS.map((t) => {
      const b = button(t.label, { role: 'tab', 'data-tab': t.id, 'aria-selected': String(t.id === tab) });
      b.addEventListener('click', () => { void show(t.id); });
      return b;
    }));
    pane.dataset.tab = tab;
    const kids = tab === 'themes' ? (editing ? themeForm(editing.theme) : themeList()) : tab === 'templates' ? editor.templatesPane(say, render) : tab === 'defaults' ? defaultsPane() : tab === 'libraries' ? librariesPane()
      : tab === 'fonts' ? fontsPane() : tab === 'connect' ? connectPane() : tab === 'ai' ? aiPane() : handOnPane();
    pane.replaceChildren(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  }

  // ---- themes ----

  function themeList(): Child[] {
    const usual = state.settingsLayer.defaults.theme;
    const rows = themes().map((t) => {
      const own = isOwn(t.id), builtin = isBuiltin(t.id);
      const act = (label: string, name: string, run: () => void, tip = '') => {
        const b = button(label, { 'data-act': name, ...(tip ? { 'data-tip': tip } : {}) });
        b.addEventListener('click', run);
        return b;
      };
      return h('div', { class: 'st-theme', 'data-theme': t.id, role: 'listitem' },
        themeSample(t),
        h('div', { class: 'st-theme-text' },
          h('div', { class: 'st-theme-name' }, h('strong', { text: t.name }),
            builtin && h('span', { class: 'st-badge', text: '最初からある' }), !builtin && !own && h('span', { class: 'st-badge', text: 'フォルダの設定' }),
            usual === t.id && h('span', { class: 'st-badge st-on', text: '新しい図のテーマ' }), state.theme === t.id && h('span', { class: 'st-badge st-on', text: 'この図' })),
          h('div', { class: 'st-theme-desc', text: t.description ?? '' }),
          h('div', { class: 'st-acts' },
            act('使う', 'use', () => { useTheme(t.id); render(); }, '次に描く図形・線・文字をこのテーマの見た目にする'),
            act('この図に当てる', 'apply', () => applyToDrawing(t), '今ある図形・線・文字をこのテーマに付け直す（元に戻せます）'),
            act('複製', 'copy', () => { edit(copyTheme(t, themes()), true); render(); }),
            own && act('直す', 'edit', () => { edit(structuredClone(t), false); render(); }),
            own && act('消す', 'delete', () => { void removeTheme(t); }))));
    });
    const make = button('今の図からテーマを作る…', { id: 'settings-theme-from-drawing' });
    make.addEventListener('click', fromDrawing);
    return [
      h('p', { class: 'st-help', text: 'テーマは、図全体の見た目（色・線・塗り・フォント・背景）を 1 つの名前で揃えるものです。AI には「テーマ ○○ で」と名前で頼めます。新しい図をいつも同じテーマで始めるには、「基本」で選びます。' }),
      h('div', { class: 'st-themes', role: 'list' }, ...rows),
      h('div', { class: 'st-row' }, make),
    ];
  }

  async function applyToDrawing(theme: Theme) {
    // (A Mermaid diagram is laid out again in the theme's font.)
    await editor.mermaids.whenLoaded(state.elements);
    const r = editor.applyOps([{ op: 'theme', name: theme.id, restyle: true }]);
    if (!r.ok) return say(`当てられませんでした: ${plainReason(r.error)}`, true);
    close();
    editor.requestDraw();
    editor.toast(`この図を「${theme.name}」にしました（Ctrl+Z で戻せます）`);
  }

  async function removeTheme(theme: Theme) {
    const d = state.settings.defaults;
    await save({ ...state.settings, themes: state.settings.themes.filter((t) => t.id !== theme.id), defaults: { ...d, theme: d.theme === theme.id ? null : d.theme } }, `「${theme.name}」を消しました（このテーマで描いた図は、そのままです）`);
  }

  function fromDrawing() {
    const chosen = state.elements.filter((el) => state.selectedIds.has(el.id));
    const of = chosen.length ? chosen : state.elements;
    if (!of.length) return say('図に何もありません。図形や線を描いてから作ってください。', true);
    const id = freeThemeId('my-theme', themes().map((t) => t.id));
    edit(themeFromDrawing(of, id, '図から作ったテーマ', state.background), true);
    say(chosen.length ? `選んでいる ${chosen.length} 個から拾いました。名前を付けて保存してください。` : '図全体から拾いました。名前を付けて保存してください。');
    render();
  }

  /** The form that changes one theme: its name, paper, font, roughness, and each role's look. */
  function themeForm(theme: Theme): Child[] {
    const sample = h('div', { class: 'st-form-sample' }, themeSample(theme));
    const redraw = () => sample.replaceChildren(themeSample(theme));
    const field = (label: string, control: Node, id = '') => h('label', { class: 'st-field', ...(id ? { for: id } : {}) }, h('span', { text: label }), control);
    const name = h('input', { type: 'text', id: 'settings-theme-name', maxlength: '64', value: theme.name });
    name.addEventListener('input', () => { theme.name = name.value; });
    const desc = h('input', { type: 'text', id: 'settings-theme-desc', maxlength: '200', value: theme.description ?? '' });
    desc.addEventListener('input', () => { if (desc.value.trim()) theme.description = desc.value; else delete theme.description; });
    /** A colour that may be left unsaid: a tick to say it, and the colour. `none`: also "no fill". */
    const colour = (now: string | undefined, set: (v: string | undefined) => void, none: boolean, key: string) => {
      const mode = select([{ value: '', label: '指定なし' }, ...(none ? [{ value: 'transparent', label: '塗りなし' }] : []), { value: 'color', label: '色' }], now === undefined ? '' : now === 'transparent' ? 'transparent' : 'color', { 'data-field': `${key}-mode` });
      const pick = h('input', { type: 'color', value: now && now !== 'transparent' ? now : '#1c212d', 'data-field': key });
      const sync = () => { pick.hidden = mode.value !== 'color'; };
      const changed = () => { set(mode.value === 'color' ? pick.value : mode.value === 'transparent' ? 'transparent' : undefined); sync(); redraw(); };
      mode.addEventListener('change', changed);
      pick.addEventListener('input', changed);
      sync();
      return h('span', { class: 'st-colour' }, mode, pick);
    };
    const paper = colour(theme.background, (v) => { if (v && v !== 'transparent') theme.background = v; else delete theme.background; }, false, 'background');
    const font = select([{ value: '', label: '指定なし' }, ...FONTS.map((f) => ({ value: f.id, label: f.label }))], theme.font ?? '', { id: 'settings-theme-font' });
    font.addEventListener('change', () => { if (font.value) theme.font = font.value; else delete theme.font; });
    const rough = select([{ value: '', label: '指定なし' }, { value: '0', label: 'きっちり' }, { value: '1', label: 'ふつう' }, { value: '2', label: 'ラフ' }], theme.roughness === undefined ? '' : String(theme.roughness), { id: 'settings-theme-roughness' });
    rough.addEventListener('change', () => { if (rough.value === '') delete theme.roughness; else theme.roughness = rough.value === '0' ? 0 : rough.value === '1' ? 1 : 2; });

    const roleRow = (role: ThemeRole) => {
      const get = (): RoleStyle => theme.roles[role] ?? {};
      const put = (patch: RoleStyle) => {
        const next: RoleStyle = { ...get(), ...patch };
        for (const k of Object.keys(next)) if (next[k as keyof RoleStyle] === undefined) delete next[k as keyof RoleStyle];
        if (Object.keys(next).length) theme.roles[role] = next; else delete theme.roles[role];
      };
      const filled = role === 'box' || role === 'frame' || role === 'note' || role === 'accent';
      const lined = role !== 'text' && role !== 'note';
      const width = select([{ value: '', label: '指定なし' }, { value: '1', label: '細い' }, { value: '2', label: 'ふつう' }, { value: '4', label: '太い' }], get().strokeWidth === undefined ? '' : String(get().strokeWidth), { 'data-field': `${role}-width` });
      width.addEventListener('change', () => { put({ strokeWidth: width.value ? Number(width.value) : undefined }); redraw(); });
      const kind = select([{ value: '', label: '指定なし' }, { value: 'solid', label: '実線' }, { value: 'dashed', label: '破線' }, { value: 'dotted', label: '点線' }], get().strokeStyle ?? '', { 'data-field': `${role}-style` });
      kind.addEventListener('change', () => { put({ strokeStyle: kind.value === 'solid' || kind.value === 'dashed' || kind.value === 'dotted' ? kind.value : undefined }); redraw(); });
      const route = select([{ value: '', label: '指定なし' }, { value: 'straight', label: 'まっすぐ' }, { value: 'elbow', label: '直角' }, { value: 'curve', label: '曲線' }], get().route ?? '', { 'data-field': 'line-route' });
      route.addEventListener('change', () => { put({ route: route.value === 'straight' || route.value === 'elbow' || route.value === 'curve' ? route.value : undefined }); });
      // The corners (boxes, frames, notes, what is stressed) and the way of filling (boxes, frames, what is stressed).
      const cornerNow = get().rounded === false ? '0' : get().cornerRadius === undefined ? '' : String(get().cornerRadius);
      const corner = select([{ value: '', label: '指定なし' }, { value: '0', label: 'とがり' }, ...[4, 8, 16, 24, 32, 48, 64].map((n) => ({ value: String(n), label: `丸さ ${n}` })),
        ...(cornerNow && !['0', '4', '8', '16', '24', '32', '48', '64'].includes(cornerNow) ? [{ value: cornerNow, label: `丸さ ${cornerNow}` }] : [])], cornerNow, { 'data-field': `${role}-corner` });
      corner.addEventListener('change', () => { put(corner.value === '' ? { rounded: undefined, cornerRadius: undefined } : corner.value === '0' ? { rounded: false, cornerRadius: undefined } : { rounded: undefined, cornerRadius: Number(corner.value) }); redraw(); });
      const fills = select([{ value: '', label: '指定なし' }, { value: 'hachure', label: '斜線' }, { value: 'cross-hatch', label: '網掛け' }, { value: 'pencil', label: '色鉛筆' }, { value: 'solid', label: 'ベタ' }], get().fillStyle ?? '', { 'data-field': `${role}-fillstyle` });
      fills.addEventListener('change', () => { put({ fillStyle: fills.value === 'hachure' || fills.value === 'cross-hatch' || fills.value === 'pencil' || fills.value === 'solid' ? fills.value : undefined }); });
      const density = select([{ value: '', label: '濃さ 指定なし' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `濃さ ${n}` }))], get().fillDensity === undefined ? '' : String(get().fillDensity), { 'data-field': `${role}-density` });
      density.addEventListener('change', () => { put({ fillDensity: readFillDensity(Number(density.value)) }); });
      const pickable = role === 'box' || role === 'frame' || role === 'accent';
      return h('tr', { 'data-role': role },
        h('th', { text: ROLE_LABELS[role] }),
        h('td', { 'data-name': '線・文字の色' }, colour(get().strokeColor, (v) => put({ strokeColor: v === 'transparent' ? undefined : v }), false, `${role}-stroke`)),
        h('td', { 'data-name': '塗り' }, filled && colour(get().backgroundColor, (v) => put({ backgroundColor: v, ...(v && v !== 'transparent' && role !== 'note' ? { fillStyle: get().fillStyle ?? 'solid' } : { fillStyle: undefined, fillDensity: undefined }) }), true, `${role}-fill`), pickable && fills, pickable && density),
        h('td', { 'data-name': '太さ' }, lined && width),
        h('td', { 'data-name': '線の種類' }, lined && kind, role === 'line' && route),
        h('td', { 'data-name': '角' }, filled && corner));
    };
    const saveButton = button('保存', { id: 'settings-theme-save', class: 'primary' });
    saveButton.addEventListener('click', () => { void saveTheme(); });
    const cancel = button('やめる', { id: 'settings-theme-cancel' });
    cancel.addEventListener('click', () => { editing = null; say(''); render(); });
    return [
      h('div', { class: 'st-form-head' }, sample, h('div', { class: 'st-form-top' },
        field('名前', name, 'settings-theme-name'), field('説明（AI がテーマを選ぶときに読みます）', desc, 'settings-theme-desc'),
        h('div', { class: 'st-row' }, field('背景', paper), field('フォント', font, 'settings-theme-font'), field('手書きの粗さ', rough, 'settings-theme-roughness')))),
      h('table', { class: 'st-roles' },
        h('thead', {}, h('tr', {}, h('th', { text: '描くもの' }), h('th', { text: '線・文字の色' }), h('th', { text: '塗り' }), h('th', { text: '太さ' }), h('th', { text: '線の種類' }), h('th', { text: '角' }))),
        h('tbody', {}, ...THEME_ROLES.map(roleRow))),
      h('p', { class: 'st-help', text: '「指定なし」の所は、そのとき選んでいる色や線のままになります（AI が描くときは標準の見た目です）。' }),
      h('div', { class: 'st-row st-end' }, cancel, saveButton),
    ];
  }

  async function saveTheme(): Promise<boolean> {
    if (!editing) return false;
    const read = readTheme(editing.theme);
    if (!read) {
      say('名前を入れてください（64 文字まで）。', true);
      return false;
    }
    const list = state.settings.themes;
    // (A new one: under an id that is free by now — the settings may have been read again since.)
    const clean = editing.fresh ? { ...read, id: freeThemeId(read.id, themes().map((t) => t.id)) } : read;
    const next = list.some((t) => t.id === clean.id) ? list.map((t) => (t.id === clean.id ? clean : t)) : [...list, clean];
    // (Not written: the form stays as it is.)
    return save({ ...state.settings, themes: next }, `「${clean.name}」を保存しました`, [], () => { editing = null; });
  }

  // ---- what a new drawing starts as ----

  /** One of the things there are, or none; what is kept stays to be seen when it is not (or no longer) among them. */
  function choice(none: string, there: readonly { id: string; name: string }[], now: string | null, id: string): HTMLSelectElement {
    const gone = now !== null && !there.some((t) => t.id === now) ? [{ value: now, label: `${now}（今はありません）` }] : [];
    return select([{ value: '', label: none }, ...there.map((t) => ({ value: t.id, label: t.name })), ...gone], now ?? '', { id });
  }

  function defaultsPane(): Child[] {
    const d = state.settings.defaults, over = inForce(['theme', 'template']);
    const theme = choice('前に使った見た目のまま', themes(), d.theme, 'settings-default-theme');
    theme.addEventListener('change', () => { void save({ ...state.settings, defaults: { ...state.settings.defaults, theme: theme.value || null } }, `新しい図のテーマを「${theme.selectedOptions[0].text}」にしました`, ['theme']).then((ok) => {
      // (Taken away in another window: not chosen (mergedSettings), and no longer in the list.)
      if (ok && theme.value && !themes().some((t) => t.id === theme.value)) say(`テーマ「${theme.selectedOptions[0].text}」は、もうありません（別のウィンドウで消されました）。選び直してください`, true);
    }); });
    const template = choice('なし（白紙）', state.templates, d.template, 'settings-default-template');
    template.addEventListener('change', () => { void save({ ...state.settings, defaults: { ...state.settings.defaults, template: template.value || null } }, `新しい図のテンプレートを「${template.selectedOptions[0].text}」にしました`, ['template']); });
    // 動き: how a change of the file is shown in the open drawing (kept in the preferences, not in the settings file).
    const prefs = state.livePrefs;
    const keep = (next: Partial<typeof prefs>, said: string) => { state.livePrefs = { ...state.livePrefs, ...next }; say(said); const about = saidNo; void editor.savePrefs()?.then((ok) => { if (!ok && about === saidNo) say('変えましたが、保存できませんでした（konai-draw を閉じると、元に戻ります）', true); }); };
    const motion = select([{ value: 'auto', label: '自動（OS の「動きを減らす」に従う）' }, { value: 'on', label: '入' }, { value: 'off', label: '切' }], prefs.motion, { id: 'settings-motion' });
    motion.addEventListener('change', () => keep({ motion: motion.value === 'on' || motion.value === 'off' ? motion.value : 'auto' }, '動きの設定を変えました'));
    const tick = (id: string, label: string, on: boolean, change: (v: boolean) => void) => {
      const box = h('input', { type: 'checkbox', id, checked: on });
      box.checked = on;
      box.addEventListener('change', () => change(box.checked));
      return h('label', { class: 'st-tick' }, box, label);
    };
    return [
      h('label', { class: 'st-field', for: 'settings-default-theme' }, h('span', { text: '新しい図のテーマ' }), theme),
      h('label', { class: 'st-field', for: 'settings-default-template' }, h('span', { text: '新しい図のテンプレート' }), template),
      h('p', { class: 'st-help', text: '「新規」で作る図の始まり方です。「前に使った見た目のまま」は、前に使った色や字で始まります。いつもの見た目に戻して始めるには「標準」を選びます。' }),
      h('p', { class: 'st-help', text: 'AI が新しく作る図も、このテーマになります（「前に使った見た目のまま」なら標準の見た目。テンプレートは使いません）。' }),
      over && h('p', { class: 'st-help st-over', text: over }),
      h('label', { class: 'st-field', for: 'settings-motion' }, h('span', { text: '動き' }), motion),
      h('p', { class: 'st-help', text: '開いている図のファイルが外で変わったとき（AI が描いたとき）の見せ方です。「切」にすると、変更はいっぺんに出て、視点は一瞬で移ります（光る縁と、下の知らせは出ます）。' }),
      tick('settings-live-reveal', '変更を順に見せる（足された要素が順に現れ、動いた要素は滑る）', prefs.reveal, (v) => keep({ reveal: v }, v ? '変更を順に見せます' : '変更をいっぺんに出します')),
      tick('settings-live-follow', '変更を追って視点を動かす', prefs.follow, (v) => keep({ follow: v }, v ? '変更を追って視点を動かします' : '視点は動かしません')),
    ];
  }

  // ---- the libraries ----

  function librariesPane(): Child[] {
    // The user's own are put in order here; those of the folder's settings come first as they are written there.
    const own = libraries.filter((l) => !l.folder);
    const move = async (id: string, by: number) => {
      if (!api) return;
      // (From the order as it is now: one pressed twice moves twice.)
      const now = libraries.filter((l) => !l.folder), i = now.findIndex((l) => l.id === id);
      if (!now[i] || !now[i + by]) return;
      [now[i], now[i + by]] = [now[i + by], now[i]];
      libraries = [...libraries.filter((l) => l.folder), ...now];
      const mine = libraries, res = await api.libraryOrder(now.map((l) => l.id));
      if (libraries !== mine) return;
      if (!Array.isArray(res)) {
        libraries = await api.libraryLibraries();
        render();
        return say('並べ替えられませんでした', true);
      }
      libraries = res;
      editor.reloadLibrary();
      say('並びを変えました');
      render();
    };
    const rows = libraries.map((l, at) => {
      const words = h('span', { class: 'st-grow' }, h('strong', { text: l.name }), h('span', { class: 'st-call', text: `${at === 0 ? '1 つ目・' : ''}AI での呼び名：${l.id}` }), h('span', { class: 'st-path', text: l.path }));
      if (l.folder) return h('div', { class: 'st-line', 'data-library': l.id, 'data-folder': 'true', role: 'listitem' }, words, h('span', { class: 'st-badge', text: 'フォルダの設定' }));
      const i = own.indexOf(l);
      const up = button('↑', { 'data-act': 'up', 'aria-label': '上へ', disabled: i === 0 }), down = button('↓', { 'data-act': 'down', 'aria-label': '下へ', disabled: i === own.length - 1 });
      up.addEventListener('click', () => { void move(l.id, -1); });
      down.addEventListener('click', () => { void move(l.id, 1); });
      return h('div', { class: 'st-line', 'data-library': l.id, role: 'listitem' }, words, up, down);
    });
    return [
      h('p', { class: 'st-help', text: '素材（アイコンなどの絵）を入れたフォルダの並びです。素材の窓にもこの順で並びます。1 つ目のフォルダの絵は、AI に絵の名前だけで伝わります。ほかのフォルダの絵は「呼び名:絵の名前」と書きます。' }),
      rows.length ? h('div', { class: 'st-list', role: 'list' }, ...rows) : h('p', { class: 'st-help', text: 'まだ素材のフォルダがありません。素材の窓（Ctrl+L）でフォルダを選んでください。' }),
      h('p', { class: 'st-help', text: '足す・名前を変える・フォルダを変える・一覧から外すは、素材の窓（Ctrl+L）の上の並びからできます（名前を右クリック、＋ で追加）。' }),
      ...(libraries.some((l) => l.folder) ? [h('p', { class: 'st-help', text: '「フォルダの設定」の印のものは、開いている図のフォルダの設定（konai-draw.settings.json）にある素材です。自分の素材より先に並びます。ここからは変えられません。' })] : []),
    ];
  }

  // ---- the fonts ----

  function fontsPane(): Child[] {
    const f = state.settings.fonts;
    // (Each press from the settings as they are then: one pressed twice is done twice.)
    const ordered = () => { const { order } = state.settings.fonts; return [...order.filter((id) => FONTS.some((x) => x.id === id)), ...FONTS.map((x) => x.id).filter((id) => !order.includes(id))]; };
    const order = ordered();
    const write = (change: Partial<Settings['fonts']>, done: string) => { void save({ ...state.settings, fonts: { ...state.settings.fonts, ...change } }, done, ['fonts']); };
    const rows = order.map((id, i) => {
      const info = FONTS.find((x) => x.id === id) ?? FONTS[0];
      const shown = h('input', { type: 'checkbox', 'data-act': 'shown', checked: !f.hidden.includes(id) });
      shown.addEventListener('change', () => write({ hidden: [...state.settings.fonts.hidden.filter((x) => x !== id), ...(shown.checked ? [] : [id])] }, shown.checked ? `「${info.label}」を一覧に出します` : `「${info.label}」を一覧から隠しました`));
      const swap = (by: number) => { const next = ordered(), at = next.indexOf(id); if (!next[at + by]) return; [next[at], next[at + by]] = [next[at + by], next[at]]; write({ order: next }, '並びを変えました'); };
      const up = button('↑', { 'data-act': 'up', 'aria-label': '上へ', disabled: i === 0 }), down = button('↓', { 'data-act': 'down', 'aria-label': '下へ', disabled: i === order.length - 1 });
      up.addEventListener('click', () => swap(-1));
      down.addEventListener('click', () => swap(1));
      const sample = h('span', { class: 'st-font-sample', text: 'Aa あ 図' });
      sample.style.fontFamily = fontStack(info.id);
      return h('div', { class: 'st-line', 'data-font': id, role: 'listitem' }, h('label', { class: 'st-grow' }, shown, sample, h('strong', { text: info.label })), up, down);
    });
    return [
      h('p', { class: 'st-help', text: 'フォントを選ぶ一覧の並びと、一覧に出すかどうかです。AI にもこの並びで伝わります。先頭にしても、次に書く文字のフォントは変わりません。全部隠すと、konai-font だけが出ます。' }),
      h('div', { class: 'st-list', role: 'list' }, ...rows),
    ];
  }

  // ---- how an AI draws ----

  const aiForm = ({ defaults, mcp }: Settings): AiForm => ({ direction: defaults.direction ?? DIRECTIONS[0].id, side: String(mcp.renderMaxSide), folders: mcp.iconFolders.join('\n'), words: mcp.instructions });

  function aiPane(): Child[] {
    // (Drawn again with something written in it: that stays.)
    if (!ai || !unsaved()) ai = { form: aiForm(state.settings), was: aiForm(state.settings) };
    const form = ai.form;
    const way = select(DIRECTIONS.map((x) => ({ value: x.id, label: x.label })), form.direction, { id: 'settings-default-direction' });
    way.addEventListener('change', () => { form.direction = DIRECTIONS.find((x) => x.id === way.value)?.id ?? form.direction; });
    const now = Number(form.side);
    const side = select([...RENDER_SIZES.map((s) => s.side), ...(RENDER_SIZES.some((s) => s.side === now) ? [] : [now])].map((n) => ({ value: String(n), label: sizeName(n, '今の大きさ') })), form.side, { id: 'settings-render-side' });
    side.addEventListener('change', () => { form.side = side.value; });
    const folders = h('textarea', { id: 'settings-icon-folders', rows: '3', spellcheck: 'false', placeholder: 'aws\nteam:network' });
    folders.value = form.folders;
    const missing = h('p', { class: 'st-help st-bad', id: 'settings-icon-missing', text: notFound, hidden: !notFound });
    folders.addEventListener('input', () => { form.folders = folders.value; missing.hidden = true; });
    const words = h('textarea', { id: 'settings-instructions', rows: '6', maxlength: String(MAX_INSTRUCTIONS), spellcheck: 'false', placeholder: '例：ラベルは日本語で。色はテーマに任せる。' });
    words.value = form.words;
    const count = h('span', { class: 'st-count', text: `${form.words.length} / ${MAX_INSTRUCTIONS}` });
    words.addEventListener('input', () => { form.words = words.value; count.textContent = `${words.value.length} / ${MAX_INSTRUCTIONS}`; });
    const saveButton = button('保存', { id: 'settings-ai-save', class: 'primary' });
    saveButton.addEventListener('click', () => { void saveAi(); });
    const over = (item: LayeredItem) => { const said = inForce([item]); return said && h('p', { class: 'st-help st-over', 'data-over': item, text: said }); };
    return [
      h('p', { class: 'st-help', text: 'AI が図を描くときの決まりです。右下の「AI」ボタンにも、つないだ AI にも効きます。' }),
      h('div', { class: 'st-pair' },
        h('div', { class: 'st-group' }, h('label', { class: 'st-field', for: 'settings-default-direction' }, h('span', { text: 'AI が箱を並べる向き' }), way),
          h('p', { class: 'st-help', text: '向きを頼まなかったときに使います。前に AI が並べた図は、そのときの向きのままです。' }), over('direction')),
        h('div', { class: 'st-group' }, h('label', { class: 'st-field', for: 'settings-render-side' }, h('span', { text: 'AI が図を確かめる絵の大きさ' }), side),
          h('p', { class: 'st-help', text: '小さくすると、AI の利用量が減ります。細かい字は読みにくくなります。' }), over('renderMaxSide'))),
      h('label', { class: 'st-field st-wide', for: 'settings-icon-folders' }, h('span', { text: 'AI に使わせる素材のフォルダ（1 行に 1 つ。空なら全部）' }), folders),
      missing,
      h('p', { class: 'st-help', text: '1 つ目の素材の中のフォルダは、名前だけ書きます（例：aws）。ほかの素材は、「素材」の画面にある呼び名を書きます（例：team。その中のフォルダは team:network）。' }),
      over('iconFolders'),
      h('label', { class: 'st-field st-wide', for: 'settings-instructions' }, h('span', {}, 'AI への追加の指示 ', count), words),
      h('p', { class: 'st-help', id: 'settings-instructions-help', text: 'AI に最初から届くのは、はじめの約 170〜330 字です（ほかの設定の量で変わります）。続きは、必要なときに読まれます。大事なことを先に書いてください。' }),
      state.settingsLayer.mcp.instructions !== state.settings.mcp.instructions && h('p', { class: 'st-help st-over', 'data-over': 'instructions', text: 'この図ではフォルダの設定の指示も効いています（自分の指示より先に AI へ渡ります）。' }),
      h('div', { class: 'st-row st-end' }, saveButton),
    ];
  }

  // ---- joining an AI ----

  /** How an AI starts this konai-draw; null: not known yet. Asked anew each time the pane is shown. */
  let place: AiPlace | null = null;
  let joining: AiName = 'claude-code', shell: Shell = 'powershell', folder: string | null = null;
  /** The try: under way, or what it came to; null: none yet. */
  let tried: AiTried | 'now' | null = null;
  async function askPlace(): Promise<void> {
    place = api ? await api.aiPlace().catch(() => null) : null;
    if (!root.hidden && tab === 'connect') {
      if (api && !place) say('konai-draw の場所を調べられませんでした。設定を開き直してください。', true);
      render();
    }
  }
  async function copy(words: string, done: string): Promise<void> {
    if (api && await api.copyText(words).catch(() => false)) say(done);
    else say('コピーできませんでした。文を選んで、コピーしてください。', true);
  }
  async function tryIt(): Promise<void> {
    if (!api || tried === 'now') return;
    tried = 'now';
    say('');
    render();
    // (How long it has been waited for, so that it is seen to go on.)
    const from = Date.now();
    const clock = setInterval(() => { const el = document.getElementById('settings-connect-clock'); if (el) el.textContent = ` ${Math.round((Date.now() - from) / 1000)} 秒`; }, 1000);
    const was = [joining, folder].join();
    const came = await api.aiTry(joining === 'claude-desktop' ? folder : null).catch((err: unknown): AiTried => ({ ok: false, why: 'refused', detail: String(err) }));
    clearInterval(clock);
    // (Another AI or folder chosen meanwhile: this says nothing of it.)
    tried = was === [joining, folder].join() ? came : null;
    // (The AppImage was moved meanwhile: the text shown is out of date as well.)
    if (!came.ok && came.why === 'gone') place = { state: 'gone' };
    if (!root.hidden && tab === 'connect') {
      render();
      // (The button was off meanwhile, and the focus with it.)
      if (document.activeElement === document.body) document.getElementById('settings-connect-try')?.focus();
    }
  }

  function connectPane(): Child[] {
    const intro = h('div', { class: 'st-box' }, h('strong', { text: '右下の「AI」ボタンを使うだけなら、ここでの登録は要りません' }),
      h('p', { class: 'st-help', text: 'Claude Code を入れてサインインしてあれば、そのまま使えます。下の手順は、Claude Code などの側から konai-draw に図を描かせたいときのものです。' }));
    if (!place) return [intro];
    if (place.state === 'portable') return [intro, h('p', { class: 'st-note', id: 'settings-connect-portable', text: 'AI とつなぐには、インストーラー版の konai-draw を使ってください。' })];
    if (place.state === 'gone') return [intro, h('p', { class: 'st-note', id: 'settings-connect-gone', text: TRY_WORDS.gone })];
    const at = place;
    const step = (n: number, words: string) => h('p', { class: 'st-step' }, h('b', { text: `${n}.` }), ` ${words}`);
    const choice = (id: string, label: string, on: boolean, run: () => void) => {
      const b = button(label, { 'data-choice': id, 'aria-pressed': String(on), class: 'st-choice' });
      b.addEventListener('click', () => { run(); tried = tried === 'now' ? tried : null; say(''); render(); pane.querySelector<HTMLElement>(`[data-choice="${id}"]`)?.focus(); });
      return b;
    };
    const act = (label: string, id: string, run: () => void, primary = false, disabled = false) => {
      const b = button(label, { id, disabled, ...(primary ? { class: 'primary' } : {}) });
      b.addEventListener('click', run);
      return b;
    };
    const help = (words: string, id = '') => h('p', { class: 'st-help', text: words, ...(id ? { id } : {}) });
    const text = (words: string) => h('pre', { class: 'st-code', id: 'settings-connect-text', tabindex: '0', text: words });
    const windows = at.platform === 'win32';
    const lasting = at.entry === 'taken' ? '設定フォルダに「konai-draw-app」という別の物があるので、今のファイルの場所を入れました。新しい版に替えたら、登録し直してください。'
      : at.entry === 'failed' ? '設定フォルダに書き込めないので、今のファイルの場所を入れました。新しい版に替えたら、登録し直してください。'
        : `konai-draw の場所は自動で入ります。${at.entry === 'held' ? '新しい版に替えても、一度開けばそのまま使えます。' : ''}`;
    const kids: Child[] = [intro, step(1, '使う AI を選ぶ'), h('div', { class: 'st-row' }, ...AIS.map((a) => choice(a.id, a.label, joining === a.id, () => { joining = a.id; })))];
    if (joining === 'claude-desktop') {
      const pick = act('選ぶ…', 'settings-connect-folder', () => {
        void api?.aiFolder().catch(() => null).then((dir) => { if (dir) { folder = dir; tried = tried === 'now' ? tried : null; say(''); render(); } });
      }, !folder);
      kids.push(step(2, '図を置くフォルダを選ぶ'), h('div', { class: 'st-row st-middle' }, h('span', { class: 'st-folder', text: folder ?? 'まだ選んでいません' }), pick), help('AI は、このフォルダの中の図だけを読み書きします。'),
        step(3, '下をコピーして、Claude Desktop の設定ファイルに書き足す'));
      if (folder) {
        const entry = desktopEntry(at, folder), whole = desktopEntry(at, folder, true);
        kids.push(text(entry),
          h('div', { class: 'st-row st-middle' }, act('コピー', 'settings-connect-copy', () => { void copy(entry, 'コピーしました。設定ファイルの "mcpServers" の { } の中に貼り付けてください。'); }, true), help('"mcpServers" の { } の中に入れます。ほかの物があるときは、間を「,」で区切ります。')),
          h('div', { class: 'st-row st-middle' }, h('span', { class: 'st-help', text: 'ファイルが空か、まだ無いときは' }), act('全体の文をコピー', 'settings-connect-whole', () => { void copy(whole, 'コピーしました。設定ファイルにそのまま貼り付けてください。'); })),
          help(`設定ファイル：${desktopFile(at.platform)}　見つからないときは、Claude Desktop の設定の「開発者」から開きます。保存したら、Claude Desktop を終了して開き直します。外すときは、書き足した所を消します。`, 'settings-connect-file'), help(lasting, 'settings-connect-lasting'));
      } else kids.push(help('フォルダを選ぶと、ここに文が出ます。'));
    } else {
      const ai = joining, sh: Shell = windows ? shell : 'sh';
      const where = sh === 'powershell' ? 'PowerShell ' : sh === 'cmd' ? 'コマンド プロンプト' : 'ターミナル';
      const line = addLine(ai, at, sh);
      kids.push(step(2, `下の 1 行をコピーして、${where}に貼り付けて実行する`));
      if (windows) kids.push(h('div', { class: 'st-row' }, choice('powershell', 'PowerShell', sh === 'powershell', () => { shell = 'powershell'; }), choice('cmd', 'コマンド プロンプト（cmd）', sh === 'cmd', () => { shell = 'cmd'; })));
      if (line === null) kids.push(h('p', { class: 'st-note', text: 'konai-draw の場所に「%」が入っているので、コマンド プロンプトでは登録できません。PowerShell を選んでください。' }));
      else {
        kids.push(text(line),
          h('div', { class: 'st-row st-middle' }, act('コピー', 'settings-connect-copy', () => { void copy(line, `コピーしました。${where}に貼り付けて、Enter を押してください。`); }, true), help(lasting, 'settings-connect-lasting')),
          h('div', { class: 'st-row st-middle' }, h('span', { class: 'st-help', text: ai === 'claude-code' ? '「already exists」と出たら登録ずみです。やり直すときは、先に' : 'もう一度実行すると、前の登録と入れ替わります。やめるときは' }),
            act('登録を外す 1 行をコピー', 'settings-connect-remove', () => { void copy(removeLine(ai), `コピーしました。${where}に貼り付けて、Enter を押すと、登録が外れます。`); })));
      }
    }
    const now = tried;
    kids.push(step(joining === 'claude-desktop' ? 4 : 3, 'konai-draw の側が動くか試す'),
      h('div', { class: 'st-row st-middle' }, act(now === 'now' ? '試しています…' : '試す', 'settings-connect-try', () => { void tryIt(); }, false, now === 'now' || (joining === 'claude-desktop' && !folder)),
        h('span', { id: 'settings-connect-tried', role: 'status', class: now && now !== 'now' ? (now.ok ? 'st-good' : 'st-bad') : '', text: now === 'now' ? '返事を待っています（長くて 60 秒）…' : !now ? '' : now.ok ? '✓ 動きました。' : TRY_WORDS[now.why] }),
        now === 'now' && h('span', { class: 'st-help', id: 'settings-connect-clock', 'aria-hidden': 'true' })),
      now && now !== 'now' && !now.ok && !!now.detail && h('details', { class: 'st-help' }, h('summary', { text: '問い合わせるときに伝える内容' }), h('pre', { class: 'st-code', text: now.detail })),
      help('AI の側に登録できたかは、ここでは分かりません。AI に「konai-draw で四角を 1 つ描いて」と頼んで確かめます。'));
    return kids;
  }

  function saveAi(): Promise<boolean> {
    if (!ai) return Promise.resolve(false);
    const { form, was } = ai, now = state.settings, sent = { ...form };
    // (Only what was written here: the settings may have been read again since the form opened.)
    return save({
      ...now, defaults: { ...now.defaults, ...(form.direction === was.direction ? {} : { direction: form.direction }) },
      mcp: {
        renderMaxSide: form.side === was.side ? now.mcp.renderMaxSide : Number(form.side),
        iconFolders: form.folders === was.folders ? now.mcp.iconFolders : form.folders.split('\n').map((l) => l.trim()).filter(Boolean),
        instructions: form.words === was.words ? now.mcp.instructions : form.words,
      },
    }, `「${AI_LABEL}」を保存しました（つないだ AI が始めに読む説明には、次に始めたときから入ります）`, ['direction', 'renderMaxSide', 'iconFolders'],
    // (Written on since 保存 was pressed: that is not saved yet, and stays.)
    () => { ai = ai && JSON.stringify(ai.form) !== JSON.stringify(sent) ? { form: ai.form, was: sent } : null; });
  }

  // ---- handing settings on ----

  function handOnPane(): Child[] {
    const tick = (label: string, attrs: Readonly<Record<string, string | boolean | undefined>>, checked: boolean) => {
      const box = h('input', { type: 'checkbox', checked, ...attrs });
      return { box, row: h('label', { class: 'st-tick' }, box, label) };
    };
    const own = state.settings.themes.map((t) => tick(`テーマ「${t.name}」`, { 'data-export-theme': t.id }, true));
    const defaults = tick('新しい図のテーマとテンプレート、AI が箱を並べる向き', { id: 'settings-export-defaults' }, true);
    const mcp = tick('AI の描き方（確かめる絵の大きさ、使わせる素材のフォルダ、追加の指示）', { id: 'settings-export-mcp' }, true);
    const fonts = tick('フォントの並び', { id: 'settings-export-fonts' }, true);
    const content = () => exportContent(state.settings, { themes: own.filter((t) => t.box.checked).map((t) => t.box.dataset.exportTheme ?? ''), defaults: defaults.box.checked, mcp: mcp.box.checked, fonts: fonts.box.checked });
    const toFile = button('ファイルに書き出す…', { id: 'settings-export-file' });
    toFile.addEventListener('click', async () => {
      const res = api ? await api.settingsExport(content()) : null;
      if (res) say(res.ok ? `書き出しました：${res.path}` : `書き出せませんでした: ${res.error}`, !res.ok);
    });
    const toFolder = button('フォルダの設定として書き出す…', { id: 'settings-export-folder', 'data-tip': '選んだフォルダに konai-draw.settings.json を置きます。そのフォルダの図と、そこで起動した AI に効きます' });
    toFolder.addEventListener('click', async () => {
      const res = api ? await api.settingsExportFolder(content()) : null;
      if (!res) return;
      say(res.ok ? `書き出しました：${res.path}` : `書き出せませんでした: ${res.error}`, !res.ok);
      if (res.ok) { await loadSettings(); render(); }
    });
    const read = button('設定ファイルを読み込む…', { id: 'settings-import' });
    read.addEventListener('click', async () => {
      const res = api ? await api.settingsImport() : null;
      if (!res) return;
      if (!res.ok) return say(res.error, true);
      // (Beside the settings as they are now: another window may have changed them.)
      await loadSettings();
      incoming = { name: res.name, raw: res.raw, plan: importPlan(state.settings, res.raw) };
      say('');
      render();
    });
    return [
      h('h3', { text: '書き出す' }),
      h('p', { class: 'st-help', text: '自分の設定から、ほかの人やフォルダに渡すものを選びます。素材（自分のパソコンのフォルダ）は入りません。' }),
      h('div', { class: 'st-ticks' }, ...own.map((t) => t.row), defaults.row, mcp.row, fonts.row),
      h('div', { class: 'st-row' }, toFile, toFolder),
      h('h3', { text: '読み込む' }),
      h('div', { class: 'st-row' }, read),
      ...(incoming ? importPane(incoming) : []),
    ];
  }

  function importPane(file: { name: string; raw: Record<string, unknown>; plan: ImportPlan }): Child[] {
    const plan = file.plan, got = readSettings(file.raw);
    const themeRows = plan.themes.map(({ theme, exists }) => {
      const how = select(exists ? [{ value: 'skip', label: '飛ばす' }, ...(isOwn(theme.id) ? [{ value: 'replace', label: '置き換える' }] : []), { value: 'add', label: '別の名前で足す' }] : [{ value: 'add', label: '取り込む' }, { value: 'skip', label: '飛ばす' }],
        exists ? 'skip' : 'add', { 'data-import-theme': theme.id });
      return h('div', { class: 'st-line' }, themeSample(theme), h('span', { class: 'st-grow' }, h('strong', { text: theme.name }), exists && h('span', { class: 'st-badge', text: '同じテーマがあります' })), how);
    });
    const item = (key: keyof Omit<ImportChoices, 'themes'>, there: boolean, label: string, detail: string) => there && h('label', { class: 'st-tick' }, h('input', { type: 'checkbox', 'data-import-item': key }), label, h('span', { class: 'st-detail', text: detail }));
    const take = button('選んだものを取り込む', { id: 'settings-import-apply', class: 'primary' });
    take.addEventListener('click', async () => {
      const themeChoices: Record<string, ThemeChoice> = {};
      for (const s of pane.querySelectorAll<HTMLSelectElement>('[data-import-theme]')) themeChoices[s.dataset.importTheme ?? ''] = s.value === 'replace' ? 'replace' : s.value === 'add' ? 'add' : 'skip';
      const on = (key: string) => pane.querySelector<HTMLInputElement>(`[data-import-item="${key}"]`)?.checked === true;
      await loadSettings();
      const next = applyImport(state.settings, file.raw, { themes: themeChoices, defaults: on('defaults'), fonts: on('fonts'), renderMaxSide: on('renderMaxSide'), iconFolders: on('iconFolders'), instructions: on('instructions') });
      const about: LayeredItem[] = [];
      if (on('defaults')) for (const item of ['theme', 'direction', 'template'] as const) if (got.defaults[item] !== null) about.push(item);
      for (const item of ['fonts', 'renderMaxSide', 'iconFolders'] as const) if (on(item)) about.push(item);
      incoming = null;
      await save(next, `${file.name} から取り込みました`, about);
    });
    // (Only what the file says: the rest stays as it is.)
    const { theme: t, direction: d, template: tpl } = got.defaults;
    const template = state.templates.find((x) => x.id === tpl);
    const named = t && themeNamed([...got.themes, ...themes()], t);
    const defaultsSaid = [t && (named ? `テーマ「${named.name}」` : `テーマ「${t}」（このアプリにはまだありません）`), d && `向き「${direction(d)}」`, tpl && (template ? `テンプレート「${template.name}」` : `テンプレート「${tpl}」（このアプリにはまだありません）`)].filter(Boolean).join('、');
    const none = !plan.themes.length && !plan.defaults && !plan.fonts && !plan.renderMaxSide && !plan.iconFolders && !plan.instructions;
    return [
      h('div', { id: 'settings-import-plan', class: 'st-plan' },
        h('p', { class: 'st-help', text: none ? `${file.name} には、取り込めるものがありません。` : `${file.name} の中身です。取り込むものを選んでください（印を付けたものだけ入ります）。` }),
        ...themeRows,
        item('defaults', plan.defaults, '新しい図の始まり方・箱を並べる向き', defaultsSaid),
        item('fonts', plan.fonts, 'フォントの並び', got.fonts.order.map((id) => FONTS.find((f) => f.id === id)?.label ?? id).join('、')),
        item('renderMaxSide', plan.renderMaxSide, 'AI が図を確かめる絵の大きさ', sizeName(got.mcp.renderMaxSide)),
        item('iconFolders', plan.iconFolders, 'AI に使わせる素材のフォルダ', got.mcp.iconFolders.join('、') || '（全部）'),
        item('instructions', plan.instructions, 'AI への追加の指示', got.mcp.instructions),
        !none && h('div', { class: 'st-row st-end' }, take)),
    ];
  }

  $('settings-close').addEventListener('click', () => { void leave(); });
  backdrop.addEventListener('pointerdown', () => { void leave(); });
  root.addEventListener('input', () => { givenUp = false; });

  editor.openSettings = () => { void open(); };
  editor.loadSettings = loadSettings;
  editor.closeSettings = close;
  editor.leaveSettings = async () => {
    if (givenUp || root.hidden) return true;
    const left = await leaveForm();
    if (left === 'gone' && unsaved()) givenUp = true;
    return left !== 'stay';
  };
  editor.settingsKept = () => { givenUp = false; };
  editor.useTheme = useTheme;
  // Until the file is read the settings are empty: as konai-draw was before there were any.
  state.settings = emptySettings();
  state.settingsLayer = state.settings;
}
