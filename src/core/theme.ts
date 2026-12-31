// Themes: one name for the look of a whole drawing. A theme gives each role an element can play (a box, a frame
// round others, a line, a text, a note, something stressed) the style it has when none is written, and the
// drawing its font, paper colour and roughness. A theme is laid on when an element is made — the element keeps
// plain style values, as ever — and a drawing remembers only the theme's id (AppState.theme). Pure, no DOM.
import { isBindable, isLinear } from './bindings.ts';
import { DEFAULT_FONT, isFontId } from './fonts.ts';
import { canHoldLabels } from './labels.ts';
import { themedMermaid } from './mermaidLook.ts';
import { PALETTE } from './palette.ts';
import { hasCorners, hasFill, readCornerRadius, readFillAngle, readFillDensity } from './look.ts';
import { outerBounds } from './rotate.ts';
import type { ArrowheadSize, DrawElement, ElementStyle, FillStyle, LineRoute, Roughness, StrokeStyle } from './types.ts';

export type ThemeRole = 'box' | 'frame' | 'line' | 'text' | 'note' | 'accent';
export const THEME_ROLES: readonly ThemeRole[] = ['box', 'frame', 'line', 'text', 'note', 'accent'];
export const isThemeRole = (v: unknown): v is ThemeRole => THEME_ROLES.some((r) => r === v);
/** Other words for the stress role, as a person (or a model) writes it. */
const ACCENT_WORDS: readonly string[] = ['emphasis', 'emphasize', 'emphasized', 'emphasise', 'highlight', 'highlighted', 'stress', 'stressed', '強調'];
/** The role a word names: a role's own name, or another word for stress. Null: none. */
export function roleNamed(v: unknown): ThemeRole | null {
  if (typeof v !== 'string') return null;
  const w = v.trim().toLowerCase();
  return THEME_ROLES.find((r) => r === w) ?? (ACCENT_WORDS.includes(w) ? 'accent' : null);
}
/** How a thing is stressed where the theme does not say (or there is none): a thick red line. */
export const DEFAULT_ACCENT: Readonly<RoleStyle> = Object.freeze({ strokeColor: '#cb103d', strokeWidth: 4 });

/** What a role says: style fields, and for lines how they run and how big their heads are. */
export type RoleStyle = Partial<Pick<ElementStyle, 'strokeColor' | 'backgroundColor' | 'fillStyle' | 'strokeWidth' | 'strokeStyle' | 'rounded' | 'cornerRadius' | 'fillDensity' | 'fillAngle'>> & { route?: LineRoute; arrowheadSize?: ArrowheadSize };

export interface Theme {
  /** Its lasting name: lower-case letters, digits and "-". */
  id: string;
  /** The name people and agents call it by. */
  name: string;
  description?: string;
  /** The paper colour (#rrggbb). */
  background?: string;
  /** The font of texts and labels (a bundled font's id). */
  font?: string;
  roughness?: Roughness;
  roles: Partial<Record<ThemeRole, RoleStyle>>;
  /** Palette colours to tell things apart by, in order. */
  colors?: string[];
}

export const MAX_THEMES = 50;
const MAX_NAME = 64;
const MAX_DESCRIPTION = 300;
export const isThemeId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(v);

/** A colour of a theme as it may be written: #rrggbb, transparent, or a palette colour with its step (skyBlue.2). */
function colorOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
  if (v === 'transparent') return v;
  const m = /^([a-zA-Z]+)\.([1-5])$/.exec(v);
  return (m && PALETTE.hues.find((h) => h.id === m[1])?.levels[Number(m[2]) - 1]) || null;
}

