// A Mermaid text drawn by Mermaid itself (13, without a DOM): the text → Mermaid's SVG, its size, or why not.
// The only file that uses Mermaid (mermaidPackages.ts names its packages). Drawing is synchronous (applyOps and the canvas are), loading is not: first
// `await loadMermaid(texts)` (the packages, the six kinds, and what those texts ask for besides — a theme), then
// `renderMermaid(text)` as often as needed. Text is measured by konai's own table of widths, so a diagram is the
// same size in the page and in the MCP server. Pure, no DOM; the same text gives the same SVG.
// Which colours are the text's own and which Mermaid's is told by drawing it in other themes too (`others`).
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §2, 2026-12-31-mermaid-stage2-design.md §3.
import type { Mermaid, MermaidError } from '@mermaid-js/mermaid-base';
import { LINE_HEIGHT } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { MAX_MERMAID_TEXT } from './mermaid.ts';
import { MERMAID_KINDS, USUAL_SIZE } from './mermaidElement.ts';
import type { MermaidKind, MermaidSet } from './mermaidElement.ts';
import { tableMeasure } from './textWidth.ts';

/** Mermaid's names for a diagram's type → the kind. */
const KIND_OF: Readonly<Record<string, MermaidKind>> = {
  'flowchart-v2': 'flowchart', 'flowchart-elk': 'flowchart', flowchart: 'flowchart', sequence: 'sequence', er: 'er', mindmap: 'mindmap',
  stateDiagram: 'state', state: 'state', classDiagram: 'class', class: 'class',
};

export interface MermaidDrawn {
  ok: true;
  kind: MermaidKind;
  /** Mermaid's own SVG: what mermaidParts.ts reads. Its elements carry data-ast (n:id, e:from>to…). */
  svg: string;
  /** The same text drawn in other themes (drawn when asked for): what is the same in all of them is written in the text (mermaidParts.ts). */
  others: () => readonly string[];
  /** The size at 1:1, in px. */
  width: number;
  height: number;
  warnings: string[];
}
export interface MermaidFailure {
  ok: false;
  /**
   * syntax: the text cannot be read (line, column). unsupported: not one of the six kinds (`type`: Mermaid's name
   * for it, when it knows it). not-loaded: loadMermaid has not been awaited (for this text). other: a limit, a fault.
   */
  code: 'syntax' | 'unsupported' | 'not-loaded' | 'other';
  /** Mermaid's reason, one line, in its English. */
  reason: string;
  /** 1-based, in the text as given. */
  line?: number;
  column?: number;
  type?: string;
}
export type MermaidResult = MermaidDrawn | MermaidFailure;

/** Excalifont's ascent and descent (its hhea table), as shares of the font size: where Mermaid sets a label's baseline. */
const ASCENT = 0.886, DESCENT = 0.374;

/** Text as konai measures it (core/textWidth.ts), in `family` whatever family Mermaid names. */
const measurerIn = (family: string) => ({
  id: `konai-table-1:${family}`,
  width: (text: string, font: { size: number }): number => tableMeasure(text, font.size, family),
  metrics: (font: { size: number }) => ({ ascent: font.size * ASCENT, descent: font.size * DESCENT, lineHeight: font.size * LINE_HEIGHT }),
});
type Measurer = ReturnType<typeof measurerIn>;
/** One for each font: Mermaid keeps what it read of a text by the very object. */
const measurers = new Map<string, Measurer>();
function measurerOf(family: string): Measurer {
  let m = measurers.get(family);
  if (!m) measurers.set(family, m = measurerIn(family));
  return m;
}

/**
 * The theme a text that names none is drawn in, and two others with line widths of their own, their words a hair
 * bigger (no line of words breaks elsewhere for it): a colour, a width or a size that is the same in all three is the text's.
 */
const THEMES = [{ theme: 'default', bigger: 0 }, { theme: 'forest', bigger: 0.01, strokeWidth: 3, clusterStrokeWidth: 3 }, { theme: 'dark', bigger: 0.02, strokeWidth: 5, clusterStrokeWidth: 5 }] as const;

let loaded: Mermaid | null = null;
let loading: Promise<Mermaid> | null = null;

