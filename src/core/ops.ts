// The operations entry point: one list of operations (create, update, move, delete, duplicate, connect, label,
// reorder),
// from a person's command, an AI agent or a feature, checked and applied all or nothing. The editor records a
// successful list as one undo step (editor.applyOps). Operations arrive as plain data (an agent's JSON), so
// every field is checked here; at the end every element made or changed must read back from a file unchanged.
// Pure, no DOM: measuring is passed in.
import { createBlockArrow } from './blockArrow.ts';
import { createBrace } from './brace.ts';
import { isBindable, isLinear, remapBindings, unbindMissing, updateBoundArrows } from './bindings.ts';
import { applyStyleTo } from './clipboard.ts';
import { STYLE_SECTIONS, createElement, measureText, randomId, randomSeed } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { isFontId } from './fonts.ts';
import { move } from './hit.ts';
import { LABEL_POSITIONS, canHoldLabels, withLabel } from './labels.ts';
import type { LabelSlot } from './labels.ts';
import { bringForward, bringToFront, sendBackward, sendToBack } from './order.ts';
import { centerOf } from './rotate.ts';
import { parse, serialize } from './scene.ts';
import type { DrawElement, ElementStyle, LinearElement, Point } from './types.ts';
import { createNote, datedNow, fitNote } from './wrap.ts';

/** At most this many operations in one list. */
export const MAX_OPS = 500;
/** Coordinates and sizes stay within this. */
const MAX_COORD = 100000;
/** A text, a note's text or a label is at most this long. */
const MAX_TEXT = 2000;

/** What the operations need from the editor: measuring text, the time, the next style and font, ids. */
export interface OpsContext {
  measure: MeasureFn;
  now: number;
  /** The next element's style: what a create leaves out is as a person would draw it. */
  style: ElementStyle;
  /** The next text's font. */
  font: string;
  rng?: Rng;
}

export type OpsResult =
  | { ok: true; elements: DrawElement[]; ids: string[]; refs: Record<string, string> }
  | { ok: false; error: string; index: number };

/** A refusal of one operation, with why. */
class OpError extends Error {}

type Fields = Readonly<Record<string, unknown>>;
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
/** A field of any object (an element, a patch), by name. */
const field = (obj: object, key: string): unknown => Object.entries(obj).find(([k]) => k === key)?.[1];

function num(v: unknown, name: string, min = -MAX_COORD, max = MAX_COORD): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new OpError(`${name} must be a number from ${min} to ${max}`);
  return v;
}
function text(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.length > MAX_TEXT) throw new OpError(`${name} must be a text of at most ${MAX_TEXT} characters`);
  return v;
}
function color(v: unknown, name: string): string {
  if (typeof v !== 'string' || !(/^#[0-9a-fA-F]{6}$/.test(v) || v === 'transparent')) throw new OpError(`${name} must be a colour #rrggbb or transparent`);
  return v.toLowerCase();
}

/** The style fields an operation may give, checked for their kind of value (their values are checked at the end). */
const STYLE_FIELDS: readonly (keyof ElementStyle)[] = ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'opacity'];
function styleFrom(raw: unknown): Partial<ElementStyle> {
  if (raw === undefined) return {};
  if (!isFields(raw)) throw new OpError('style must be an object');
  const out: Partial<ElementStyle> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'strokeColor') out.strokeColor = color(v, k);
    else if (k === 'backgroundColor') out.backgroundColor = color(v, k);
    else if (k === 'strokeWidth') out.strokeWidth = num(v, k, 0.1, 64);
    else if (k === 'opacity') out.opacity = num(v, k, 0, 100);
    else if (k === 'roughness' && (v === 0 || v === 1 || v === 2)) out.roughness = v;
    else if (k === 'rounded' && typeof v === 'boolean') out.rounded = v;
    else if (k === 'fillStyle' && (v === 'hachure' || v === 'cross-hatch' || v === 'solid')) out.fillStyle = v;
    else if (k === 'strokeStyle' && (v === 'solid' || v === 'dashed' || v === 'dotted')) out.strokeStyle = v;
    else throw new OpError(`style.${k}: ${STYLE_FIELDS.some((f) => f === k) ? 'not a value it takes' : 'not a style field'}`);
  }
  return out;
}

type ShapeKind = 'rectangle' | 'diamond' | 'ellipse' | 'blockArrow' | 'brace';
const SHAPES: readonly ShapeKind[] = ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'brace'];
const isShapeKind = (v: unknown): v is ShapeKind => SHAPES.some((s) => s === v);

