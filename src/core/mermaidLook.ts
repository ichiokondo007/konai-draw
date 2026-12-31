// The look of a Mermaid diagram that a person, an agent or a theme gives it: a theme's by the roles of its parts
// (`look`), what is picked for the whole of it in the element's own fields. What the text writes goes before both
// (mermaidPaint.ts). Another size or font of its words lays it out again: Mermaid is to be read first (mermaidEngine.ts).
// Pure, no DOM. See docs/superpowers/specs/2026-12-31-mermaid-stage2-design.md §4.
import { DEFAULT_STYLE } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { NEW_SIZE, USUAL_SIZE, mermaidSet, withMermaidCode } from './mermaidElement.ts';
import type { MermaidSet } from './mermaidElement.ts';
import { renderMermaid } from './mermaidEngine.ts';
import { partRole } from './mermaidPaint.ts';
import { roleStyle, themeFont } from './theme.ts';
import type { RoleStyle, Theme } from './theme.ts';
import type { MermaidParts } from './mermaidParts.ts';
import type { MermaidElement, MermaidRole, StylePatch } from './types.ts';

const ALL: readonly MermaidRole[] = ['box', 'frame', 'line', 'text', 'note'];
/** What one picks for a whole diagram, and the roles whose theme it goes before. */
const PICKED = {
  strokeColor: ALL, strokeWidth: ALL, backgroundColor: ['box'], fillStyle: ['box', 'frame'], fillDensity: ['box', 'frame'], fillAngle: ['box', 'frame'],
} as const satisfies Partial<Record<keyof RoleStyle, readonly MermaidRole[]>>;
type Picked = keyof typeof PICKED;
const FIELDS = Object.keys(PICKED) as Picked[];
/** What of a theme's role shows on a diagram: its corners, the way its lines run and their dashes are the text's. */
const SHOWN: Readonly<Record<MermaidRole, readonly (keyof RoleStyle)[]>> = {
  box: [...FIELDS, 'strokeStyle'], frame: [...FIELDS, 'strokeStyle'], line: ['strokeColor', 'strokeWidth'], text: ['strokeColor'], note: ['strokeColor', 'backgroundColor', 'strokeWidth', 'strokeStyle'],
};

type Look = NonNullable<MermaidElement['look']>;
/** All of a diagram's own look, as it is copied to another. */
export type MermaidStyle = Pick<MermaidElement, Picked | 'roughness' | 'opacity' | 'look' | 'labelSize' | 'labelFont'>;
const OWN = [...FIELDS, 'roughness', 'opacity', 'look'] as const, WORDS = ['labelSize', 'labelFont'] as const;

/** The element with those fields of its look set (undefined: left out); the same object when nothing changes. */
function withLook(el: MermaidElement, patch: Partial<MermaidStyle>): MermaidElement {
  const look = patch.look && Object.fromEntries(Object.entries(patch.look).filter(([, r]) => Object.keys(r).length));
  const wanted: Partial<MermaidStyle> = 'look' in patch ? { ...patch, look: look && Object.keys(look).length ? look : undefined } : patch;
  if (Object.entries(wanted).every(([k, v]) => JSON.stringify(el[k as keyof MermaidStyle]) === JSON.stringify(v))) return el;
  return Object.fromEntries(Object.entries({ ...el, ...wanted }).filter(([, v]) => v !== undefined)) as unknown as MermaidElement;
}

/**
 * The element with its words in that size and font (undefined: the usual ones), laid out again for them: its top left
 * corner and its scale stay. The same object when nothing changes, or when its text's drawing is not at hand yet.
 */
function withWords(el: MermaidElement, words: Pick<MermaidElement, 'labelSize' | 'labelFont'>): MermaidElement {
  const { labelSize } = words, font = words.labelFont ?? DEFAULT_FONT;
  if (labelSize === el.labelSize && font === (el.labelFont ?? DEFAULT_FONT)) return el;
  const { labelSize: _s, labelFont: _f, ...rest } = el;
  const next: MermaidElement = { ...rest, ...(labelSize === undefined ? {} : { labelSize }), ...(font === DEFAULT_FONT ? {} : { labelFont: font }) };
  const drawn = renderMermaid(el.code, mermaidSet(next));
  if (drawn.ok) return withMermaidCode(next, el.code, drawn);
  // (One that cannot be drawn has its box until it can.)
  return drawn.code === 'not-loaded' ? el : next;
}
/** The size and the font of its words as they are seen (and shown in the panel), whether it says them or not. */
export const wordsShown = (el: MermaidElement): { labelSize: number; fontFamily: string } => ({ labelSize: el.labelSize ?? USUAL_SIZE, fontFamily: el.labelFont ?? DEFAULT_FONT });

/** The element with the look its boxes have, theme and all, in its own fields: what the panel and `describe` show. */
export function shownMermaid(el: MermaidElement): MermaidElement {
  const box = el.look?.box;
  if (!box) return el;
  return { ...el, ...Object.fromEntries(FIELDS.flatMap((k) => (box[k] === undefined ? [] : [[k, box[k]]]))) };
}

