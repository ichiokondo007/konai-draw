// The scratchpad: the first part of the library drawer. The selection dragged from the canvas onto it is kept as
// an item (it stays in the drawing where it was); an item clicked is put into the drawing, in the middle of the
// visible canvas, as a paste is (selected, one undo step). The items are the app's, not a drawing's: they are
// there in every drawing and after the app is started again (src/main/scratchpadFiles.ts keeps one file each).
import { readScratchpadItem, scratchpadCopies, scratchpadErrorText, scratchpadId, scratchpadText, MAX_SCRATCHPAD_ITEMS } from '../core/scratchpad.ts';
import type { ScratchpadItem } from '../core/scratchpad.ts';
import { editingChain } from '../core/groups.ts';
import { toScene } from '../core/view.ts';
import { createContextMenu } from '../contextMenu.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** The longer side of an item's picture, in pixels (shown at half of it, so it is sharp on a dense screen). */
const THUMB_SIDE = 112;

export function installScratchpad(editor: Editor): void {
  const { state, canvas, api, images } = editor;
  const section = $('scratchpad');
  const toggle = $('scratchpad-toggle');
  const body = $('scratchpad-body');
  const hint = $('scratchpad-hint');
  const grid = $('scratchpad-grid');
  const menu = createContextMenu($('scratchpad-menu'));

  /** The items, in the order they were made. */
  let items: ScratchpadItem[] = [];
  /** Bumped by every reading: an answer to an older one is dropped. */
  let request = 0;
  /** The pictures of the items, by id (an item never changes). */
  const thumbs = new Map<string, Promise<string | null>>();
  const cardItems = new WeakMap<Element, ScratchpadItem>();

  function thumbnail(item: ScratchpadItem): Promise<string | null> {
    let made = thumbs.get(item.id);
    if (!made) {
      made = Promise.resolve().then(() => editor.pictureOf(item.elements, 'transparent', THUMB_SIDE, item.files)).catch(() => null);
      thumbs.set(item.id, made);
    }
    return made;
  }

  function render() {
    const open = state.scratchpadOpen;
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    hint.hidden = items.length > 0;
    grid.hidden = !items.length;
    grid.replaceChildren(...items.map((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pad-card';
      b.dataset.item = item.id;
      b.dataset.tip = 'クリックで図に置く（右クリックで消す）';
      b.setAttribute('role', 'listitem');
      b.setAttribute('aria-label', 'スクラッチパッドの図形');
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      void thumbnail(item).then((url) => { if (url) img.src = url; });
      b.append(img);
      cardItems.set(b, item);
      return b;
    }));
  }

  /** Read the items again (another window may have kept or taken away some). */
  async function load() {
    render();
    if (!api) return;
    const id = ++request;
    const files = await api.scratchpadLoad().catch(() => []);
    if (id !== request) return;
    items = files.map((f) => readScratchpadItem(f.text, f.id)).filter((i): i is ScratchpadItem => i !== null);
    for (const known of [...thumbs.keys()]) if (!items.some((i) => i.id === known)) thumbs.delete(known);
    render();
  }

  // ---- keeping the selection ----

  /** The pointer of a drag is over the scratchpad (with the drawer open): shown as taking it. */
  function aim(e: PointerEvent | null): boolean {
    const r = e && state.libraryOpen ? section.getBoundingClientRect() : null;
    const over = !!e && !!r && r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    section.classList.toggle('pad-aimed', over);
    return over;
  }

  async function keep() {
    const text = scratchpadText(editor.selected(), state.elements, images.files());
    const made = text === null ? null : readScratchpadItem(text, '');
    if (text === null || !made) return;
    // Another reading under way would bring the list as it was before this one.
    request++;
    let id: string;
    if (api) {
      const res = await api.scratchpadAdd(text).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
      if (!res.ok) return editor.toast(scratchpadErrorText(res.error));
      id = res.id;
    } else {
      // Without the app round the page the items last as long as the page.
      if (items.length >= MAX_SCRATCHPAD_ITEMS) return editor.toast(scratchpadErrorText('full'));
      id = scratchpadId(Date.now());
    }
    items = [...items, { ...made, id }];
    // Folded away, it opens to show what was kept.
    if (!state.scratchpadOpen) {
      state.scratchpadOpen = true;
      editor.savePrefs();
    }
    render();
    grid.lastElementChild?.scrollIntoView({ block: 'nearest' });
    editor.toast('スクラッチパッドに登録しました');
  }

  // ---- placing an item ----

  async function place(item: ScratchpadItem) {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    for (const [fileId, entry] of Object.entries(item.files)) images.add(fileId, entry);
    const placed = scratchpadCopies(item, toScene(state.view, ...editor.screenCenter()), editingChain(state.elements, state.editingGroupId));
    editor.setElements([...state.elements, ...placed]);
    editor.setTool('selection');
    editor.select(placed.map((el) => el.id));
    editor.commit();
    canvas.focus();
    await editor.refitText(placed);
  }

  async function remove(item: ScratchpadItem) {
    request++;
    if (api) {
      const res = await api.scratchpadDelete(item.id).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
      if (!res.ok) return editor.toast(`スクラッチパッドから消せませんでした: ${res.error}`);
    }
    items = items.filter((i) => i.id !== item.id);
    thumbs.delete(item.id);
    render();
  }

  const itemOf = (target: EventTarget | null): ScratchpadItem | undefined => {
    const card = target instanceof Element ? target.closest('.pad-card') : null;
    return card ? cardItems.get(card) : undefined;
  };
  grid.addEventListener('click', (e) => {
    const item = itemOf(e.target);
    if (item) void place(item);
  });
  grid.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const item = itemOf(e.target);
    if (!item) return;
    menu.open([{ id: 'removeScratch', label: 'スクラッチパッドから消す', keys: '', enabled: true, run: () => void remove(item) }], e.clientX, e.clientY);
  });
  grid.addEventListener('dragstart', (e) => e.preventDefault());

  toggle.addEventListener('click', () => {
    state.scratchpadOpen = !state.scratchpadOpen;
    editor.savePrefs();
    render();
  });

  editor.showScratchpad = () => void load();
  editor.scratchpadAim = aim;
  editor.keepInScratchpad = keep;
}