const FILLS: readonly FillStyle[] = ['hachure', 'cross-hatch', 'solid', 'pencil'];
const STROKES: readonly StrokeStyle[] = ['solid', 'dashed', 'dotted'];
const ROUTES: readonly LineRoute[] = ['straight', 'elbow', 'curve'];
const HEADS: readonly ArrowheadSize[] = ['small', 'medium', 'large'];
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** One role's style read from a settings file: the fields that are good, the rest dropped. */
function readRole(raw: unknown): RoleStyle {
  if (!isObject(raw)) return {};
  const out: RoleStyle = {};
  const stroke = colorOf(raw.strokeColor), back = colorOf(raw.backgroundColor);
  if (stroke) out.strokeColor = stroke;
  if (back) out.backgroundColor = back;
  const fill = FILLS.find((f) => f === raw.fillStyle), line = STROKES.find((f) => f === raw.strokeStyle);
  if (fill) out.fillStyle = fill;
  if (line) out.strokeStyle = line;
  if (typeof raw.strokeWidth === 'number' && raw.strokeWidth > 0 && raw.strokeWidth <= 16) out.strokeWidth = raw.strokeWidth;
  if (typeof raw.rounded === 'boolean') out.rounded = raw.rounded;
  const density = readFillDensity(raw.fillDensity), angle = readFillAngle(raw.fillAngle);
  if (density !== undefined) out.fillDensity = density;
  if (angle !== undefined) out.fillAngle = angle;
  // A corner's radius: 0 is a sharp corner.
  if (raw.cornerRadius === 0) out.rounded = false;
  else { const r = readCornerRadius(raw.cornerRadius); if (r !== undefined) out.cornerRadius = r; }
  const route = ROUTES.find((r) => r === raw.route), head = HEADS.find((h) => h === raw.arrowheadSize);
  if (route) out.route = route;
  if (head) out.arrowheadSize = head;
  return out;
}

/** The styles of these roles, read: the roles and the fields that are good, the rest dropped. */
export function readRoles<R extends ThemeRole>(raw: unknown, wanted: readonly R[]): Partial<Record<R, RoleStyle>> {
  const roles: Partial<Record<R, RoleStyle>> = {};
  if (isObject(raw)) for (const role of wanted) {
    const r = readRole(raw[role]);
    // Lines and texts have no corners.
    if (role === 'line' || role === 'text') { delete r.cornerRadius; delete r.rounded; }
    // Only boxes, frames and what is stressed are filled in a way one can pick.
    if (role === 'line' || role === 'text' || role === 'note') { delete r.fillDensity; delete r.fillAngle; }
    if (Object.keys(r).length) roles[role] = r;
  }
  return roles;
}

/** A theme read from a settings file, or null when it has no good id or name. Its fields in one order. */
export function readTheme(raw: unknown): Theme | null {
  if (!isObject(raw) || !isThemeId(raw.id) || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > MAX_NAME) return null;
  const roles = readRoles(raw.roles, THEME_ROLES);
  const background = colorOf(raw.background);
  const colors = Array.isArray(raw.colors) ? raw.colors.filter((c): c is string => typeof c === 'string' && PALETTE.hues.some((h) => h.id === c)).slice(0, 8) : [];
  return {
    id: raw.id, name: raw.name.trim(),
    ...(typeof raw.description === 'string' && raw.description ? { description: raw.description.slice(0, MAX_DESCRIPTION) } : {}),
    ...(background && background !== 'transparent' ? { background } : {}),
    ...(isFontId(raw.font) ? { font: raw.font } : {}),
    ...(raw.roughness === 0 || raw.roughness === 1 || raw.roughness === 2 ? { roughness: raw.roughness } : {}),
    roles,
    ...(colors.length ? { colors } : {}),
  };
}

/**
 * The themes that come with konai-draw; they cannot be changed or removed (a copy can). `standard` says
 * nothing, so a drawing made with it is as drawings were before there were themes.
 */
