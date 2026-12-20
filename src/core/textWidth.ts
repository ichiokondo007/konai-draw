// The width of a line of text without a canvas (for the MCP server, which has none): each character by the
// width the app's own canvas measured for it in that font (core/fontWidths.ts, written by scripts/font-widths.cjs),
// pairs of ASCII characters by how much closer or further the font sets them, three letters drawn as one (ffi) likewise. What the table does not hold —
// a character no bundled font has, drawn by a font of the system, different on every machine — is estimated,
// wide rather than narrow. Pure, no DOM. See docs/superpowers/specs/2026-12-21-text-width-design.md.
import { FONT_WIDTHS } from './fontWidths.ts';
import { OLDER_FONT } from './fonts.ts';

/** Share of the font size a narrow (Latin, digit, punctuation) character is taken to be when nothing is known of it. */
const PROPORTIONAL = 0.6;
/** The table's widths are in this many parts of the font size. */
const UNIT = 10000;
/** An emoji, as the system's fonts draw it. */
const EMOJI = 1.25;

/** Whether a character is drawn full-width: CJK, kana, hangul, full-width forms. */
function isWide(code: number): boolean {
  return (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3)
    || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6) || code >= 0x20000;
}

/** The estimated width of a character, as a share of the font size: what the table's values are compared with, and what stands in for them. */
export function estimateChar(code: number): number {
  return isWide(code) ? 1 : code >= 0x1f000 && code <= 0x1faff ? EMOJI : PROPORTIONAL;
}

/** The estimated width of one line of text at `size`, the font not looked at (what the server measured with before it had the table). */
export function estimateMeasure(text: string, size: number, _font: string): number {
  let w = 0;
  for (const ch of text) w += estimateChar(ch.codePointAt(0) ?? 0) * size;
  return w;
}

interface Table { widths: Map<string, number>; pairs: Map<string, number>; threes: Map<string, number> }
const tables = new Map<string, Table>();
/** A font's table, unpacked on its first use. */
function tableOf(font: string): Table {
  const id = FONT_WIDTHS[font] ? font : OLDER_FONT;
  let t = tables.get(id);
  if (!t) {
    t = { widths: new Map(), pairs: new Map(), threes: new Map() };
    const packed = FONT_WIDTHS[id];
    for (const [value, chars] of Object.entries(packed.w)) for (const ch of chars) t.widths.set(ch, Number(value));
    for (const [value, pairs] of Object.entries(packed.k)) for (let i = 0; i + 1 < pairs.length; i += 2) t.pairs.set(pairs.slice(i, i + 2), Number(value));
    for (const [value, threes] of Object.entries(packed.t)) for (let i = 0; i + 2 < threes.length; i += 3) t.threes.set(threes.slice(i, i + 3), Number(value));
    tables.set(id, t);
  }
  return t;
}

/**
 * The width of one line of text at `size` in `font` (a font the app does not know is drawn in Yusei Magic, and
 * measured so): as the app's canvas measures it, for the characters the bundled fonts hold.
 */
export function tableMeasure(text: string, size: number, font: string): number {
  const t = tableOf(font);
  let w = 0, before = '', two = '';
  for (const ch of text) {
    w += t.widths.get(ch) ?? estimateChar(ch.codePointAt(0) ?? 0) * UNIT;
    // Two ASCII characters side by side: closer or further apart, as the font sets the pair.
    if (before) w += t.pairs.get(before + ch) ?? 0;
    // Three letters the font draws as one (ffi).
    if (two && t.threes.size) w += t.threes.get(two + ch) ?? 0;
    two = before && ch.length === 1 ? before + ch : '';
    before = ch.length === 1 ? ch : '';
  }
  return (w * size) / UNIT;
}