/** The fields of a new element after its own: labels, a line's label and ends, written through the same checks as an update. */
function finishCreate(el: DrawElement, raw: Fields): DrawElement {
  let out = el;
  if (raw.labels !== undefined) {
    if (!isFields(raw.labels)) throw new OpError('labels must be an object of positions');
    for (const [k, v] of Object.entries(raw.labels)) out = setLabel(out, k, v);
  }
  if (raw.label !== undefined) out = setLabel(out, 'line', raw.label);
  const set: Record<string, unknown> = {};
  for (const k of ['labelSize', 'labelFont', 'labelSide', 'route', 'corners', 'startArrowhead', 'endArrowhead', 'direction', 'double']) {
    if (raw[k] !== undefined) set[k] = raw[k];
  }
  return Object.keys(set).length ? update(out, set) : out;
}

/** A new element from its description (absolute coordinates). */
function create(raw: unknown, ctx: OpsContext): DrawElement {
  if (!isFields(raw)) throw new OpError('element must be an object');
  const type = raw.type;
  const style = { ...ctx.style, ...styleFrom(raw.style) };
  const rng = ctx.rng;
  if (isShapeKind(type)) {
    const x = num(raw.x, 'x'), y = num(raw.y, 'y');
    const width = num(raw.width, 'width', 1), height = num(raw.height, 'height', 1);
    const base = type === 'blockArrow' ? createBlockArrow(x, y, style, undefined, rng)
      : type === 'brace' ? createBrace(x, y, style, undefined, rng)
      : createElement(type, x, y, style, rng);
    return finishCreate({ ...base, width, height }, raw);
  }
  if (type === 'text') {
    const el = { ...createElement('text', num(raw.x, 'x'), num(raw.y, 'y'), style, rng), text: text(raw.text, 'text'), fontFamily: ctx.font };
    const set: Record<string, unknown> = {};
    if (raw.fontSize !== undefined) set.fontSize = raw.fontSize;
    if (raw.fontFamily !== undefined) set.fontFamily = raw.fontFamily;
    const done = Object.keys(set).length ? update(el, set) : el;
    return done.type === 'text' ? { ...done, ...measureText(done, ctx.measure) } : done;
  }
  if (type === 'note') {
    const note = createNote(num(raw.x, 'x'), num(raw.y, 'y'), { ...styleFrom(raw.style), fontFamily: ctx.font }, ctx.now, rng);
    const width = raw.width === undefined ? note.width : num(raw.width, 'width', 20);
    const height = raw.height === undefined ? note.height : num(raw.height, 'height', 20);
    return fitNote({ ...note, width, height, minHeight: height, text: raw.text === undefined ? '' : text(raw.text, 'text') }, ctx.measure);
  }
  if (type === 'line' || type === 'arrow') {
    if (!Array.isArray(raw.points) || raw.points.length < 2 || raw.points.length > 100) throw new OpError('points must be 2 to 100 points');
    const list: readonly unknown[] = raw.points;
    const pts = list.map((p, i): Point => {
      if (!Array.isArray(p) || p.length !== 2) throw new OpError(`points[${i}] must be [x, y]`);
      return [num(p[0], `points[${i}].x`), num(p[1], `points[${i}].y`)];
    });
    const [ox, oy] = pts[0];
    const el = createElement(type, ox, oy, style, rng);
    return finishCreate({ ...el, points: pts.map(([x, y]): Point => [x - ox, y - oy]) }, raw);
  }
  throw new OpError(`type ${String(type)} cannot be made here (rectangle, diamond, ellipse, blockArrow, brace, text, note, line, arrow)`);
}

/** The element with one label set (a shape's position or a line's 'line'). */
function setLabel(el: DrawElement, slot: unknown, value: unknown): DrawElement {
  const isSlot = (v: unknown): v is LabelSlot => v === 'line' || LABEL_POSITIONS.some((p) => p === v);
  if (!isSlot(slot)) throw new OpError(`slot must be one of ${LABEL_POSITIONS.join(', ')} or line`);
  if (slot === 'line' ? !isLinear(el) : !canHoldLabels(el)) throw new OpError(`${el.type} has no ${slot} text`);
  return withLabel(el, slot, text(value, 'text'));
}


