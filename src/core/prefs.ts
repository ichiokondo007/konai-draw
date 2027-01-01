// The preferences file (prefs.json: what the page saves — konai-api.ts `SavedPrefs`) written by several windows, each
// of which holds them all: a window lays only what it changed over what the file holds. Pure.
type Prefs = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const differing = (was: Prefs, next: Prefs): Record<string, unknown> => Object.fromEntries(Object.entries(next).filter(([key, value]) => !same(was[key], value)));
/** `live` holds settings of their own (動き, 順に見せる, 追う: 設定 → 基本), one by one as the other items are. */
const LIVE = 'live';

/** The items of `next` that are not as they were in `was` — as the window read or last saved them (null: not known: all of them). */
export function changedPrefs(was: Prefs | null, next: Prefs): Record<string, unknown> {
  if (!was) return { ...next };
  const changed = differing(was, next), a = was[LIVE], b = next[LIVE];
  return LIVE in changed && isObject(a) && isObject(b) ? { ...changed, [LIVE]: differing(a, b) } : changed;
}

/** `changed` (see changedPrefs) laid over `now`. */
export function laidPrefs(now: Prefs, changed: Prefs): Record<string, unknown> {
  const a = now[LIVE], b = changed[LIVE];
  return { ...now, ...changed, ...(isObject(a) && isObject(b) ? { [LIVE]: { ...a, ...b } } : {}) };
}

/** Preferences an older konai-draw left: some are read in another way once (app.ts), and then to be written as read. */
export const olderPrefs = (prefs: Prefs): boolean => Object.keys(prefs).length > 0 && (prefs.konaiFont !== true || prefs.libraryNarrow !== true);
