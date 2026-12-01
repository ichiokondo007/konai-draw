// Colours for the colour picker: the palette, hex codes, HSL, shades and the recent colours. No DOM.

/** One colour of the picker's palette and its name (shown as its tooltip). */
export interface PaletteColor {
  color: string;
  name: string;
}

/** The picker's fifteen colours, three rows of five. 'transparent' is no colour. */
export const PALETTE: readonly PaletteColor[] = Object.freeze([
  { color: 'transparent', name: '透明' }, { color: '#ffffff', name: '白' }, { color: '#ced4da', name: '薄い灰' },
  { color: '#868e96', name: '灰' }, { color: '#1e1e1e', name: '黒' },
  { color: '#e03131', name: '赤' }, { color: '#f08c00', name: 'オレンジ' }, { color: '#fab005', name: '黄' },
  { color: '#2f9e44', name: '緑' }, { color: '#0c8599', name: '青緑' },
  { color: '#1971c2', name: '青' }, { color: '#3b5bdb', name: '藍' }, { color: '#9c36b5', name: '紫' },
  { color: '#e64980', name: 'ピンク' }, { color: '#a0522d', name: '茶' },
]);

/** How many recent colours are kept. */
export const RECENT_LIMIT = 5;

/** The palette a picker shows: a line colour (or a note's paper) is never transparent. */
export const paletteFor = (noTransparent: boolean): readonly PaletteColor[] => (noTransparent ? PALETTE.filter((c) => c.color !== 'transparent') : PALETTE);

/**
 * A hex code typed by the user — #rgb or #rrggbb, the # optional, any case, full-width too (as a Japanese IME
 * types it: ＃ｆｆ０) — as #rrggbb in lower case; null when it is not one.
 */
export function normalizeHex(input: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.normalize('NFKC').trim());
  if (!m) return null;
  const digits = m[1].toLowerCase();
  return `#${digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits}`;
}

/** True for a colour in the form normalizeHex gives. */
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);

/** True when the colour (any case) is one of the fifteen. */
export function inPalette(color: string): boolean {
  const hex = color === 'transparent' ? color : normalizeHex(color);
  return PALETTE.some((c) => c.color === hex);
}

/** Hue in degrees [0, 360), saturation and lightness in percent. */
export interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** A #rrggbb colour in HSL. */
export function hexToHsl(hex: string): Hsl {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: s * 100, l: l * 100 };
}

/** An HSL colour as #rrggbb. */
export function hslToHex({ h, s, l }: Hsl): string {
  const sat = Math.min(100, Math.max(0, s)) / 100, light = Math.min(100, Math.max(0, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = light - c / 2;
  return `#${[r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Saturation (percent) up to which a colour counts as a grey. */
const GREY_SATURATION = 15;

/** Transparent, white and the greys (black too): their shades are greys. */
export function isGreyFamily(color: string): boolean {
  const hex = normalizeHex(color);
  return !hex || hexToHsl(hex).s <= GREY_SATURATION;
}

/** Spread of the channels (max − min, 0–1) up to which a colour counts as neutral: near white or black, HSL saturation is meaningless. */
const NEUTRAL_SPREAD = 0.06;

/** The lightness of the shades; the middle one is the colour itself. */
const SHADE_LIGHTNESS: readonly (number | null)[] = [90, 75, null, 40, 25];

/**
 * Five shades of `color`: its hue and saturation at L 90%, 75%, its own, 40% and 25%. Transparent (or anything
 * that is not a colour) is taken as white. The greys, and colours so near white or black that their channels
 * hardly differ (#fefffe, #010000), give neutral greys: their HSL saturation would make the shades vivid.
 */
export function shades(color: string): string[] {
  const hex = normalizeHex(color) ?? '#ffffff';
  const hsl = hexToHsl(hex);
  const n = Number.parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const spread = (Math.max(...channels) - Math.min(...channels)) / 255;
  const s = spread <= NEUTRAL_SPREAD || isGreyFamily(hex) ? 0 : hsl.s;
  return SHADE_LIGHTNESS.map((l) => (l === null ? hex : hslToHex({ ...hsl, s, l })));
}

/** The recent colours with `color` put first: only a colour outside the palette, no duplicates, RECENT_LIMIT at most. */
export function addRecent(recent: readonly string[], color: string): string[] {
  const hex = normalizeHex(color);
  if (!hex || inPalette(hex)) return [...recent];
  return [hex, ...recent.filter((c) => c !== hex)].slice(0, RECENT_LIMIT);
}

/** The recent colours saved in the preferences; anything damaged is dropped. */
export function readRecentColors(prefs: Readonly<Record<string, unknown>>): string[] {
  const raw = Object.hasOwn(prefs, 'recentColors') ? prefs.recentColors : undefined;
  if (!Array.isArray(raw)) return [];
  // Saved newest first; repeats, palette colours and anything that is not a colour are dropped.
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const c of raw) {
    const hex = typeof c === 'string' ? normalizeHex(c) : null;
    if (hex && !inPalette(hex) && !seen.has(hex)) {
      seen.add(hex);
      ordered.push(hex);
    }
  }
  return ordered.slice(0, RECENT_LIMIT);
}
