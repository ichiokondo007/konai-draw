// The diagram operation: boxes (nodes), lines (edges) and frames (groups) said in one piece, by lasting keys.
// What a key does not name yet is made; what it names is changed in the fields written and nothing else;
// what is not named is left alone. Everything is done through the ordinary operations (create, update, label,
// connect, reconnect, group, ungroup, delete, move, layout), handed to the operations entry point one by one,
// so a drawing made here is the same as one made by hand. Pure, no DOM.
// See docs/superpowers/specs/2026-12-15-diagram-op-design.md.
import { FRAME_PADDING, LAYOUT_DIRECTIONS, MAX_LAYOUT_BOXES, MAX_LAYOUT_EDGES, frameTitleRoom, isCloud } from './autoLayout.ts';
import { isBindable, isLinear } from './bindings.ts';
import { LINE_HEIGHT } from './elements.ts';
import { DEFAULT_LABEL_SIZE, LABEL_PADDING } from './labels.ts';
import { normalizeAngle, outerBounds } from './rotate.ts';
import { isKey } from './scene.ts';
import { SHAPE_NAMES, boxShapeOf, isShapeName, shapeOf } from './shapes.ts';
import type { Box, DrawElement, ElementStyle, FlowDirection, Point, Size } from './types.ts';

/** An icon's long side inside a node's box, and the room between the box's edge, the icon and the label. */
export const NODE_ICON_SIZE = 48, NODE_ICON_PADDING = 12;
/** Room between boxes, and between ranks, when a diagram that moves nothing places a new box (as a layout's). */
const KEEP_NODESEP = 40, KEEP_RANKSEP = 60;

/** A diagram that cannot be: the message says where (nodes[2].style) and why. */
export class DiagramError extends Error {}

type Fields = Readonly<Record<string, unknown>>;
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);

/** What the diagram needs from the operations entry point. */
export interface DiagramHost {
  /** Apply one ordinary operation; a refusal is thrown with `path` before its reason. */
  run(op: Record<string, unknown>, path: string): void;
  /** The elements as they are now. */
  all(): readonly DrawElement[];
  /** The element with this key. */
  keyed(key: string): DrawElement | undefined;
  /** The element a name stands for: a ref of the list, an id, or a key. */
  resolve(name: string): DrawElement | undefined;
  /** A library picture's file and size, or why it cannot be had. */
  icon(id: string): { fileId: string; width: number; height: number } | string;
  /** A style as an operation writes it (colour names, presets), as element fields; refused with `path`. */
  style(raw: unknown, filled: boolean, path: string): Partial<ElementStyle>;
}

const NODE_FIELDS = ['key', 'label', 'shape', 'direction', 'style', 'icon', 'width', 'height', 'labelSize', 'fontSize', 'labelFont', 'fontFamily', 'font'];
const EDGE_FIELDS = ['from', 'to', 'key', 'label', 'style', 'kind', 'route', 'startArrowhead', 'endArrowhead', 'labelSize', 'fontSize', 'labelFont', 'fontFamily', 'font', 'via'];
const GROUP_FIELDS = ['key', 'label', 'members', 'style', 'shape'];
const DIAGRAM_FIELDS = ['op', 'nodes', 'edges', 'groups', 'layout', 'nodesep', 'ranksep', 'x', 'y'];

/**
 * The size and the font of a node's or an edge's text — labelSize or fontSize; labelFont, fontFamily or font —
 * beside its fields or in its style, as the fields an operation takes, and its style without them.
 */
function textSizeOf(entry: Fields): { textSize: Record<string, unknown>; style: unknown } {
  const st = entry.style;
  const inStyle = isFields(st) ? st.labelSize ?? st.fontSize : undefined;
  const fontInStyle = isFields(st) ? st.labelFont ?? st.fontFamily ?? st.font : undefined;
  const said = entry.labelSize ?? entry.fontSize ?? inStyle;
  const font = entry.labelFont ?? entry.fontFamily ?? entry.font ?? fontInStyle;
  let style: unknown = st;
  if (isFields(st) && (inStyle !== undefined || fontInStyle !== undefined)) { const { labelSize: _l, fontSize: _f, labelFont: _lf, fontFamily: _ff, font: _n, ...rest } = st; style = Object.keys(rest).length ? rest : undefined; }
  return { textSize: { ...(said === undefined ? {} : { labelSize: said }), ...(font === undefined ? {} : { labelFont: font }) }, style };
}