/** Mermaid and the six kinds, read (on the first call) and registered. */
async function load(): Promise<Mermaid> {
  const { mermaidPackages } = await import('./mermaidPackages.ts');
  const [base, ...plugins] = await mermaidPackages();
  const mermaid = base.createMermaid();
  mermaid.initialize({ measurer: measurerOf(DEFAULT_FONT), output: { dataAst: true } });
  await mermaid.registerPlugins(plugins.map((p) => p.default));
  // What the kinds draw with besides their own code (the mindmap's tree layout).
  await mermaid.preload({ types: [...MERMAID_KINDS], themes: THEMES.map((t) => t.theme) });
  return mermaid;
}

/** Whether renderMermaid can draw (loadMermaid has finished once). */
export const mermaidLoaded = (): boolean => loaded !== null;

/**
 * Gets Mermaid ready for renderMermaid: the packages and the six kinds (once), and what each of `texts` needs
 * besides (a theme its text names). A text that cannot be read is not reported here: renderMermaid says why.
 */
export async function loadMermaid(texts: readonly string[] = []): Promise<void> {
  loading ??= load().catch((e: unknown) => { loading = null; throw e; });
  const mermaid = loaded = await loading;
  await Promise.all(texts.filter((text) => text.length <= MAX_MERMAID_TEXT).map((text) => mermaid.prepare(text).catch(() => undefined)));
}

/** Mermaid's words for a theme there is none of (it draws the usual one instead). */
const NO_THEME = /^Theme "((?:[^"\\]|\\.)*)" is not available; using default\./;
/** The text with the themes there are none of that it names (as Mermaid's warnings say) made `theme`: else it would be drawn in the usual one whatever it is asked to be. */
function renamed(text: string, warnings: readonly { message: string }[], theme: string): string {
  let out = text;
  for (const { message } of warnings) {
    const said = NO_THEME.exec(message)?.[1];
    if (said === undefined) continue;
    const name = String(JSON.parse(`"${said}"`)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(\\btheme["']?\\s*:\\s*["']?)${name}[^"',}\\r\\n]*`, 'g'), `$1${theme}`);
  }
  return out;
}

/**
 * The text drawn, or why it is not. Synchronous: `await loadMermaid([text])` comes first. `set`: its words' size and
 * font, where it does not write a size itself.
 */
export function renderMermaid(text: string, set: MermaidSet = {}): MermaidResult {
  if (text.length > MAX_MERMAID_TEXT) return { ok: false, code: 'other', reason: `the text is at most ${MAX_MERMAID_TEXT} characters` };
  if (!loaded) return { ok: false, code: 'not-loaded', reason: 'Mermaid is not loaded yet' };
  const mermaid = loaded, { size = USUAL_SIZE, font = DEFAULT_FONT } = set;
  const draw = (code: string, { theme, bigger, ...vars }: (typeof THEMES)[number]) => mermaid.renderSync(code, {
    config: { theme, themeVariables: { fontSize: `${size + bigger}px`, ...vars }, ...(font === DEFAULT_FONT ? {} : { measurer: measurerOf(font) }) },
  });
  try {
    const drawn = draw(text, THEMES[0]);
    const kind = KIND_OF[drawn.diagramType];
    if (!kind) return { ok: false, code: 'unsupported', reason: `${drawn.diagramType} is not drawn yet`, type: drawn.diagramType };
    let others: string[] | undefined;
    return {
      ok: true, kind, svg: drawn.svg, width: drawn.width, height: drawn.height, warnings: drawn.warnings.map((w) => w.message),
      others: () => (others ??= THEMES.slice(1).map((t) => draw(renamed(text, drawn.warnings, t.theme), t).svg)),
    };
  } catch (e) {
    return failure(mermaid, text, e);
  }
}

function failure(mermaid: Mermaid, text: string, e: unknown): MermaidFailure {
  const error = e as Partial<MermaidError>;
  const reason = error.shortMessage ?? String(error.message ?? e).split(/\r?\n/)[0];
  if (error.code === 'NOT_LOADED') return { ok: false, code: 'not-loaded', reason };
  if (error.code === 'UNSUPPORTED_DIAGRAM') {
    let type: string | undefined;
    try { type = mermaid.detectType(text); } catch { /* no type is known for the text */ }
    return { ok: false, code: 'unsupported', reason, ...(type ? { type } : {}) };
  }
  const at = error.code === 'SYNTAX' || error.code === 'SEMANTIC' ? { line: error.line, column: error.column } : {};
  return { ok: false, code: error.code === 'SYNTAX' ? 'syntax' : 'other', reason, ...at };
}
