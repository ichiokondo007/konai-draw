// The asset library drawer: a panel over the right edge of the canvas listing the pictures of a folder the user chose
// (a library's root), with its subfolders, a search over the whole root, tags, and the description, tags and star of
// each picture kept in each folder's konai-library.json. There may be several libraries: a row of names switches
// between them, and すべて looks in all of them at once. Several pictures chosen (Ctrl or Shift + click) get tags
// or the star together. A card clicked is placed in the middle of the visible canvas; a card dragged
// onto the canvas is placed where it is let go. The main process does the file work (src/main/library.ts) and checks
// every path; the page only ever names paths relative to the root.
import {
  drawerWidth, MAP_ROOM, THUMBNAIL_CACHE_BUDGET, ThumbnailCache, clampCardSize, libraryCrumbs, folderName, libraryTip,
  libraryErrorText, parseTagText, ALL_LIBRARIES,
} from '../core/library.ts';
import type { LibraryImage } from '../core/library.ts';
import type { LibraryFailure, LibraryFolder, LibraryInfo } from '../konai-api.ts';
import type { Point } from '../core/types.ts';
import { createContextMenu } from '../contextMenu.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** How long typing in the search box rests before the search runs, in milliseconds. */
const SEARCH_DELAY = 200;
/** How far the pointer moves on a card before the press becomes a drag, in pixels. */
const DRAG_THRESHOLD = 5;
/** Thumbnails asked for at once. */
const THUMB_CONCURRENCY = 4;
/** Space kept between the top bars and the drawer, in pixels. */
const BAR_GAP = 12;

const SVG_NS = 'http://www.w3.org/2000/svg';
/** A folder, drawn like the toolbar's icons. */
function folderIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M2.5 5.5a1.5 1.5 0 011.5-1.5h3.6l1.8 2h6.6a1.5 1.5 0 011.5 1.5v7.5a1.5 1.5 0 01-1.5 1.5H4a1.5 1.5 0 01-1.5-1.5z');
  svg.append(path);
  return svg;
}

const span = (className: string, text: string) => {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
};

