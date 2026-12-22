// The handwritten fonts bundled with the app. Pure, no DOM.

export type FontId = 'konai-font' | 'klee-one' | 'yusei-magic' | 'yomogi' | 'zen-kurenaido';
export interface FontInfo {
  id: FontId;
  /** The families it is drawn with, first first: a character one lacks is taken from the next. */
  families: readonly string[];
  label: string;
}

/** The font every missing character falls back to, and the one texts were drawn in before fonts could be picked. */
const YUSEI_MAGIC: FontInfo = { id: 'yusei-magic', families: ['Yusei Magic'], label: 'マーカー' };
/** konai-font: Excalifont's handwriting for Latin letters and figures, Xiaolai's for Japanese (as Excalidraw's). */
const KONAI_FONT: FontInfo = { id: 'konai-font', families: ['Excalifont', 'Xiaolai'], label: 'konai-font' };

export const FONTS: readonly FontInfo[] = Object.freeze([
  KONAI_FONT,
  { id: 'klee-one', families: ['Klee One'], label: 'ペン字' },
  YUSEI_MAGIC,
  { id: 'yomogi', families: ['Yomogi'], label: 'ペン' },
  { id: 'zen-kurenaido', families: ['Zen Kurenaido'], label: '筆ペン' },
]);
/** The font of a new text or note. */
export const DEFAULT_FONT: FontId = KONAI_FONT.id;
/** The font of a text or note in a file that names none (or one unknown): what it was always drawn in. */
export const OLDER_FONT: FontId = YUSEI_MAGIC.id;

export function isFontId(value: unknown): value is FontId {
  return FONTS.some((f) => f.id === value);
}

/** A name as it is compared: one width of letters, lower case, without spaces, hyphens and underscores. */
const plain = (name: string): string => name.normalize('NFKC').toLowerCase().replace(/[\s\-_]/g, '');

/**
 * The font someone names: by its id, by the name the app shows for it (筆ペン), or by a family it is drawn
 * with (Zen Kurenaido) — however it is cased and spaced. Null when it is none of the fonts.
 */
export function fontNamed(value: unknown): FontId | null {
  if (typeof value !== 'string') return null;
  const word = plain(value);
  if (!word) return null;
  return FONTS.find((f) => plain(f.id) === word || plain(f.label) === word || f.families.some((family) => plain(family) === word))?.id ?? IN_ENGLISH[word] ?? null;
}
/** The app's names for the fonts as they are said in English (a request in Japanese says 筆ペン; a model may write brushpen). */
const IN_ENGLISH: Readonly<Record<string, FontId>> = { brushpen: 'zen-kurenaido', brush: 'zen-kurenaido', marker: 'yusei-magic', pen: 'yomogi', penmanship: 'klee-one' };

/** The fonts there are, for saying to someone who named none of them: each id, with the app's name for it. */
export function fontsSaid(): string {
  return FONTS.map((f) => (f.label === f.id ? f.id : `${f.id} (${f.label})`)).join(', ');
}

/** The CSS font families for a font, Yusei Magic last before sans-serif (it covers what the others lack). */
export function fontStack(id: string): string {
  const families = (FONTS.find((f) => f.id === id) ?? YUSEI_MAGIC).families;
  const all = families.includes(YUSEI_MAGIC.families[0]) ? families : [...families, ...YUSEI_MAGIC.families];
  return [...all.map((f) => `"${f}"`), 'sans-serif'].join(', ');
}

/** CSS font for canvas and the text box. */
export function cssFont(fontSize: number, fontId: string): string {
  return `${fontSize}px ${fontStack(fontId)}`;
}

/** konai-font came in as the default after fonts were saved: until preferences say it has, it is the next font. */
export const introducesKonaiFont = (prefs: Readonly<Record<string, unknown>>): boolean => prefs.konaiFont !== true;

/** The next text's font from saved preferences: konai-font once when it is new, then the one picked. */
export function readCurrentFont(prefs: Readonly<Record<string, unknown>>): FontId {
  return !introducesKonaiFont(prefs) && isFontId(prefs.currentFont) ? prefs.currentFont : DEFAULT_FONT;
}
