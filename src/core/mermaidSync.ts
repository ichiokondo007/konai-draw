// Keeping a flowchart text and a drawing alike, three ways: from what both said when they were last alike
// (the base), what the text changed since goes to the drawing as operations, and what the drawing changed since
// goes into the text (mermaidPatch.ts). What the text no longer names is not deleted from the drawing: it is
// listed, for the person to delete or to write back. A name typed again is a new name for the same element.
// Where both changed the same thing, the text's change stands. Pure, no DOM.
// See docs/superpowers/specs/2026-12-22-mermaid-editor-design.md (3).
import { applyDiff, diffFlow, edgeName, emptyDiff, emptyFlow, flowOfText, isEmptyDiff, parentsOf, renamed, writeFlow } from './mermaidFlow.ts';
import type { DrawingFlow, FlowDiff, FlowEdge, FlowModel, FlowShape } from './mermaidFlow.ts';
import { reconcileText } from './mermaidPatch.ts';
import type { FlowDirection } from './types.ts';

type Op = Record<string, unknown>;
/** What the text and the drawing said when they were last made alike. */
export interface SyncBase {
  text: FlowModel; drawing: FlowModel;
  /** The names the text was seen to do without (what was listed as not in the text): coming back into the drawing (an undo), they are listed again, not written. */
  aside?: readonly string[];
}
/** Something of the drawing the text does not name: a box, a frame, or a line between two boxes the text names. */
export interface Leftover { kind: 'node' | 'group' | 'edge'; name: string; label: string; id: string }

export interface SyncOptions {
  /** When the text's change makes or changes something, lay the boxes out again (else nothing moves: new boxes go under what they are joined to). */
  arrange?: boolean;
  /** Lay the boxes out again now, whatever changed. */
  relayout?: boolean;
  /** Where a drawing's first flowchart goes. */
  origin?: { x: number; y: number } | null;
}
export type SyncOutcome =
  | { ok: false; why: 'unreadable'; error: string; line: number }
  | { ok: false; why: 'refused'; error: string }
  | {
    ok: true; text: string; base: SyncBase;
    /** Made and changed in the drawing from the text; whether the text was changed from the drawing, and whether it had to be written anew. */
    added: number; changed: number; applied: boolean; wrote: boolean; rewritten: boolean;
    /** The boxes were laid out again. */
    arranged: boolean;
    leftovers: Leftover[];
    /** Boxes that stand in another frame in the drawing than the text says (nothing was moved). */
    misplaced: string[];
    notes: string[];
  };

/** A blank text says nothing (no flowchart yet): not an error. */
export function readFlowText(text: string, direction: FlowDirection): ReturnType<typeof flowOfText> {
  return text.trim() === '' ? { ok: true, flow: emptyFlow(direction), source: [], notes: [] } : flowOfText(text);
}

const shapeFields = (shape: FlowShape): Op => (shape === 'rounded' ? { shape: 'rectangle', style: { rounded: true } } : { shape });
const looks = (n: { fill?: string; stroke?: string }): Op => ({
  ...(n.fill === undefined ? {} : n.fill === 'transparent' ? { backgroundColor: 'transparent' } : { backgroundColor: n.fill, fillStyle: 'solid' }),
  ...(n.stroke === undefined ? {} : { strokeColor: n.stroke }),
});
const withStyle = (entry: Op, style: Op): Op => (Object.keys(style).length ? { ...entry, style: { ...(entry.style as Op | undefined), ...style } } : entry);

/** A box of the text taken away and another put in, in its place: its text and shape alike, its lines the same. */
function renameOf(base: FlowModel, now: FlowModel, d: FlowDiff, drawing: DrawingFlow): [string, string] | null {
  if (d.removedNodes.length !== 1 || d.addedNodes.length !== 1) return null;
  const from = d.removedNodes[0], to = d.addedNodes[0];
  const was = base.nodes.find((n) => n.key === from);
  if (!was || !drawing.ids.has(from) || drawing.ids.has(to.key) || !drawing.flow.nodes.some((n) => n.key === from)) return null;
  if (was.shape !== to.shape || !(was.label === to.label || (was.label === from && to.label === to.key))) return null;
  const print = (e: FlowEdge, self: string): string => `${e.from === self ? '*' : e.from}>${e.to === self ? '*' : e.to}#${e.n}:${e.label}:${e.line}${e.dashed}${e.thick}${e.both}`;
  const before = base.edges.filter((e) => e.from === from || e.to === from).map((e) => print(e, from)).sort();
  const after = now.edges.filter((e) => e.from === to.key || e.to === to.key).map((e) => print(e, to.key)).sort();
  return before.length === after.length && before.every((p, i) => p === after[i]) ? [from, to.key] : null;
}

