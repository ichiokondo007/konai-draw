// Text width without a canvas or fonts, for the MCP server: an estimate per character. Wide (CJK, full-width)
// characters take the whole font size, others PROPORTIONAL of it. konai-font (Excalifont) runs a little wider
// than most fonts, so the estimate leans wide: a shape sized from it has room. The app measures every text
// again when the file is opened, so what is drawn follows the real font.

/** Share of the font size a narrow (Latin, digit, punctuation) character takes. */
const PROPORTIONAL = 0.6;

/** Whether a character is drawn full-width: CJK, kana, hangul, full-width forms. */
function isWide(code: number): boolean {
  return (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3)
    || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6) || code >= 0x20000;
}

/** The estimated width of one line of text at `size` (the font is not looked at). */
export function approxMeasure(text: string, size: number, _font: string): number {
  let w = 0;
  for (const ch of text) w += isWide(ch.codePointAt(0) ?? 0) ? size : size * PROPORTIONAL;
  return w;
}
