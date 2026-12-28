// The top row beside the two bars: the drawing's name at the top left, the zoom's buttons right of the bars.
// The bars stay where they are (centred); the name takes the room left of them, cut short with … when long, and
// the zoom's buttons stand right of them — or, with no room there (a narrow window, a drawer beside the bars), at
// the bottom left. Where each goes is worked out in core/topRow.ts from what is measured here.
import { topRowLayout } from '../core/topRow.ts';
import type { DocName } from '../core/topRow.ts';
import { contrast } from '../core/warnings.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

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
    // The name lies on the paper itself: on a dark paper it is written light.
    const dark = (contrast(INK_ON_DARK, state.background) ?? 0) > (contrast(INK, state.background) ?? 1);
    name.classList.toggle('on-dark', dark);
    fitName();
  }

  /** A name that does not fit on one line in its room is written smaller, on two (then cut short with …). */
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

  editor.showDocName = showDocName;
  editor.layoutTopRow = layoutTopRow;
  // The bars change their width with the window's (smaller buttons in a narrow one), the zoom's buttons with the figure shown.
  const sizes = new ResizeObserver(layoutTopRow);
  sizes.observe(topbar);
  sizes.observe(zoom);
  layoutTopRow();
}