interface Plan { ops: Op[]; added: number; changed: number; base: SyncBase; drawDiff: FlowDiff; arranged: boolean }

/** The operations that take what the text changed (from `base.text` to `now`) into the drawing, and what the drawing changed that goes into the text. */
function plan(given: SyncBase, now: FlowModel, drawing: DrawingFlow, options: SyncOptions): Plan {
  let base = given, D = drawing.flow;
  const ids = new Map(drawing.ids), lineKeys = new Map(drawing.lineKeys);
  const ops: Op[] = [], nodes: Op[] = [], edges: Op[] = [], groups: Op[] = [], before: Op[] = [];
  let added = 0, changed = 0;
  let textDiff = diffFlow(base.text, now, true);

  // A name typed again: the same element under its new name.
  const rename = renameOf(base.text, now, textDiff, drawing);
  const keyed = new Set<string>();
  if (rename) {
    const [from, to] = rename;
    const id = ids.get(from);
    if (id !== undefined) {
      before.push({ op: 'update', id, set: { key: to } });
      keyed.add(id);
      ids.delete(from);
      ids.set(to, id);
      // Its words were its name: they follow.
      const shown = D.nodes.find((n) => n.key === from)?.label;
      if (shown === from) nodes.push({ key: to, label: to });
      base = { text: renamed(base.text, from, to), drawing: renamed(base.drawing, from, to) };
      D = renamed(D, from, to);
      for (const [name, key] of [...lineKeys]) {
        const [pair, n] = name.split('#');
        const [a, b] = pair.split('>');
        if (a !== from && b !== from) continue;
        lineKeys.delete(name);
        lineKeys.set(`${a === from ? to : a}>${b === from ? to : b}${n ? `#${n}` : ''}`, key);
      }
      textDiff = diffFlow(base.text, now, true);
      changed++;
    }
  }

  // What the drawing changed since the base — less what the text changed too (the text's change stands).
  const drawDiff = diffFlow(base.drawing, D);
  const touchedNodes = new Set([...textDiff.changedNodes.map((c) => c.key), ...textDiff.removedNodes]);
  const touchedEdges = new Set([...textDiff.changedEdges, ...textDiff.removedEdges].map(edgeName));
  const touchedGroups = new Set([...textDiff.changedGroups.map((c) => c.key), ...textDiff.removedGroups]);
  drawDiff.changedNodes = drawDiff.changedNodes.filter((c) => !touchedNodes.has(c.key));
  drawDiff.changedEdges = drawDiff.changedEdges.filter((e) => !touchedEdges.has(edgeName(e)));
  drawDiff.changedGroups = drawDiff.changedGroups.filter((c) => !touchedGroups.has(c.key));
  // What the text did without stays out of it, however it came back into the drawing.
  const aside = new Set(given.aside ?? []);
  if (aside.size) {
    drawDiff.addedNodes = drawDiff.addedNodes.filter((n) => !aside.has(n.key));
    drawDiff.addedGroups = drawDiff.addedGroups.filter((g) => !aside.has(g.key));
    drawDiff.addedEdges = drawDiff.addedEdges.filter((e) => !aside.has(edgeName(e)) && !aside.has(e.from) && !aside.has(e.to));
  }
  // A direction the text wrote stands; the drawing's own (the last layout's) is not the text's to follow.
  delete drawDiff.direction;

  const inDrawing = new Map<string, 'node' | 'group'>([...D.nodes.map((n): [string, 'node'] => [n.key, 'node']), ...D.groups.map((g): [string, 'group'] => [g.key, 'group'])]);
  const making = new Set<string>();

  // ---- Boxes ----
  for (const n of textDiff.addedNodes) {
    const there = inDrawing.get(n.key);
    if (there === 'group') continue;
    if (there === 'node') {
      // Named again in the text: the element that is there, with what the text writes of it.
      const has = D.nodes.find((x) => x.key === n.key);
      const entry: Op = { key: n.key, ...(n.label !== n.key && has?.label !== n.label ? { label: n.label } : {}), ...(n.shape !== 'rectangle' && n.shape !== has?.shape ? shapeFields(n.shape) : {}) };
      if (Object.keys(entry).length > 1) { nodes.push(entry); changed++; }
      continue;
    }
    nodes.push(withStyle({ key: n.key, label: n.label, ...(n.shape === 'rectangle' ? {} : shapeFields(n.shape)) }, looks(n)));
    making.add(n.key);
    added++;
  }
  for (const c of textDiff.changedNodes) {
    if (inDrawing.get(c.key) !== 'node') continue;
    nodes.push(withStyle({ key: c.key, ...(c.label === undefined ? {} : { label: c.label }), ...(c.shape === undefined ? {} : shapeFields(c.shape)) }, looks(c)));
    changed++;
  }

  // ---- Frames ----
  const standing = (key: string): boolean => inDrawing.has(key) || making.has(key);
  const newGroups = textDiff.addedGroups.filter((g) => inDrawing.get(g.key) !== 'group');
  // A frame can be made when something stands in it (a frame holding only frames: when one of those can be made).
  const makeable = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const g of newGroups) {
      if (makeable.has(g.key) || !g.members.some((m) => standing(m) || makeable.has(m))) continue;
      makeable.add(g.key);
      grew = true;
    }
  }
  const members = (list: readonly string[]): string[] => list.filter((m) => standing(m) || makeable.has(m));
  for (const g of newGroups) {
    if (!makeable.has(g.key)) continue;
    groups.push({ key: g.key, label: g.label, members: members(g.members) });
    if (!inDrawing.has(g.key)) added++; else changed++;
  }
  for (const c of textDiff.changedGroups) {
    if (inDrawing.get(c.key) !== 'group') continue;
    const held = c.members === undefined ? [] : members(c.members);
    if (held.length) groups.push({ key: c.key, members: held });
    if (c.label !== undefined) before.push({ op: 'label', id: c.key, slot: drawing.clouds.has(c.key) ? 'top' : 'topLeft', text: c.label });
    changed++;
  }

  // ---- Lines ----
  const taken = new Set([...lineKeys.values(), ...ids.keys()]);
  const freeKey = (e: FlowEdge): string => {
    let key = `${e.from}>${e.to}`;
    for (let i = 2; taken.has(key) || key.length > 64; i++) key = key.length > 64 ? `e${i}` : `${e.from}>${e.to}#${i}`;
    taken.add(key);
    return key;
  };
  const style = (e: FlowEdge): Op => ({ ...(e.dashed ? { strokeStyle: 'dashed' } : {}), ...(e.thick ? { strokeWidth: 4 } : {}) });
  const fresh = (e: FlowEdge): void => {
    if (!(standing(e.from) || makeable.has(e.from)) || !(standing(e.to) || makeable.has(e.to))) return;
    edges.push(withStyle({ from: e.from, to: e.to, key: freeKey(e), ...(e.label ? { label: e.label } : {}), ...(e.line ? { kind: 'line' } : {}), ...(e.both && !e.line ? { startArrowhead: 'arrow' } : {}) }, style(e)));
    added++;
  };
  const drawn = (e: FlowEdge): FlowEdge | undefined => D.edges.find((x) => edgeName(x) === edgeName(e));
  for (const e of textDiff.addedEdges) {
    const has = drawn(e), key = lineKeys.get(edgeName(e));
    if (!has || key === undefined) { fresh(e); continue; }
    if (e.label && e.label !== has.label) { edges.push({ from: e.from, to: e.to, key, label: e.label }); changed++; }
  }
  for (const e of textDiff.changedEdges) {
    const has = drawn(e), key = lineKeys.get(edgeName(e));
    if (!has || key === undefined) { fresh(e); continue; }
    const was = base.text.edges.find((x) => edgeName(x) === edgeName(e));
    changed++;
    if (was && was.line !== e.line) {
      // A line stays a line and an arrow an arrow: the other kind is a new element.
      before.push({ op: 'delete', ids: [lineKeys.get(edgeName(e))] });
      taken.delete(key);
      fresh(e);
      added--;
      continue;
    }
    const entry: Op = { from: e.from, to: e.to, key };
    if (!was || was.label !== e.label) entry.label = e.label;
    if (!was || was.both !== e.both) entry.startArrowhead = e.both ? 'arrow' : null;
    edges.push(withStyle(entry, { ...(!was || was.dashed !== e.dashed ? { strokeStyle: e.dashed ? 'dashed' : 'solid' } : {}), ...(!was || was.thick !== e.thick ? { strokeWidth: e.thick ? 4 : 2 } : {}) }));
  }

  // ---- As one list ----
  const first = !D.nodes.length && !D.groups.length;
  const any = nodes.length || edges.length || groups.length;
  const asked = options.relayout === true || textDiff.direction !== undefined;
  const again = asked || first || (options.arrange === true && !!any);
  if (!any && asked && D.nodes.length) nodes.push({ key: D.nodes[0].key });
  if (nodes.length || edges.length || groups.length) {
    ops.push({ op: 'diagram', layout: again ? now.direction : 'keep', ...(nodes.length ? { nodes } : {}), ...(edges.length ? { edges } : {}), ...(groups.length ? { groups } : {}), ...(first && options.origin ? { x: options.origin.x, y: options.origin.y } : {}) });
  }
  if (before.length || ops.length) {
    // What has no key yet is given its name first: the operations name elements by key.
    const keys = [...drawing.unkeyed].filter(([, id]) => !keyed.has(id)).map(([name, id]): Op => ({ op: 'update', id, set: { key: name } }));
    return { ops: [...keys, ...before, ...ops], added, changed, base, drawDiff, arranged: again && ops.length > 0 };
  }
  return { ops: [], added, changed, base, drawDiff, arranged: false };
}

