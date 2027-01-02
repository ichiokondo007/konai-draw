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
import { freeTemplateName, layeredTemplates, nameTaken, rankTemplates, readTemplate, slotElement, templateIdFrom, templateText, slotWords, wordsOf } from '../core/templates.ts';
import type { KeptSlot, Template } from '../core/templates.ts';
import { builtinTemplates } from '../core/builtinTemplates.ts';
import { DEFAULT_APP_STATE, isKey } from '../core/scene.ts';
import { parseTagText } from '../core/library.ts';
import { unionOuterBounds } from '../core/rotate.ts';
import { toScene } from '../core/view.ts';
import type { DrawElement } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** A template's picture in a list is at most this many pixels on its long side. */
const THUMBNAIL_SIDE = 480;
const SOURCE_LABELS = { project: 'フォルダ', user: '自分', builtin: '最初からある' } as const;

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
  const askBox = $('template-ask');
  let mode: 'pick' | 'save' = 'pick';
  /** The user's own templates, all of them: also one that a folder's of the same id stands before (not in state.templates). */
  let own: Template[] = [];
  /** The save window: what its fields held as it opened; a save under way; what Esc answers to the question on the window (null: none is). */
  let filledWith = '', saving = false, askedBack: (() => void) | null = null;
  /** Counts the times the window was closed: a save that waited goes no further when it was (another drawing came). */
  let closings = 0;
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
    const builtin = builtinTemplates();
    if (!api) {
      state.templates = builtin;
      return;
    }
    const r = await api.templatesLoad(state.filePath);
    const read = r.files.map((f) => readTemplate(f.text, f.id, f.source)).filter((t): t is Template => t !== null);
    own = read.filter((t) => t.source === 'user');
    state.templates = layeredTemplates(read.filter((t) => t.source === 'project'), own, builtin);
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
  /** What the drawing says of the template it is of: of the one it was opened from or saved as, else what its own file says. */
  const remembered = () => state.templateMemo ?? state.template;
  const nameBox = () => $<HTMLInputElement>('template-name');
  const quoted = (words: readonly string[]): string => words.slice(0, 3).map((w) => `「${w}」`).join('') + (words.length > 3 ? `など ${words.length} か所` : '');

  /** What is written in the save window. */
  function written(): string {
    return JSON.stringify([...body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].map((e) => (e instanceof HTMLInputElement && e.type === 'checkbox' ? e.checked : e.value)));
  }

  /** Beside the folded part's name: which of its fields hold something. */
  function sayFilled() {
    const ticked = body.querySelectorAll('input[data-slot-of]:checked').length;
    const has = [$<HTMLTextAreaElement>('template-description').value.trim() && '説明', $<HTMLInputElement>('template-tags').value.trim() && 'タグ', ticked && `差し替える所 ${ticked}`].filter(Boolean);
    $('template-filled').textContent = has.length ? `入力あり：${has.join('・')}` : '';
  }

  /** The slots the drawing was kept with whose elements are not in what is saved now: they go, and that is said. */
  function goneWords(): string {
    const gone = (remembered()?.slots ?? []).filter((s) => !slotElement(s, kept()));
    if (!gone.length) return '';
    // Called by what stood there in the template as it is now; else by what was to be written there.
    const before = own.find((t) => t.id === remembered()?.id) ?? [...own, ...state.templates].find((t) => t.name === remembered()?.name);
    const words = gone.map((s) => ((before?.slots.some((b) => b.key === s.key) && slotWords(before, s.key)) || s.hint || s.key).replace(/\s+/g, ' ').slice(0, 24));
    return `差し替える所だった${quoted(words)}は、${state.selectedIds.size ? '選んだものに入っていない' : '図から無くなっている'}ので、差し替える所から外れます。`;
  }
  function sayGone() {
    const words = goneWords(), line = $('template-gone');
    line.textContent = words;
    line.hidden = words === '';
  }

  function showSave() {
    const part = state.selectedIds.size > 0, before = remembered(), elements = kept();
    title.textContent = part ? '選んだものをテンプレートに保存' : 'この図をテンプレートに保存';
    keys.textContent = '自分のテンプレートに保存します ／ Esc 閉じる ／ Ctrl+Enter 保存';
    run.textContent = '保存';
    run.disabled = false;
    // What can be written over: the things with words, and the pictures (a picture's slot is for an agent: it names
    // another picture). The slots the drawing was kept with come first, as they were — whatever they are of.
    const slotOf = new Map<string, KeptSlot>();
    for (const s of before?.slots ?? []) {
      const el = slotElement(s, elements);
      if (el) slotOf.set(el.id, s);
    }
    const worded = [...[...slotOf.keys()].map((id) => elements.find((el) => el.id === id)).filter((el) => el !== undefined),
      ...elements.filter((el) => !slotOf.has(el.id) && (el.type === 'image' || (el.type !== 'table' && wordsOf(el).trim() !== '')))];
    const shown = (el: DrawElement): string => {
      if (el.type === 'image') return `絵（${el.key ?? 'アイコン'}）`;
      // (A slot of a drawing made with a kind shows what the kind was told: a step's title, not its number.)
      const words = (slotOf.has(el.id) && el.key !== undefined && slotWords({ elements, appState: { ...DEFAULT_APP_STATE, kinds: state.kinds } }, el.key)) || wordsOf(el) || el.key || '';
      return words.replace(/\s+/g, ' ').slice(0, 40);
    };
    body.replaceChildren(
      h('label', { class: 'tpl-field' }, h('span', { text: '名前' }), h('input', { type: 'text', id: 'template-name', maxlength: '64', placeholder: '3 層の構成図', value: before?.name })),
      h('p', { id: 'template-gone', hidden: true }),
      h('details', { id: 'template-more' }, h('summary', {}, '説明・タグ・差し替える所（書かなくてもよい）', h('span', { id: 'template-filled' })), h('div', {},
        h('label', { class: 'tpl-field' }, h('span', { text: '説明（いつ使うか）' }), h('textarea', { id: 'template-description', maxlength: '500', rows: '2', placeholder: '利用者 → 入口 → アプリ → データベース。Web の構成を説明するときに。' }, before?.description)),
        h('label', { class: 'tpl-field' }, h('span', { text: 'タグ（カンマ区切り）' }), h('input', { type: 'text', id: 'template-tags', placeholder: '構成図, web', value: before?.tags.join(', ') })),
        h('p', { class: 'tpl-how', text: worded.length ? '差し替えてよい文字や絵にチェックを入れます。右の欄には、そこに何を書くかを書けます（AI への手がかりにもなります）。' : '文字や絵のある要素がありません（差し替える場所なしで保存します）。' }),
        h('div', { id: 'template-slots' }, ...worded.map((el) => h('div', { class: 'tpl-slot-row' },
          h('label', {}, h('input', { type: 'checkbox', 'data-slot-of': el.id, checked: slotOf.has(el.id) }), h('span', { text: shown(el) })),
          h('input', { type: 'text', 'data-hint-of': el.id, maxlength: '200', placeholder: 'ここに書くもの（例：データベースの名前）', value: slotOf.get(el.id)?.hint })))))),
    );
    filledWith = written();
    sayFilled();
    sayGone();
    nameBox().focus();
  }

  /** A question in the window's place, over what is written in it (which stays). `back`: what Esc answers. The first button has the focus. */
  function ask(words: readonly string[], buttons: readonly { id: string; text: string; primary?: boolean; run: () => void }[], back: () => void, picture?: Template) {
    $('template-ask-words').replaceChildren(...words.filter(Boolean).map((text) => h('p', { text })));
    if (picture) {
      const img = h('img', { class: 'tpl-thumb', alt: '今あるテンプレートの絵' });
      void thumbnail(picture).then((url) => { if (url) img.src = url; });
      $('template-ask-words').append(h('figure', { id: 'template-ask-picture' }, h('figcaption', { text: '今ある方（置き換えると無くなります）' }), img));
    }
    $('template-ask-buttons').replaceChildren(...buttons.map((b) => {
      const el = h('button', { type: 'button', 'data-answer': b.id, class: b.primary ? 'primary' : undefined, text: b.text });
      el.addEventListener('click', b.run);
      return el;
    }));
    root.dataset.asking = '';
    askBox.hidden = false;
    askedBack = back;
    askBox.querySelector('button')?.focus();
  }
  function answered() {
    askedBack = null;
    delete root.dataset.asking;
    askBox.hidden = true;
  }

  /** The name is one that is there already: whether that template is replaced, or — always so for one that cannot be — another name is given. */
  function askName(name: string, taken: NonNullable<ReturnType<typeof nameTaken>>, replace: () => void) {
    const t = taken.template;
    const rename = () => {
      answered();
      const box = nameBox();
      box.value = freeTemplateName(name, [...own, ...state.templates].flatMap((x) => [x.name, x.id]));
      box.focus();
      box.select();
    };
    const back = () => { answered(); nameBox().focus(); };
    const other = { id: 'rename', text: '別の名前にする', run: rename };
    if (taken.by === 'fixed') {
      ask([`「${name}」は、${t.source === 'builtin' ? '始めから入っている見本' : 'この図のフォルダにあるテンプレート'}が使っている名前です。`, 'それは書き換えられないので、別の名前で保存してください。'], [other], back);
      return;
    }
    if (taken.by === 'unclear') {
      ask([`「${t.name}」という名前の自分のテンプレートが、いくつかあります。`, 'どれを置き換えるか決められないので、別の名前で保存してください。'], [other], back);
      return;
    }
    const part = state.selectedIds.size > 0 && kept().length < state.elements.length;
    // What was said of the one that goes, and is not said of this one.
    const lost = [t.description && !$<HTMLTextAreaElement>('template-description').value.trim() && '説明', t.tags.length && !$<HTMLInputElement>('template-tags').value.trim() && 'タグ',
      t.slots.length && !body.querySelector('input[data-slot-of]:checked') && '差し替える所'].filter(Boolean);
    ask([`「${t.name}」は、もうあります。`, part ? `選んでいるもの（${kept().length} 個）だけに置き換えますか？` : '今の図に置き換えますか？', lost.length ? `前の${lost.join('・')}は無くなります。` : '', goneWords()],
      [other, { id: 'replace', text: '置き換える', primary: true, run: () => { answered(); replace(); } }], back, t);
  }

  /** `over`: the template the person said is to be replaced (its id). */
  async function save(over?: string) {
    if (saving || askedBack) return;
    const name = nameBox().value.trim();
    if (!name) return say('名前を入れてください');
    if (!api) return say('この画面では保存できません');
    if (!kept().length) return say('保存する絵がありません');
    say('');
    saving = root.inert = true;
    const of = closings;
    try {
      // (Read again: another window may have saved one meanwhile.)
      await loadTemplates();
      if (of !== closings) return;
      const taken = nameTaken(name, own, state.templates, remembered()?.id);
      if (taken && !(taken.by === 'own' && taken.template.id === over)) {
        root.inert = false;
        return askName(name, taken, () => void save(taken.template.id));
      }
      await write(name, over ?? null);
    } catch (err) {
      say(`保存できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      saving = root.inert = false;
      if (!root.hidden && !root.contains(document.activeElement)) nameBox().focus();
    }
  }

  async function write(name: string, over: string | null) {
    const elements = kept(), of = closings;
    if (!api) return;
    if (!elements.length) return say('保存する絵がありません');
    // A slot's element needs a key: the one it has, else the one its template gave it, else one made from its words (or slot-1, slot-2…).
    const taken = new Set(state.elements.map((el) => el.key).filter((k) => k !== undefined));
    const given = new Map<string, string>();
    const slots: KeptSlot[] = [];
    let n = 1;
    for (const box of body.querySelectorAll<HTMLInputElement>('input[data-slot-of]')) {
      if (!box.checked) continue;
      const el = elements.find((e) => e.id === box.dataset.slotOf);
      if (!el) continue;
      const before = remembered()?.slots.find((s) => slotElement(s, elements)?.id === el.id);
      let key = el.key;
      if (key === undefined) {
        const words = wordsOf(el).trim().replace(/\s+/g, '-').slice(0, 24);
        key = before && !taken.has(before.key) ? before.key : isKey(words) && !words.includes('>') && !words.includes('.') && !taken.has(words) ? words : '';
        while (!key || taken.has(key)) key = `slot-${n++}`;
        taken.add(key);
        given.set(el.id, key);
      }
      const hint = body.querySelector<HTMLInputElement>(`input[data-hint-of="${el.id}"]`)?.value.trim() ?? '';
      const what = before?.what ?? (el.type === 'image' ? 'icon' as const : undefined);
      slots.push({ key, hint, ...(what ? { what } : {}), ...(given.has(el.id) ? { of: el.id } : {}) });
    }
    // (All of it chosen one by one, or by すべて選ぶ, is the whole drawing too: what it remembers of its kinds goes with it.)
    const whole = elements.length === state.elements.length;
    const tags = $<HTMLInputElement>('template-tags').value, tagsBefore = remembered()?.tags ?? [];
    // (Left as they were, the tags are what they were: one may hold a mark that parts two here.)
    const meta = { name, description: $<HTMLTextAreaElement>('template-description').value.trim(), tags: tags === tagsBefore.join(', ') ? tagsBefore : parseTagText(tags), slots };
    const text = templateText(elements.map((el) => (given.has(el.id) ? { ...el, key: given.get(el.id) } : el)),
      { viewBackgroundColor: state.background, ...(state.theme ? { theme: state.theme } : {}), ...(whole && state.kinds.length ? { kinds: state.kinds } : {}) },
      images.files(), meta);
    // Written over the one the person said; else a new file named after it (an id may be taken by a file that cannot be read: the next one then).
    const ids = own.map((t) => t.id);
    let id = over ?? '', res: Awaited<ReturnType<typeof api.templatesSave>>;
    if (over !== null) res = await api.templatesSave(over, text);
    else {
      // (Not an id of the folder's or konai-draw's either: of two with one id only the first is shown.)
      ids.push(...state.templates.map((t) => t.id));
      for (;;) {
        id = templateIdFrom(name, ids);
        res = await api.templatesSave(id, text, true);
        if (res.ok || res.error !== 'taken' || ids.length > 1000) break;
        ids.push(id);
      }
    }
    if (!res.ok) return say(`保存できませんでした: ${res.error}`);
    // The drawing says from now on what its template says: the next save begins with it.
    // (In its file it is with the next save: a file is not called changed for it.)
    if (whole && of === closings) {
      state.templateMemo = { ...meta, id };
      editor.scheduleAutosave();
    }
    await loadTemplates();
    if (of === closings) close();
    editor.toast(over !== null ? `テンプレート「${name}」を置き換えました` : `テンプレート「${name}」を保存しました`);
  }

  // ---- the window ----

  const submit = () => void (mode === 'pick' ? place() : save());
  /** Esc, ×, a press beside the window: closed — but not over something written in the save window, which is asked about first. Esc on a question goes back to the window. */
  function leave() {
    if (saving) return;
    if (askedBack) return askedBack();
    if (mode !== 'save' || written() === filledWith) return close();
    const focused = document.activeElement;
    const back = () => { answered(); if (focused instanceof HTMLElement && root.contains(focused)) focused.focus(); else nameBox().focus(); };
    ask(['書きかけの内容があります。', '捨てて閉じますか？'], [{ id: 'back', text: '書くのに戻る', run: back }, { id: 'discard', text: '捨てる', run: close }], back);
  }
  /** The Esc that gives up a conversion while typing Japanese is not one for the window. */
  const isLeaveKey = (e: KeyboardEvent): boolean => e.key === 'Escape' && !e.isComposing && e.keyCode !== 229;
  /** Ctrl+Enter (⌘+Enter), but not the Enter that ends a conversion while typing Japanese. */
  const isSubmitKey = (e: KeyboardEvent): boolean => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing && e.keyCode !== 229;

  /** A key pressed with the focus outside the window (on the page, after a press on the window's own background): the window's keys are still heard, nothing else is. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (mode === 'save' && e.key === 'Tab') (askedBack ? askBox.querySelector('button') : nameBox())?.focus();
    else if (isLeaveKey(e)) leave();
    else if (isSubmitKey(e) && !askedBack) submit();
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
      // (What the slots that are gone were called is in the template as it is now.)
      void loadTemplates().then(() => { if (!root.hidden && mode === 'save') sayGone(); }, () => undefined);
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
    answered();
    closings++;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', outsideKey, true);
    canvas.focus();
    editor.updateUi();
  }

  /** Tab goes round in the save window: behind it lies the drawing's page. */
  function goRound(e: KeyboardEvent) {
    const all = [...root.querySelectorAll<HTMLElement>('button, input, textarea, summary')].filter((el) => !el.matches(':disabled') && el.checkVisibility());
    const at = all.findIndex((el) => el === document.activeElement), next = e.shiftKey ? at - 1 : at + 1;
    if (at >= 0 && next >= 0 && next < all.length) return;
    e.preventDefault();
    all.at(e.shiftKey ? -1 : 0)?.focus();
  }

  root.addEventListener('keydown', (e) => {
    if (mode === 'save') {
      if (e.key === 'Tab') return goRound(e);
      // (A key held down since the name does not answer the question that came of it.)
      if (e.key === 'Enter' && e.repeat && askedBack) return e.preventDefault();
      // Enter in the name saves (not the one that ends a conversion).
      if (e.key === 'Enter' && e.target === nameBox() && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        if (!e.repeat) submit();
        return;
      }
    }
    if (isLeaveKey(e)) {
      e.preventDefault();
      e.stopPropagation();
      leave();
    } else if (isSubmitKey(e) && !askedBack) {
      e.preventDefault();
      submit();
    }
  });
  run.addEventListener('click', submit);
  $('template-close').addEventListener('click', leave);
  $('template-cancel').addEventListener('click', close);
  // (A press beside the window leaves a question on it where it is. The focus stays in the window.)
  backdrop.addEventListener('mousedown', (e) => e.preventDefault());
  backdrop.addEventListener('pointerdown', () => { if (!askedBack) leave(); });
  body.addEventListener('input', () => { if (mode === 'save') sayFilled(); });

  // ---- 設定 → テンプレート ----

  function templatesPane(tell: (words: string, bad?: boolean) => void, again: () => void): Node[] {
    const usual = state.settingsLayer.defaults.template;
    const reload = async () => { await loadTemplates(); again(); };
    const rows = state.templates.map((t) => {
      const img = h('img', { class: 'tpl-thumb', alt: '' });
      void thumbnail(t).then((url) => { if (url) img.src = url; });
      const use = h('button', { type: 'button', text: '使う', 'data-template-use': t.id });
      use.addEventListener('click', () => { editor.closeSettings(); open('pick', t.id); });
      const edit = h('button', { type: 'button', text: '開く', 'data-template-open': t.id, 'data-tip': 'このテンプレートを図として開きます。直したら、「この図をテンプレートに保存」で置き換えられます（名前や説明は前のまま入っています）' });
      edit.addEventListener('click', async () => {
        const full = templateText(t.elements, t.appState, t.files, t);
        if (await editor.openText(full, { name: t.name, description: t.description, tags: t.tags, slots: t.slots, ...(t.source === 'user' ? { id: t.id } : {}) })) { editor.closeSettings(); editor.fitToScene(true); }
      });
      const isUsual = usual === t.id;
      const drop = t.source === 'user' ? h('button', { type: 'button', text: '消す', 'data-template-delete': t.id }) : null;
      drop?.addEventListener('click', () => {
        // Asked in the place of the buttons: what goes does not come back.
        const no = h('button', { type: 'button', text: 'やめる', 'data-template-delete-no': t.id }), yes = h('button', { type: 'button', text: '消す', 'data-template-delete-yes': t.id });
        const question = h('div', { class: 'tpl-drop-ask', role: 'group', 'aria-label': 'テンプレートを消す' },
          h('p', { text: `「${t.name}」を消しますか？元に戻せません。${isUsual ? '新しい図は、白紙で始まるようになります。' : ''}` }), h('div', {}, no, yes));
        no.addEventListener('click', () => { question.replaceWith(buttons); drop.focus(); });
        yes.addEventListener('click', async () => {
          yes.disabled = no.disabled = true;
          const res = api ? await api.templatesDelete(t.id) : null;
          if (res && !res.ok) { question.replaceWith(buttons); return tell(`消せませんでした: ${res.error}`, true); }
          tell(`テンプレート「${t.name}」を消しました`);
          await reload();
        });
        buttons.replaceWith(question);
        no.focus();
      });
      const buttons = h('div', { class: 'tpl-row-buttons' }, use, edit, drop);
      return h('div', { class: 'tpl-row', 'data-template-row': t.id }, img,
        h('div', { class: 'tpl-row-text' }, h('strong', { text: t.name }), h('span', { class: 'tpl-source', text: `${SOURCE_LABELS[t.source]}${isUsual ? '・新しい図のテンプレート' : ''}` }),
          h('p', { text: [t.description, t.tags.length ? `［${t.tags.join('、')}］` : '', t.slots.length ? `差し替え ${t.slots.length} か所` : ''].filter(Boolean).join('　') })),
        buttons);
    });
    const read = h('button', { type: 'button', text: '読み込む…', id: 'templates-import', 'data-tip': '.konai のファイルを、自分のテンプレートに入れます' });
    read.addEventListener('click', async () => {
      const others = state.templates.filter((t) => t.source !== 'user');
      const res = api ? await api.templatesImport({ ids: others.map((t) => t.id), names: others.map((t) => t.name) }) : null;
      if (!res) return;
      if (!res.ok) return tell(res.error, true);
      tell(`${res.added.length} 個を読み込みました${res.renamed.length ? `（同じ名前があったので、${res.renamed.map((x) => `「${x.was}」は「${x.name}」`).join('、')}にしました）` : ''}`);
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
      h('p', { class: 'st-help', text: 'テンプレートは、決まった形の図です。形はテンプレート、見た目（色・線）はテーマで揃えます。新しい図をいつも同じテンプレートで始めるには、「基本」で選びます。作るには、図を描いて「…」→「この図をテンプレートに保存…」。' }),
      ...(rows.length ? rows : [h('p', { class: 'tpl-none', text: 'テンプレートがまだありません' })]),
      h('div', { class: 'st-row' }, read, out),
    ];
  }

  editor.openTemplates = (id) => open('pick', id);
  editor.openSaveTemplate = () => open('save');
  editor.closeSaveTemplate = () => {
    if (root.hidden || mode !== 'save') return;
    const lost = !saving && written() !== filledWith;
    close();
    if (lost) editor.toast('別の図を開いたので、テンプレートの保存をやめました');
  };
  editor.loadTemplates = loadTemplates;
  editor.templatesPane = templatesPane;
}
