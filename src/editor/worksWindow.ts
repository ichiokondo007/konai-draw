// 下書きの一覧: the works the app keeps by itself (core/works.ts), to choose from — the drafts (drawings with no
// file yet), under them the files with changes that were not saved, and the files used last (最近使ったファイル:
// core/recent.ts). Shown at a start with no drawing when
// there is anything to choose, and from ファイル → 下書きの一覧…. A window over the page, made as the templates'.
// It gives a choice back and does nothing with it: a work's id, "a new drawing", "a file to be asked for" — what
// is done with that (and in which window) is the caller's (files.ts `chooseWork`).
// A card shows a small picture of its drawing, got when the card comes into sight, one after another: the one put
// beside the work as its drawing was left (thumb.png: main/works.ts) — with none, it is drawn from the drawing. A
// long list, or drawings full of pictures, hold nothing up. A draft's card has 名前を変える: the name is typed in
// the card's place of its buttons (Enter or leaving it: taken; Esc: left as it was; nothing typed: left as it was). The file a work belongs to is not looked at here (a folder
// that does not answer would hold the list up): it is looked at when its card is chosen (files.ts `openWork`).
// A card's 捨てる takes its work away for good — asked first by the app itself (main/worksIpc.ts); the work of
// the drawing that is open cannot be taken away.
import { parse } from '../core/scene.ts';
import { WORK_THUMB_SIDE, draftNameFrom, workWhen } from '../core/works.ts';
import type { WorkInfo } from '../core/works.ts';
import type { RecentShown } from '../core/recent.ts';
import { $ } from './editor.ts';
import type { Editor, WorkChoice } from './editor.ts';

/** At most this many pictures are kept (a card's is made again when its drawing changed). */
const THUMBNAILS_KEPT = 300;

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
const folderOf = (file: string): string => file.replace(/[\\/][^\\/]*$/, '') || file;
const nameOf = (file: string): string => file.split(/[\\/]/).pop() || file;