/** What the drawing holds that the text does not name, and the boxes that stand in another frame than the text says. */
export function compare(text: FlowModel, drawing: DrawingFlow): { leftovers: Leftover[]; misplaced: string[] } {
  const named = new Set([...text.nodes.map((n) => n.key), ...text.groups.map((g) => g.key)]);
  const leftovers: Leftover[] = [];
  const D = drawing.flow;
  for (const n of D.nodes) if (!named.has(n.key)) leftovers.push({ kind: 'node', name: n.key, label: n.label, id: drawing.ids.get(n.key) ?? '' });
  for (const g of D.groups) if (!named.has(g.key)) leftovers.push({ kind: 'group', name: g.key, label: g.label, id: drawing.ids.get(g.key) ?? '' });
  const count = new Map<string, number>();
  for (const e of text.edges) count.set(`${e.from}>${e.to}`, (count.get(`${e.from}>${e.to}`) ?? 0) + 1);
  for (const e of D.edges) {
    if (!named.has(e.from) || !named.has(e.to) || e.n <= (count.get(`${e.from}>${e.to}`) ?? 0)) continue;
    leftovers.push({ kind: 'edge', name: edgeName(e), label: `${e.from} → ${e.to}`, id: drawing.lines.get(edgeName(e)) ?? '' });
  }
  // The frame a box stands in, in the drawing: the nearest one the text names.
  const drawnIn = parentsOf(D), writtenIn = parentsOf(text);
  const frameOf = (key: string): string | null => {
    let at = drawnIn.get(key);
    for (let steps = 0; at !== undefined && !named.has(at) && steps < 100; steps++) at = drawnIn.get(at);
    return at ?? null;
  };
  const misplaced = [...named].filter((k) => drawing.ids.has(k) && frameOf(k) !== (writtenIn.get(k) ?? null));
  return { leftovers: leftovers.filter((l) => l.id !== ''), misplaced };
}

