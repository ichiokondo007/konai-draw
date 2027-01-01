// The settings both the app and the MCP server read: a `settings.json` in the app's user data folder, and over
// it a `konai-draw.settings.json` in the folder being worked in (a repository can carry its own). Here: the
// shape of the file, reading it (what is wrong falls back to the default, what is unknown is kept by the
// writer), and laying the folder's settings over the user's. Pure: no files, no DOM.
//
//   { "type": "konai-draw-settings", "version": 1,
//     "defaults": { "theme": "spec", "direction": "LR" },
//     "themes": [ { "id", "name", "description"?, "background"?, "font"?, "roughness"?, "roles": {…}, "colors"? } ],
//     "libraries": [ { "id", "name", "path" } ],
//     "fonts": { "order": [ids], "hidden": [ids] },
//     "mcp": { "renderMaxSide": 1600, "iconFolders": ["aws", "team:network"], "instructions": "…" } }
import { DEFAULT_FONT, FONTS, isFontId } from './fonts.ts';
import type { FontInfo } from './fonts.ts';
import { BUILTIN_THEMES, MAX_THEMES, freeThemeId, isThemeId, readTheme } from './theme.ts';
import type { Theme } from './theme.ts';
import type { FlowDirection } from './types.ts';

export const SETTINGS_FILE = 'settings.json';
export const PROJECT_SETTINGS_FILE = 'konai-draw.settings.json';
export const SETTINGS_TYPE = 'konai-draw-settings';
export const SETTINGS_VERSION = 1;
/** The long side of a picture rendered for an agent: the least, the most, and the usual. */
export const RENDER_SIDE = { min: 400, max: 2400, usual: 1600 } as const;
export const MAX_INSTRUCTIONS = 2000;
export const MAX_LIBRARIES = 20;
const MAX_ICON_FOLDERS = 50;

/** A registered asset library: a folder under a name. `path` is absolute in the user's settings, and relative to the working folder (and inside it) in a folder's. */
export interface LibraryEntry { id: string; name: string; path: string }

export interface Settings {
  /** A new drawing's theme and a diagram's direction; `template`: the template (its id) a new drawing in the app starts as a copy of. */
  defaults: { theme: string | null; direction: FlowDirection | null; template: string | null };
  /** The user's own themes (the built-in ones are not kept here). */
  themes: Theme[];
  libraries: LibraryEntry[];
  fonts: { order: string[]; hidden: string[] };
  mcp: { renderMaxSide: number; iconFolders: string[]; instructions: string };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const DIRECTIONS: readonly FlowDirection[] = ['TB', 'LR', 'BT', 'RL'];
export const isLibraryId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(v);

export function emptySettings(): Settings {
  return { defaults: { theme: null, direction: null, template: null }, themes: [], libraries: [], fonts: { order: [], hidden: [] }, mcp: { renderMaxSide: RENDER_SIDE.usual, iconFolders: [], instructions: '' } };
}

/** Settings from a parsed file: each item that is good, the default for each that is not. */
export function readSettings(raw: unknown): Settings {
  const out = emptySettings();
  if (!isObject(raw)) return out;
  if (isObject(raw.defaults)) {
    if (isThemeId(raw.defaults.theme)) out.defaults.theme = raw.defaults.theme;
    out.defaults.direction = DIRECTIONS.find((d) => isObject(raw.defaults) && d === raw.defaults.direction) ?? null;
    if (typeof raw.defaults.template === 'string' && raw.defaults.template.trim() && raw.defaults.template.length <= 80) out.defaults.template = raw.defaults.template;
  }
  if (Array.isArray(raw.themes)) {
    const list: readonly unknown[] = raw.themes;
    for (const t of list) {
      const theme = readTheme(t);
      if (theme && !out.themes.some((o) => o.id === theme.id) && out.themes.length < MAX_THEMES) out.themes.push(theme);
    }
  }
  if (Array.isArray(raw.libraries)) {
    const list: readonly unknown[] = raw.libraries;
    for (const l of list) {
      if (!isObject(l) || !isLibraryId(l.id) || typeof l.path !== 'string' || !l.path || l.path.length > 4096) continue;
      if (out.libraries.some((o) => o.id === l.id) || out.libraries.length >= MAX_LIBRARIES) continue;
      out.libraries.push({ id: l.id, name: typeof l.name === 'string' && l.name.trim() ? l.name.trim().slice(0, 64) : l.id, path: l.path });
    }
  }
  if (isObject(raw.fonts)) {
    const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((f): f is string => isFontId(f)))] : []);
    out.fonts = { order: ids(raw.fonts.order), hidden: ids(raw.fonts.hidden) };
  }
  if (isObject(raw.mcp)) {
    const side = raw.mcp.renderMaxSide;
    if (typeof side === 'number' && Number.isFinite(side)) out.mcp.renderMaxSide = Math.round(Math.min(RENDER_SIDE.max, Math.max(RENDER_SIDE.min, side)));
    if (Array.isArray(raw.mcp.iconFolders)) out.mcp.iconFolders = raw.mcp.iconFolders.filter((f): f is string => typeof f === 'string' && !!f && f.length <= 512).slice(0, MAX_ICON_FOLDERS);
    if (typeof raw.mcp.instructions === 'string') out.mcp.instructions = raw.mcp.instructions.slice(0, MAX_INSTRUCTIONS);
  }
  return out;
}

