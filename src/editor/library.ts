// The asset library drawer: a panel over the right edge of the canvas listing the pictures of a folder the user chose
// (the root), with its subfolders, a search over the whole root, tags, and the description and tags of each picture
// kept in each folder's konai-library.json. A card clicked is placed in the middle of the visible canvas; a card dragged
// onto the canvas is placed where it is let go. The main process does the file work (src/main/library.ts) and checks
// every path; the page only ever names paths relative to the root.
import {
  LIBRARY_DRAWER_WIDTH, THUMBNAIL_CACHE_BUDGET, ThumbnailCache, clampCardSize, libraryCrumbs, folderName, libraryTip,
  libraryErrorText, parseTagText,
} from '../core/library.ts';
import type { LibraryImage } from '../core/library.ts';
import type { LibraryFailure, LibraryFolder } from '../konai-api.ts';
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

  /** The root folder chosen (an absolute path, shown by its name), or null. */
  let rootPath: string | null = null;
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
    const width = open ? `${LIBRARY_DRAWER_WIDTH}px` : '0px';
    root.style.setProperty('--drawer-width', width);
    // Too narrow for the bars beside the drawer: they stay centred over the window and the drawer starts below them.
    const below = open && topbar.offsetWidth > window.innerWidth - LIBRARY_DRAWER_WIDTH - 2 * BAR_GAP;
    topbar.style.left = below ? '50%' : '';
    drawer.style.top = below ? `${Math.ceil(topbar.getBoundingClientRect().bottom) + 8}px` : '';
  }

  function showLibrary() {
    layout();
    sizeEl.value = String(state.libraryCardSize);
    grid.style.setProperty('--card-size', `${state.libraryCardSize}px`);
    if (state.libraryOpen && !loaded) {
      loaded = true;
      load();
    }
  }

  function toggle() {
    state.libraryOpen = !state.libraryOpen;
    if (!state.libraryOpen) {
      // Opened again, it reads the root and the folder afresh.
      loaded = false;
      menu.close();
      closeEditor();
      if (drawer.contains(document.activeElement)) canvas.focus();
    }
    editor.savePrefs();
    showLibrary();
    editor.requestDraw();
  }

  // ---- reading the folder ----

  /** Read the root, its tags and the current view; `fresh` reads the tags again rather than taking those the main process kept. */
  async function load(fresh = false) {
    rootPath = api ? await api.libraryRoot() : null;
    await reload(fresh);
  }

  /** Read the tags and the current view again. */
  async function reload(fresh = false) {
    const hasRoot = !!api && rootPath !== null;
    body.hidden = !hasRoot;
    refreshButton.hidden = !hasRoot;
    rootName.textContent = rootPath === null ? '素材' : folderName(rootPath);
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
    const res = await api.libraryTags(fresh);
    allTags = res.ok ? res.tags : [];
    renderTags();
  }

  /** A refusal from the main process: no root any more shows the prompt; anything else is said in a toast. */
  function failed(res: LibraryFailure, name?: string) {
    if (res.error === 'no-root') {
      rootPath = null;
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
    if (query || tag) {
      const res = await api.librarySearch(query, tag);
      // A newer listing or search has come since: its answer is the one shown.
      if (id !== request || (!res.ok && res.error === 'superseded')) return;
      if (!res.ok) return failed(res);
      renderCards([], res.images, true);
      if (res.truncated) editor.toast('画像が多いため、一部だけを探しました');
      return;
    }
    const res = await api.libraryList(folder);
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
      b.textContent = crumb.name || (rootPath === null ? '' : folderName(rootPath));
      if (i === crumbs.length - 1) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', () => openFolder(crumb.path));
      parts.push(b);
    });
    crumbsEl.replaceChildren(...parts);
  }

  function renderTags() {
    tagsEl.replaceChildren(...allTags.map((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.tag = t;
      b.textContent = t;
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
      if (searching) c.append(span('lib-folder', image.folder || 'ルート'));
      cardImages.set(c, image);
      cards.push(c);
    }
    grid.replaceChildren(...cards);
    grid.scrollTop = 0;
    for (const c of cards) if (c.dataset.kind === 'image') observer.observe(c);
    countEl.textContent = searching ? `${images.length} 件（素材全体）` : `画像 ${images.length} 件${folders.length ? `・フォルダ ${folders.length}` : ''}`;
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
      const path = c?.dataset.path;
      if (!c || !c.isConnected || path === undefined) continue;
      const known = thumbs.get(path);
      if (known) {
        setThumb(c, known);
        continue;
      }
      thumbsLoading++;
      api.libraryThumbnail(path).then((res) => {
        if (res.ok) {
          thumbs.set(path, res.dataUrl);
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
    const res = await api.libraryRead(image.path);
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
    if (image) place(image, null);
  });

  // ---- the description and tags ----

  grid.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const c = cardOf(e.target);
    const image = c && cardImages.get(c);
    if (!image || !api) return;
    menu.open([{ id: 'editMeta', label: '説明とタグを編集…', keys: '', enabled: true, run: () => openEditor(image) }], e.clientX, e.clientY);
  });

  function openEditor(image: LibraryImage) {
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
    const res = await api.librarySaveMeta(image.folder, image.name, { description: descEl.value.trim(), tags: parseTagText(tagInput.value) });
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

  chooseButton.addEventListener('click', async () => {
    if (!api) return;
    const picked = await api.libraryChooseRoot();
    if (picked === null) return;
    rootPath = picked;
    folder = '';
    tag = null;
    searchBox.value = '';
    thumbs.clear();
    await reload();
  });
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
}