/** The entries of a list field, each an object with only the fields its kind takes. */
function entries(raw: Fields, name: string, allowed: readonly string[], kind: string): Fields[] {
  const v = raw[name];
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new DiagramError(`${name} must be a list`);
  const list: readonly unknown[] = v;
  return list.map((entry, i) => {
    if (!isFields(entry)) throw new DiagramError(`${name}[${i}] must be an object`);
    const extra = Object.keys(entry).find((k) => !allowed.includes(k));
    if (extra !== undefined) throw new DiagramError(`${name}[${i}].${extra}: not a field of ${kind}`);
    return entry;
  });
}

const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where a new box of this size goes when nothing else may move: under `under` (null: under everything, `all`;
 * both null: at 0, 0), `gap` below it, and moved right past each box of `taken` it would lie on.
 */
export function freePlace(size: Size, under: Box | null, all: Box | null, taken: readonly Box[], gap: number, beside: number): Point {
  const base = under ?? all;
  let x = base ? base.x : 0;
  const y = base ? base.y + base.height + gap : 0;
  for (let moved = true; moved;) {
    moved = false;
    for (const b of taken) {
      if (!overlaps({ x, y, width: size.width, height: size.height }, b)) continue;
      x = b.x + b.width + beside;
      moved = true;
    }
  }
  return [x, y];
}

