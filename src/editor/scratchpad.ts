// The scratchpad: the first part of the library drawer. The selection dragged from the canvas onto it is kept as
// an item (it stays in the drawing where it was); an item clicked is put into the drawing, in the middle of the
// visible canvas, as a paste is (selected, one undo step). The items are the app's, not a drawing's: they are
// there in every drawing and after the app is started again (src/main/scratchpadFiles.ts keeps one file each).
// The page holds the list alone — each item's id and small picture (core/scratchpadList.ts); an item's contents
// are read when it is placed, and let go of after.
import { copiedKinds } from '../core/kindCopies.ts';
import { readScratchpadItem, scratchpadCopies, scratchpadErrorText, scratchpadId, scratchpadText, MAX_SCRATCHPAD_ITEMS } from '../core/scratchpad.ts';
import { createScratchpadList } from '../core/scratchpadList.ts';
import type { ScratchpadCard, ScratchpadFailure, ScratchpadStore } from '../core/scratchpadList.ts';
import { editingChain } from '../core/groups.ts';
import { toScene } from '../core/view.ts';
import { createContextMenu } from '../contextMenu.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** The longer side of an item's picture, in pixels (shown at half of it, so it is sharp on a dense screen). */
const THUMB_SIDE = 112;
const failure = (err: unknown): ScratchpadFailure => ({ ok: false, error: err instanceof Error ? err.message : String(err) });

