// The fishbone kind (an Ishikawa, or cause-and-effect, diagram): the effect in a box on the right, a spine
// leading to it, the kinds of causes on big bones above and below the spine by turns, and the causes on little
// bones off them. Done through the ordinary operations by lasting keys, as every kind (kinds.ts): the bones are
// lines tied to the spine and to each other, so the whole follows when a part is moved.
// Pure, no DOM. See docs/superpowers/specs/2026-12-22-examples-design.md §2.1.
import { isLinear } from './bindings.ts';
import { KindError, aKey, dropStale, freeOrigin, isFields, joinedKey, number, putBox, putLine, text, widthOf } from './kindBase.ts';
import type { Fields, KindHost, KindRecord } from './kindBase.ts';
import type { Point } from './types.ts';

const FISHBONE_FIELDS = ['op', 'key', 'effect', 'causes', 'x', 'y'];
const BONE_FIELDS = ['key', 'label', 'causes', 'style'];
export const FISHBONE_EXAMPLE = '{op:"fishbone", effect:"Late delivery", causes:[{label:"People", causes:["Too few", "New to the work"]}, {label:"Method", causes:["Slow reviews"]}]}';
/**
 * How far a big bone leans (px sideways for each px away from the spine); from the spine to the first cause's
 * near edge, between causes, past the last cause to the bone's box; a little bone's length; between one pair of
 * bones' things and the next; between the last and the effect; at most this many kinds of causes and causes in all.
 */
const FISH = { lean: 0.45, near: 26, between: 12, tail: 34, twig: 34, pad: 44, head: 70, bare: 96, kinds: 12, causes: 120 } as const;
const CAUSE_SIZE = 15, CAUSE_LINE = 20, KIND_SIZE = 18;

interface Cause { key: string; label: string; width: number; height: number; at: number }
interface Bone { key: string; label: string; style?: unknown; causes: Cause[]; width: number; height: number; tall: number; left: number; right: number; up: boolean; joint: number }