/**
 * One step of keeping the two alike. `drawing` reads the drawing as it is (called again after `apply`);
 * `apply` hands operations to the drawing as one undo step and gives a refusal's words, or null.
 */
export function syncFlow(base: SyncBase, text: string, drawing: () => DrawingFlow, apply: (ops: Op[]) => string | null, options: SyncOptions = {}): SyncOutcome {
  const read = readFlowText(text, base.text.direction);
  if (!read.ok) return { ok: false, why: 'unreadable', error: read.error, line: read.line };
  const p = plan(base, read.flow, drawing(), options);
  if (p.ops.length) {
    const refused = apply(p.ops);
    if (refused !== null) return { ok: false, why: 'refused', error: refused };
  }
  const after = drawing();
  let next = text, rewritten = false, nextFlow = read.flow;
  if (!isEmptyDiff(p.drawDiff)) {
    let target = applyDiff(read.flow, p.drawDiff);
    // The first lines drawn by hand in a drawing never laid out: the text's direction is the way they run.
    if (!after.told && !read.flow.edges.length && p.drawDiff.addedEdges.length) target = { ...target, direction: after.flow.direction };
    // A blank text is begun from the drawing.
    const done = reconcileText(text.trim() === '' ? `flowchart ${after.flow.direction}\n` : text, text.trim() === '' ? { ...target, direction: after.flow.direction } : target);
    next = done.text;
    rewritten = done.rewritten && text.trim() !== '';
    const again = flowOfText(next);
    nextFlow = again.ok ? again.flow : target;
  }
  const found = compare(nextFlow, after);
  const inText = new Set([...nextFlow.nodes.map((n) => n.key), ...nextFlow.groups.map((g) => g.key), ...nextFlow.edges.map(edgeName)]);
  const aside = [...new Set([...(base.aside ?? []), ...found.leftovers.map((l) => l.name)])].filter((name) => !inText.has(name));
  return {
    ok: true, text: next, base: { text: nextFlow, drawing: after.flow, ...(aside.length ? { aside } : {}) }, added: p.added, changed: p.changed, applied: p.ops.length > 0, arranged: p.arranged, wrote: next !== text, rewritten,
    ...found, notes: read.notes,
  };
}

