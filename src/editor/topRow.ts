// The top row beside the two bars: the drawing's name at the top left, the zoom's buttons right of the bars.
// The name's letters are a button: pressed, they open the list of drafts (下書きの一覧) — with any tool, whatever
// is chosen. Only the letters' own box takes the pointer: the rest of the name's plate (its edges, the place of
// the mark of unsaved changes) lets it through to the drawing (CSS: pointer-events), and the tooltip is shown over
// both (tooltips.ts: over the letters as any element's, over the plate by where the pointer is). Tab reaches the
// letters, and Enter (or the space bar) presses them.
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

  // The name's letters are a button: pressed — with any tool, whatever is chosen — the list of drafts is shown.
  // (Not while a question of the app's is on the screen, as the menu's commands; the list itself lies over the name.)
  const openList = () => {
    if (editor.asking() || editor.worksShown()) return;
    void editor.chooseWork().catch(() => undefined);
  };
  text.addEventListener('click', openList);
  // Reached with Tab, it is pressed with Enter or the space bar, as any button (the key is not the drawing's).
  text.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    openList();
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