export const BUILTIN_THEMES: readonly Theme[] = Object.freeze([
  { id: 'standard', name: '標準', description: '手書きの線、黒い線に塗りなし（今までの見た目）', roles: {} },
  {
    id: 'mono', name: 'モノクロ', description: '黒と灰だけ。箱は白、枠は灰の点線、強調は濃い灰', background: '#ffffff', roughness: 1,
    roles: {
      box: { strokeColor: '#1c212d', backgroundColor: '#ffffff', fillStyle: 'solid' },
      frame: { strokeColor: '#4b5563', backgroundColor: 'transparent', strokeStyle: 'dashed' },
      line: { strokeColor: '#1c212d' },
      text: { strokeColor: '#1c212d' },
      note: { strokeColor: '#1c212d', backgroundColor: '#e5e7eb' },
      accent: { strokeColor: '#1c212d', backgroundColor: '#9ca3af', fillStyle: 'solid', strokeWidth: 4 },
    },
  },
  {
    id: 'spec', name: '仕様書向け', description: '白地にまっすぐな細い線、薄い灰の箱、線は直角に曲がる。字はペン字', background: '#ffffff', font: 'klee-one', roughness: 0,
    roles: {
      box: { strokeColor: '#1c212d', backgroundColor: '#f5f5f5', fillStyle: 'solid', strokeWidth: 1 },
      frame: { strokeColor: '#9ca3af', backgroundColor: 'transparent', strokeStyle: 'dashed', strokeWidth: 1 },
      line: { strokeColor: '#4b5563', strokeWidth: 1, route: 'elbow', arrowheadSize: 'small' },
      text: { strokeColor: '#1c212d' },
      note: { strokeColor: '#1c212d', backgroundColor: '#fff2ce' },
      accent: { strokeColor: '#cb103d', backgroundColor: '#fddce0', fillStyle: 'solid', strokeWidth: 2 },
    },
    colors: ['skyBlue', 'green', 'orange', 'purple'],
  },
  {
    id: 'pop', name: 'ポップ', description: '明るい色の箱に太めの線、ラフな手書き。字はマーカー', background: '#ffffff', font: 'yusei-magic', roughness: 2,
    roles: {
      box: { strokeColor: '#1153bf', backgroundColor: '#b3e3fc', fillStyle: 'solid', strokeWidth: 2 },
      frame: { strokeColor: '#4b1bb6', backgroundColor: '#e8e1fd', fillStyle: 'solid', strokeStyle: 'dashed', strokeWidth: 2 },
      line: { strokeColor: '#19396c', strokeWidth: 2 },
      text: { strokeColor: '#19396c' },
      note: { strokeColor: '#77500a', backgroundColor: '#fde8a6' },
      accent: { strokeColor: '#cb103d', backgroundColor: '#feb8c0', fillStyle: 'solid', strokeWidth: 4 },
    },
    colors: ['skyBlue', 'green', 'orange', 'purple', 'red'],
  },
  {
    id: 'pencil', name: '色鉛筆', description: 'クリーム色の紙に、色鉛筆で塗ったような箱。角は大きめに丸く、囲み枠は線だけ', background: '#fbf6e9', roughness: 1,
    roles: {
      box: { strokeColor: '#4b5563', backgroundColor: '#78c5ed', fillStyle: 'pencil', fillDensity: 3, strokeWidth: 2, cornerRadius: 16 },
      frame: { strokeColor: '#6b7280', backgroundColor: 'transparent', strokeStyle: 'dashed', strokeWidth: 2, cornerRadius: 24 },
      line: { strokeColor: '#4b5563', strokeWidth: 2 },
      text: { strokeColor: '#1c212d' },
      note: { strokeColor: '#1c212d', backgroundColor: '#fde8a6' },
      accent: { strokeColor: '#86152c', backgroundColor: '#fe939e', fillStyle: 'pencil', fillDensity: 4, strokeWidth: 2, cornerRadius: 16 },
    },
    colors: ['skyBlue', 'green', 'yellow', 'orange', 'purple'],
  },
]);

export const STANDARD_THEME: Theme = BUILTIN_THEMES[0];

/** The built-in themes and then `own` (those of a settings file): one of each id, a built-in never replaced. */
export function allThemes(own: readonly Theme[] = []): Theme[] {
  const out = [...BUILTIN_THEMES];
  for (const t of own) if (!out.some((o) => o.id === t.id) && out.length < MAX_THEMES + BUILTIN_THEMES.length) out.push(t);
  return out;
}

