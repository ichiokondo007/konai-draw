// What the stricter cases ask of a drawing beyond "all that was asked for is in it": names that are the very names,
// nothing added, a class's members and no others, red that is red, an edit that changed only what it was to change.
// Small pure questions; metrics.ts asks them (see Metrics.strict).
import { isBindable, isLinear } from '../../src/core/bindings.ts';
import { DEFAULT_STYLE } from '../../src/core/elements.ts';
import { DEFAULT_FONT } from '../../src/core/fonts.ts';
import { sceneBounds } from '../../src/core/navigation.ts';
import { applyOps } from '../../src/core/ops.ts';
import { shapeOf } from '../../src/core/shapes.ts';
import { parseMermaid } from '../../src/core/mermaid.ts';
import type { Box, DrawElement, LinearElement, MermaidElement } from '../../src/core/types.ts';
import { tableMeasure } from '../../src/mcp/measure.ts';

export const norm = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
/** A text without its quotes and square brackets. */
const bare = (s: string): string => norm(s).replace(/[「」『』"'“”[\]]/g, '');
/** One of these words, as a pattern (the longest first); of none, one that nothing fits. */
const oneOf = (words: readonly string[]): string => { const all = words.map(bare).filter(Boolean).sort((a, b) => b.length - a.length); return all.length ? `(?:${all.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})` : '(?!)'; };
/** What may part two words said side by side. */
const APART = '[/・:,、|-]?';

/**
 * What stands with a name that is not to: every line and everything in parentheses that is neither the name nor of
 * `beside` (what the case lets stand there: a model name, a reading); [] for the very name. A name that only has it in
 * it (未承認 is not 承認) is all that. `exact`: to the letter (a name that was to stay). `tail`: what a name may end in.
 */
export function besideName(texts: readonly string[], wordings: readonly string[], beside: readonly string[] = [], exact = false, tail = ''): string[] {
  const all = texts.join('\n').normalize('NFKC').trim();
  if (wordings.some((w) => norm(w) === norm(all))) return [];
  if (exact) return [all];
  const name = `${oneOf(wordings)}${tail}`, more = oneOf(beside), out: string[] = [];
  const isMore = new RegExp(`^${more}(?:${APART}${more})*$`), isAll = new RegExp(`^(?:${more}${APART})*${name}(?:${APART}${more})*$`);
  let rest = all;
  for (let m = /\(([^()]*)\)/.exec(rest); m; m = /\(([^()]*)\)/.exec(rest)) {
    if (bare(m[1]) && !isMore.test(bare(m[1]))) out.push(m[1].trim());
    rest = rest.slice(0, m.index) + rest.slice(m.index + m[0].length);
  }
  if (!isAll.test(bare(rest))) {
    const lines = rest.split('\n').map((t) => t.trim()).filter(Boolean), odd = lines.filter((t) => !isAll.test(bare(t)) && !isMore.test(bare(t)));
    out.push(...(odd.length ? odd : [lines.join(' ')]));
  }
  return out;
}
/** Whether these texts are this name, with nothing beside it but what may stand there. */
export const isNamed = (texts: readonly string[], wordings: readonly string[], beside: readonly string[] = [], exact = false): boolean => !besideName(texts, wordings, beside, exact).length;
/** The same for the words on a line: a trigger may be put as a verb (提出する, 提出された). */
export const besideTrigger = (text: string, wordings: readonly string[], beside: readonly string[] = [], exact = false): string[] =>
  besideName([text], wordings, beside, exact, '(?:する|される|した|された|すると|されると|完了|済み?)?');

/** A pin is named by one of its wordings: the very word, or (a wording of two letters or more) a text that has it in it (GND2, GPIO4/SDA) — but GP1 is not in GP10. */
export function isPin(said: string, wording: string): boolean {
  const w = norm(wording);
  if (said === w) return true;
  if (w.length < 2) return false;
  for (let at = said.indexOf(w); at >= 0; at = said.indexOf(w, at + 1)) {
    if (!(/\d$/.test(w) && /\d/.test(said[at + w.length] ?? '')) && !(/^\d/.test(w) && /\d/.test(said[at - 1] ?? ''))) return true;
  }
  return false;
}

/** What may stand beside a member's name: how it is seen (+ - # ~), a type. */
const TYPE = /^(?:[a-z:;,<>[\]{}$*+\-#~_|/?]|文字列|整数|数値|小数|日付|日時|金額|真偽値|リスト)*$/;
/** What is wrong with a class's members (one a line) against those asked for; an operation's wordings have their "(". */
export function membersWrong(lines: readonly string[], wanted: readonly (readonly string[])[]): string[] {
  const left = lines.map(norm).filter((t) => t && !/^(«.*»|<<.*>>)$/.test(t)), out: string[] = [];
  for (const wordings of wanted) {
    const at = left.findIndex((t) => wordings.some((w) => {
      const word = norm(w), i = t.indexOf(word);
      if (i < 0) return false;
      const operation = word.includes('('), rest = t.slice(0, i) + t.slice(i + word.length);
      return TYPE.test(operation ? rest.replace(/[()]/g, '') : rest.replace(/\(\d+(,\d+)*\)/, ''));
    }));
    if (at < 0) out.push(`no ${wordings[0].replace('(', '()')}`);
    else left.splice(at, 1);
  }
  return [...out, ...left.map((t) => `has ${t} too`)];
}

type Hue = 'red' | 'neutral' | 'other';
/** Red by its hue (pink and orange are not), or no colour to speak of. */
function hueOf(c: string): Hue {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
  if (!m) return c === 'transparent' ? 'neutral' : 'other';
  const [r, g, b] = m.slice(1).map((v) => parseInt(v, 16)), max = Math.max(r, g, b), span = max - Math.min(r, g, b);
  if (span < 30) return 'neutral';
  const hue = max === r ? ((g - b) / span * 60 + 360) % 360 : 180;
  return span >= 40 && (hue >= 343 || hue <= 14) ? 'red' : 'other';
}
/** A shape that is red: its line or its fill, and neither of them another colour. */
export const isRed = (el: DrawElement): boolean => { const hues = [hueOf(el.strokeColor), hueOf(el.backgroundColor)]; return hues.includes('red') && !hues.includes('other'); };
/** A shape with some red on it. */
export const someRed = (el: DrawElement): boolean => [el.strokeColor, el.backgroundColor].some((c) => hueOf(c) === 'red');

const without = (el: DrawElement, keys: readonly string[]): string => JSON.stringify(Object.fromEntries(Object.entries(el).filter(([k]) => !keys.includes(k)).sort(([a], [b]) => (a < b ? -1 : 1))));

/** What colours a Mermaid text gives. */
const COLOURS = /^\s*(style|classDef|class|linkStyle)\s|:::|%%\{|^---\s*$/m;
/** What is wrong with a Mermaid diagram whose text was to be changed, and nothing else. */
export function editedWrong(was: MermaidElement, now: MermaidElement): string[] {
  const out: string[] = [];
  if (now.code === was.code) out.push('the text of the Mermaid diagram is as it was');
  if (Math.abs(now.x - was.x) > 1 || Math.abs(now.y - was.y) > 1) out.push('the Mermaid diagram moved');
  const free = ['x', 'y', 'width', 'height', 'naturalWidth', 'naturalHeight', 'code', 'key'];
  if (Math.abs(now.width / now.naturalWidth - was.width / was.naturalWidth) > 0.01 || without(now, free) !== without(was, free)) out.push('the Mermaid diagram looks otherwise (scale, colour, angle)');
  const [a, b] = [parseMermaid(was.code), parseMermaid(now.code)];
  if (a.ok && b.ok && a.diagram.layout !== b.diagram.layout) out.push(`the Mermaid diagram runs ${b.diagram.layout}, not ${a.diagram.layout}`);
  if (COLOURS.test(now.code) && !COLOURS.test(was.code)) out.push('the Mermaid text gives colours');
  return out;
}

/** The drawing with this diagram released and nothing else done: what the rest of it is to look like. */
export function released(start: readonly DrawElement[], diagram: DrawElement): DrawElement[] {
  const r = applyOps(start, [{ op: 'mermaid', key: diagram.key, release: true }], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: DEFAULT_FONT });
  if (!r.ok) throw new Error(`the start's Mermaid diagram cannot be released: ${r.error}`);
  return r.elements;
}
const LOOK = ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity', 'angle', 'cornerRadius', 'labelSize', 'startArrowhead', 'endArrowhead'] as const;
/** In what two elements look different: their shape, colours, lines (`but`: what is not looked at). Where they stand and how large they are is not asked. */
export function lookDiffers(a: DrawElement, b: DrawElement, but: readonly string[] = []): string[] {
  const of = (el: DrawElement, k: string): unknown => (el as unknown as Record<string, unknown>)[k];
  return [...((shapeOf(a) ?? a.type) === (shapeOf(b) ?? b.type) ? [] : ['shape']), ...LOOK.filter((k) => !but.includes(k) && JSON.stringify(of(a, k)) !== JSON.stringify(of(b, k)))];
}

/** How far from what a person arranged a new box may stand, in px. */
const NEAR = 600;
const tied = (l: DrawElement): string[] => (isLinear(l) ? [l.startBinding?.elementId, l.endBinding?.elementId].filter((id): id is string => !!id) : []);
/** The bends of a line between its two ends, where they are on the canvas. */
const bends = (l: LinearElement): string => JSON.stringify(l.points.slice(1, -1).map(([x, y]) => [Math.round(l.x + x), Math.round(l.y + y)]));
/** What is wrong with a drawing a person arranged, to which `adds` things (and a line to each) were to be added. */
export function arrangedWrong(start: readonly DrawElement[], real: readonly DrawElement[], adds: number, label: (el: DrawElement) => string): string[] {
  const out: string[] = [], now = new Map(real.map((el) => [el.id, el])), before = new Set(start.map((el) => el.id));
  const fresh = real.filter((el) => !before.has(el.id)), boxes = fresh.filter((el) => !isLinear(el)), lines = fresh.filter(isLinear);
  const joined = new Set(fresh.flatMap(tied));
  for (const el of start) {
    const after = now.get(el.id);
    // At a box that got a new line, the ends of its other lines may shift; their bends may not.
    const ends = isLinear(el) && tied(el).some((id) => joined.has(id)), free = ['key', ...(ends ? ['x', 'y', 'width', 'height', 'points'] : [])];
    if (!after || without(after, free) !== without(el, free) || (ends && isLinear(el) && isLinear(after) && bends(el) !== bends(after))) out.push(`${label(el)} is not as the person left it`);
  }
  if (boxes.length !== adds) out.push(`${boxes.length} new things, not ${adds}`);
  if (lines.length !== adds) out.push(`${lines.length} new lines, not ${adds}`);
  for (const l of lines) if (tied(l).length < 2) out.push('a new line hangs loose');
  const all = sceneBounds(start, tableMeasure);
  const gap = (a: Box, b: Box): number => Math.hypot(Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)));
  for (const el of boxes) if (all && isBindable(el) && gap(el, all) > NEAR) out.push(`${label(el)} stands far off`);
  return out;
}
