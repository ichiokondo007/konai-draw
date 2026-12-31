// A Mermaid text drawn by Mermaid itself (13, without a DOM): the text → Mermaid's SVG, its size, or why not.
// The only file that uses Mermaid. Drawing is synchronous (applyOps and the canvas are), loading is not: first
// `await loadMermaid(texts)` (the packages, the six kinds, and what those texts ask for besides — a theme), then
// `renderMermaid(text)` as often as needed. Text is measured by konai's own table of widths, so a diagram is the
// same size in the page and in the MCP server. Pure, no DOM; the same text gives the same SVG.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §2.
import type { Mermaid, MermaidError } from '@mermaid-js/mermaid-base';
import { LINE_HEIGHT } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { MAX_MERMAID_TEXT } from './mermaid.ts';
import { MERMAID_KINDS } from './mermaidElement.ts';
import type { MermaidKind } from './mermaidElement.ts';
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

/** Text as konai measures it (core/textWidth.ts), in konai-font whatever family Mermaid names. */
const measurer = {
  id: 'konai-table-1',
  width: (text: string, font: { size: number }): number => tableMeasure(text, font.size, DEFAULT_FONT),
  metrics: (font: { size: number }) => ({ ascent: font.size * ASCENT, descent: font.size * DESCENT, lineHeight: font.size * LINE_HEIGHT }),
};

let loaded: Mermaid | null = null;
let loading: Promise<Mermaid> | null = null;

/** Mermaid and the six kinds, read (on the first call) and registered. */
async function load(): Promise<Mermaid> {
  const [base, ...plugins] = await Promise.all([
    import('@mermaid-js/mermaid-base'),
    import('@mermaid-js/diagram-flowchart'), import('@mermaid-js/diagram-sequence'), import('@mermaid-js/diagram-er'),
    import('@mermaid-js/diagram-mindmap'), import('@mermaid-js/diagram-state'), import('@mermaid-js/diagram-class'),
  ]);
  const mermaid = base.createMermaid();
  mermaid.initialize({ measurer, output: { dataAst: true } });
  await mermaid.registerPlugins(plugins.map((p) => p.default));
  // What the kinds draw with besides their own code (the mindmap's tree layout).
  await mermaid.preload({ types: [...MERMAID_KINDS] });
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

/** The text drawn, or why it is not. Synchronous: `await loadMermaid([text])` comes first. */
export function renderMermaid(text: string): MermaidResult {
  if (text.length > MAX_MERMAID_TEXT) return { ok: false, code: 'other', reason: `the text is at most ${MAX_MERMAID_TEXT} characters` };
  if (!loaded) return { ok: false, code: 'not-loaded', reason: 'Mermaid is not loaded yet' };
  try {
    const drawn = loaded.renderSync(text);
    const kind = KIND_OF[drawn.diagramType];
    if (!kind) return { ok: false, code: 'unsupported', reason: `${drawn.diagramType} is not drawn yet`, type: drawn.diagramType };
    return { ok: true, kind, svg: drawn.svg, width: drawn.width, height: drawn.height, warnings: drawn.warnings.map((w) => w.message) };
  } catch (e) {
    return failure(loaded, text, e);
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
