// The handwritten fonts bundled with the app. Pure, no DOM.

export type FontId = 'yusei-magic' | 'yomogi' | 'zen-kurenaido';
export interface FontInfo {
  id: FontId;
  family: string;
  label: string;
}

const YUSEI_MAGIC: FontInfo = { id: 'yusei-magic', family: 'Yusei Magic', label: 'マーカー' };

export const FONTS: readonly FontInfo[] = Object.freeze([
  YUSEI_MAGIC,
  { id: 'yomogi', family: 'Yomogi', label: 'ペン' },
  { id: 'zen-kurenaido', family: 'Zen Kurenaido', label: '筆ペン' },
]);
export const DEFAULT_FONT: FontId = YUSEI_MAGIC.id;

export function isFontId(value: unknown): value is FontId {
  return FONTS.some((f) => f.id === value);
}

export function fontFamilyOf(id: string): string {
  return (FONTS.find((f) => f.id === id) ?? YUSEI_MAGIC).family;
}

/** CSS font for canvas and the text box; Yusei Magic covers characters a font lacks. */
export function cssFont(fontSize: number, fontId: string): string {
  return `${fontSize}px "${fontFamilyOf(fontId)}", "Yusei Magic", sans-serif`;
}