/** The theme called `name`: by its id, else by its name (as written, then without regard to case and width). */
export function themeNamed(themes: readonly Theme[], name: unknown): Theme | null {
  if (typeof name !== 'string' || !name) return null;
  const norm = (s: string): string => s.normalize('NFKC').toLowerCase().trim();
  return themes.find((t) => t.id === name) ?? themes.find((t) => t.name === name) ?? themes.find((t) => norm(t.name) === norm(name) || norm(t.id) === norm(name)) ?? null;
}

/** The style fields a role gives (with the theme's roughness); what it says of lines only is in `lineLook`. */
export function roleStyle(theme: Theme | null | undefined, role: ThemeRole): Partial<ElementStyle> {
  // Stress is always something: the theme's, else the usual one.
  if (role === 'accent' && !theme?.roles.accent) return { ...(theme?.roughness === undefined ? {} : { roughness: theme.roughness }), ...DEFAULT_ACCENT };
  if (!theme) return {};
  const { route: _route, arrowheadSize: _head, ...style } = theme.roles[role] ?? {};
  return { ...(theme.roughness === undefined ? {} : { roughness: theme.roughness }), ...style };
}
/** How a theme's lines run and how big their heads are, where it says. */
export function lineLook(theme: Theme | null | undefined): { route?: LineRoute; arrowheadSize?: ArrowheadSize } {
  const line = theme?.roles.line;
  return { ...(line?.route ? { route: line.route } : {}), ...(line?.arrowheadSize ? { arrowheadSize: line.arrowheadSize } : {}) };
}
/** The font a theme writes in, when it names one that is not the usual one. */
export const themeFont = (theme: Theme | null | undefined): string | null => (theme?.font && theme.font !== DEFAULT_FONT ? theme.font : null);

/** The role an element of a drawing plays: by its kind; a shape that holds another whole is a frame. Null: a theme says nothing of it. */
export function roleOf(el: DrawElement, elements: readonly DrawElement[]): ThemeRole | null {
  if (isLinear(el) || el.type === 'brace') return 'line';
  if (el.type === 'text') return 'text';
  if (el.type === 'note') return 'note';
  if (el.type === 'table') return 'box';
  if (el.type !== 'rectangle' && el.type !== 'ellipse' && el.type !== 'diamond' && el.type !== 'blockArrow' && el.type !== 'freeshape') return null;
  const b = outerBounds(el);
  const holds = elements.some((o) => {
    if (o === el || !isBindable(o)) return false;
    const c = outerBounds(o);
    return b.x <= c.x && b.y <= c.y && b.x + b.width >= c.x + c.width && b.y + b.height >= c.y + c.height && (c.width < b.width || c.height < b.height);
  });
  return holds ? 'frame' : 'box';
}

/**
 * The drawing with the theme laid on what is there: each element its role's style (colours set one by one are
 * made the theme's too), texts and labels its font. A role the theme says nothing of is left as it is, and so
 * is everything under `standard`. Unchanged elements are the same objects.
 */
export function restyled(elements: readonly DrawElement[], theme: Theme): DrawElement[] {
  const font = theme.font;
  return elements.map((el) => {
    if (el.type === 'mermaid') return themedMermaid(el, theme);
    const role = roleOf(el, elements);
    if (!role) return el;
    // A table's and a note's fill are their own (cells, paper): only what the role says of them.
    let patch: Record<string, unknown> = roleStyle(theme, role);
    if (el.type === 'table') { const { backgroundColor: _b, fillStyle: _f, ...rest } = patch; patch = rest; }
    if (el.type === 'note') { const { fillStyle: _f, strokeStyle: _s, strokeWidth: _w, ...rest } = patch; patch = rest; }
    // A fill's density and direction only on what is filled.
    if (!hasFill(el.type)) { delete patch.fillDensity; delete patch.fillAngle; }
    // A radius only where there are corners to round; with one, the corners are round.
    if (patch.cornerRadius !== undefined) { if (hasCorners(el.type)) patch.rounded = true; else delete patch.cornerRadius; }
    else if (patch.rounded === false && el.cornerRadius !== undefined) patch.cornerRadius = undefined;
    if (font) {
      if (el.type === 'text' || el.type === 'note') patch.fontFamily = font;
      else if (canHoldLabels(el) ? !!el.labels : isLinear(el) ? !!el.label : el.type === 'table') patch.labelFont = font;
    }
    const changed = Object.entries(patch).some(([k, v]) => (el as unknown as Record<string, unknown>)[k] !== v);
    if (!changed) return el;
    // A field set to nothing (a radius taken away) is left out.
    return Object.fromEntries(Object.entries({ ...el, ...patch }).filter(([, v]) => v !== undefined)) as unknown as DrawElement;
  });
}

