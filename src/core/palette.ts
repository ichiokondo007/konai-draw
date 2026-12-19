// The colour palette shown beside the style panel: Infographic Pastel, eight colours in five steps from light to
// dark (the owner's own palette), and the ways a click on it colours what is selected. Pure, no DOM.
import type { StylePatch } from './types.ts';

/** One colour of the palette: its id, its name and Japanese label, and its five steps (light to dark). */
export interface PaletteHue { id: string; name: string; label: string; levels: readonly string[] }

/** Infographic Pastel (id `infographic-pastel`, version 1): its colours, and the text colour that goes with all. */
export const PALETTE: Readonly<{ id: string; name: string; hues: readonly PaletteHue[]; neutralText: string }> = Object.freeze({
  id: 'infographic-pastel',
  name: 'Infographic Pastel',
  neutralText: '#1c212d',
  hues: [
    { id: 'red', name: 'Red', label: '赤', levels: ['#fddce0', '#feb8c0', '#fe939e', '#cb103d', '#86152c'] },
    { id: 'skyBlue', name: 'Sky Blue', label: '水色', levels: ['#d6edfc', '#b3e3fc', '#78c5ed', '#1153bf', '#19396c'] },
    { id: 'yellow', name: 'Yellow', label: '黄', levels: ['#fff2ce', '#fde8a6', '#fbb005', '#b77908', '#77500a'] },
    { id: 'green', name: 'Green', label: '緑', levels: ['#cbfad4', '#adf2b4', '#77da8a', '#29974b', '#176331'] },
    { id: 'purple', name: 'Purple', label: '紫', levels: ['#e8e1fd', '#d1c3fc', '#a78bec', '#4b1bb6', '#351579'] },
    { id: 'orange', name: 'Orange', label: '橙', levels: ['#fff0d9', '#fbd8a4', '#fdc163', '#b96b0b', '#77450b'] },
    { id: 'indigo', name: 'Indigo', label: '藍', levels: ['#e7eaff', '#c6ccff', '#6a6cfb', '#2542d7', '#362d60'] },
    { id: 'gray', name: 'Gray', label: '灰', levels: ['#f5f5f5', '#e5e7eb', '#9ca3af', '#4b5563', '#1c212d'] },
  ],
});

/**
 * How a click colours: one colour (steps 1–3 the background, 4–5 the line), or a set of background and line
 * from the clicked row: container (1 / 2), card (2 / 4), badge (4 / 4), icon (3 / 5).
 */
export type PaletteMode = 'single' | 'container' | 'card' | 'badge' | 'icon' | 'pencil';
export const PALETTE_MODES: readonly PaletteMode[] = ['single', 'container', 'card', 'badge', 'icon', 'pencil'];
const isPaletteMode = (v: unknown): v is PaletteMode => PALETTE_MODES.some((m) => m === v);

/** Each set's background and line step. */
const SETS: Readonly<Record<Exclude<PaletteMode, 'single' | 'pencil'>, readonly [number, number]>> = {
  container: [1, 2], card: [2, 4], badge: [4, 4], icon: [3, 5],
};

/**
 * The style a click on `level` (1–5) of colour `hue` gives. `hasBackground`: something it goes to has a
 * background; when nothing does (texts, arrows, lines, pens alone), the colour goes to the line instead. A set
 * makes the background solid. An unknown colour or step gives nothing.
 */
export function paletteStyle(mode: PaletteMode, hue: string, level: number, hasBackground: boolean): StylePatch {
  const levels = PALETTE.hues.find((h) => h.id === hue)?.levels;
  if (!levels) return {};
  if (mode === 'single') {
    const color = levels[level - 1];
    if (!color) return {};
    return hasBackground && level <= 3 ? { backgroundColor: color } : { strokeColor: color };
  }
  // Pencil: no line, a pencil fill in the clicked colour — an area to mark something with. Where there is no
  // background to fill, the colour's dark step goes to the line.
  if (mode === 'pencil') {
    const color = levels[level - 1];
    if (!hasBackground) return { strokeColor: levels[3] };
    return color ? { backgroundColor: color, strokeColor: 'transparent', fillStyle: 'pencil', fillDensity: 3 } : {};
  }
  const [bg, line] = SETS[mode];
  if (!hasBackground) return { strokeColor: levels[line - 1] };
  return { backgroundColor: levels[bg - 1], strokeColor: levels[line - 1], fillStyle: 'solid' };
}

/** The one colour a click means where only one is taken (the fill tool): the clicked one, or a set's background. */
export function paletteColor(mode: PaletteMode, hue: string, level: number): string | null {
  const levels = PALETTE.hues.find((h) => h.id === hue)?.levels;
  if (!levels) return null;
  return levels[(mode === 'single' || mode === 'pencil' ? level : SETS[mode][0]) - 1] ?? null;
}

/** Whether the palette is open and the way it colours, from the saved preferences; damaged ones are the defaults. */
export function readPalettePrefs(prefs: Readonly<Record<string, unknown>>): { paletteOpen: boolean; paletteMode: PaletteMode } {
  return { paletteOpen: prefs.paletteOpen === true, paletteMode: isPaletteMode(prefs.paletteMode) ? prefs.paletteMode : 'single' };
}
