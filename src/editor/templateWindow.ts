// Templates in the app (… menu, and the 設定 window's テンプレート): テンプレートから作る — pick one by its picture,
// write the words of its slots, place it —; テンプレートに保存 — the drawing (or what is selected) kept as a
// template with its name, when to use it, tags, and which of its words are slots —; and the list of them in the
// settings. Nothing about what a template is lives here: reading, finding and writing one is core/templates.ts,
// and placing one is the template operation (core/ops.ts), as an agent places it.
import { plainReason } from '../core/kindBase.ts';
import { ALL_LIBRARIES } from '../core/library.ts';
import type { LibraryImage } from '../core/library.ts';
import { decodeImage } from '../importImage.ts';
import type { DecodedImage } from '../importImage.ts';
import { layeredTemplates, rankTemplates, readTemplate, templateIdFrom, templateText, slotWords, wordsOf } from '../core/templates.ts';
import type { Template, TemplateSlot } from '../core/templates.ts';
import { builtinTemplates } from '../core/builtinTemplates.ts';
import { isKey } from '../core/scene.ts';
import { parseTagText } from '../core/library.ts';
import { unionOuterBounds } from '../core/rotate.ts';
import { toScene } from '../core/view.ts';
import type { DrawElement } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** A template's picture in a list is at most this many pixels on its long side. */
const THUMBNAIL_SIDE = 480;
const SOURCE_LABELS = { project: 'フォルダ', user: '自分', builtin: '同梱' } as const;

type Child = Node | string | null | undefined | false;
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