export function installLibrary(editor: Editor): void {
  const { state, canvas, api, textArea } = editor;
  const root = document.documentElement;
  const drawer = $('library');
  /** The chat's drawer (chat.ts): in this one's place when it is open, so the room taken and its top are set here for both. */
  const chatDrawer = $('chat');
  const button = $('library-button');
  const topbar = $('topbar');
  const rootName = $('library-root-name');
  const chooseButton = $('library-choose');
  const refreshButton = $('library-refresh');
  const body = $('library-body');
  const crumbsEl = $('library-crumbs');
  const searchBox = $<HTMLInputElement>('library-search');
  const tagsEl = $('library-tags');
  const sizeEl = $<HTMLInputElement>('library-size');
  const countEl = $('library-count');
  const message = $('library-message');
  const grid = $('library-grid');
  const form = $<HTMLFormElement>('library-editor');
  const formName = $('library-editor-name');
  const descEl = $<HTMLTextAreaElement>('library-desc');
  const tagInput = $<HTMLInputElement>('library-tag-input');
  const menu = createContextMenu($('library-menu'));
  const switchEl = $('library-switch');
  const bulkForm = $<HTMLFormElement>('library-bulk');
  const bulkAdd = $<HTMLInputElement>('library-bulk-add');
  const bulkRemove = $<HTMLInputElement>('library-bulk-remove');
  const renameForm = $<HTMLFormElement>('library-rename');
  const renameInput = $<HTMLInputElement>('library-rename-input');

  /** The libraries there are, in their order. */
  let libs: LibraryInfo[] = [];
  /** The library shown: one's id, or ALL_LIBRARIES (すべて). */
  let current = '';
  /** Only the starred pictures are shown. */
  let starOnly = false;
  /** The cards chosen with Ctrl or Shift + click, to change together. */
  const chosen = new Set<HTMLElement>();
  /** The library whose name is being changed. */
  let renaming: LibraryInfo | null = null;
  /** The root folder of the library shown (an absolute path, shown by its name), or null when there is no library. */
  let rootPath: string | null = null;
  const showsAll = () => current === ALL_LIBRARIES;
  const currentLib = () => libs.find((l) => l.id === current);
  const libName = (id: string | undefined) => libs.find((l) => l.id === id)?.name ?? '';
  /** The folder shown when nothing is searched for, relative to the root. */
  let folder = '';
  /** The tag picked in the tag list, or null. */
  let tag: string | null = null;
  let allTags: string[] = [];
  /** The contents were read since the drawer was last opened. */
  let loaded = false;
  /** Bumped by every listing or search: an answer to an older one is dropped. */
  let request = 0;
  let searchTimer: number | undefined;
  /** What each card shows. */
  const cardImages = new WeakMap<Element, LibraryImage>();
  const cardFolders = new WeakMap<Element, LibraryFolder>();
  /** Thumbnails by path, as data URLs, within a budget; the least recently used go first. */
  const thumbs = new ThumbnailCache(THUMBNAIL_CACHE_BUDGET);
  const thumbQueue: HTMLElement[] = [];
  let thumbsLoading = 0;
  /** The picture whose description and tags are being edited. */
  let editing: LibraryImage | null = null;

  // ---- open and closed, and the room it takes ----

  /** Show the drawer as state.libraryOpen says, and centre the top bars over the canvas it leaves free. */
  function layout() {
    const open = state.libraryOpen;
    drawer.hidden = !open;
    button.setAttribute('aria-pressed', String(open));
    // The room is taken by whichever drawer is open: this one or the chat's.
    // (Its width is the drawers' own too: style.css.)
    const width = drawerWidth(state, window.innerWidth);
    root.style.setProperty('--drawer-width', `${width}px`);
    root.classList.toggle('no-map-room', width > 0 && window.innerWidth - width < MAP_ROOM);
    // Too narrow for the bars beside the drawer: they stay centred over the window and the drawer starts below them.
    const below = width > 0 && topbar.offsetWidth > window.innerWidth - width - 2 * BAR_GAP;
    topbar.style.left = below ? '50%' : '';
    drawer.style.top = chatDrawer.style.top = below ? `${Math.ceil(topbar.getBoundingClientRect().bottom) + 8}px` : '';
    // The name left of the bars and the zoom's buttons right of them take the room the bars and the drawer leave (topRow.ts).
    editor.layoutTopRow();
  }

  function showLibrary() {
    layout();
    sizeEl.value = String(state.libraryCardSize);
    grid.style.setProperty('--card-size', `${state.libraryCardSize}px`);
    if (state.libraryOpen && !loaded) {
      loaded = true;
      load();
      // The scratchpad is the drawer's first part, and is read with it.
      editor.showScratchpad();
    }
  }

  function toggle() {
    state.libraryOpen = !state.libraryOpen;
    // One drawer at a time.
    if (state.libraryOpen) editor.closeChat();
    if (!state.libraryOpen) {
      // Opened again, it reads the root and the folder afresh.
      loaded = false;
      menu.close();
      closeEditor();
      closeDialogs();
      if (drawer.contains(document.activeElement)) canvas.focus();
    }
    editor.savePrefs();
    showLibrary();
    editor.requestDraw();
  }

  // ---- reading the folder ----

  /** Read the root, its tags and the current view; `fresh` reads the tags again rather than taking those the main process kept. */
  async function load(fresh = false) {
    libs = api ? await api.libraryLibraries() : [];
    // The library shown stays while it is there; else the first.
    if (!(showsAll() && libs.length > 1) && !currentLib()) current = libs[0]?.id ?? '';
    rootPath = showsAll() ? libs[0]?.path ?? null : currentLib()?.path ?? null;
    renderSwitch();
    await reload(fresh);
  }

  /** The row of libraries: one name each, すべて when there are several, and ＋ to list another folder. */
  function renderSwitch() {
    switchEl.hidden = !libs.length;
    const chip = (text: string, id: string, tip: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.dataset.library = id;
      b.dataset.tip = tip;
      b.setAttribute('aria-pressed', String(id === current));
      b.addEventListener('click', () => switchTo(id));
      return b;
    };
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'lib-add';
    add.id = 'library-add';
    add.textContent = '＋';
    add.dataset.tip = 'フォルダをライブラリとして足す';
    add.setAttribute('aria-label', 'ライブラリを足す');
    add.addEventListener('click', addLibrary);
    switchEl.replaceChildren(
      ...libs.map((l) => chip(l.name, l.id, l.folder ? `${l.name} — ${l.path}（この図のフォルダの設定にあるライブラリです。一覧はそのフォルダの konai-draw.settings.json で変えます）` : `${l.name} — ${l.path}（右クリックで名前・フォルダ・一覧から外す）`)),
      ...(libs.length > 1 ? [chip('すべて', ALL_LIBRARIES, 'すべてのライブラリから探す')] : []),
      add,
    );
  }

  function switchTo(id: string) {
    if (id === current) return;
    current = id;
    folder = '';
    tag = null;
    searchBox.value = '';
    load();
  }

  async function addLibrary() {
    if (!api) return;
    const added = await api.libraryAdd();
    if (!added) return;
    if ('ok' in added) return failed(added);
    current = added.id;
    folder = '';
    tag = null;
    searchBox.value = '';
    await load(true);
  }

  /** Read the tags and the current view again. */
  async function reload(fresh = false) {
    const hasRoot = !!api && rootPath !== null;
    body.hidden = !hasRoot;
    refreshButton.hidden = !hasRoot;
    rootName.textContent = rootPath === null ? '素材' : showsAll() ? 'すべてのライブラリ' : currentLib()?.name ?? folderName(rootPath);
    // In すべて there is no one folder to change.
    chooseButton.hidden = hasRoot && showsAll();
    crumbsEl.hidden = showsAll();
    if (!hasRoot) {
      request++;
      clearCards();
      countEl.textContent = '';
      showMessage('素材のフォルダを選んでください。中の画像（PNG・JPEG・SVG・GIF・WebP）がここに並びます。');
      return;
    }
    await Promise.all([loadTags(fresh), show()]);
  }

  async function loadTags(fresh = false) {
    if (!api) return;
    const res = await api.libraryTags(fresh, current || undefined);
    allTags = res.ok ? res.tags : [];
    renderTags();
  }

  /** A refusal from the main process: no root any more shows the prompt; anything else is said in a toast. */
  function failed(res: LibraryFailure, name?: string) {
    if (res.error === 'no-root') {
      rootPath = null;
      libs = [];
      renderSwitch();
      reload();
    }
    editor.toast(libraryErrorText(res.error, name));
  }

  /** Show the current folder, or, with a search or a tag, what matches anywhere under the root. */
  async function show() {
    if (!api || rootPath === null) return;
    const id = ++request;
    const query = searchBox.value.trim();
    renderCrumbs();
    if (query || tag || starOnly || showsAll()) {
      const res = await api.librarySearch(query, tag, current || undefined);
      // A newer listing or search has come since: its answer is the one shown.
      if (id !== request || (!res.ok && res.error === 'superseded')) return;
      if (!res.ok) return failed(res);
      renderCards([], starOnly ? res.images.filter((i) => i.favorite) : res.images, true);
      if (res.truncated) editor.toast('画像が多いため、一部だけを探しました');
      return;
    }
    const res = await api.libraryList(folder, current || undefined);
    if (id !== request) return;
    if (!res.ok) {
      // The folder has gone (or was never right): back to the root.
      if (folder && res.error !== 'no-root') {
        folder = '';
        editor.toast(libraryErrorText(res.error));
        return show();
      }
      return failed(res);
    }
    renderCards(res.folders, res.images, false);
    if (res.truncated) showMessage('表示しきれない項目があります');
    if (res.metaError) editor.toast('このフォルダの konai-library.json を読めませんでした（説明とタグなしで表示します）');
  }

  function openFolder(path: string) {
    folder = path;
    tag = null;
    searchBox.value = '';
    renderTags();
    show();
  }

  // ---- drawing the drawer ----

  function showMessage(text: string) {
    message.textContent = text;
    message.hidden = !text;
  }

  function renderCrumbs() {
    const crumbs = libraryCrumbs(folder);
    const parts: HTMLElement[] = [];
    crumbs.forEach((crumb, i) => {
      if (i) parts.push(span('lib-crumb-sep', '/'));
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.path = crumb.path;
      b.textContent = crumb.name || (rootPath === null ? '' : currentLib()?.name ?? folderName(rootPath));
      b.dataset.tip = b.textContent;
      if (i === crumbs.length - 1) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', () => openFolder(crumb.path));
      parts.push(b);
    });
    crumbsEl.replaceChildren(...parts);
  }

  function renderTags() {
    // The star first: only the pictures that have it.
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'lib-star-filter';
    star.id = 'library-starred';
    star.textContent = '★ よく使う';
    star.dataset.tip = 'よく使う印の付いた素材だけ';
    star.setAttribute('aria-pressed', String(starOnly));
    star.addEventListener('click', () => {
      starOnly = !starOnly;
      renderTags();
      show();
    });
    tagsEl.replaceChildren(star, ...allTags.map((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.tag = t;
      b.textContent = t;
      // A long one is cut short with ….
      b.dataset.tip = t;
      b.setAttribute('aria-pressed', String(t === tag));
      b.addEventListener('click', () => {
        tag = tag === t ? null : t;
        renderTags();
        show();
      });
      return b;
    }));
  }

  function clearCards() {
    chosen.clear();
    observer.disconnect();
    thumbQueue.length = 0;
    grid.replaceChildren();
  }

  function card(kind: 'folder' | 'image', name: string, path: string, tip: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lib-card';
    b.dataset.kind = kind;
    b.dataset.name = name;
    b.dataset.path = path;
    b.dataset.tip = tip;
    b.setAttribute('role', 'listitem');
    b.setAttribute('aria-label', name);
    return b;
  }

  function renderCards(folders: readonly LibraryFolder[], images: readonly LibraryImage[], searching: boolean) {
    clearCards();
    const cards: HTMLElement[] = [];
    for (const f of folders) {
      const c = card('folder', f.name, f.path, f.name);
      const thumb = document.createElement('span');
      thumb.className = 'lib-thumb';
      thumb.append(folderIcon());
      c.append(thumb, span('lib-name', f.name));
      cardFolders.set(c, f);
      cards.push(c);
    }
    for (const image of images) {
      const c = card('image', image.name, image.path, libraryTip(image));
      const thumb = document.createElement('span');
      thumb.className = 'lib-thumb';
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      thumb.append(img);
      c.append(thumb, span('lib-name', image.name));
      if (image.library) c.dataset.library = image.library;
      if (image.favorite) {
        const star = span('lib-star', '★');
        star.setAttribute('aria-label', 'よく使う');
        c.append(star);
      }
      // In すべて the library is said too.
      if (searching) c.append(span('lib-folder', showsAll() ? `${libName(image.library)} / ${image.folder || 'ルート'}` : image.folder || 'ルート'));
      cardImages.set(c, image);
      cards.push(c);
    }
    grid.replaceChildren(...cards);
    grid.scrollTop = 0;
    for (const c of cards) if (c.dataset.kind === 'image') observer.observe(c);
    countEl.textContent = searching ? `${images.length} 件（${showsAll() ? 'すべてのライブラリ' : '素材全体'}）` : `画像 ${images.length} 件${folders.length ? `・フォルダ ${folders.length}` : ''}`;
    showMessage(cards.length ? '' : searching ? '見つかりませんでした' : 'このフォルダには画像がありません');
  }

  // ---- thumbnails, as the cards come into view ----

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
      observer.unobserve(entry.target);
      thumbQueue.push(entry.target);
    }
    pumpThumbs();
  }, { root: grid, rootMargin: '200px' });

  function setThumb(c: HTMLElement, dataUrl: string) {
    const img = c.querySelector('img');
    if (img) img.src = dataUrl;
  }

  function pumpThumbs() {
    while (api && thumbsLoading < THUMB_CONCURRENCY && thumbQueue.length) {
      const c = thumbQueue.shift();
      const path = c?.dataset.path, lib = c?.dataset.library;
      if (!c || !c.isConnected || path === undefined) continue;
      // Two libraries may hold pictures of one path.
      const key = `${lib ?? ''}:${path}`;
      const known = thumbs.get(key);
      if (known) {
        setThumb(c, known);
        continue;
      }
      thumbsLoading++;
      api.libraryThumbnail(path, lib).then((res) => {
        if (res.ok) {
          thumbs.set(key, res.dataUrl);
          setThumb(c, res.dataUrl);
        } else {
          // A placeholder; the card can still be clicked or dragged to place the picture.
          c.classList.add('lib-unreadable');
          c.querySelector('.lib-thumb')?.replaceChildren(span('lib-folder', res.error === 'too-large' ? '大きすぎて表示できません' : '表示できません'));
        }
      }, () => {}).finally(() => {
        thumbsLoading--;
        pumpThumbs();
      });
    }
  }

  // ---- placing a picture ----

  /** Read the picture and place it centred on `at` (scene coordinates), or in the middle of the visible canvas. */
  async function place(image: LibraryImage, at: Point | null) {
    if (!api || editor.action) return;
    const res = await api.libraryRead(image.path, image.library);
    if (!res.ok) return failed(res, image.name);
    await editor.importImages([{ bytes: res.bytes, mimeType: res.mimeType }], at);
    canvas.focus();
  }

  const cardOf = (target: EventTarget | null): HTMLElement | null => {
    const found = target instanceof Element ? target.closest('.lib-card') : null;
    return found instanceof HTMLElement && grid.contains(found) ? found : null;
  };

  /** A press on a picture's card: it becomes a drag once the pointer has moved a little. */
  let press: { card: HTMLElement; image: LibraryImage; pointerId: number; x: number; y: number; ghost: HTMLElement | null } | null = null;
  /** The press just ended as a drag: the click that follows it places nothing. */
  let dragged = false;

  function endPress() {
    press?.ghost?.remove();
    press = null;
  }

  grid.addEventListener('pointerdown', (e) => {
    dragged = false;
    endPress();
    if (e.button !== 0) return;
    const c = cardOf(e.target);
    const image = c && cardImages.get(c);
    if (!c || !image) return;
    press = { card: c, image, pointerId: e.pointerId, x: e.clientX, y: e.clientY, ghost: null };
    c.setPointerCapture(e.pointerId);
  });
  grid.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.pointerId) return;
    if (!press.ghost) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_THRESHOLD) return;
      const ghost = document.createElement('div');
      ghost.className = 'lib-ghost';
      const src = press.card.querySelector('img')?.src;
      if (src) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = '';
        ghost.append(img);
      }
      document.body.append(ghost);
      press.ghost = ghost;
    }
    press.ghost.style.left = `${e.clientX}px`;
    press.ghost.style.top = `${e.clientY}px`;
  });
  grid.addEventListener('pointerup', (e) => {
    const p = press;
    if (!p || e.pointerId !== p.pointerId) return;
    endPress();
    if (!p.ghost) return;
    dragged = true;
    // Placed only when let go over the canvas itself (not over the drawer, a bar or a panel).
    if (document.elementFromPoint(e.clientX, e.clientY) === canvas) place(p.image, editor.scenePoint(e));
  });
  grid.addEventListener('pointercancel', endPress);
  grid.addEventListener('lostpointercapture', endPress);
  grid.addEventListener('dragstart', (e) => e.preventDefault());

  grid.addEventListener('click', (e) => {
    const c = cardOf(e.target);
    if (!c) return;
    if (dragged) {
      dragged = false;
      return;
    }
    const f = cardFolders.get(c);
    if (f) return openFolder(f.path);
    const image = cardImages.get(c);
    if (!image) return;
    // Ctrl (⌘) or Shift + click chooses the picture, to change several together; a plain click places it.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return choose(c, !chosen.has(c));
    if (chosen.size) clearChosen();
    place(image, null);
  });

  // ---- several pictures chosen ----

  function choose(c: HTMLElement, on: boolean) {
    if (on) chosen.add(c);
    else chosen.delete(c);
    c.setAttribute('aria-selected', String(on));
  }
  function clearChosen() {
    for (const c of chosen) c.setAttribute('aria-selected', 'false');
    chosen.clear();
  }
  const refOf = (image: LibraryImage) => ({ library: image.library, folder: image.folder, name: image.name });
  /** The pictures a change is for: all the chosen ones when the card is one of them, else that card's alone. */
  function targets(c: HTMLElement): LibraryImage[] {
    const cards = chosen.has(c) ? [...chosen] : [c];
    return cards.map((x) => cardImages.get(x)).filter((i) => i !== undefined);
  }

  /** Set or take the star of pictures, then read the view again. */
  async function star(images: readonly LibraryImage[], favorite: boolean) {
    if (!api || !images.length) return;
    const res = await api.libraryChangeMeta(images.map(refOf), { favorite });
    if (!res.ok) return failed(res);
    await show();
  }

  let bulk: LibraryImage[] = [];
  function openBulk(images: LibraryImage[]) {
    closeEditor();
    closeDialogs();
    bulk = images;
    $('library-bulk-count').textContent = `${images.length} 枚の素材に（それぞれの説明と、ほかのタグはそのまま）`;
    bulkAdd.value = '';
    bulkRemove.value = '';
    bulkForm.hidden = false;
    bulkAdd.focus();
  }
  function closeDialogs() {
    bulk = [];
    renaming = null;
    bulkForm.hidden = true;
    renameForm.hidden = true;
  }
  bulkForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!api || !bulk.length) return;
    const res = await api.libraryChangeMeta(bulk.map(refOf), { addTags: parseTagText(bulkAdd.value), removeTags: parseTagText(bulkRemove.value) });
    if (!res.ok) return failed(res);
    editor.toast(`${res.changed} 枚のタグを変えました`);
    closeDialogs();
    await Promise.all([loadTags(true), show()]);
  });
  $('library-bulk-cancel').addEventListener('click', () => { closeDialogs(); canvas.focus(); });

  // ---- a library's name, folder, and taking it off the list ----

  switchEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    const lib = libs.find((l) => l.id === b?.dataset.library);
    // (One of a folder's settings is that folder's to change.)
    if (!lib || !api || lib.folder) return;
    menu.open([
      { id: 'renameLibrary', label: '名前を変える…', keys: '', enabled: true, run: () => openRename(lib) },
      { id: 'folderOfLibrary', label: 'フォルダを変更…', keys: '', enabled: true, run: () => chooseFolder(lib.id) },
      { id: 'removeLibrary', label: '一覧から外す（フォルダはそのまま）', keys: '', enabled: true, run: () => removeLibrary(lib) },
    ], e.clientX, e.clientY);
  });
  function openRename(lib: LibraryInfo) {
    closeEditor();
    closeDialogs();
    renaming = lib;
    $('library-rename-path').textContent = lib.path;
    renameInput.value = lib.name;
    renameForm.hidden = false;
    renameInput.focus();
    renameInput.select();
  }
  renameForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lib = renaming, name = renameInput.value.trim();
    if (!api || !lib || !name) return;
    const res = await api.libraryRename(lib.id, name);
    if (!Array.isArray(res)) return failed(res);
    closeDialogs();
    await load();
  });
  $('library-rename-cancel').addEventListener('click', () => { closeDialogs(); canvas.focus(); });
  async function removeLibrary(lib: LibraryInfo) {
    if (!api) return;
    const res = await api.libraryRemove(lib.id);
    if (!Array.isArray(res)) return failed(res);
    editor.toast(`「${lib.name}」を一覧から外しました（フォルダはそのままです）`);
    if (current === lib.id) current = '';
    folder = '';
    thumbs.clear();
    await load(true);
  }
  for (const f of [bulkForm, renameForm]) {
    // Keys typed in a dialog are its own: none reach the canvas's shortcuts.
    f.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDialogs();
        canvas.focus();
      }
    });
  }

  // ---- the description and tags ----

  grid.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const c = cardOf(e.target);
    const image = c && cardImages.get(c);
    if (!c || !image || !api) return;
    const all = targets(c), many = all.length > 1;
    const starred = all.every((i) => i.favorite);
    menu.open([
      ...(many ? [{ id: 'bulkTags', label: `選んだ ${all.length} 枚にタグを付ける…`, keys: '', enabled: true, run: () => openBulk(all) }]
        : [{ id: 'editMeta', label: '説明とタグを編集…', keys: '', enabled: true, run: () => openEditor(image) }]),
      { id: 'star', label: `${many ? `選んだ ${all.length} 枚${starred ? 'の' : 'に'}` : ''}${starred ? 'よく使う印を外す' : 'よく使う印を付ける'}`, keys: '', enabled: true, run: () => star(all, !starred) },
      ...(chosen.size ? [{ id: 'clearChosen', label: '選ぶのをやめる', keys: '', enabled: true, run: clearChosen }] : []),
    ], e.clientX, e.clientY);
  });

  function openEditor(image: LibraryImage) {
    closeDialogs();
    editing = image;
    formName.textContent = image.folder ? `${image.folder}/${image.name}` : image.name;
    descEl.value = image.description;
    tagInput.value = image.tags.join(', ');
    form.hidden = false;
    descEl.focus();
  }

  function closeEditor() {
    if (!editing) return;
    editing = null;
    form.hidden = true;
    canvas.focus();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const image = editing;
    if (!api || !image) return;
    const res = await api.librarySaveMeta(image.folder, image.name, { description: descEl.value.trim(), tags: parseTagText(tagInput.value) }, image.library);
    // Left open when it fails, so what was typed is not lost.
    if (!res.ok) return failed(res, image.name);
    closeEditor();
    await Promise.all([loadTags(), show()]);
  });
  $('library-cancel').addEventListener('click', closeEditor);
  // Keys typed in the dialog are its own: none reach the canvas's shortcuts.
  form.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      closeEditor();
    }
  });

  // ---- the header ----

  /** Another folder for a library (the first one made, when there is none yet). */
  async function chooseFolder(id: string | undefined) {
    if (!api) return;
    const picked = await api.libraryChooseRoot(id);
    if (picked === null) return;
    if (typeof picked !== 'string') return failed(picked);
    if (id) current = id;
    folder = '';
    tag = null;
    searchBox.value = '';
    thumbs.clear();
    await load();
  }
  chooseButton.addEventListener('click', () => chooseFolder(showsAll() ? undefined : current || undefined));
  refreshButton.addEventListener('click', () => {
    thumbs.clear();
    load(true);
  });
  searchBox.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(show, SEARCH_DELAY);
  });
  searchBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (searchBox.value) {
      searchBox.value = '';
      show();
    } else canvas.focus();
  });
  sizeEl.addEventListener('input', () => {
    grid.style.setProperty('--card-size', `${clampCardSize(Number(sizeEl.value))}px`);
  });
  sizeEl.addEventListener('change', () => {
    state.libraryCardSize = clampCardSize(Number(sizeEl.value));
    editor.savePrefs();
  });

  button.addEventListener('click', () => {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    toggle();
  });
  // Ctrl+L opens and closes the drawer, but not while text is being typed.
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'l') return;
    if (e.target === textArea || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || editor.editing) return;
    e.preventDefault();
    if (e.repeat || editor.action) return;
    toggle();
  });
  window.addEventListener('resize', layout);

  editor.showLibrary = showLibrary;
  editor.closeLibrary = () => { if (state.libraryOpen) toggle(); };
  editor.reloadLibrary = () => { if (state.libraryOpen) { thumbs.clear(); void load(true); } };
}