export function installScratchpad(editor: Editor): void {
  const { state, canvas, api, images } = editor;
  const section = $('scratchpad');
  const toggle = $('scratchpad-toggle');
  const body = $('scratchpad-body');
  const hint = $('scratchpad-hint');
  const grid = $('scratchpad-grid');
  const menu = createContextMenu($('scratchpad-menu'));

  /** Without the app round the page the items last as long as the page: their texts, by id. */
  const held = new Map<string, { text: string; thumb: string | null }>();
  const store: ScratchpadStore & { read(id: string): Promise<{ ok: true; text: string } | ScratchpadFailure> } = api ? {
    list: () => api.scratchpadLoad(),
    add: (text, thumb) => api.scratchpadAdd(text, thumb),
    remove: (id) => api.scratchpadDelete(id),
    read: (id) => api.scratchpadRead(id).catch(failure),
  } : {
    list: async () => [...held].map(([id, item]) => ({ id, thumb: item.thumb })),
    add: async (text, thumb) => {
      if (held.size >= MAX_SCRATCHPAD_ITEMS) return { ok: false, error: 'full' };
      const id = scratchpadId(Date.now());
      held.set(id, { text, thumb });
      return { ok: true, id };
    },
    remove: async (id) => { held.delete(id); return { ok: true }; },
    read: async (id) => { const item = held.get(id); return item ? { ok: true, text: item.text } : { ok: false, error: 'unreadable' }; },
  };
  const list = createScratchpadList(store, render);
  /** Readings of the list and makings of pictures under way: the list says it is busy meanwhile. */
  let busy = 0;
  const working = async <T>(work: Promise<T>): Promise<T> => {
    grid.setAttribute('aria-busy', String(++busy > 0));
    try {
      return await work;
    } finally {
      grid.setAttribute('aria-busy', String(--busy > 0));
    }
  };
  /** The items whose picture could not be made (each is tried once). */
  const noPicture = new Set<string>();
  let picturing = false;

  function render() {
    const cards = list.cards();
    const open = state.scratchpadOpen;
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    hint.hidden = cards.length > 0;
    grid.hidden = !cards.length;
    grid.replaceChildren(...cards.map((card) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pad-card';
      b.dataset.item = card.id;
      b.dataset.tip = 'クリックで図に置く（右クリックで消す）';
      b.setAttribute('role', 'listitem');
      b.setAttribute('aria-label', 'スクラッチパッドの図形');
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      if (card.thumb) img.src = card.thumb;
      b.append(img);
      return b;
    }));
  }

  /** The item of a card, read from its file; when it cannot be read, the card is taken off the list and null comes back. */
  async function contentsOf(id: string) {
    const res = await store.read(id);
    const item = res.ok ? readScratchpadItem(res.text, id) : null;
    if (!item) list.drop(id);
    return item;
  }

  /**
   * The cards that have no picture get one, one item at a time (so one item's contents are in memory at most):
   * an item kept by an older konai-draw, or put into the folder by hand. The picture is kept beside the item.
   */
  async function makePictures() {
    if (picturing) return;
    picturing = true;
    try {
      for (let next: ScratchpadCard | undefined; (next = list.cards().find((c) => !c.thumb && !noPicture.has(c.id)));) {
        const { id } = next;
        const item = await contentsOf(id);
        if (!item) continue;
        const thumb = await Promise.resolve().then(() => editor.pictureOf(item.elements, 'transparent', THUMB_SIDE, item.files)).catch(() => null);
        if (!thumb) {
          noPicture.add(id);
          continue;
        }
        list.setThumb(id, thumb);
        const kept = held.get(id);
        if (kept) kept.thumb = thumb;
        await api?.scratchpadThumb(id, thumb).catch(() => undefined);
      }
    } finally {
      picturing = false;
    }
  }

  /** Read the list again (another window may have kept or taken away some). */
  const load = () => working(list.load().then(makePictures));

  // ---- keeping the selection ----

  /** The pointer of a drag is over the scratchpad (with the drawer open): shown as taking it. */
  function aim(e: PointerEvent | null): boolean {
    const r = e && state.libraryOpen ? section.getBoundingClientRect() : null;
    const over = !!e && !!r && r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    section.classList.toggle('pad-aimed', over);
    return over;
  }

  async function keep() {
    const chosen = editor.selected();
    const text = scratchpadText(chosen, state.elements, images.files(), state.kinds);
    if (text === null) return;
    const thumb = await Promise.resolve().then(() => editor.pictureOf(chosen, 'transparent', THUMB_SIDE)).catch(() => null);
    const res = await working(list.add(text, thumb));
    if (!res.ok) return editor.toast(scratchpadErrorText(res.error));
    // Folded away, it opens to show what was kept.
    if (!state.scratchpadOpen) {
      state.scratchpadOpen = true;
      editor.savePrefs();
      render();
    }
    grid.lastElementChild?.scrollIntoView({ block: 'nearest' });
    editor.toast('スクラッチパッドに登録しました');
    // (Its picture could not be made just now: once more, from what was kept.)
    if (!thumb) void working(makePictures());
  }

  // ---- placing an item ----

  async function place(id: string) {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    const item = await contentsOf(id);
    if (!item) return editor.toast(scratchpadErrorText('unreadable'));
    if (editor.action) return;
    for (const [fileId, entry] of Object.entries(item.files)) images.add(fileId, entry);
    const copies = scratchpadCopies(item, toScene(state.view, ...editor.screenCenter()), editingChain(state.elements, state.editingGroupId));
    // A diagram kept whole is a diagram of its own here.
    const { copies: placed, kinds } = copiedKinds(item.elements, copies, item.kinds ?? [], state.elements, state.kinds);
    state.kinds = kinds;
    editor.setElements([...state.elements, ...placed]);
    editor.setTool('selection');
    editor.select(placed.map((el) => el.id));
    editor.commit();
    canvas.focus();
    await editor.refitText(placed);
  }

  async function remove(id: string) {
    const res = await working(list.remove(id));
    if (!res.ok) return editor.toast(`スクラッチパッドから消せませんでした: ${res.error}`);
    noPicture.delete(id);
  }

  const idOf = (target: EventTarget | null): string | undefined => {
    const card = target instanceof Element ? target.closest('.pad-card') : null;
    return card instanceof HTMLElement ? card.dataset.item : undefined;
  };
  grid.addEventListener('click', (e) => {
    const id = idOf(e.target);
    if (id) void place(id);
  });
  grid.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const id = idOf(e.target);
    if (!id) return;
    menu.open([{ id: 'removeScratch', label: 'スクラッチパッドから消す', keys: '', enabled: true, run: () => void remove(id) }], e.clientX, e.clientY);
  });
  grid.addEventListener('dragstart', (e) => e.preventDefault());

  toggle.addEventListener('click', () => {
    state.scratchpadOpen = !state.scratchpadOpen;
    editor.savePrefs();
    render();
  });

  editor.showScratchpad = () => {
    render();
    void load();
  };
  editor.scratchpadAim = aim;
  editor.keepInScratchpad = keep;
}