/** The element with fields set: its place, size and angle, and the style rows its kind shows. */
function update(el: DrawElement, raw: unknown): DrawElement {
  if (!isFields(raw)) throw new OpError('set must be an object');
  let out = el;
  const hasPoints = isLinear(el) || el.type === 'freedraw' || el.type === 'freeshape' || el.type === 'highlight';
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'x') out = { ...out, x: num(v, k) };
    else if (k === 'y') out = { ...out, y: num(v, k) };
    else if (k === 'angle') out = { ...out, angle: num(v, k, -10, 10) };
    else if ((k === 'width' || k === 'height') && !hasPoints && el.type !== 'text') {
      out = k === 'width' ? { ...out, width: num(v, k, 1) } : { ...out, height: num(v, k, 1) };
      if (out.type === 'note' && k === 'height') out = { ...out, minHeight: out.height };
    } else if (k === 'fontSize' && (out.type === 'text' || out.type === 'note')) {
      out = { ...out, fontSize: num(v, k, 4, 400) };
    } else if (k === 'labelFont' && (canHoldLabels(out) || isLinear(out))) {
      if (!isFontId(v)) throw new OpError('labelFont must be a font id');
      out = { ...out, labelFont: v };
    } else if ((STYLE_SECTIONS[el.type] ?? []).some((p) => p === k)) {
      const value = k === 'strokeColor' || k === 'backgroundColor' ? color(v, k) : v;
      if (k === 'fontFamily' && !isFontId(value)) throw new OpError('fontFamily must be a font id');
      // Through the panel's own rules (a route made straight keeps its ends, a form remade from the hand points).
      const styled = applyStyleTo(out, { [k]: value });
      if (JSON.stringify(field(styled, k)) !== JSON.stringify(value)) throw new OpError(`${k}: ${el.type} cannot take ${JSON.stringify(value)}`);
      out = styled;
    } else {
      throw new OpError(`${k}: not a field of ${el.type} that can be set`);
    }
  }
  return out;
}

