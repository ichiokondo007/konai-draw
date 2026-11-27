// The handwritten fonts bundled with the app. Pure, no DOM.

export const FONTS = Object.freeze([
  { id: 'yusei-magic', family: 'Yusei Magic', label: 'マーカー' },
  { id: 'yomogi', family: 'Yomogi', label: 'ペン' },
  { id: 'zen-kurenaido', family: 'Zen Kurenaido', label: '筆ペン' },
]);
export const DEFAULT_FONT = 'yusei-magic';

export function isFontId(value) {
  return FONTS.some((f) => f.id === value);
}

export function fontFamilyOf(id) {
  return (FONTS.find((f) => f.id === id) ?? FONTS.find((f) => f.id === DEFAULT_FONT)).family;
}

/** CSS font for canvas and the text box; Yusei Magic covers characters a font lacks. */
export function cssFont(fontSize, fontId) {
  return `${fontSize}px "${fontFamilyOf(fontId)}", "Yusei Magic", sans-serif`;
}