export function installTemplateWindow(editor: Editor): void {
  const { state, canvas, api, images } = editor;
  const root = $('template-window');
  const backdrop = $('template-backdrop');
  const title = $('template-title');
  const body = $('template-body');
  const message = $('template-message');
  const run = $<HTMLButtonElement>('template-run');
  const keys = $('template-keys');
  let mode: 'pick' | 'save' = 'pick';
  let chosen: string | null = null;
  let query = '';
  /** The pick window's picture slots: what was typed to look for a picture, and the picture chosen (by the slot's key). */
  const iconQuery = new Map<string, string>(), iconPick = new Map<string, LibraryImage>();
  let iconTimer: number | undefined;
  /** The pictures of templates, by id and the length of their file (made once; made again when the template changes). */
  const thumbnails = new Map<string, Promise<string | null>>();

  const say = (words: string) => {
    message.textContent = words;
    message.hidden = words === '';
  };

  /** Read the templates again: the open drawing's folder's, the user's, then konai-draw's own. */
  async function loadTemplates() {
    const own = builtinTemplates();
    if (!api) {
      state.templates = own;
      return;
    }
    const r = await api.templatesLoad(state.filePath);
    const read = r.files.map((f) => readTemplate(f.text, f.id, f.source)).filter((t): t is Template => t !== null);
    state.templates = layeredTemplates(read.filter((t) => t.source === 'project'), read.filter((t) => t.source === 'user'), own);
  }

  /** A template's picture (a data URL), drawn as the drawing is; its own pictures are taken into the store first. */
  function thumbnail(t: Template): Promise<string | null> {
    const id = `${t.source}:${t.id}:${t.elements.length}:${JSON.stringify(t.elements).length}`;
    let made = thumbnails.get(id);
    if (!made) {
      for (const [fileId, entry] of Object.entries(t.files)) images.add(fileId, entry);
      made = editor.pictureOf(t.elements, t.appState.viewBackgroundColor, THUMBNAIL_SIDE).catch(() => null);
      thumbnails.set(id, made);
    }
    return made;
  }

  /** A template as a card: its picture, name, when to use it, where it comes from. */
  function card(t: Template, picked: boolean): HTMLButtonElement {
    const img = h('img', { class: 'tpl-thumb', alt: '' });
    void thumbnail(t).then((url) => { if (url) img.src = url; });
    return h('button', { type: 'button', class: 'tpl-card', 'data-template': t.id, 'aria-pressed': String(picked), 'data-tip': t.description || t.name },
      img, h('span', { class: 'tpl-name', text: t.name }), h('span', { class: 'tpl-source', text: SOURCE_LABELS[t.source] }));
  }

  // ---- テンプレートから作る ----

  function showPick() {
    title.textContent = 'テンプレートから作る';
    keys.textContent = '差し替える文字は空のままでも置けます ／ Esc 閉じる ／ Ctrl+Enter 置く';
    run.textContent = state.elements.length ? '置く' : 'この図にする';
    const found = rankTemplates(state.templates, query);
    const picked = found.find((t) => t.id === chosen) ?? null;
    run.disabled = !picked;
    const search = h('input', { type: 'search', id: 'template-query', placeholder: '名前・説明・タグでさがす', value: query, 'aria-label': 'テンプレートをさがす' });
    search.addEventListener('input', () => {
      query = search.value;
      const at = search.selectionStart;
      showPick();
      const next = $<HTMLInputElement>('template-query');
      next.focus();
      next.setSelectionRange(at, at);
    });
    const list = h('div', { id: 'template-list' }, ...found.map((t) => {
      const c = card(t, t.id === chosen);
      c.addEventListener('click', () => {
        if (chosen !== t.id) { iconQuery.clear(); iconPick.clear(); }
        chosen = t.id;
        say('');
        showPick();
        // The list is drawn again, and the card pressed (which had the focus) is gone: the focus goes to the card
        // drawn in its place, so the keys of the window (Ctrl+Enter, Tab to the words) go on from it.
        body.querySelector<HTMLButtonElement>('.tpl-card[aria-pressed="true"]')?.focus();
      });
      c.addEventListener('dblclick', () => { chosen = t.id; void place(); });
      return c;
    }));
    const none = !state.templates.length ? 'テンプレートがまだありません。「…」→「この図をテンプレートに保存…」で作れます。'
      : !found.length ? '合うテンプレートがありません' : '';
    const detail = picked ? h('div', { id: 'template-detail' },
      h('p', { class: 'tpl-about' }, h('strong', { text: picked.name }), picked.description ? `　${picked.description}` : '', picked.tags.length ? `　［${picked.tags.join('、')}］` : ''),
      ...(picked.slots.length ? [h('p', { class: 'tpl-how', text: '差し替える文字（空のままなら、テンプレートの文字のままです）' })] : []),
      ...picked.slots.filter((s) => s.what !== 'cells' && s.what !== 'icon').map((s) => {
        const now = slotWords(picked, s.key);
        return h('label', { class: 'tpl-slot' }, h('span', { text: s.hint || now || s.key }), h('input', { type: 'text', 'data-slot': s.key, placeholder: now }));
      }),
      // A picture's slot: another picture from the asset libraries, looked for by a word (empty: the template's own).
      ...(api ? picked.slots.filter((s) => s.what === 'icon').map((s) => iconRow(s.key, s.hint)) : [])) : null;
    body.replaceChildren(search, list, ...(none ? [h('p', { class: 'tpl-none', text: none })] : []), ...(detail ? [detail] : []));
  }

  /** A picture slot's row: a box to look for a picture in the asset libraries, and what was found — one of them is chosen with a press. */
  function iconRow(key: string, hint: string): HTMLElement {
    const found = h('div', { class: 'tpl-icons', 'data-icons-of': key, role: 'listbox', 'aria-label': '見つかった絵' });
    const input = h('input', { type: 'search', 'data-icon-slot': key, placeholder: '素材からさがす（空のままなら、テンプレートの絵のままです）', value: iconQuery.get(key) ?? '', 'aria-label': `絵（${key}）を素材からさがす` });
    const look = async () => {
      const words = input.value.trim();
      iconQuery.set(key, input.value);
      if (!api || !words) { iconPick.delete(key); found.replaceChildren(); return; }
      const res = await api.librarySearch(words, null, ALL_LIBRARIES);
      if (input.value.trim() !== words) return;
      if (!res.ok) { found.replaceChildren(h('span', { class: 'tpl-none', text: res.error === 'no-root' ? '素材ライブラリがまだありません（素材 → フォルダを変更…）' : '素材を読めませんでした' })); return; }
      const now = iconPick.get(key);
      const cards = res.images.slice(0, 8).map((image) => {
        const img = h('img', { alt: '' });
        void api.libraryThumbnail(image.path, image.library).then((t) => { if (t.ok) img.src = t.dataUrl; }, () => undefined);
        const chosenNow = !!now && now.path === image.path && now.library === image.library;
        const b = h('button', { type: 'button', class: 'tpl-icon', role: 'option', 'aria-selected': String(chosenNow), 'data-icon': image.path, 'data-tip': image.description || image.name }, img, h('span', { text: image.name.replace(/\.[^.]+$/, '') }));
        b.addEventListener('click', () => {
          if (iconPick.get(key) === image) iconPick.delete(key); else iconPick.set(key, image);
          for (const o of found.querySelectorAll('.tpl-icon')) o.setAttribute('aria-selected', String(o === b && iconPick.get(key) === image));
        });
        return b;
      });
      found.replaceChildren(...(cards.length ? cards : [h('span', { class: 'tpl-none', text: '合う絵がありません' })]));
    };
    input.addEventListener('input', () => { clearTimeout(iconTimer); iconTimer = window.setTimeout(() => void look(), 200); });
    if (input.value.trim()) void look();
    return h('div', { class: 'tpl-slot tpl-icon-slot' }, h('span', { text: hint || `絵（${key}）` }), h('div', { class: 'tpl-icon-pick' }, input, found));
  }

  /** A prefix no key of the drawing begins with: the template's keys then clash with nothing. */
  function freePrefix(t: Template): string | null {
    const have = new Set(state.elements.map((el) => el.key).filter((k) => k !== undefined));
    if (!t.elements.some((el) => el.key !== undefined && have.has(el.key))) return null;
    for (let n = 2; ; n++) if (![...have].some((k) => k.startsWith(`t${n}.`))) return `t${n}`;
  }

  async function place() {
    const t = state.templates.find((x) => x.id === chosen);
    if (!t) return;
    const fill: Record<string, string> = {};
    for (const input of body.querySelectorAll<HTMLInputElement>('input[data-slot]')) if (input.value.trim() && input.dataset.slot) fill[input.dataset.slot] = input.value;
    // The pictures chosen for picture slots: read first, then named in fill as the operation takes a picture.
    const icons: Record<string, DecodedImage> = {};
    for (const [key, image] of iconPick) {
      if (!api || !t.slots.some((s) => s.key === key && s.what === 'icon')) continue;
      const res = await api.libraryRead(image.path, image.library);
      if (!res.ok) return say(`絵「${image.name}」を読めませんでした`);
      try {
        icons[`picked:${key}`] = await decodeImage(res.bytes, res.mimeType);
      } catch (err) {
        return say(err instanceof Error ? err.message : String(err));
      }
      fill[key] = `picked:${key}`;
    }
    const empty = !state.elements.length;
    // In a drawing that holds things it goes where the person is looking: its middle on the middle of the view.
    const box = unionOuterBounds(t.elements);
    // (Left to right, the middle of what no panel lies over: so the view need not move to show it.)
    const [cx, cy] = toScene(state.view, box ? editor.freeMiddle(box.width * state.view.zoom) : canvas.clientWidth / 2, canvas.clientHeight / 2);
    const prefix = empty ? null : freePrefix(t);
    const at = empty || !box ? {} : { x: Math.round(cx - box.width / 2), y: Math.round(cy - box.height / 2) };
    const r = editor.applyOps([{ op: 'template', id: t.id, ...at, ...(prefix ? { prefix } : {}), ...(Object.keys(fill).length ? { fill } : {}) }], Object.keys(icons).length ? { icons } : {});
    if (!r.ok) return say(`置けませんでした: ${plainReason(r.error)}`);
    close();
    if (empty) editor.fitToScene(true);
    else {
      editor.select(r.ids.filter((id) => state.elements.some((el) => el.id === id)));
      // Too big for the room beside the panels, or the view too far in: the least move shows it.
      editor.reveal(r.ids);
    }
    editor.toast(`テンプレート「${t.name}」を置きました`);
    editor.updateUi();
    editor.requestDraw();
  }

  // ---- テンプレートに保存 ----

  /** What is kept: the selection when there is one, else the whole drawing. */
  const kept = (): DrawElement[] => (state.selectedIds.size ? state.elements.filter((el) => state.selectedIds.has(el.id)) : state.elements);

  function showSave() {
    const part = state.selectedIds.size > 0;
    title.textContent = part ? '選んだものをテンプレートに保存' : 'この図をテンプレートに保存';
    keys.textContent = '自分のテンプレートに保存します ／ Esc 閉じる ／ Ctrl+Enter 保存';
    run.textContent = '保存';
    run.disabled = false;
    // What can be written over: the things with words, and the pictures (a picture's slot is for an agent: it names another picture).
    const worded = kept().filter((el) => el.type === 'image' || (el.type !== 'table' && wordsOf(el).trim() !== ''));
    body.replaceChildren(
      h('label', { class: 'tpl-field' }, h('span', { text: '名前' }), h('input', { type: 'text', id: 'template-name', maxlength: '64', placeholder: '3 層の構成図' })),
      h('label', { class: 'tpl-field' }, h('span', { text: '説明（いつ使うか）' }), h('textarea', { id: 'template-description', maxlength: '500', rows: '2', placeholder: '利用者 → 入口 → アプリ → データベース。Web の構成を説明するときに。' })),
      h('label', { class: 'tpl-field' }, h('span', { text: 'タグ（カンマ区切り）' }), h('input', { type: 'text', id: 'template-tags', placeholder: '構成図, web' })),
      h('p', { class: 'tpl-how', text: worded.length ? '差し替えてよい文字や絵にチェックを入れます。右の欄には、そこに何を書くかを書けます（AI への手がかりにもなります）。絵の差し替えは AI（MCP）からできます。' : '文字や絵のある要素がありません（差し替える場所なしで保存します）。' }),
      h('div', { id: 'template-slots' }, ...worded.map((el) => h('div', { class: 'tpl-slot-row' },
        h('label', {}, h('input', { type: 'checkbox', 'data-slot-of': el.id }), h('span', { text: el.type === 'image' ? `絵（${el.key ?? 'アイコン'}）` : wordsOf(el).replace(/\s+/g, ' ').slice(0, 40) })),
        h('input', { type: 'text', 'data-hint-of': el.id, maxlength: '200', placeholder: 'ここに書くもの（例：データベースの名前）' })))),
    );
    $<HTMLInputElement>('template-name').focus();
  }

  async function save() {
    const name = $<HTMLInputElement>('template-name').value.trim();
    if (!name) return say('名前を入れてください');
    if (!api) return say('この画面では保存できません');
    const elements = kept();
    if (!elements.length) return say('保存する絵がありません');
    // A slot's element needs a key: the one it has, else one made from its words (or slot-1, slot-2…).
    const taken = new Set(state.elements.map((el) => el.key).filter((k) => k !== undefined));
    const given = new Map<string, string>();
    const slots: TemplateSlot[] = [];
    let n = 1;
    for (const box of body.querySelectorAll<HTMLInputElement>('input[data-slot-of]')) {
      if (!box.checked) continue;
      const el = elements.find((e) => e.id === box.dataset.slotOf);
      if (!el) continue;
      let key = el.key;
      if (key === undefined) {
        const words = wordsOf(el).trim().replace(/\s+/g, '-').slice(0, 24);
        key = isKey(words) && !words.includes('>') && !words.includes('.') && !taken.has(words) ? words : '';
        while (!key || taken.has(key)) key = `slot-${n++}`;
        taken.add(key);
        given.set(el.id, key);
      }
      const hint = body.querySelector<HTMLInputElement>(`input[data-hint-of="${el.id}"]`)?.value.trim() ?? '';
      slots.push({ key, hint, ...(el.type === 'image' ? { what: 'icon' as const } : {}) });
    }
    const whole = !state.selectedIds.size;
    const text = templateText(elements.map((el) => (given.has(el.id) ? { ...el, key: given.get(el.id) } : el)),
      { viewBackgroundColor: state.background, ...(state.theme ? { theme: state.theme } : {}), ...(whole && state.kinds.length ? { kinds: state.kinds } : {}) },
      images.files(), { name, description: $<HTMLTextAreaElement>('template-description').value, tags: parseTagText($<HTMLInputElement>('template-tags').value), slots });
    // One of the user's with this name is written over; else a new file named after it.
    const mine = state.templates.filter((t) => t.source === 'user');
    const id = mine.find((t) => t.name === name)?.id ?? templateIdFrom(name, mine.map((t) => t.id));
    const res = await api.templatesSave(id, text);
    if (!res.ok) return say(`保存できませんでした: ${res.error}`);
    await loadTemplates();
    close();
    editor.toast(`テンプレート「${name}」を保存しました`);
  }

  // ---- the window ----

  const submit = () => void (mode === 'pick' ? place() : save());
  /** Ctrl+Enter (⌘+Enter), but not the Enter that ends a conversion while typing Japanese. */
  const isSubmitKey = (e: KeyboardEvent): boolean => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing && e.keyCode !== 229;

  /** A key pressed with the focus outside the window (on the page, after a press on the window's own background): the window's keys are still heard, nothing else is. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (isSubmitKey(e)) submit();
  }

  function open(next: 'pick' | 'save', id?: string) {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    mode = next;
    query = '';
    chosen = id ?? null;
    say('');
    root.dataset.mode = mode;
    root.hidden = false;
    backdrop.hidden = false;
    window.addEventListener('keydown', outsideKey, true);
    editor.updateUi();
    if (mode === 'save') {
      showSave();
      void loadTemplates();
      return;
    }
    showPick();
    // The folders may have changed since they were last read.
    void loadTemplates().then(() => {
      if (root.hidden || mode !== 'pick') return;
      showPick();
      $<HTMLInputElement>('template-query').focus();
    });
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', outsideKey, true);
    canvas.focus();
    editor.updateUi();
  }

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (isSubmitKey(e)) {
      e.preventDefault();
      submit();
    }
  });
  run.addEventListener('click', submit);
  $('template-close').addEventListener('click', close);
  backdrop.addEventListener('pointerdown', close);

  // ---- 設定 → テンプレート ----

  function templatesPane(tell: (words: string, bad?: boolean) => void, again: () => void): Node[] {
    const usual = state.settingsLayer.defaults.template;
    const reload = async () => { await loadTemplates(); again(); };
    const rows = state.templates.map((t) => {
      const img = h('img', { class: 'tpl-thumb', alt: '' });
      void thumbnail(t).then((url) => { if (url) img.src = url; });
      const use = h('button', { type: 'button', text: '使う', 'data-template-use': t.id });
      use.addEventListener('click', () => { editor.closeSettings(); open('pick', t.id); });
      const edit = h('button', { type: 'button', text: '開く', 'data-template-open': t.id, 'data-tip': 'このテンプレートを図として開きます。直したら、同じ名前で「テンプレートに保存」すると置き換わります' });
      edit.addEventListener('click', async () => {
        const full = templateText(t.elements, t.appState, t.files, t);
        if (await editor.openText(full)) { editor.closeSettings(); editor.fitToScene(true); }
      });
      const isUsual = usual === t.id;
      const star = h('button', { type: 'button', text: isUsual ? '既定をやめる' : '既定にする', 'data-template-default': t.id, 'data-tip': '新しい図を、このテンプレートの写しで始めます' });
      star.addEventListener('click', async () => { await editor.setDefaultTemplate(isUsual ? null : t.id); again(); });
      const drop = t.source === 'user' ? h('button', { type: 'button', text: '消す', 'data-template-delete': t.id }) : null;
      drop?.addEventListener('click', async () => {
        const res = api ? await api.templatesDelete(t.id) : null;
        if (res && !res.ok) return tell(`消せませんでした: ${res.error}`, true);
        tell(`テンプレート「${t.name}」を消しました`);
        await reload();
      });
      return h('div', { class: 'tpl-row', 'data-template-row': t.id }, img,
        h('div', { class: 'tpl-row-text' }, h('strong', { text: t.name }), h('span', { class: 'tpl-source', text: `${SOURCE_LABELS[t.source]}${isUsual ? '・既定' : ''}` }),
          h('p', { text: [t.description, t.tags.length ? `［${t.tags.join('、')}］` : '', t.slots.length ? `差し替え ${t.slots.length} か所` : ''].filter(Boolean).join('　') })),
        h('div', { class: 'tpl-row-buttons' }, use, edit, star, drop));
    });
    const read = h('button', { type: 'button', text: '読み込む…', id: 'templates-import', 'data-tip': '.konai のファイルを、自分のテンプレートに入れます' });
    read.addEventListener('click', async () => {
      const res = api ? await api.templatesImport() : null;
      if (!res) return;
      if (!res.ok) return tell(res.error, true);
      tell(`${res.added.length} 個を読み込みました`);
      await reload();
    });
    const out = h('button', { type: 'button', text: 'フォルダに書き出す…', id: 'templates-export', 'data-tip': '選んだフォルダに konai-draw.templates を作って、自分のテンプレートを置きます。そのフォルダの図と、そこで起動した AI が使えます' });
    out.addEventListener('click', async () => {
      const mine = state.templates.filter((t) => t.source === 'user').map((t) => t.id);
      if (!mine.length) return tell('自分のテンプレートがまだありません', true);
      const res = api ? await api.templatesExportFolder(mine) : null;
      if (res) tell(res.ok ? `${res.count} 個を書き出しました：${res.path}` : `書き出せませんでした: ${res.error}`, !res.ok);
    });
    return [
      h('p', { class: 'st-help', text: 'テンプレートは、決まった形の図です。形はテンプレート、見た目（色・線）はテーマで揃えます。作るには、図を描いて「…」→「この図をテンプレートに保存…」。' }),
      ...(rows.length ? rows : [h('p', { class: 'tpl-none', text: 'テンプレートがまだありません' })]),
      h('div', { class: 'st-row' }, read, out),
    ];
  }

  editor.openTemplates = (id) => open('pick', id);
  editor.openSaveTemplate = () => open('save');
  editor.loadTemplates = loadTemplates;
  editor.templatesPane = templatesPane;
}
