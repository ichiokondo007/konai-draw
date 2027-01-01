// Handing settings on: what goes into a file written out (a `.konai-settings` file, or a folder's
// `konai-draw.settings.json`), and taking such a file in — what it holds, and laying it on the user's settings
// by a choice per item (somebody else's instructions are never taken in silently). Pure.
import { SETTINGS_TYPE, SETTINGS_VERSION, readSettings } from './settings.ts';
import type { Settings } from './settings.ts';
import { BUILTIN_THEMES, MAX_THEMES, freeThemeId } from './theme.ts';
import type { Theme } from './theme.ts';

/** The extension of a settings file written out to hand on. */
export const SETTINGS_EXPORT_EXTENSION = 'konai-settings';

/** What of the settings to write out: the user's own themes picked (by id), and each kind of item. */
export interface ExportPicks { themes: readonly string[]; defaults: boolean; mcp: boolean; fonts: boolean }

/** The object written out. Libraries are never in it: they are folders of one machine. */
export function exportContent(settings: Settings, picks: ExportPicks): Record<string, unknown> {
  const themes = settings.themes.filter((t) => picks.themes.includes(t.id));
  const d = settings.defaults;
  return {
    type: SETTINGS_TYPE, version: SETTINGS_VERSION,
    ...(picks.defaults ? { defaults: { ...(d.theme ? { theme: d.theme } : {}), ...(d.direction ? { direction: d.direction } : {}), ...(d.template ? { template: d.template } : {}) } } : {}),
    ...(themes.length ? { themes } : {}),
    ...(picks.fonts ? { fonts: settings.fonts } : {}),
    ...(picks.mcp ? { mcp: settings.mcp } : {}),
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const taken = (settings: Settings): string[] => [...BUILTIN_THEMES.map((t) => t.id), ...settings.themes.map((t) => t.id)];

/** What a file to take in holds: its themes (and whether one of that id is there already), and which items it says. */
export interface ImportPlan {
  themes: { theme: Theme; exists: boolean }[];
  defaults: boolean; fonts: boolean; renderMaxSide: boolean; iconFolders: boolean; instructions: boolean;
}

export function importPlan(current: Settings, raw: unknown): ImportPlan {
  const incoming = readSettings(raw);
  const has = (group: string, field?: string): boolean => isObject(raw) && isObject(raw[group]) && (field === undefined || raw[group][field] !== undefined);
  const ids = taken(current);
  return {
    themes: incoming.themes.map((theme) => ({ theme, exists: ids.includes(theme.id) })),
    defaults: has('defaults') && (incoming.defaults.theme !== null || incoming.defaults.direction !== null || incoming.defaults.template !== null),
    fonts: has('fonts'),
    renderMaxSide: has('mcp', 'renderMaxSide'),
    iconFolders: has('mcp', 'iconFolders'),
    instructions: has('mcp', 'instructions') && !!incoming.mcp.instructions.trim(),
  };
}

/** For a theme whose id is there already: put it in its place, add it under another name, or pass it over. */
export type ThemeChoice = 'replace' | 'add' | 'skip';
export interface ImportChoices {
  /** By theme id; a theme not named here is added when its id is free, and passed over when it is not. */
  themes: Readonly<Record<string, ThemeChoice>>;
  defaults: boolean; fonts: boolean; renderMaxSide: boolean; iconFolders: boolean; instructions: boolean;
}

/** The user's settings with a file's items laid on as chosen. The libraries stay as they are. */
export function applyImport(current: Settings, raw: unknown, choices: ImportChoices): Settings {
  const incoming = readSettings(raw);
  const themes = [...current.themes];
  for (const theme of incoming.themes) {
    const builtin = BUILTIN_THEMES.some((t) => t.id === theme.id), at = themes.findIndex((t) => t.id === theme.id);
    const exists = builtin || at >= 0;
    const choice = choices.themes[theme.id] ?? (exists ? 'skip' : 'add');
    if (choice === 'skip') continue;
    // One that comes with konai-draw cannot be put in its place: it comes in under another name.
    if (choice === 'replace' && at >= 0) themes[at] = theme;
    else if (!exists) { if (themes.length < MAX_THEMES) themes.push(theme); }
    else if (themes.length < MAX_THEMES) {
      const id = freeThemeId(theme.id, [...BUILTIN_THEMES.map((t) => t.id), ...themes.map((t) => t.id)]);
      themes.push({ ...theme, id, name: `${theme.name} (${id.slice(id.lastIndexOf('-') + 1)})` });
    }
  }
  return {
    defaults: choices.defaults ? { theme: incoming.defaults.theme ?? current.defaults.theme, direction: incoming.defaults.direction ?? current.defaults.direction, template: incoming.defaults.template ?? current.defaults.template } : current.defaults,
    themes,
    libraries: current.libraries,
    fonts: choices.fonts ? incoming.fonts : current.fonts,
    mcp: {
      renderMaxSide: choices.renderMaxSide ? incoming.mcp.renderMaxSide : current.mcp.renderMaxSide,
      iconFolders: choices.iconFolders ? incoming.mcp.iconFolders : current.mcp.iconFolders,
      instructions: choices.instructions ? incoming.mcp.instructions : current.mcp.instructions,
    },
  };
}