/** A settings file's text as an object, or why it cannot be one. */
export function parseSettingsText(text: string): { ok: true; raw: Record<string, unknown> } | { ok: false; error: string } {
  let data: unknown;
  try {
    // (An editor of Windows may put a byte order mark first: passed over.)
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!isObject(data)) return { ok: false, error: 'the top level is not an object' };
  if (data.type !== undefined && data.type !== SETTINGS_TYPE) return { ok: false, error: 'not a konai-draw settings file' };
  return { ok: true, raw: data };
}

/** The bundled fonts as the settings order and hide them: the user's order first, the rest as they come, the hidden ones left out (the usual font stays when all are hidden). */
export function listedFonts(settings: Pick<Settings, 'fonts'>): FontInfo[] {
  const first = settings.fonts.order.map((id) => FONTS.find((f) => f.id === id)).filter((f) => f !== undefined);
  const shown = [...first, ...FONTS.filter((f) => !first.includes(f))].filter((f) => !settings.fonts.hidden.includes(f.id));
  return shown.length ? shown : FONTS.filter((f) => f.id === DEFAULT_FONT);
}

/**
 * The libraries there are: those listed in the settings; with none listed, the one folder konai-draw kept before
 * there were several (`library.json`), as the first library, called `main`.
 */
export function effectiveLibraries(listed: readonly LibraryEntry[], legacyRoot: string | null): LibraryEntry[] {
  if (listed.length || !legacyRoot) return [...listed];
  const name = legacyRoot.split(/[\\/]/).filter(Boolean).pop() ?? 'main';
  return [{ id: 'main', name, path: legacyRoot }];
}

/**
 * The folder's settings laid over the user's: an item the folder says wins; themes and libraries of both are
 * kept (the folder's first; of two with one id, the folder's); both sets of instructions apply, the folder's
 * first. `user` or `project` may be null (no such file).
 */
export function layeredSettings(user: Settings | null, project: Settings | null): Settings {
  const u = user ?? emptySettings();
  if (!project) return u;
  const p = project;
  const both = <T extends { id: string }>(first: readonly T[], then: readonly T[]): T[] => [...first, ...then.filter((t) => !first.some((f) => f.id === t.id))];
  return {
    defaults: { theme: p.defaults.theme ?? u.defaults.theme, direction: p.defaults.direction ?? u.defaults.direction, template: p.defaults.template ?? u.defaults.template },
    themes: both(p.themes, u.themes).slice(0, MAX_THEMES),
    libraries: both(p.libraries, u.libraries).slice(0, MAX_LIBRARIES),
    fonts: p.fonts.order.length || p.fonts.hidden.length ? p.fonts : u.fonts,
    mcp: {
      renderMaxSide: p.mcp.renderMaxSide !== RENDER_SIDE.usual ? p.mcp.renderMaxSide : u.mcp.renderMaxSide,
      iconFolders: p.mcp.iconFolders.length ? p.mcp.iconFolders : u.mcp.iconFolders,
      instructions: [p.mcp.instructions, u.mcp.instructions].filter((t) => t.trim()).join('\n').slice(0, MAX_INSTRUCTIONS * 2),
    },
  };
}