/** The box round several boxes; null for none. */
function union(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

/** The picture that goes with a node's box: the one in the box's innermost group. */
function pictureOf(box: DrawElement, all: readonly DrawElement[]): DrawElement | undefined {
  const group = box.groupIds?.[0];
  return group === undefined ? undefined : all.find((el) => el.type === 'image' && el.groupIds?.[0] === group);
}

/**
 * Make or change what the diagram `raw` says, through `host`. Returns the keys it named and the direction it
 * laid the drawing out in (none when it moved nothing). `saved` is the direction the drawing was last given.
 */
export function applyDiagram(raw: Fields, host: DiagramHost, saved: FlowDirection | null): { keys: string[]; direction?: FlowDirection } {
  const extra = Object.keys(raw).find((k) => !DIAGRAM_FIELDS.includes(k));
  if (extra !== undefined) throw new DiagramError(`${extra}: not a field of a diagram`);
  const nodes = entries(raw, 'nodes', NODE_FIELDS, 'a node'), edges = entries(raw, 'edges', EDGE_FIELDS, 'an edge'), groups = entries(raw, 'groups', GROUP_FIELDS, 'a group');
  if (!nodes.length && !edges.length && !groups.length) throw new DiagramError('a diagram needs nodes, edges or groups (to lay out again what is drawn, name its boxes: nodes:[{key:"a"}, {key:"b"}])');
  if (nodes.length + groups.length > MAX_LAYOUT_BOXES) throw new DiagramError(`at most ${MAX_LAYOUT_BOXES} nodes and groups at once`);
  if (edges.length > MAX_LAYOUT_EDGES) throw new DiagramError(`at most ${MAX_LAYOUT_EDGES} edges at once`);
  const keep = raw.layout === 'keep';
  const written = raw.layout === undefined || keep ? undefined : LAYOUT_DIRECTIONS.find((d) => d === raw.layout);
  if (raw.layout !== undefined && !keep && !written) throw new DiagramError('layout must be TB, LR, BT, RL or keep');

  // The keys of this diagram's boxes and frames: good ones, each written once.
  const boxKeys = new Map<string, string>();
  const boxKey = (entry: Fields, path: string): string => {
    const key = entry.key;
    if (!isKey(key) || key.includes('>')) throw new DiagramError(`${path}: key must be 1 to 64 characters with no space and no >`);
    if (boxKeys.has(key)) throw new DiagramError(`${path}: key ${key} is written twice`);
    boxKeys.set(key, path);
    return key;
  };
  const nodeKeys = nodes.map((n, i) => boxKey(n, `nodes[${i}]`));
  const groupKeys = groups.map((g, i) => boxKey(g, `groups[${i}]`));
  const text = (v: unknown, path: string): string | undefined => {
    if (v !== undefined && typeof v !== 'string') throw new DiagramError(`${path} must be a text`);
    return v;
  };
  /** The element a key or id written in an edge or a group stands for. */
  const named = (name: unknown, path: string): DrawElement => {
    const el = typeof name === 'string' ? host.resolve(name) : undefined;
    if (!el) throw new DiagramError(`${path}: no element ${String(name)}`);
    return el;
  };
  const before = new Set(host.all().map((el) => el.id));
  const madeNodes: string[] = [];

  // ---- Boxes ----
  nodes.forEach((node, i) => {
    const path = `nodes[${i}]`, key = nodeKeys[i];
    const label = text(node.label, `${path}.label`);
    if (node.shape !== undefined && !isShapeName(node.shape)) throw new DiagramError(`${path}.shape must be one of ${SHAPE_NAMES.join(', ')}`);
    if (node.icon !== undefined && node.icon !== null && (typeof node.icon !== 'string' || !node.icon)) throw new DiagramError(`${path}.icon must be an icon id, or null for none`);
    const icon = typeof node.icon === 'string' ? node.icon : undefined;
    const { textSize, style: nodeStyle } = textSizeOf(node);
    const size: Record<string, unknown> = {};
    if (node.width !== undefined) size.width = node.width;
    if (node.height !== undefined) size.height = node.height;
    const there = host.keyed(key);
    if (!there) {
      if (icon !== undefined && node.shape !== undefined && node.shape !== 'rectangle') throw new DiagramError(`${path}: a node with an icon is a rectangle`);
      const labels = label ? { labels: { [icon === undefined ? 'center' : 'bottom']: label } } : {};
      host.run({ op: 'create', element: { type: node.shape ?? 'rectangle', x: 0, y: 0, key, ...labels, ...(node.direction === undefined ? {} : { direction: node.direction }), ...(nodeStyle === undefined ? {} : { style: nodeStyle }), ...size, ...textSize } }, nodeStyle === undefined ? path : `${path}.style`);
      if (icon !== undefined) addPicture(host, key, icon, path, size);
      madeNodes.push(key);
      return;
    }
    if (isLinear(there)) throw new DiagramError(`${path}: key ${key} names a ${there.type}, not a box`);
    const shape = there.type === 'rectangle' || there.type === 'ellipse' || there.type === 'diamond';
    if (!shape && (label !== undefined || node.shape !== undefined || node.icon !== undefined)) throw new DiagramError(`${path}: ${key} is a ${there.type}; only its style, its lines and its place are a diagram's`);
    if (node.shape !== undefined && node.shape !== shapeOf(there)) host.run({ op: 'update', id: there.id, set: { shape: node.shape } }, `${path}.shape`);
    // (A triangle's direction.)
    if (node.direction !== undefined) host.run({ op: 'update', id: there.id, set: { direction: node.direction } }, `${path}.direction`);
    const set: Record<string, unknown> = { ...(nodeStyle === undefined ? {} : host.style(nodeStyle, true, `${path}.style`)), ...size, ...textSize };
    if (Object.keys(set).length) host.run({ op: 'update', id: there.id, set }, path);
    // Its picture: put in, changed for another, or taken away; its text sits under a picture, else in the middle.
    const picture = pictureOf(there, host.all());
    let pictured = !!picture;
    if (node.icon !== undefined) {
      const now = host.keyed(key);
      if (icon !== undefined && now && shapeOf(now) !== 'rectangle') throw new DiagramError(`${path}: a node with an icon is a rectangle`);
      const file = icon === undefined ? undefined : host.icon(icon);
      if (typeof file === 'string') throw new DiagramError(`${path}.icon: ${file}`);
      const same = !!picture && picture.type === 'image' && !!file && picture.fileId === file.fileId;
      if (picture && !same) {
        host.run({ op: 'ungroup', ids: [there.groupIds?.[0]] }, path);
        host.run({ op: 'delete', ids: [picture.id] }, path);
        pictured = false;
      }
      if (icon !== undefined && !same) {
        addPicture(host, key, icon, path, size);
        pictured = true;
      }
    }
    const from = pictured ? 'center' : 'bottom', to = pictured ? 'bottom' : 'center';
    const el = host.keyed(key);
    const held = el && 'labels' in el ? el.labels : undefined;
    // A text left where it sat before a picture came or went moves to its new place.
    const carried = node.icon !== undefined ? held?.[from] : undefined;
    const want = label ?? carried;
    if (carried !== undefined) host.run({ op: 'label', id: there.id, slot: from, text: '' }, `${path}.label`);
    if (want !== undefined && want !== (carried === undefined ? held?.[to] : undefined)) host.run({ op: 'label', id: there.id, slot: to, text: want }, `${path}.label`);
  });

  // ---- Frames: checked whole first (what each holds, no ring), then made innermost first ----
  const members = groups.map((group, i) => {
    const list = group.members;
    if (!Array.isArray(list) || !list.length) throw new DiagramError(`groups[${i}].members must be a list of 1 or more keys`);
    const given: readonly unknown[] = list;
    return given.map((m) => (typeof m === 'string' ? m : String(m)));
  });
  const parentOf = new Map<string, string>();
  groups.forEach((_, i) => {
    for (const m of members[i]) {
      const other = parentOf.get(m);
      if (other !== undefined) throw new DiagramError(`groups[${i}]: ${m} is already in ${other}`);
      parentOf.set(m, groupKeys[i]);
    }
  });
  for (const key of groupKeys) {
    let at: string | undefined = key;
    for (let steps = 0; at !== undefined; at = parentOf.get(at)) if (++steps > groups.length + 1) throw new DiagramError('groups: a group cannot be inside itself');
  }
  /** How many frames deep a group's insides go: frames holding no frame of this diagram first. */
  const depth = (i: number): number => 1 + Math.max(0, ...members[i].map((m) => { const j = groupKeys.indexOf(m); return j < 0 ? 0 : depth(j); }));
  const order = groups.map((_, i) => i).sort((p, q) => depth(p) - depth(q) || p - q);

  // A diagram that moves nothing puts its new boxes down before the frames go round them.
  if (keep) placeNew(host, madeNodes, edges, raw);

  const framed = new Map<string, string[]>();
  for (const i of order) {
    const group = groups[i], path = `groups[${i}]`, key = groupKeys[i];
    const label = text(group.label, `${path}.label`);
    const ids = members[i].map((m) => named(m, path).id);
    const there = host.keyed(key);
    // shape "cloud": the frame is a cloud drawn round its members (its label at the top's middle).
    if (group.shape !== undefined && group.shape !== 'cloud' && group.shape !== 'rectangle') throw new DiagramError(`${path}.shape: a group is a rectangle (left out) or "cloud" (a cloud drawn round its members)`);
    const cloudy = there ? isCloud(there) : group.shape === 'cloud';
    const slot = cloudy ? 'top' : 'topLeft';
    if (!there) {
      host.run({ op: 'create', element: { type: cloudy ? 'freeshape' : 'rectangle', key, contains: ids, ...(label ? { labels: { [slot]: label } } : {}), ...(group.style === undefined ? {} : { style: group.style }) } }, group.style === undefined ? path : `${path}.style`);
    } else if (cloudy) {
      if (group.style !== undefined) host.run({ op: 'update', id: there.id, set: host.style(group.style, true, `${path}.style`) }, path);
      if (label !== undefined && label !== ('labels' in there ? there.labels?.top : undefined)) host.run({ op: 'label', id: there.id, slot, text: label }, `${path}.label`);
      // Moving nothing else, the cloud still goes round what it now holds.
      if (keep) host.run({ op: 'update', id: there.id, set: { contains: ids } }, path);
    } else {
      if ((there.type !== 'rectangle' && there.type !== 'ellipse') || boxShapeOf(there) || normalizeAngle(there.angle)) throw new DiagramError(`${path}: key ${key} names a ${shapeOf(there) ?? there.type} that cannot be a frame`);
      if (group.style !== undefined) host.run({ op: 'update', id: there.id, set: host.style(group.style, true, `${path}.style`) }, path);
      if (label !== undefined && label !== ('labels' in there ? there.labels?.topLeft : undefined)) host.run({ op: 'label', id: there.id, slot: 'topLeft', text: label }, `${path}.label`);
      // Moving nothing else, a frame still goes round what it now holds.
      if (keep) fitRound(host, key, ids, path);
    }
    framed.set(key, ids);
  }

  // ---- Lines ----
  const edgeKeys = new Set<string>();
  edges.forEach((edge, i) => {
    const path = `edges[${i}]`;
    if (typeof edge.from !== 'string' || typeof edge.to !== 'string') throw new DiagramError(`${path}: from and to must be keys`);
    const from = named(edge.from, path), to = named(edge.to, path);
    if (from.id === to.id) throw new DiagramError(`${path}: from and to must be two different boxes`);
    if (edge.key !== undefined && !isKey(edge.key)) throw new DiagramError(`${path}: key must be 1 to 64 characters with no space`);
    const key = typeof edge.key === 'string' ? edge.key : `${edge.from}>${edge.to}`;
    if (edgeKeys.has(key) || boxKeys.has(key)) throw new DiagramError(edge.key === undefined ? `${path}: a second line from ${edge.from} to ${edge.to} needs its own key` : `${path}: key ${key} is written twice`);
    edgeKeys.add(key);
    if (!isKey(key)) throw new DiagramError(`${path}: give this line a key (its ends' names together are too long for one)`);
    const label = text(edge.label, `${path}.label`);
    const looks: Record<string, unknown> = {};
    for (const k of ['route', 'startArrowhead', 'endArrowhead']) if (edge[k] !== undefined) looks[k] = edge[k];
    // via: the points a line is led through — only where the boxes stay (laid out again, the points would not fit).
    if (edge.via !== undefined && !keep) throw new DiagramError(`${path}.via: the boxes are laid out again, so points written now would not fit — give layout:"keep", or lead the line with reconnect afterwards`);
    const { textSize, style: edgeStyle } = textSizeOf(edge);
    Object.assign(looks, textSize);
    const there = host.keyed(key);
    if (!there) {
      host.run({ op: 'connect', from: from.id, to: to.id, key, ...(edge.kind === undefined ? {} : { kind: edge.kind }), ...(label ? { label } : {}), ...(edgeStyle === undefined ? {} : { style: edgeStyle }), ...looks, ...(edge.via === undefined ? {} : { via: edge.via }) }, path);
      return;
    }
    if (!isLinear(there)) throw new DiagramError(`${path}: key ${key} names a ${there.type}, not a line`);
    if (edge.kind !== undefined && edge.kind !== there.type) throw new DiagramError(`${path}.kind: a ${there.type} stays a ${there.type}; delete it and write the edge again`);
    if (there.startBinding?.elementId !== from.id || there.endBinding?.elementId !== to.id) host.run({ op: 'reconnect', id: there.id, from: from.id, to: to.id }, path);
    const set = { ...(edgeStyle === undefined ? {} : host.style(edgeStyle, false, `${path}.style`)), ...looks };
    if (Object.keys(set).length) host.run({ op: 'update', id: there.id, set }, path);
    if (label !== undefined && label !== (there.label ?? '')) host.run({ op: 'label', id: there.id, slot: 'line', text: label }, `${path}.label`);
    if (edge.via !== undefined) host.run({ op: 'reconnect', id: there.id, via: edge.via }, `${path}.via`);
  });

  const keys = [...nodeKeys, ...groupKeys, ...edgeKeys];
  if (keep) return { keys };

  // ---- Laid out again: every box with a key, in the direction written, else the one saved, else top to bottom ----
  const direction = written ?? saved ?? 'TB';
  const boxes = host.all().filter((el) => el.key !== undefined && isBindable(el));
  // What each frame holds: as this diagram says; a frame it does not name holds the keyed boxes standing in it
  // (they were there before, so where they stand tells) that this diagram puts in no frame.
  const frames: Record<string, string[]> = {};
  for (const [key, ids] of framed) {
    const frame = host.keyed(key);
    if (frame) frames[frame.id] = ids;
  }
  const placed = new Set([...framed.values()].flat());
  const standing = boxes.filter((el) => before.has(el.id));
  const canHold = standing.filter((el) => (((el.type === 'rectangle' || el.type === 'ellipse') && !boxShapeOf(el)) || isCloud(el)) && !normalizeAngle(el.angle) && frames[el.id] === undefined);
  for (const el of standing) {
    if (placed.has(el.id)) continue;
    const mine = outerBounds(el);
    let holder: DrawElement | undefined;
    for (const f of canHold) {
      const b = outerBounds(f);
      if (f.id === el.id || !holds(b, mine) || holds(mine, b)) continue;
      if (!holder || b.width * b.height < outerBounds(holder).width * outerBounds(holder).height) holder = f;
    }
    // Only a frame this diagram does not name is read from places.
    if (holder) (frames[holder.id] ??= []).push(el.id);
  }
  // Standing frames named by this diagram may be held, by place, by a frame it does not name: that is found above
  // too, since a named frame is one of the boxes standing. A box alone needs no laying out.
  if (boxes.length >= 2) {
    const sizes: Record<string, unknown> = {};
    for (const k of ['nodesep', 'ranksep', 'x', 'y']) if (raw[k] !== undefined) sizes[k] = raw[k];
    // With no place written, the layout starts from the least x and y of its boxes. A new box is made at 0, 0
    // (and a new frame round it), which would pull a diagram standing elsewhere towards 0, 0: so when this
    // diagram made a box, the place is the corner of the boxes that stood here before (a frame's top as the
    // layout counts it: a whole px above what it holds).
    const made = boxes.some((el) => !before.has(el.id));
    if (made && standing.length && raw.x === undefined && raw.y === undefined) {
      const tops = standing.map((el) => {
        const room = frames[el.id]?.length ? frameTitleRoom(el) : 0;
        return outerBounds(el).y - (Math.ceil(room) - room);
      });
      sizes.x = Math.min(...standing.map((el) => outerBounds(el).x));
      sizes.y = Math.min(...tops);
    }
    host.run({ op: 'layout', ids: boxes.map((el) => el.id), direction, frames, ...sizes }, 'layout');
  }
  return { keys, direction };
}

/** A node's picture put in its box: the box made big enough, the picture at its top middle, the two one group. */
function addPicture(host: DiagramHost, key: string, icon: string, path: string, given: Fields): void {
  const file = host.icon(icon);
  if (typeof file === 'string') throw new DiagramError(`${path}.icon: ${file}`);
  const box = host.keyed(key);
  if (!box) return;
  const scale = NODE_ICON_SIZE / Math.max(file.width, file.height);
  const width = file.width * scale, height = file.height * scale;
  // Room for the picture, and under it for the box's text (the smaller side text) when it has one.
  const labelled = 'labels' in box && box.labels?.bottom !== undefined;
  const lines = labelled && 'labels' in box ? (box.labels?.bottom ?? '').split('\n').length : 0;
  const size = ('labelSize' in box && box.labelSize ? box.labelSize : DEFAULT_LABEL_SIZE) * 0.7;
  const needW = width + 2 * NODE_ICON_PADDING, needH = Math.ceil(NODE_ICON_PADDING + height + (lines ? lines * size * LINE_HEIGHT + 2 * LABEL_PADDING : NODE_ICON_PADDING));
  const grow: Record<string, unknown> = {};
  if (given.width === undefined && box.width < needW) grow.width = needW;
  if (given.height === undefined && box.height < needH) grow.height = needH;
  if (Object.keys(grow).length) host.run({ op: 'update', id: box.id, set: grow }, path);
  // A group left with the box alone in it (its picture was deleted by hand) is taken apart first.
  const alone = box.groupIds?.[0];
  if (alone !== undefined && host.all().filter((el) => el.groupIds?.includes(alone)).length === 1) host.run({ op: 'ungroup', ids: [alone] }, path);
  const sized = host.keyed(key) ?? box;
  host.run({ op: 'create', element: { type: 'image', icon, x: sized.x + (sized.width - width) / 2, y: sized.y + NODE_ICON_PADDING, width, height } }, `${path}.icon`);
  const picture = host.all().at(-1);
  if (picture) host.run({ op: 'group', ids: [sized.id, picture.id] }, path);
}

/** A frame that is there already, put round what it now holds (the room a frame made with contains has). */
function fitRound(host: DiagramHost, key: string, ids: readonly string[], path: string): void {
  const frame = host.keyed(key);
  const all = host.all();
  const box = union(ids.map((id) => all.find((el) => el.id === id)).filter((el): el is DrawElement => !!el).map((el) => outerBounds(el)));
  if (!frame || !box) return;
  const title = frameTitleRoom(frame);
  const to = { x: box.x - FRAME_PADDING, y: box.y - FRAME_PADDING - title, width: box.width + 2 * FRAME_PADDING, height: box.height + 2 * FRAME_PADDING + title };
  // It only grows: what a person made roomier stays so.
  const now = outerBounds(frame);
  const grown = union([now, to]);
  if (!grown || holds(now, to)) return;
  host.run({ op: 'update', id: frame.id, set: grown }, path);
}

/** New boxes put down where there is room, nothing else moved: under the box each is joined to, else under everything. */
function placeNew(host: DiagramHost, made: readonly string[], edges: readonly Fields[], raw: Fields): void {
  const gap = typeof raw.ranksep === 'number' && raw.ranksep >= 0 ? raw.ranksep : KEEP_RANKSEP;
  const beside = typeof raw.nodesep === 'number' && raw.nodesep >= 0 ? raw.nodesep : KEEP_NODESEP;
  const fresh = new Set(made);
  const placed: Box[] = [];
  for (const key of made) {
    const box = host.keyed(key);
    if (!box) continue;
    const all = host.all();
    const unit = box.groupIds?.length ? all.filter((el) => el.groupIds?.[0] === box.groupIds?.[0]) : [box];
    const mine = new Set(unit.map((el) => el.id));
    // The box it is joined to that stood here before: the other end of its first such edge.
    let under: Box | null = null;
    for (const edge of edges) {
      const other = edge.from === key ? edge.to : edge.to === key ? edge.from : undefined;
      if (typeof other !== 'string' || fresh.has(other)) continue;
      const el = host.resolve(other);
      if (el) { under = outerBounds(el); break; }
    }
    const others = all.filter((el) => !mine.has(el.id) && !isLinear(el) && !(el.key !== undefined && fresh.has(el.key)) && !unitOfFresh(el, all, fresh));
    const taken = [...others.filter(isBindable).map((el) => outerBounds(el)), ...placed];
    const size = outerBounds(box);
    const [x, y] = freePlace(size, under, union(others.map((el) => outerBounds(el))), taken, gap, beside);
    if (x !== size.x || y !== size.y) host.run({ op: 'move', ids: [...mine], dx: x - size.x, dy: y - size.y }, 'layout');
    placed.push({ ...size, x, y });
  }
}

/** Whether an element is the picture of a box made in this diagram (it moves with its box). */
function unitOfFresh(el: DrawElement, all: readonly DrawElement[], fresh: ReadonlySet<string>): boolean {
  const group = el.groupIds?.[0];
  return group !== undefined && all.some((o) => o.groupIds?.[0] === group && o.key !== undefined && fresh.has(o.key));
}
