// What is said of a Mermaid text that cannot be drawn: to an agent (the mermaid operation's refusal, the warnings)
// in its words. Pure. Mermaid is to be read first (mermaidEngine.ts): until then nothing is said.
import { cssColor } from './cssColor.ts';
import { renderMermaid } from './mermaidEngine.ts';
import type { MermaidFailure } from './mermaidEngine.ts';
import { mermaidParts } from './mermaidParts.ts';
import type { ColourUse } from './mermaidParts.ts';
import type { DrawElement } from './types.ts';

/** The first words of the texts that are drawn. */
export const MERMAID_HEADS = 'flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram, classDiagram';

/**
 * A text as an operation gives it → the text to load and to draw: the ``` lines round one copied from a document
 * are not part of it. They are left blank, so every line keeps its number.
 */
export const mermaidCode = (given: string): string => given.replace(/^[^\S\r\n]*```.*$/gm, '');

/** Why the text is not drawn: with its line and column where Mermaid says them. */
export function unreadable(f: MermaidFailure): string {
  if (f.code === 'unsupported') return f.type ? `${f.type} is not drawn yet (${MERMAID_HEADS} are)` : `the text begins with none of ${MERMAID_HEADS}`;
  const at = [f.line === undefined ? '' : `line ${f.line}`, f.column === undefined ? '' : `column ${f.column}`].filter(Boolean).join(', ');
  return `${at ? `${at}: ` : ''}${f.reason}`;
}

/** A warning for each Mermaid diagram among these whose text cannot be drawn: a frame with the reason stands in its place. */
export function undrawnMermaid(elements: Iterable<DrawElement>): string[] {
  const out: string[] = [];
  for (const el of elements) {
    if (el.type !== 'mermaid') continue;
    const drawn = renderMermaid(el.code);
    if (drawn.ok || drawn.code === 'not-loaded') continue;
    out.push(`mermaid not drawn: ${el.key ?? el.id}: ${unreadable(drawn)} — give its text again, mended: {op:"mermaid", key:"${el.key ?? el.id}", text}`);
  }
  return out;
}

const COLOUR = String.raw`(#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([^)]*\)|[a-z]+)`;
/** Where a text writes a colour: a style's, a sequence diagram's rect and box; in its settings (%%{…}%%, --- … ---) under any name. */
const STYLED = new RegExp(String.raw`\b(?:fill|stroke|color)\s*:\s*${COLOUR}|^[^\S\n]*(?:rect|box)\s+${COLOUR}`, 'gim');
const SETTINGS = /%%\{[\s\S]*?\}%%|^\s*---[^\S\n]*\r?\n[\s\S]*?\n[^\S\n]*---/g, SET = new RegExp(String.raw`:\s*['"]?${COLOUR}`, 'gi');

/** The colours a text writes: #rrggbb → as it is written. */
function writtenColours(code: string): Map<string, string> {
  const said = [...code.matchAll(STYLED)].map((m) => m[1] ?? m[2]);
  for (const [settings] of code.matchAll(SETTINGS)) said.push(...[...settings.matchAll(SET)].map((m) => m[1]));
  const out = new Map<string, string>();
  for (const s of said) {
    const hex = cssColor(s);
    if (hex?.startsWith('#') && !out.has(hex)) out.set(hex, s);
  }
  return out;
}

const SAID_COLOURS = 4;
/**
 * One line for the colours the text writes that its picture (`svg`) does not show: its lines and words are all in
 * `ink`, the element's colour, and a dark fill is the paper's. Null: there are none. (A theme's own colours are not said.)
 */
export function lostColours(code: string, svg: string, ink: string): string | null {
  const written = writtenColours(code);
  if (!written.size) return null;
  const lost: Record<ColourUse, Set<string>> = { lines: new Set(), words: new Set(), fills: new Set() };
  const inkHex = cssColor(ink);
  mermaidParts(svg, { lost: (use, colour) => {
    const said = written.get(colour);
    if (said !== undefined && (use === 'fills' || colour !== inkHex)) lost[use].add(said);
  } });
  const parts = Object.entries(lost).filter(([, colours]) => colours.size).map(([use, colours]) => `${use} ${[...colours].slice(0, SAID_COLOURS).join(' ')}${colours.size > SAID_COLOURS ? ' …' : ''}`);
  return parts.length ? `colours of the text not drawn: ${parts.join(', ')} — of its colours only light fills are; update's strokeColor colours all its lines and words` : null;
}