/** An item of the settings that is one or the other's: the folder's when the folder says it. */
export type LayeredItem = 'theme' | 'direction' | 'template' | 'fonts' | 'renderMaxSide' | 'iconFolders';
/** Of `items`, those where what is in force (`layered`, see layeredSettings) is not what the user's own settings say: the folder's goes over it. */
export function overruled(user: Settings, layered: Settings, items: readonly LayeredItem[]): LayeredItem[] {
  const of = (s: Settings, i: LayeredItem): unknown => (i === 'fonts' ? s.fonts : i === 'renderMaxSide' || i === 'iconFolders' ? s.mcp[i] : s.defaults[i]);
  return items.filter((i) => JSON.stringify(of(user, i)) !== JSON.stringify(of(layered, i)));
}

/** A list of names as it is `now`, with what was taken out of it and put into it between `was` and `next`. */
function relisted(was: readonly string[], next: readonly string[], now: readonly string[]): string[] {
  return [...now.filter((id) => next.includes(id) || !was.includes(id)), ...next.filter((id) => !was.includes(id) && !now.includes(id))];
}

/**
 * The settings to write when a page changed `was` (as it had read them) into `next`, and the file says `now` —
 * another window may have written meanwhile: only the items changed are laid over `now`. A theme is one item; a new
 * one whose id somebody else's new theme took meanwhile is given a free id. (The libraries stay as they are: the
 * library's own to change.)
 */
export function mergedSettings(was: Settings, next: Settings, now: Settings): Settings {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const pick = <T>(a: T, b: T, c: T): T => (same(a, b) ? c : b);
  const gone = was.themes.filter((t) => !next.themes.some((n) => n.id === t.id)).map((t) => t.id);
  const themes = now.themes.filter((t) => !gone.includes(t.id));
  const renamed = new Map<string, string>();
  for (const theme of next.themes) {
    const before = was.themes.find((t) => t.id === theme.id), at = themes.findIndex((t) => t.id === theme.id);
    if (same(before, theme)) continue;
    if (at >= 0 && (before || same(themes[at], theme))) themes[at] = theme;
    else if (themes.length < MAX_THEMES) {
      const id = at < 0 ? theme.id : freeThemeId(theme.id, [...BUILTIN_THEMES, ...themes, ...next.themes].map((t) => t.id));
      if (id !== theme.id) renamed.set(theme.id, id);
      themes.push({ ...theme, id });
    }
  }
  const d = { was: was.defaults, next: next.defaults, now: now.defaults }, m = { was: was.mcp, next: next.mcp, now: now.mcp };
  const mine = !same(d.was.theme, d.next.theme) && d.next.theme !== null;
  /** The theme chosen was taken away elsewhere meanwhile: the choice is not made. */
  const lost = mine && was.themes.some((t) => t.id === d.next.theme) && !themes.some((t) => t.id === d.next.theme);
  const theme = lost ? d.now.theme : mine && d.next.theme !== null ? renamed.get(d.next.theme) ?? d.next.theme : pick(d.was.theme, d.next.theme, d.now.theme);
  return {
    defaults: {
      // (A theme taken away is no new drawing's.)
      theme: theme !== null && (!mine || lost) && gone.includes(theme) ? null : theme,
      direction: pick(d.was.direction, d.next.direction, d.now.direction), template: pick(d.was.template, d.next.template, d.now.template),
    },
    themes,
    libraries: now.libraries,
    fonts: { order: pick(was.fonts.order, next.fonts.order, now.fonts.order), hidden: relisted(was.fonts.hidden, next.fonts.hidden, now.fonts.hidden) },
    mcp: {
      renderMaxSide: pick(m.was.renderMaxSide, m.next.renderMaxSide, m.now.renderMaxSide), iconFolders: pick(m.was.iconFolders, m.next.iconFolders, m.now.iconFolders),
      instructions: pick(m.was.instructions, m.next.instructions, m.now.instructions),
    },
  };
}

/**
 * The text of a settings file: `raw` (the file as it was read, so what this version does not know is kept)
 * with the items of `settings` written over it.
 */
export function settingsText(raw: Readonly<Record<string, unknown>> | null, settings: Settings): string {
  const d = settings.defaults;
  return `${JSON.stringify({
    ...(raw ?? {}), type: SETTINGS_TYPE, version: SETTINGS_VERSION,
    defaults: { ...(isObject(raw?.defaults) ? raw.defaults : {}), theme: d.theme ?? undefined, direction: d.direction ?? undefined, template: d.template ?? undefined },
    themes: settings.themes, libraries: settings.libraries, fonts: settings.fonts,
    mcp: { ...(isObject(raw?.mcp) ? raw.mcp : {}), ...settings.mcp },
  }, null, 2)}\n`;
}