/** The text with something the drawing holds written back into it (a box, a frame with what stands in it, a line). */
export function writeBack(text: string, drawing: DrawingFlow, left: Leftover): string {
  const read = readFlowText(text, drawing.flow.direction);
  if (!read.ok) return text;
  const D = drawing.flow, d = emptyDiff();
  const named = new Set([...read.flow.nodes.map((n) => n.key), ...read.flow.groups.map((g) => g.key)]);
  if (left.kind === 'node') {
    const n = D.nodes.find((x) => x.key === left.name);
    if (n) d.addedNodes.push(n);
  } else if (left.kind === 'group') {
    // A frame comes with what stands in it.
    const bring = (key: string): void => {
      const g = D.groups.find((x) => x.key === key);
      if (!g) { const n = D.nodes.find((x) => x.key === key); if (n && !named.has(key)) d.addedNodes.push(n); return; }
      if (!named.has(key)) d.addedGroups.push(g);
      for (const m of g.members) bring(m);
    };
    bring(left.name);
  } else {
    const e = D.edges.find((x) => edgeName(x) === left.name);
    if (e) d.addedEdges.push({ ...e, n: read.flow.edges.filter((x) => x.from === e.from && x.to === e.to).length + 1 });
  }
  if (isEmptyDiff(d)) return text;
  const blank = text.trim() === '';
  return reconcileText(blank ? `flowchart ${D.direction}\n` : text, applyDiff(blank ? emptyFlow(D.direction) : read.flow, d)).text;
}

/** Where a pane starts from a drawing: its flowchart as a text (none: an empty text), and the base that goes with it. */
export function startFlow(drawing: DrawingFlow): { text: string; base: SyncBase } {
  const D = drawing.flow;
  if (!D.nodes.length && !D.groups.length) return { text: '', base: { text: emptyFlow(D.direction), drawing: D } };
  const text = writeFlow(D);
  const read = flowOfText(text);
  return { text, base: { text: read.ok ? read.flow : D, drawing: D } };
}
