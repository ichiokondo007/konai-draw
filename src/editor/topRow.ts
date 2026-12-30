// The top row beside the two bars: the drawing's name at the top left, the zoom's buttons right of the bars.
// The name is only read: it takes no click, drag, wheel or right click (CSS: pointer-events none), so the drawing
// under it is worked on as anywhere else; its tooltip is shown by where the pointer is (tooltips.ts).
// Pressed, it opens the list of drafts — told the same way, by where the pointer is: a press on the canvas inside
// the name's box that was nothing to the drawing (the selection tool or the hand, nothing chosen before or after,
// no drag, nothing changed). A press that chooses, moves or draws something there is the drawing's, as before.
// The bars stay where they are (centred); the name takes the room left of them, cut short with … when long, and
// the zoom's buttons stand right of them — or, with no room there (a narrow window, a drawer beside the bars), at
// the bottom left. Where each goes is worked out in core/topRow.ts from what is measured here.
import { topRowLayout } from '../core/topRow.ts';
import type { DocName } from '../core/topRow.ts';
import { contrast } from '../core/warnings.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** A press on the name that moved further than this (px) is a drag: the drawing's. */
const NAME_PRESS_SLOP = 4;
/** The name's ink on a light paper and on a dark one. */
const INK = '#23272b', INK_ON_DARK = '#f1f3f5';

export function installTopRow(editor: Editor): void {
  const { state } = editor;
  const root = document.documentElement;
  const name = $('doc-name'), mark = $('doc-name-mark'), text = $('doc-name-text');
  const topbar = $('topbar'), zoom = $('zoom-bar');
  /** The drawers at the right (library.ts, chat.ts): one that stands beside the bars ends the row. */
  const drawers = [$('library'), $('chat')];

  function showDocName(doc: DocName) {
    if (text.textContent !== doc.name) text.textContent = doc.name;
    mark.hidden = !doc.unsaved;
    name.dataset.tip = doc.tip;
    name.setAttribute('aria-label', `図の名前：${doc.name}${doc.unsaved ? '（保存していない変更があります）' : ''}`);
    fitName();
  }

  /** The name lies on the paper: its plate has the paper's colour, and on a dark paper it is written light. */
  function showPaper(color: string) {
    const paper = /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff';
    name.style.setProperty('--paper', paper);
    name.classList.toggle('on-dark', (contrast(INK_ON_DARK, paper) ?? 0) > (contrast(INK, paper) ?? 1));
  }

  /**
   * A name that does not fit on one line in its room is written smaller, on two (then cut short with …). The room
   * is the same with the mark of unsaved changes and without it (the mark keeps its place), so a name is not
   * written large when saved and small when changed.
   */
  function fitName() {
    name.classList.remove('long');
    if (!name.hidden && text.scrollWidth > text.clientWidth) name.classList.add('long');
  }

  function layoutTopRow() {
    const bars = topbar.getBoundingClientRect();
    let rowRight = window.innerWidth;
    for (const drawer of drawers) {
      if (drawer.hidden) continue;
      const r = drawer.getBoundingClientRect();
      // A drawer that starts under the bars (a narrow window) does not end the row.
      if (r.width > 0 && r.top < bars.bottom) rowRight = Math.min(rowRight, r.left);
    }
    // Measured as it is in the row (at the bottom left it is smaller).
    zoom.classList.remove('low');
    const placed = topRowLayout({ barsLeft: bars.left, barsRight: bars.right, zoomWidth: zoom.offsetWidth, rowRight });
    zoom.classList.toggle('low', placed.zoomLeft === null);
    zoom.style.left = placed.zoomLeft === null ? '' : `${placed.zoomLeft}px`;
    name.hidden = placed.nameWidth === null;
    name.style.maxWidth = placed.nameWidth === null ? '' : `${placed.nameWidth}px`;
    fitName();
    // The mark of the file's tie (liveSync.ts) stands at the top right, left of an open drawer: under the row when a
    // drawer is open (the bars reach as far) or the zoom's buttons are in its place (and under the toast's place below them).
    root.style.setProperty('--live-top', state.libraryOpen || state.chatOpen || placed.liveBelow ? '114px' : '22px');
  }

  /** The press that may be the name's: where it began, and the drawing's count of changes then. */
  let pressed: { id: number; x: number; y: number; edits: number } | null = null;
  const onName = (e: PointerEvent): boolean => {
    if (name.hidden) return false;
    const r = name.getBoundingClientRect();
    return r.width > 0 && e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
  };
  /** Nothing is chosen, typed or under way, with a tool whose press on nothing does nothing. */
  const idle = (): boolean => (state.tool === 'selection' || state.tool === 'hand') && state.selectedIds.size === 0 && !editor.editing && !editor.action;
  // (Before the canvas hears of it: what was chosen before the press is looked at.)
  window.addEventListener('pointerdown', (e) => {
    pressed = e.target === editor.canvas && e.button === 0 && e.isPrimary && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && onName(e) && idle()
      ? { id: e.pointerId, x: e.clientX, y: e.clientY, edits: state.edits }
      : null;
  }, true);
  // (After the canvas has ended what the press was.)
  window.addEventListener('pointerup', (e) => {
    const was = pressed;
    pressed = null;
    if (!was || e.pointerId !== was.id || e.target !== editor.canvas || Math.hypot(e.clientX - was.x, e.clientY - was.y) > NAME_PRESS_SLOP) return;
    if (!onName(e) || !idle() || state.edits !== was.edits || editor.worksShown()) return;
    void editor.chooseWork().catch(() => undefined);
  });

  editor.showDocName = showDocName;
  editor.showPaper = showPaper;
  editor.layoutTopRow = layoutTopRow;
  // The bars change their width with the window's (smaller buttons in a narrow one), the zoom's buttons with the figure shown.
  const sizes = new ResizeObserver(layoutTopRow);
  sizes.observe(topbar);
  sizes.observe(zoom);
  layoutTopRow();
  // The name is measured in its handwriting: measured again once the fonts are there (a start may lay it out before).
  void document.fonts?.ready.then(fitName);
}