export function applyFishbone(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  // Other words for the effect and for the causes, as they are written elsewhere.
  const raw: Record<string, unknown> = { ...given };
  for (const [other, name] of [['problem', 'effect'], ['head', 'effect'], ['title', 'effect'], ['children', 'causes'], ['categories', 'causes'], ['bones', 'causes']] as const) {
    if (raw[other] !== undefined && raw[name] === undefined) { raw[name] = raw[other]; delete raw[other]; }
  }
  const extra = Object.keys(raw).find((k) => !FISHBONE_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of fishbone (${FISHBONE_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const name = raw.key === undefined ? 'fishbone' : aKey(raw.key, 'key');
  const effect = text(raw.effect, 'effect');
  if (!effect || !Array.isArray(raw.causes) || !raw.causes.length) throw new KindError(`fishbone needs an effect and causes: ${FISHBONE_EXAMPLE}`);
  if (raw.causes.length > FISH.kinds) throw new KindError(`a fishbone has at most ${FISH.kinds} kinds of causes`);
  const x0 = number(raw.x, 'x'), y0 = number(raw.y, 'y');
  const seen = new Set<string>();
  let count = 0;
  /** A cause or a kind of causes as written: its words alone, or {label, key?, causes?}. */
  const read = (v: unknown, path: string, place: string): { key: string; label: string; style?: unknown; causes: unknown[] } => {
    const node: Fields = typeof v === 'string' ? { label: v } : isFields(v) ? { ...v, ...(v.label === undefined && typeof v.name === 'string' ? { label: v.name, name: undefined } : {}), ...(v.causes === undefined && v.children !== undefined ? { causes: v.children, children: undefined } : {}) } : {};
    if (typeof v !== 'string' && !isFields(v)) throw new KindError(`${path} must be a text, or {label, causes?}`);
    const bad = Object.keys(node).find((k) => node[k] !== undefined && !BONE_FIELDS.includes(k));
    if (bad !== undefined) throw new KindError(`${path}.${bad}: not a field of a cause (${BONE_FIELDS.join(', ')})`);
    const key = node.key === undefined ? place : aKey(node.key, `${path}.key`);
    if (seen.has(key)) throw new KindError(`${path}: key ${key} is written twice`);
    seen.add(key);
    if (++count > FISH.causes) throw new KindError(`a fishbone has at most ${FISH.causes} causes`);
    if (node.causes !== undefined && !Array.isArray(node.causes)) throw new KindError(`${path}.causes must be a list`);
    return { key, label: text(node.label, `${path}.label`, true) ?? '', style: node.style, causes: Array.isArray(node.causes) ? node.causes : [] };
  };
  const placed = (parent: string, n: number, path: string): string => {
    const k = joinedKey(parent, String(n));
    if (!k) throw new KindError(`${path}: give it a key (its place makes too long a name)`);
    return k;
  };
  /** What hangs under a cause is written under it, each on a line of its own. */
  const under = (list: readonly unknown[], path: string, depth: number): string[] => list.flatMap((v, i) => {
    const sub = typeof v === 'string' ? { label: v, causes: [] } : isFields(v) ? { label: text(v.label ?? v.name, `${path}[${i}].label`, true) ?? '', causes: Array.isArray(v.causes ?? v.children) ? (v.causes ?? v.children) as unknown[] : [] } : null;
    if (!sub) throw new KindError(`${path}[${i}] must be a text, or {label, causes?}`);
    return [`${'  '.repeat(depth)}– ${sub.label}`, ...under(sub.causes, `${path}[${i}].causes`, depth + 1)];
  });
  const bones: Bone[] = raw.causes.map((v, i) => {
    const kind = read(v, `causes[${i}]`, placed(name, i + 1, `causes[${i}]`));
    // From the spine outward: the first cause's near edge `near` off the spine, then one after another.
    let edge = FISH.near;
    const causes = kind.causes.map((c, j): Cause => {
      const path = `causes[${i}].causes[${j}]`;
      const cause = read(c, path, placed(kind.key, j + 1, path));
      const label = [cause.label, ...under(cause.causes, `${path}.causes`, 0)].join('\n');
      const height = label.split('\n').length * CAUSE_LINE + 12;
      const at = edge + (j ? FISH.between : 0) + height / 2;
      edge = at + height / 2;
      return { key: cause.key, label, width: Math.round(widthOf(host, label, CAUSE_SIZE) + 24), height, at };
    });
    const tall = causes.length ? edge + FISH.tail : FISH.bare;
    // Above the spine the first cause stands highest: read from the top down, as below it.
    if (i % 2 === 0) for (const c of causes) c.at = edge + FISH.near - c.at;
    const width = Math.round(Math.max(96, widthOf(host, kind.label, KIND_SIZE) + 40)), height = kind.label.split('\n').length * 24 + 20;
    const left = Math.max(tall * FISH.lean + width / 2, ...causes.map((c) => c.at * FISH.lean + FISH.twig + 8 + c.width));
    return { key: kind.key, label: kind.label, style: kind.style, causes, width, height, tall, left, right: Math.max(0, width / 2 - tall * FISH.lean), up: i % 2 === 0, joint: 0 };
  });

  // Along the spine: a pair of bones (one up, one down) meets it at one place, each pair clear of the last.
  let run = 0;
  for (let i = 0; i < bones.length; i += 2) {
    const pair = bones.slice(i, i + 2);
    run += Math.max(...pair.map((b) => b.left)) + (i ? FISH.pad : 0);
    for (const b of pair) b.joint = run;
    run += Math.max(...pair.map((b) => b.right));
  }
  const headWidth = Math.round(Math.max(150, widthOf(host, effect, 20) + 48)), headHeight = Math.max(70, effect.split('\n').length * 26 + 30);
  const headX = run + FISH.head;
  const above = Math.max(headHeight / 2, ...bones.filter((b) => b.up).map((b) => b.tall + b.height));
  // Where the whole goes: as written; else the effect stays where it is; else beside what is there.
  const headKey = joinedKey(name, 'effect') ?? `${name}.e`, spineKey = joinedKey(name, 'spine') ?? `${name}.s`;
  const headWas = host.keyed(headKey);
  const free = headWas ? null : freeOrigin(host);
  const ox = x0 ?? (headWas ? headWas.x - headX : free?.x ?? 0);
  const oy = (y0 !== undefined ? y0 + above : headWas ? headWas.y + headWas.height / 2 : (free?.y ?? 0) + above);
  const made: string[] = [headKey, spineKey];

  putBox(host, headKey, 'effect', { x: ox + headX, y: oy - headHeight / 2, width: headWidth, height: headHeight, label: effect, style: { strokeWidth: 4 } });
  // The spine: an arrow from the tail to the effect, tied to it.
  const spine: Point[] = [[Math.round(ox), Math.round(oy)], [Math.round(ox + headX - 4), Math.round(oy)]];
  const spineWas = host.keyed(spineKey);
  if (spineWas && isLinear(spineWas)) host.run({ op: 'update', id: spineKey, set: { points: spine } }, 'effect');
  else {
    if (spineWas) host.run({ op: 'delete', ids: [spineKey] }, 'effect');
    host.run({ op: 'create', element: { type: 'arrow', key: spineKey, points: spine, style: { strokeWidth: 4 }, endArrowhead: 'triangle' } }, 'effect');
  }
  host.run({ op: 'reconnect', id: spineKey, to: headKey, toSide: 'left' }, 'effect');
  const spineY = spine[0][1], spineShare = (x: number): number => Math.min(1, Math.max(0, Math.round(((x - spine[0][0]) / (spine[1][0] - spine[0][0] || 1)) * 10000) / 10000));
  for (const [i, bone] of bones.entries()) {
    const path = `causes[${i}]`, dir = bone.up ? -1 : 1;
    const hue = host.colors.length ? host.colors[i % host.colors.length] : undefined;
    const tipX = ox + bone.joint - bone.tall * FISH.lean, tipY = oy + dir * bone.tall;
    putBox(host, bone.key, path, { x: tipX - bone.width / 2, y: bone.up ? tipY - bone.height : tipY, width: bone.width, height: bone.height, label: bone.label, labelSize: KIND_SIZE, style: bone.style ?? (hue ? { preset: 'card', color: hue } : {}) });
    const boneKey = joinedKey(bone.key, 'bone');
    if (!boneKey) throw new KindError(`${path}: give it a shorter key`);
    const box = host.keyed(bone.key);
    const colour = hue && box && box.strokeColor !== 'transparent' ? { style: { strokeColor: box.strokeColor } } : {};
    putLine(host, boneKey, path, { from: bone.key, fromSide: bone.up ? 'bottom' : 'top', to: spineKey, toAt: spineShare(ox + bone.joint) }, { kind: 'line', route: 'straight', ...colour });
    made.push(bone.key, boneKey);
    // The bone as it will lie (a line made by connect is laid out when the operation ends): from its box's side to the spine.
    const from: Point = box ? [box.x + box.width / 2, bone.up ? box.y + box.height + 4 : box.y - 4] : [tipX, tipY];
    const to: Point = [ox + bone.joint, spineY];
    for (const [j, cause] of bone.causes.entries()) {
      const at = `${path}.causes[${j}]`, y = Math.round(oy + dir * cause.at);
      const along = (y - from[1]) / (to[1] - from[1] || 1);
      const right = from[0] + along * (to[0] - from[0]) - FISH.twig - 4;
      // Its height a whole number of px, so that its middle is the little bone's height.
      putBox(host, cause.key, at, { x: right - cause.width, y: y - cause.height / 2, width: cause.width, height: cause.height, label: cause.label, labelSize: CAUSE_SIZE, style: { strokeColor: 'transparent', backgroundColor: 'transparent' } });
      const twig = joinedKey(cause.key, 'line');
      if (!twig) throw new KindError(`${at}: give it a shorter key`);
      putLine(host, twig, at, { from: cause.key, fromSide: 'right', to: boneKey, toAt: Math.min(1, Math.max(0, Math.round(along * 10000) / 10000)) }, { kind: 'line', route: 'straight', ...colour });
      made.push(cause.key, twig);
    }
  }
  dropStale(host, before, made, 'fishbone');
  const { op: _op, ...spec } = raw;
  return { key: name, kind: 'fishbone', spec, made };
}
