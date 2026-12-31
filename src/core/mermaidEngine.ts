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
import { wordsPainted } from './mermaidPaint.ts';
import { mermaidParts } from './mermaidParts.ts';
import type { MermaidTextPart } from './mermaidParts.ts';
import { tableMeasure } from './textWidth.ts';

/** Mermaid's names for a diagram's type → the kind. */
const KIND_OF: Readonly<Record<string, MermaidKind>> = {
  'flowchart-v2': 'flowchart', 'flowchart-elk': 'flowchart', flowchart: 'flowchart', sequence: 'sequence', er: 'er', mindmap: 'mindmap',
  stateDiagram: 'state', state: 'state', classDiagram: 'class', class: 'class',
};

/** What is the same in all of these drawings too is written in the text itself (mermaidParts.ts). `theme`: it names a theme there is — its other colours are the text's choice as well. */
export interface MermaidOthers { svgs: readonly string[]; theme: boolean }
export interface MermaidDrawn {
  ok: true;
  kind: MermaidKind;
  /** Mermaid's own SVG: what mermaidParts.ts reads. Its elements carry data-ast (n:id, e:from>to…). */
  svg: string;
  /** The same text drawn in other themes (drawn when asked for). Null: it cannot be. */
  others: () => MermaidOthers | null;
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
 * The theme a text that names none is drawn in, and two others — whatever theme the text names — with line widths of their own, their words a hair
 * bigger (no line of words breaks elsewhere for it): a colour, a width or a size that is the same in all three is the text's.
 */
const THEMES: readonly { theme: 'default' | 'forest' | 'dark'; bigger: number; strokeWidth?: number; clusterStrokeWidth?: number }[] = [{ theme: 'default', bigger: 0 }, { theme: 'forest', bigger: 0.01, strokeWidth: 3, clusterStrokeWidth: 3 }, { theme: 'dark', bigger: 0.02, strokeWidth: 5, clusterStrokeWidth: 5 }];

/** A sequence diagram that asks for its words to be broken (`wrap: true`, `%%{wrap}%%`, `wrap:` before a text). */
const WRAPS = /\bwrap\b/i;

/**
 * Where Mermaid breaks words (its own px, whatever their size), as much further as they are bigger than its 14: a line
 * breaks where it does at 14, whatever the size. The room around the words stays. (Mermaid has no setting for the words
 * of a line and a state's note: 200 px. In a sequence diagram what is broken goes by the boxes' width and distance.)
 */
function widthsFor(size: number, text: string, between: number) {
  if (size === USUAL_SIZE) return {};
  const k = (size / USUAL_SIZE) * (1 + 1e-9), wide = { wrappingWidth: 120 * k };
  return { flowchart: wide, state: wide, er: wide, mindmap: { maxNodeWidth: Math.max(120, 200 * k) }, sequence: WRAPS.test(text) ? { width: 150 * k, actorMargin: PEOPLE_APART * k + between, wrapPadding: 10 * k } : { actorMargin: PEOPLE_APART + between } };
}
/** How far apart Mermaid sets the people of a sequence diagram, and the room beside a note's words. */
const PEOPLE_APART = 50, NOTE_ROOM = 10;
/** A text that says itself how far apart: what is needed is put to that. */
const APART_SAID = /(\bactorMargin["']?\s*:\s*)(\d+(?:\.\d+)?)/g;
/** How often the people are set further apart by the least that may do; then by what surely does. */
const TRIES = 4;

/** From where to where the words of a text run, as they are drawn. */
function spanOf(p: MermaidTextPart, font: string): [number, number] {
  const wide = tableMeasure(p.text, p.size, font), left = p.x - (p.anchor === 'start' ? 0 : p.anchor === 'end' ? wide : wide / 2);
  return [left, left + wide];
}

/**
 * How much further apart the people of a sequence diagram are to be for the notes over several of them to hold their
 * words (Mermaid makes such a note as wide as its people are apart, whatever it says); 0: they do. `sure`: enough at once.
 */
function apartFor(svg: string, font: string, sure: boolean): number {
  const { parts } = mermaidParts(svg), people = [...new Set(parts.flatMap((p) => (p.type === 'shape' && p.form === 'line' && /\bactor-line\b/.test(p.role) ? [p.x1 + p.dx] : [])))];
  let more = 0;
  for (const p of parts) {
    if (p.type !== 'text' || p.thing?.section !== 'notes') continue;
    const note = parts.find((o) => o.type === 'shape' && o.form === 'rect' && o.thing === p.thing);
    if (note?.type !== 'shape' || note.form !== 'rect') continue;
    const [from, to] = spanOf(p, font), short = to - from + 2 * NOTE_ROOM - note.width, left = note.x + note.dx;
    if (short > 0.5) more = Math.max(more, sure ? short : short / Math.max(1, people.filter((x) => x >= left && x <= left + note.width).length));
  }
  return more;
}

/** Room at a side of the frame that is moved out for what is drawn beyond it. */
const FRAME_ROOM = 4;
const VIEW_BOX = /viewBox="([^"]*)"/;
/** The drawing with its frame as wide and high as its words are (Mermaid leaves the words of a line from a box to itself out of it): else an export cuts them off. */
function framed<T extends { svg: string; width: number; height: number }>(drawn: T, size: number, font: string): T {
  let left = 0, top = 0, right = drawn.width, bottom = drawn.height;
  const out = (x0: number, y0: number, x1: number, y1: number): void => {
    if (x0 < -0.5) left = Math.min(left, x0 - FRAME_ROOM);
    if (y0 < -0.5) top = Math.min(top, y0 - FRAME_ROOM);
    if (x1 > drawn.width + 0.5) right = Math.max(right, x1 + FRAME_ROOM);
    if (y1 > drawn.height + 0.5) bottom = Math.max(bottom, y1 + FRAME_ROOM);
  };
  for (const p of wordsPainted(mermaidParts(drawn.svg).parts, size)) {
    if (p.type === 'text') { const [from, to] = spanOf(p, font); out(from, p.y - p.size * ASCENT, to, p.y + p.size * DESCENT); }
    else if (p.form === 'rect') out(p.x + p.dx, p.y + p.dy, p.x + p.dx + p.width, p.y + p.dy + p.height);
  }
  const box = VIEW_BOX.exec(drawn.svg)?.[1].trim().split(/[\s,]+/).map(Number) ?? [], width = right - left, height = bottom - top;
  if (box.length !== 4 || (width === drawn.width && height === drawn.height)) return drawn;
  return { ...drawn, svg: drawn.svg.replace(VIEW_BOX, `viewBox="${box[0] + left} ${box[1] + top} ${width} ${height}"`), width, height };
}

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

/** Where a text says its settings: the lines at its top between two ---, and %%{…}%%; and the themes named in them ('' too). */
const SETTINGS = /^\s*---[^\S\n]*\n[\s\S]*?\n\s*---|%%\{[\s\S]*?\}%%/g, THEME = /[{,\n]\s*["']?theme["']?\s*:\s*(""|'')?/g;
/** The SVG's own style: it has the theme's colours. */
const styleOf = (svg: string): string => /^<svg[^>]*?\sstyle="([^"]*)"/.exec(svg)?.[1] ?? '';

/**
 * The text drawn, or why it is not. Synchronous: `await loadMermaid([text])` comes first. `set`: its words' size and
 * font, where it does not write a size itself.
 */
export function renderMermaid(text: string, set: MermaidSet = {}): MermaidResult {
  if (text.length > MAX_MERMAID_TEXT) return { ok: false, code: 'other', reason: `the text is at most ${MAX_MERMAID_TEXT} characters` };
  if (!loaded) return { ok: false, code: 'not-loaded', reason: 'Mermaid is not loaded yet' };
  const mermaid = loaded, { size = USUAL_SIZE, font = DEFAULT_FONT } = set;
  let between = 0;
  /** `ours`: in that theme whatever the text names. */
  const draw = ({ theme, bigger, ...vars }: (typeof THEMES)[number], ours: boolean) => mermaid.renderSync(between ? text.replace(APART_SAID, (_, name: string, px: string) => `${name}${Number(px) + between}`) : text, {
    config: { theme, ...widthsFor(size, text, between), ...(ours ? { secure: ['theme'] } : {}), themeVariables: { fontSize: `${size + bigger}px`, ...vars }, ...(font === DEFAULT_FONT ? {} : { measurer: measurerOf(font) }) },
  });
  try {
    let drawn = draw(THEMES[0], false);
    const kind = KIND_OF[drawn.diagramType];
    if (!kind) return { ok: false, code: 'unsupported', reason: `${drawn.diagramType} is not drawn yet`, type: drawn.diagramType };
    // (One with the usual words stays as every one was laid out until 0.9.10.)
    if (size !== USUAL_SIZE) {
      for (let i = 0; kind === 'sequence' && i <= TRIES; i++) {
        const more = apartFor(drawn.svg, font, i === TRIES);
        if (!more) break;
        between += more;
        drawn = draw(THEMES[0], false);
      }
      drawn = framed(drawn, size, font);
    }
    let others: MermaidOthers | null | undefined;
    const compared = (): MermaidOthers | null => {
      try {
        const two = THEMES.slice(1).map((t) => draw(t, true));
        // It names a theme when Mermaid says that it tried to where it may not; one there is, when nothing was said against it.
        const theme = two[0].warnings.some((w) => w.code === 'CONFIG_SECURE_KEY' && /"theme"/.test(w.message)) && !drawn.warnings.some((w) => w.code === 'THEME_UNAVAILABLE')
          // (Nor is null or a number a name — it is drawn as ours is —, or an empty one, where the last of them is.)
          && styleOf(drawn.svg) === styleOf(draw({ theme: 'forest', bigger: 0 }, false).svg) && [...(text.match(SETTINGS) ?? []).join('\n').matchAll(THEME)].at(-1)?.[1] === undefined;
        return { svgs: [...two, ...(theme ? [draw(THEMES[0], true)] : [])].map((d) => d.svg), theme };
      } catch {
        return null;
      }
    };
    return {
      ok: true, kind, svg: drawn.svg, width: drawn.width, height: drawn.height, warnings: drawn.warnings.map((w) => w.message),
      others: () => (others === undefined ? others = compared() : others),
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