/** The element with these of a style's fields picked for the whole of it (a density or an angle of null: none). No line (なし) is not taken: nothing would be seen. */
export function pickedMermaid(el: MermaidElement, style: { [K in keyof StylePatch]?: StylePatch[K] | null }): MermaidElement {
  const given = FIELDS.filter((k) => style[k] !== undefined && !(k === 'strokeColor' && style.strokeColor === 'transparent'));
  const look: Look = {};
  for (const role of ALL) {
    const of = el.look?.[role];
    if (of) look[role] = Object.fromEntries(Object.entries(of).filter(([k]) => !given.some((g) => g === k && (PICKED[g] as readonly MermaidRole[]).includes(role))));
  }
  const now = wordsShown(el), { labelSize, fontFamily } = style;
  // (The size it is seen in already is no change: it says none, and its lines' words are as big as the others.)
  const sized = withWords(el, { labelSize: labelSize == null || labelSize === now.labelSize ? el.labelSize : labelSize, labelFont: fontFamily ?? el.labelFont });
  return withLook(sized, {
    ...Object.fromEntries(given.map((k) => [k, style[k] ?? undefined])), ...(style.roughness == null ? {} : { roughness: style.roughness }), ...(style.opacity == null ? {} : { opacity: style.opacity }), look,
  });
}

/** All of a diagram's own look, and the element with another's. */
export const mermaidStyle = (el: MermaidElement): MermaidStyle => Object.fromEntries([...OWN, ...WORDS].flatMap((k) => (el[k] === undefined ? [] : [[k, el[k]]]))) as unknown as MermaidStyle;
export const withMermaidStyle = (el: MermaidElement, style: MermaidStyle): MermaidElement => withLook(withWords(el, style), Object.fromEntries(OWN.map((k) => [k, style[k]])));

/** The element with a theme laid on it: each role's look, as far as the theme says it (a line's never none), its roughness and its font. */
export function themedMermaid(el: MermaidElement, theme: Theme): MermaidElement {
  const look: Look = { ...el.look };
  for (const role of ALL) {
    const says = theme.roles[role];
    if (says) look[role] = { ...look[role], ...Object.fromEntries(SHOWN[role].flatMap((k) => (says[k] === undefined || (k === 'strokeColor' && says[k] === 'transparent') ? [] : [[k, says[k]]]))) };
  }
  return withLook(withWords(el, { labelSize: el.labelSize, labelFont: theme.font ?? el.labelFont }), { look, ...(theme.roughness === undefined ? {} : { roughness: theme.roughness }) });
}

/** The element with its lines' colours — not those round a fill of their own — changed by `ink`: to such as are seen on the paper. */
export function inkedMermaid(el: MermaidElement, ink: (color: string) => string): MermaidElement {
  const look: Look = {};
  for (const role of ALL) {
    const of = el.look?.[role];
    if (!of) continue;
    const filled = role === 'note' || (of.backgroundColor !== undefined && of.backgroundColor !== 'transparent');
    look[role] = of.strokeColor === undefined || filled ? of : { ...of, strokeColor: ink(of.strokeColor) };
  }
  return withLook(el, { look, strokeColor: ink(el.strokeColor) });
}

/** The words of a new diagram: as big as a shape's, in the theme's font. */
export const newWords = (theme: Theme | null): MermaidSet => { const font = themeFont(theme); return { size: NEW_SIZE, ...(font === null ? {} : { font }) }; };
/**
 * A new diagram (made with newWords) in the drawing's theme, its lines and words in colours that are seen on its paper (`ink`). `picked`: the
 * line colour of the next shape, taken when somebody picked it — it is neither the theme's own nor the usual one.
 */
export function newMermaid(el: MermaidElement, theme: Theme | null, ink: (color: string) => string, picked?: string): MermaidElement {
  const own = { ...el, strokeColor: roleStyle(theme, 'text').strokeColor ?? el.strokeColor }, themed = theme ? themedMermaid(own, theme) : own;
  const mine = picked === undefined || [DEFAULT_STYLE.strokeColor, 'transparent', theme?.roles.box?.strokeColor].includes(picked) ? themed : pickedMermaid(themed, { strokeColor: picked });
  return inkedMermaid(mine, ink);
}

const WRITES = new WeakMap<MermaidParts, MermaidWrites>();
/** Whether a diagram's text writes a colour itself (what is picked does not change it), that of a box or a frame, and how big words are. */
export interface MermaidWrites { colour: boolean; fill: boolean; size: boolean }
export function mermaidWrites(parts: MermaidParts): MermaidWrites {
  let is = WRITES.get(parts);
  if (!is) {
    const fill = parts.parts.some((p) => p.type === 'shape' && !!p.fill?.said && p.fill.value !== null && ['box', 'frame'].includes(partRole(p)));
    is = { fill, colour: fill || parts.parts.some((p) => (p.type === 'shape' ? !!p.stroke?.said : p.said !== null)), size: parts.parts.some((p) => p.type === 'text' && p.sizeSaid) };
    WRITES.set(parts, is);
  }
  return is;
}