/** An id that is free: `id` itself, else `id-2`, `id-3`… (a number already at its end is counted on from). */
export function freeThemeId(id: string, taken: readonly string[]): string {
  if (!taken.includes(id)) return id;
  const base = id.replace(/-\d+$/, '').slice(0, 56);
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

/** A copy of a theme to change: the user's own, under a free id, its name saying it is a copy. */
export function copyTheme(theme: Theme, all: readonly Theme[]): Theme {
  return { ...theme, id: freeThemeId(theme.id, all.map((t) => t.id)), name: `${theme.name} のコピー`.slice(0, MAX_NAME), roles: structuredClone(theme.roles) };
}

/** The value most of `values` have (the first of equals); undefined for none. */
function most<T>(values: readonly T[]): T | undefined {
  const count = new Map<T, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  let best: T | undefined, n = 0;
  for (const [v, c] of count) if (c > n) { best = v; n = c; }
  return best;
}

/**
 * A theme made from what is drawn: for each role the look most of its elements have (colours, fill, line), the
 * font most texts are in, the roughness most elements have, and the paper colour given. A role with nothing
 * drawn is left out.
 */
export function themeFromDrawing(elements: readonly DrawElement[], id: string, name: string, background: string): Theme {
  const roles: Theme['roles'] = {};
  for (const role of THEME_ROLES) {
    if (role === 'accent') continue;
    const of = elements.filter((el) => roleOf(el, elements) === role);
    if (!of.length) continue;
    const look: RoleStyle = {};
    const stroke = most(of.map((el) => el.strokeColor));
    if (stroke) look.strokeColor = stroke;
    if (role === 'box' || role === 'frame' || role === 'note') {
      const back = most(of.map((el) => el.backgroundColor));
      if (back) look.backgroundColor = back;
    }
    if (role === 'box' || role === 'frame') {
      const fill = most(of.map((el) => el.fillStyle));
      if (fill) look.fillStyle = fill;
      // A fill made of lines: its density, when most of them write one.
      const density = most(of.map((el) => el.fillDensity));
      if (fill && fill !== 'solid' && density !== undefined) look.fillDensity = density;
    }
    if (role !== 'text' && role !== 'note') {
      const width = most(of.map((el) => el.strokeWidth)), line = most(of.map((el) => el.strokeStyle));
      if (width) look.strokeWidth = width;
      if (line) look.strokeStyle = line;
    }
    if (role !== 'text' && role !== 'line') {
      // The corners: sharp when most are, a radius when most write one.
      const corners = of.filter((el) => hasCorners(el.type) && !(el.type === 'rectangle' && el.shape));
      const sharp = most(corners.map((el) => el.rounded)), radius = most(corners.map((el) => el.cornerRadius));
      if (sharp === false) look.rounded = false;
      else if (radius !== undefined) look.cornerRadius = radius;
    }
    if (role === 'line') {
      const route = most(of.filter(isLinear).map((el) => el.route ?? 'straight'));
      if (route && route !== 'straight') look.route = route;
    }
    roles[role] = look;
  }
  const fonts = elements.flatMap((el) => (el.type === 'text' || el.type === 'note' ? [el.fontFamily] : 'labelFont' in el && typeof el.labelFont === 'string' ? [el.labelFont] : []));
  const font = most(fonts), roughness = most(elements.map((el) => el.roughness));
  return {
    id, name,
    ...(background && background !== 'transparent' ? { background } : {}),
    ...(font && isFontId(font) ? { font } : {}),
    ...(roughness === 0 || roughness === 1 || roughness === 2 ? { roughness } : {}),
    roles,
  };
}