export function installWorksWindow(editor: Editor): void {
  const { canvas, api } = editor;
  const root = $('works-window');
  const backdrop = $('works-backdrop');
  const body = $('works-body');
  const message = $('works-message');
  const keys = $('works-keys');
  /** The window is shown at a start (no drawing yet): closed without a choice, a new drawing is begun. */
  let atStart = false;
  /** Who waits for the choice. */
  let settle: ((choice: WorkChoice | null) => void) | null = null;
  /** The list as it was last read. */
  let works: WorkInfo[] = [];
  /** The files used last, as they were read with it. */
  let recents: RecentShown[] = [];
  /** Counts the times the list was shown: a picture made for a list before is not put into this one. */
  let shown = 0;
  /** The pictures made, by work and the time of its last change. */
  const thumbnails = new Map<string, { url: string | null; paper: string }>();
  /** The cards whose pictures are still to be made, in the order they came into sight; and whether one is being made. */
  let wanted: { id: string; key: string; img: HTMLImageElement }[] = [], making = false;
  let inSight: IntersectionObserver | null = null;

  const say = (words: string) => {
    message.textContent = words;
    message.hidden = words === '';
  };

  /** The pictures wanted are made, one at a time — each read from its work only then. */
  async function makePictures() {
    if (making || !api) return;
    making = true;
    try {
      for (let next = wanted.shift(); next; next = wanted.shift()) {
        const { id, key, img } = next, list = shown;
        let made = thumbnails.get(key);
        if (!made) {
          made = { url: null, paper: '#ffffff' };
          try {
            // The picture put beside the work when its drawing was left; with none, drawn from the drawing here.
            made.url = await api.workThumb(id).catch(() => null);
            const text = made.url ? null : await api.workPeek(id);
            const drawing = text === null ? null : parse(text);
            if (drawing?.ok) {
              made.paper = drawing.appState.viewBackgroundColor;
              made.url = await editor.pictureOf(drawing.elements, made.paper, WORK_THUMB_SIDE, drawing.files ?? {});
            }
          } catch {
            // A drawing that cannot be read or drawn has no picture: its card is there all the same.
          }
          if (thumbnails.size >= THUMBNAILS_KEPT) thumbnails.delete(thumbnails.keys().next().value ?? '');
          thumbnails.set(key, made);
        }
        if (list !== shown || !img.isConnected) continue;
        img.style.background = /^#[0-9a-f]{3,8}$/i.test(made.paper) ? made.paper : '#ffffff';
        if (made.url) img.src = made.url;
        img.dataset.made = made.url ? 'yes' : 'none';
      }
    } finally {
      making = false;
    }
  }

  /** A work as a card: its picture, what it is called, when it was last changed — and 捨てる. */
  function card(w: WorkInfo): HTMLElement {
    const img = h('img', { class: 'wk-thumb', alt: '' });
    const key = `${w.id}:${w.updatedAt}`;
    img.dataset.work = w.id;
    img.dataset.key = key;
    const file = w.file;
    // What of it is in no file: said on the card of a file's work, and of a draft with a text being written in the Mermaid editor.
    const mark = [...(file && w.dirty ? ['保存されなかった変更'] : []), ...(w.mermaid ? ['書きかけの Mermaid 図'] : [])].join('・');
    const pick = h('button', { type: 'button', class: 'wk-pick', 'data-work-pick': w.id, 'data-tip': w.open ? 'この図は、いま開いています' : file ?? undefined },
      img,
      h('span', { class: 'wk-name', text: file ? nameOf(file) : w.name }),
      file ? h('span', { class: 'wk-path', text: '\u200e' + folderOf(file) }) : null,
      mark ? h('span', { class: 'wk-mark', text: mark }) : null,
      h('span', { class: 'wk-when' }, workWhen(w.updatedAt, Date.now()), w.open ? h('span', { class: 'wk-open', text: '開いています' }) : null));
    pick.addEventListener('click', () => {
      // (The drawing that is open: the window is closed, and nothing else.)
      if (w.open) {
        // (Open in another window: that window comes to the front.)
        void api?.workFront(w.id).catch(() => false);
        finish(null);
      }
      else finish({ kind: 'work', id: w.id });
    });
    const drop = h('button', { type: 'button', class: 'wk-drop', text: '捨てる', 'data-work-drop': w.id, disabled: w.open, 'data-tip': w.open ? '開いている図は捨てられません' : file ? `${mark}だけを捨てます（ファイルは残ります）` : 'この下書きを捨てます' });
    drop.addEventListener('click', () => { void throwAway(w); });
    // (A file's work is called by its file: only a draft is given a name here.)
    const rename = file ? null : h('button', { type: 'button', class: 'wk-rename', text: '名前を変える', 'data-work-rename': w.id, 'data-tip': 'この下書きの名前を変えます' });
    const acts = h('div', { class: 'wk-acts' }, rename, drop);
    rename?.addEventListener('click', () => nameIt(w, acts));
    return h('div', { class: 'wk-card', 'data-work': w.id, 'data-kind': file ? 'file' : 'draft', 'data-open': w.open ? 'yes' : undefined }, pick, acts);
  }

  /** 名前を変える: the draft's name is typed where its card's buttons are. */
  function nameIt(w: WorkInfo, acts: HTMLElement) {
    const input = h('input', { type: 'text', class: 'wk-name-input', value: w.name, maxlength: '60', 'aria-label': '下書きの名前', 'data-work-name': w.id });
    let over = false;
    const end = async (take: boolean) => {
      if (over) return;
      over = true;
      const held = document.activeElement === input;
      const name = input.value;
      // (Nothing typed — or nothing to be seen: blanks, letters of no width —, or the name it has: nothing is asked of the app.)
      if (take && api && draftNameFrom(name) && draftNameFrom(name) !== w.name) {
        say('');
        if (await api.workRename(w.id, name).catch(() => null) === null) say('名前を変えられませんでした。');
      }
      await reload();
      if (held && !root.hidden) (body.querySelector<HTMLButtonElement>(`[data-work-rename="${w.id}"]`) ?? body.querySelector<HTMLButtonElement>('.wk-pick') ?? $('works-new')).focus();
    };
    input.addEventListener('keydown', (e) => {
      // (Enter and Esc while letters are being composed are the input method's.)
      if ((e.key !== 'Enter' && e.key !== 'Escape') || e.isComposing) return;
      // (Esc here leaves the name, not the list.)
      e.preventDefault();
      e.stopPropagation();
      void end(e.key === 'Enter');
    });
    input.addEventListener('blur', () => { void end(true); });
    acts.replaceChildren(input);
    input.focus();
    input.select();
  }

  /** One of 最近使ったファイル: its name and its folder. (The file itself is not looked at: it may lie where nothing answers.) */
  function recentRow({ path, open }: RecentShown): HTMLElement {
    // (A long name is cut in its middle: what tells two of them apart is mostly at the end.)
    const name = [...nameOf(path)], tail = name.length > 24 ? 14 : 0;
    const row = h('button', { type: 'button', class: 'wk-recent', 'data-recent': path, 'data-tip': path },
      h('span', { class: 'wk-name' }, h('span', { class: 'wk-head', text: name.slice(0, name.length - tail).join('') }), h('span', { class: 'wk-tail', text: name.slice(name.length - tail).join('') })),
      open ? h('span', { class: 'wk-open', text: '開いています' }) : null,
      h('span', { class: 'wk-path', text: '\u200e' + folderOf(path) }));
    row.addEventListener('click', () => finish({ kind: 'recent', file: path }));
    return row;
  }

  function render() {
    shown++;
    wanted = [];
    inSight?.disconnect();
    const drafts = works.filter((w) => w.file === null), files = works.filter((w) => w.file !== null);
    const part = (id: string, title: string, list: WorkInfo[]): HTMLElement[] => (list.length ? [h('h3', { class: 'wk-title', text: title }), h('div', { class: 'wk-list', id }, ...list.map(card))] : []);
    body.replaceChildren(
      ...part('works-drafts', '下書き', drafts),
      ...part('works-files', '保存されなかった変更があるファイル', files),
      ...(works.length ? [] : [h('p', { class: 'wk-none', id: 'works-none', text: '下書きはありません。「新規作成」で新しい図を始めるか、「ファイルを開く…」で図を開きます。' })]),
      ...(recents.length ? [h('h3', { class: 'wk-title', text: '最近使ったファイル' }), h('div', { class: 'wk-recents', id: 'works-recent' }, ...recents.map(recentRow))] : []),
    );
    keys.textContent = atStart ? 'つづきを選ぶか、新しい図を始めます ／ Esc 新規作成' : 'Esc 閉じる（今の図に戻ります）';
    // A card's picture is made once the card is in sight (or near it).
    inSight = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !(entry.target instanceof HTMLImageElement)) continue;
        inSight?.unobserve(entry.target);
        const { work, key } = entry.target.dataset;
        if (work && key) wanted.push({ id: work, key, img: entry.target });
      }
      void makePictures();
    }, { root: body, rootMargin: '200px' });
    for (const img of body.querySelectorAll('img.wk-thumb')) inSight.observe(img);
  }

  const read = async (): Promise<[WorkInfo[], RecentShown[]]> => (api ? Promise.all([api.worksList().catch(() => []), api.recentList().catch(() => [])]) : [[], []]);

  /** The list read again and shown (the window stays where it is). */
  async function reload() {
    [works, recents] = await read();
    if (root.hidden) return;
    const at = body.scrollTop;
    render();
    body.scrollTop = at;
  }

  /** 捨てる: the app asks (not this page), and takes the work away when the person says so. */
  async function throwAway(w: WorkInfo) {
    if (!api || w.open) return;
    say('');
    const gone = await api.workThrowAway(w.id).catch(() => false);
    await reload();
    if (root.hidden) return;
    // (The card that had the focus is gone with its work.)
    if (gone) (body.querySelector<HTMLButtonElement>('.wk-pick') ?? $('works-new')).focus();
    // Not taken away (the person said no): the list was made anew, and the focus is where it was — on that card's 捨てる.
    else (body.querySelector<HTMLButtonElement>(`[data-work-drop="${w.id}"]`) ?? body.querySelector<HTMLButtonElement>('.wk-pick') ?? $('works-new')).focus();
  }

  function finish(choice: WorkChoice | null) {
    if (root.hidden) return;
    root.hidden = true;
    backdrop.hidden = true;
    inSight?.disconnect();
    wanted = [];
    window.removeEventListener('keydown', outsideKey, true);
    canvas.focus();
    editor.updateUi();
    const done = settle;
    settle = null;
    done?.(choice);
  }
  /** Closed by the person without a choice (Esc, a press outside, ×): at a start that is a new drawing; else the drawing stays. */
  const dismiss = () => finish(atStart ? { kind: 'new' } : null);

  /** What Tab goes through, in its order: the cards and their 捨てる (not the ones that cannot be pressed), the buttons below, ×. */
  const stops = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('button, input, [tabindex]')].filter((el) => !(el instanceof HTMLButtonElement && el.disabled) && el.tabIndex >= 0 && el.offsetParent !== null);

  /** A key pressed with the focus outside the window: Esc is still heard, Tab comes back into the window, nothing else is heard. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') dismiss();
    else if (e.key === 'Tab') { const all = stops(); (e.shiftKey ? all[all.length - 1] : all[0])?.focus(); }
  }

  async function pick(start = false, words = ''): Promise<WorkChoice | null> {
    if (!api) return null;
    // (Shown already: the one that waits goes on waiting; this call has no choice of its own.)
    if (!root.hidden) return null;
    const [list, files] = await read();
    if (!root.hidden) return null;
    atStart = start;
    works = list;
    recents = files;
    say(words);
    root.hidden = false;
    backdrop.hidden = false;
    window.addEventListener('keydown', outsideKey, true);
    editor.updateUi();
    render();
    (body.querySelector<HTMLButtonElement>('.wk-pick') ?? $('works-new')).focus();
    return new Promise((resolve) => { settle = resolve; });
  }

  root.addEventListener('keydown', (e) => {
    // Tab goes round inside the window: past its last stop it is at the first again (never on the drawing behind).
    if (e.key === 'Tab') {
      const all = stops(), at = all.indexOf(document.activeElement as HTMLElement);
      const edge = e.shiftKey ? at <= 0 : at === all.length - 1 || at < 0;
      if (!edge) return;
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
      return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    dismiss();
  });
  $('works-close').addEventListener('click', dismiss);
  // (Not the second press of a double click: the one on the name at the top left that opened the list lies under here.)
  backdrop.addEventListener('mousedown', (e) => { if (e.detail <= 1) dismiss(); });
  $('works-new').addEventListener('click', () => finish({ kind: 'new' }));
  $('works-open').addEventListener('click', () => finish({ kind: 'open' }));

  editor.pickWork = pick;
  editor.closeWorks = () => finish(null);
  editor.worksShown = () => !root.hidden;
}