/** Equal as data, whatever the order of an object's keys. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (isFields(a) && isFields(b)) {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
  }
  return false;
}

/** Apply the operations to `elements`: all or nothing. Lines connected to moved shapes follow; ends of removed ones come loose. */
export function applyOps(elements: readonly DrawElement[], ops: unknown, ctx: OpsContext): OpsResult {
  if (!Array.isArray(ops)) return { ok: false, error: 'ops must be a list', index: -1 };
  if (ops.length > MAX_OPS) return { ok: false, error: `at most ${MAX_OPS} operations at once`, index: -1 };
  const list: readonly unknown[] = ops;
  let els: DrawElement[] = [...elements];
  const refs: Record<string, string> = {};
  const ids: string[] = [];
  const resolve = (v: unknown, name: string): string => {
    if (typeof v !== 'string') throw new OpError(`${name} must be an id`);
    const id = Object.hasOwn(refs, v) ? refs[v] : v;
    if (!els.some((el) => el.id === id)) throw new OpError(`${name}: no element ${v}`);
    return id;
  };
  const resolveAll = (v: unknown, name: string): Set<string> => {
    if (!Array.isArray(v) || !v.length) throw new OpError(`${name} must be a list of ids`);
    const given: readonly unknown[] = v;
    return new Set(given.map((x) => resolve(x, name)));
  };
  const named = (ref: unknown, id: string) => {
    if (ref === undefined) return;
    if (typeof ref !== 'string' || !ref || Object.hasOwn(refs, ref)) throw new OpError('ref must be a new name');
    refs[ref] = id;
  };
  for (let index = 0; index < list.length; index++) {
    const op = list[index];
    try {
      if (!isFields(op)) throw new OpError('op must be an object with an op name');
      switch (op.op) {
        case 'create': {
          const el = create(op.element, ctx);
          els.push(el);
          ids.push(el.id);
          named(op.ref, el.id);
          break;
        }
        case 'update': {
          const id = resolve(op.id, 'id');
          els = els.map((el) => (el.id === id ? update(el, op.set) : el));
          break;
        }
        case 'move': {
          const which = resolveAll(op.ids, 'ids');
          const dx = num(op.dx, 'dx'), dy = num(op.dy, 'dy');
          els = els.map((el) => (which.has(el.id) ? move(el, dx, dy) : el));
          break;
        }
        case 'delete': {
          const which = resolveAll(op.ids, 'ids');
          els = unbindMissing(els.filter((el) => !which.has(el.id)));
          break;
        }
        case 'connect': {
          const from = els.find((el) => el.id === resolve(op.from, 'from'));
          const to = els.find((el) => el.id === resolve(op.to, 'to'));
          if (!from || !to || from.id === to.id) throw new OpError('from and to must be two different shapes, not the same one itself');
          if (!isBindable(from) || !isBindable(to)) throw new OpError('from and to must be shapes a line can connect to');
          const kind = op.kind ?? 'arrow';
          if (kind !== 'arrow' && kind !== 'line') throw new OpError('kind must be arrow or line');
          const [a, b] = [centerOf(from), centerOf(to)];
          const line: LinearElement = {
            ...createElement(kind, a[0], a[1], { ...ctx.style, ...styleFrom(op.style) }, ctx.rng),
            points: [[0, 0], [b[0] - a[0], b[1] - a[1]]],
            startBinding: { elementId: from.id }, endBinding: { elementId: to.id },
          };
          const raw: Record<string, unknown> = {};
          for (const k of ['route', 'corners', 'label', 'labelSide', 'labelSize', 'startArrowhead', 'endArrowhead']) if (op[k] !== undefined) raw[k] = op[k];
          const el = finishCreate(line, raw);
          els.push(el);
          ids.push(el.id);
          named(op.ref, el.id);
          break;
        }
        case 'duplicate': {
          // Copies offset by dx, dy: connected to each other as the originals were; an end connected to a shape
          // not copied comes loose; a copied note is dated now.
          const which = resolveAll(op.ids, 'ids');
          const dx = op.dx === undefined ? 10 : num(op.dx, 'dx'), dy = op.dy === undefined ? 10 : num(op.dy, 'dy');
          const originals = els.filter((el) => which.has(el.id));
          const idMap = new Map(originals.map((el) => [el.id, randomId(ctx.rng)]));
          const copies = remapBindings(originals.map((el) => datedNow({ ...move(el, dx, dy), id: idMap.get(el.id) ?? randomId(ctx.rng), seed: randomSeed(ctx.rng) }, ctx.now)), idMap);
          els.push(...copies);
          ids.push(...copies.map((el) => el.id));
          break;
        }
        case 'label': {
          const id = resolve(op.id, 'id');
          els = els.map((el) => (el.id === id ? setLabel(el, op.slot, op.text) : el));
          break;
        }
        case 'reorder': {
          const which = resolveAll(op.ids, 'ids');
          const to = op.to;
          els = to === 'front' ? bringToFront(els, which) : to === 'back' ? sendToBack(els, which)
            : to === 'forward' ? bringForward(els, which) : to === 'backward' ? sendBackward(els, which)
            : (() => { throw new OpError('to must be front, back, forward or backward'); })();
          break;
        }
        default:
          throw new OpError(`op must be create, update, move, delete, duplicate, connect, label or reorder, not ${String(op.op)}`);
      }
    } catch (e) {
      if (e instanceof OpError) return { ok: false, error: e.message, index };
      throw e;
    }
  }
  els = updateBoundArrows(unbindMissing(els));
  // Every element made or changed must read back from a file as it is: no value the file would change or drop.
  const before = new Set(elements);
  const changed = els.filter((el) => !before.has(el));
  if (changed.length) {
    const read = parse(serialize(els, {}));
    if (!read.ok) return { ok: false, error: 'the result would not read back from a file', index: -1 };
    for (const el of changed) {
      const back = read.elements.find((e) => e.id === el.id);
      if (!back || !same(back, el)) {
        const bad = Object.keys(el).filter((k) => !back || !same(field(back, k), field(el, k)));
        return { ok: false, error: `${el.type} ${el.id}: not a value it takes for ${bad.join(', ')}`, index: -1 };
      }
    }
  }
  return { ok: true, elements: els, ids, refs };
}

/** One element as an agent reads it. */
export interface SceneElement {
  id: string;
  type: DrawElement['type'];
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  strokeColor: string;
  backgroundColor: string;
  text?: string;
  labels?: Partial<Record<string, string>>;
  label?: string;
  from?: string;
  to?: string;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** The scene as an agent reads it: each element's id, kind, place, size, colours, texts and connections. */
export function describeScene(elements: readonly DrawElement[], revision: number): { revision: number; elements: SceneElement[] } {
  return {
    revision,
    elements: elements.map((el): SceneElement => {
      const out: SceneElement = { id: el.id, type: el.type, x: round(el.x), y: round(el.y), width: round(el.width), height: round(el.height), strokeColor: el.strokeColor, backgroundColor: el.backgroundColor };
      if (el.angle) out.angle = round(el.angle * 1000) / 1000;
      if (el.type === 'text' || el.type === 'note') out.text = el.text;
      if (canHoldLabels(el) && el.labels) out.labels = { ...el.labels };
      if (isLinear(el)) {
        if (el.label) out.label = el.label;
        if (el.startBinding) out.from = el.startBinding.elementId;
        if (el.endBinding) out.to = el.endBinding.elementId;
      }
      return out;
    }),
  };
}

