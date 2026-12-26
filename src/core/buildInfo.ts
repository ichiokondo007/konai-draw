// Which build this is: the version (package.json), the commit it was built from and when. scripts/build.mjs
// writes these into every bundle (esbuild's define, from scripts/buildInfo.ts); the "…" menu, the
// 「konai-draw について」 box and the MCP server all say them from here. Pure: no Node.js, no DOM.

export interface BuildInfo {
  /** package.json's version: "0.9.3". */
  version: string;
  /** The commit's short id ("a3b2a9b"), or '' when it could not be found (no git, not a repository). */
  commit: string;
  /** Built from a working tree with changes that are in no commit. */
  dirty: boolean;
  /** When it was built, as ISO 8601 in UTC ("2026-12-27T03:14:15Z"), or '' when not known. */
  builtAt: string;
}

/** What is said when nothing was written in: the code run without a build (the unit tests). */
export const NO_BUILD: BuildInfo = { version: '0.0.0', commit: '', dirty: false, builtAt: '' };

const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const COMMIT = /^[0-9a-f]{7,40}$/;
const BUILT_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** The build's facts from what the build wrote in; anything missing or of the wrong form is left empty. */
export function readBuildInfo(raw: unknown): BuildInfo {
  if (!raw || typeof raw !== 'object') return NO_BUILD;
  const r: { version?: unknown; commit?: unknown; dirty?: unknown; builtAt?: unknown } = raw;
  const commit = typeof r.commit === 'string' && COMMIT.test(r.commit) ? r.commit.slice(0, 7) : '';
  return {
    version: typeof r.version === 'string' && VERSION.test(r.version) ? r.version : NO_BUILD.version,
    commit,
    dirty: commit !== '' && r.dirty === true,
    builtAt: typeof r.builtAt === 'string' && BUILT_AT.test(r.builtAt) && !Number.isNaN(Date.parse(r.builtAt)) ? r.builtAt : '',
  };
}

/** "a3b2a9b", "a3b2a9b-dirty" (built with changes in no commit), or '' when the commit is not known. */
export function commitMark(info: BuildInfo): string {
  return info.commit ? `${info.commit}${info.dirty ? '-dirty' : ''}` : '';
}

const two = (n: number): string => String(n).padStart(2, '0');

/**
 * What the app shows: "0.9.3 (a3b2a9b, 2026-12-27)". The day is the one on this machine's clock (`utc`: in UTC).
 * A part that is not known is left out: "0.9.3 (2026-12-27)", "0.9.3".
 */
export function buildLabel(info: BuildInfo, utc = false): string {
  const at = info.builtAt ? new Date(info.builtAt) : null;
  const day = !at ? '' : utc ? info.builtAt.slice(0, 10) : `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const parts = [commitMark(info), day].filter(Boolean);
  return parts.length ? `${info.version} (${parts.join(', ')})` : info.version;
}

/** What is copied for a report: one line, the same on every machine: "konai-draw 0.9.3 (a3b2a9b, 2026-12-27T03:14:15Z)". */
export function buildReport(info: BuildInfo): string {
  const parts = [commitMark(info), info.builtAt].filter(Boolean);
  return `konai-draw ${info.version}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

/** The version a program is told (the MCP server's): "0.9.3+a3b2a9b", "0.9.3+a3b2a9b.dirty", or "0.9.3". */
export function buildVersion(info: BuildInfo): string {
  return info.commit ? `${info.version}+${info.commit}${info.dirty ? '.dirty' : ''}` : info.version;
}

// Replaced by the build with the facts (scripts/build.mjs); not there when the code runs unbundled.
declare const __KONAI_BUILD__: unknown;

/** This build. */
export const BUILD: BuildInfo = readBuildInfo(typeof __KONAI_BUILD__ === 'undefined' ? undefined : __KONAI_BUILD__);
