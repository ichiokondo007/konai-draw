// The top row of the window: the drawing's name at the left, the two bars (undo / redo, the tools) in the middle,
// the zoom's buttons right of them. What the name says, and where the name and the zoom go in a window of a
// given width (the page measures and applies it: src/editor/topRow.ts).

/** The name of a drawing that has no file. */
export const UNTITLED = '無題';
/** The mark of changes not saved: before the name, in the window's title and in the page. */
export const UNSAVED_MARK = '●';

export interface DocName {
  /** The file's name without its folders (`hoge.konai`); with no file, the draft's name (無題 2), or 無題. */
  name: string;
  /** There are changes not saved. */
  unsaved: boolean;
  /** The name with the mark of unsaved changes before it: `● hoge.konai`. */
  shown: string;
  /** The tooltip: the file's whole path (or that there is no file), and that there are unsaved changes. */
  tip: string;
}

/**
 * What the top left says of the drawing: its file's name (not the path); with no file, the name it bears as a
 * draft (`draft`: 無題 2 — the name its card has in the list of drafts), 無題 when it has none yet; ● when unsaved.
 */
export function docName(filePath: string | null, dirty: boolean, draft = ''): DocName {
  const name = (filePath ? filePath.split(/[\\/]/).pop() : draft) || UNTITLED;
  const where = filePath || `${name}（まだファイルに保存していません）`;
  return {
    name,
    unsaved: dirty,
    shown: `${dirty ? `${UNSAVED_MARK} ` : ''}${name}`,
    tip: dirty ? `${where}\n${UNSAVED_MARK} 保存していない変更があります` : where,
  };
}

/** From the window's left edge to the name's plate, px (its letters begin 8 px further in, in line with the panels below). */
export const TOP_ROW_EDGE = 6;
/** Between the name and the bars, px. */
export const NAME_GAP = 12;
/** Between the bars and the zoom's buttons, px. */
export const ZOOM_GAP = 8;
/** The least the zoom's buttons keep from what ends the row at the right (the window's edge, an open drawer), px. */
export const ZOOM_EDGE = 8;
/**
 * A name with less room than this is not shown, px. The room is the plate's: its padding (16), the place of the
 * mark of unsaved changes (22) and the letters. With less, a file's name came out as a few letters and … on two
 * lines; with this much, a name of ten letters or so is whole. One limit for every name: 無題 would fit in less,
 * but then a window's width would show 無題 and not the name of a file.
 */
export const NAME_MIN = 136;
/** The room the mark of the file's tie takes at the row's right end (liveSync.ts: its longest wording, and the eye), px. */
export const LIVE_ROOM = 340;

export interface TopRowRoom {
  /** The two bars together, where they are: their left and right edges, px from the window's left. */
  barsLeft: number;
  barsRight: number;
  /** How wide the zoom's buttons are, px. */
  zoomWidth: number;
  /** Where the row ends at the right: the window's edge, or the left edge of a drawer that stands beside the bars. */
  rowRight: number;
}

export interface TopRowLayout {
  /** The most the name may take (longer: cut short with …), or null: no room, it is not shown. */
  nameWidth: number | null;
  /** The left edge of the zoom's buttons, right of the bars — or null: no room there, they go to the bottom left. */
  zoomLeft: number | null;
  /** The right edge of the zoom's buttons when they are in the row (else null): what else is at the top right keeps clear of it. */
  zoomRight: number | null;
  /** The zoom's buttons reach into the place of the mark of the file's tie (the top right): the mark goes under the row. */
  liveBelow: boolean;
}

/**
 * Where the name and the zoom's buttons go. The bars are not moved (they stay centred): the name gets what is
 * left of them, the zoom's buttons stand right of them when they fit before the row's end, and nothing overlaps.
 */
export function topRowLayout({ barsLeft, barsRight, zoomWidth, rowRight }: TopRowRoom): TopRowLayout {
  const room = Math.floor(barsLeft - NAME_GAP - TOP_ROW_EDGE);
  const zoomLeft = Math.ceil(barsRight + ZOOM_GAP);
  const fits = zoomWidth > 0 && zoomLeft + zoomWidth + ZOOM_EDGE <= rowRight;
  return {
    nameWidth: room >= NAME_MIN ? room : null,
    zoomLeft: fits ? zoomLeft : null,
    zoomRight: fits ? zoomLeft + zoomWidth : null,
    liveBelow: fits && zoomLeft + zoomWidth > rowRight - LIVE_ROOM,
  };
}
