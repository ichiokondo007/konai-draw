// Changing a flowchart text so that it says given contents, touching only the lines that must change: the
// comments, the blank lines, the order and the lines about looks (classDef, style) stay as the person wrote
// them. A line that holds several things (a --> b --> c, a & b --> c, statements parted by ;) is written
// again, one thing a line, only when a part of it changes. The result is read again and compared: when a text
// cannot be brought to the contents this way, it is written anew from them. Pure, no DOM.
// See docs/superpowers/specs/2026-12-22-mermaid-editor-design.md (3.2).
import type { SourceLine, SourceLink, SourceMention, SourceStatement } from './mermaid.ts';
import { diffFlow, flowOfText, linkToken, nodeToken, parentsOf, sameFlow, subgraphLine, writeFlow } from './mermaidFlow.ts';
import type { FlowEdge, FlowGroup, FlowModel, FlowNode } from './mermaidFlow.ts';

interface Entry {
  line: SourceLine;
  st: SourceStatement;
  /** The innermost subgraph open where the statement stands (a subgraph line: the one it is in; an end: the one it closes). */
  inside: string | null;
}
interface Doc { lines: string[]; source: SourceLine[]; flow: FlowModel; entries: Entry[] }
type FlowStatement = Extract<SourceStatement, { kind: 'flow' }>;
interface Piece { groups: SourceMention[][]; links: Pick<SourceLink, 'raw'>[] }

class Bail extends Error {}

function load(text: string): Doc {
  const read = flowOfText(text);
  if (!read.ok) throw new Bail(read.error);
  const entries: Entry[] = [];
  const open: string[] = [];
  for (const line of read.source) {
    for (const st of line.statements) {
      if (st.kind === 'end') entries.push({ line, st, inside: open.pop() ?? null });
      else {
        entries.push({ line, st, inside: open.at(-1) ?? null });
        if (st.kind === 'subgraph') open.push(st.key);
      }
    }
  }
  return { lines: text.split('\n'), source: read.source, flow: read.flow, entries };
}

/** The text with statements written anew (none: taken out) and lines put in before the line numbered `at`. Only the lines of changed statements are touched. */
function rebuild(doc: Doc, edits: ReadonlyMap<SourceStatement, string[]>, inserts: readonly { at: number; lines: string[] }[] = []): string {
  const starts = new Map(doc.source.map((l) => [l.first, l]));
  const out: string[] = [];
  for (let i = 1; i <= doc.lines.length; i++) {
    for (const ins of inserts) if (ins.at === i) out.push(...ins.lines);
    const line = starts.get(i);
    if (line && line.statements.some((st) => edits.has(st))) {
      for (const st of line.statements) for (const t of edits.get(st) ?? [st.text]) out.push(...t.split('\n').map((part) => `${line.indent}${part}`));
      i = line.last;
    } else out.push(doc.lines[i - 1]);
  }
  for (const ins of inserts) if (ins.at > doc.lines.length) out.push(...ins.lines);
  return out.join('\n');
}

/** Every line that holds several statements, written as one statement a line (before lines are moved or put between them). */
function apart(doc: Doc): Doc {
  const edits = new Map<SourceStatement, string[]>();
  for (const line of doc.source) if (line.statements.length > 1) edits.set(line.statements[0], [line.statements[0].text]);
  return edits.size ? load(rebuild(doc, edits)) : doc;
}

/** Where a line added at the top level goes (after the last statement), and how far in it is written. */
const endOf = (doc: Doc): number => (doc.source.at(-1)?.last ?? doc.lines.length) + 1;
const topIndent = (doc: Doc): string => doc.entries.find((e) => e.st.kind !== 'head' && e.inside === null && e.st.kind !== 'end')?.line.indent ?? '  ';
const blockOf = (doc: Doc, key: string): { start: Entry; end: Entry } | null => {
  const start = doc.entries.find((e) => e.st.kind === 'subgraph' && e.st.key === key);
  const end = doc.entries.find((e) => e.st.kind === 'end' && e.inside === key);
  return start && end ? { start, end } : null;
};
/** How far in the lines of a block are written: as its first line is, else two more than its subgraph line. */
const innerIndent = (doc: Doc, key: string, start: Entry): string => doc.entries.find((e) => e.inside === key && e.st.kind !== 'end')?.line.indent ?? `${start.line.indent}  `;

const flows = (doc: Doc): (Entry & { st: FlowStatement })[] => doc.entries.filter((e): e is Entry & { st: FlowStatement } => e.st.kind === 'flow');
const says = (st: FlowStatement, id: string): boolean => st.groups.some((g) => g.some((m) => m.id === id));
const bare = (id: string): SourceMention => ({ id, raw: id, defined: false });
const written = (p: Piece): string => p.groups.map((g, i) => `${i ? `${p.links[i - 1].raw} ` : ''}${g.map((m) => m.raw).join(' & ')}`).join(' ');

/**
 * The pieces a statement falls into, as statements. A piece that is only names (no link) keeps the names that
 * say something (a text, a shape, a class) or stand nowhere else in the text; nothing left, it goes.
 */
function emit(doc: Doc, st: SourceStatement, pieces: readonly Piece[]): string[] {
  const others = new Set<string>();
  for (const e of flows(doc)) if (e.st !== st) for (const g of e.st.groups) for (const m of g) others.add(m.id);
  for (const p of pieces) if (p.links.length) for (const g of p.groups) for (const m of g) others.add(m.id);
  const out: string[] = [];
  for (const p of pieces) {
    if (p.links.length) { out.push(written(p)); continue; }
    const kept = (p.groups[0] ?? []).filter((m) => {
      const keep = m.defined || m.cls !== undefined || !others.has(m.id);
      others.add(m.id);
      return keep;
    });
    if (kept.length) out.push(kept.map((m) => m.raw).join(' & '));
  }
  return out;
}

/** The lines about looks that name boxes (style, class, click), without `key`. */
function unnamed(doc: Doc, key: string, edits: Map<SourceStatement, string[]>): void {
  for (const e of doc.entries) {
    if (e.st.kind !== 'other') continue;
    const m = /^(style|class)\s+(\S+)(\s+.*)?$/.exec(e.st.text);
    if (m) {
      const ids = m[2].split(',');
      if (!ids.includes(key)) continue;
      const left = ids.filter((id) => id !== key && id !== '');
      edits.set(e.st, left.length ? [`${m[1]} ${left.join(',')}${m[3] ?? ''}`] : []);
    } else if (new RegExp(`^click\\s+${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(e.st.text)) edits.set(e.st, []);
  }
}

// ---- The changes, each on a text read anew ----

function removeNode(doc: Doc, key: string): string {
  const edits = new Map<SourceStatement, string[]>();
  for (const e of flows(doc)) {
    if (!says(e.st, key)) continue;
    const pieces: Piece[] = [];
    let cur: Piece = { groups: [], links: [] };
    e.st.groups.forEach((g, i) => {
      const left = g.filter((m) => m.id !== key);
      if (!left.length) { if (cur.groups.length) pieces.push(cur); cur = { groups: [], links: [] }; return; }
      if (cur.groups.length) cur.links.push(e.st.links[i - 1]);
      cur.groups.push(left);
    });
    if (cur.groups.length) pieces.push(cur);
    edits.set(e.st, emit(doc, e.st, pieces));
  }
  // A subgraph with nothing in it is a box: its two lines go.
  const block = blockOf(doc, key);
  if (block) { edits.set(block.start.st, []); edits.set(block.end.st, []); }
  unnamed(doc, key, edits);
  return rebuild(doc, edits);
}

/** The frame's two lines go; what was in it stays. */
function removeGroup(doc: Doc, key: string): string {
  const block = blockOf(doc, key);
  const edits = new Map<SourceStatement, string[]>();
  if (block) { edits.set(block.start.st, []); edits.set(block.end.st, []); }
  unnamed(doc, key, edits);
  return rebuild(doc, edits);
}

/** The statement and link that say the `n`th line from one box to another (counted as the reading counts them). */
function locate(doc: Doc, edge: Pick<FlowEdge, 'from' | 'to' | 'n'>): { st: FlowStatement; at: number; a: SourceMention; b: SourceMention } | null {
  let count = 0;
  for (const e of flows(doc)) {
    for (const [at, link] of e.st.links.entries()) {
      if (link.unseen) continue;
      for (const a of e.st.groups[at]) for (const b of e.st.groups[at + 1]) {
        if (a.id === b.id || a.id !== edge.from || b.id !== edge.to) continue;
        if (++count === edge.n) return { st: e.st, at, a, b };
      }
    }
  }
  return null;
}

/** A statement without one of its lines — or with that line written as `link`. */
function relinked(doc: Doc, found: NonNullable<ReturnType<typeof locate>>, link: string | null): string {
  const { st, at, a, b } = found;
  const G = st.groups, L = st.links;
  const left: Piece = { groups: G.slice(0, at + 1), links: L.slice(0, at) }, right: Piece = { groups: G.slice(at + 1), links: L.slice(at + 1) };
  let pieces: Piece[];
  if (G[at].length === 1 && G[at + 1].length === 1) {
    pieces = link === null ? [left, right] : [{ groups: G, links: L.map((l, i) => (i === at ? { raw: link } : l)) }];
  } else {
    // Several boxes on a side: the lines of this link one by one, the rest of the statement as it was.
    const middle: Piece[] = [];
    for (const x of G[at]) for (const y of G[at + 1]) {
      if (x.id === y.id) continue;
      const mine = x === a && y === b;
      if (mine && link === null) continue;
      middle.push({ groups: [[bare(x.id)], [bare(y.id)]], links: [mine && link !== null ? { raw: link } : L[at]] });
    }
    pieces = [left, ...middle, right];
  }
  return rebuild(doc, new Map([[st, emit(doc, st, pieces)]]));
}

function setNode(doc: Doc, node: FlowNode): string | null {
  let best: { st: FlowStatement; m: SourceMention } | null = null, first: { st: FlowStatement; m: SourceMention } | null = null;
  for (const e of flows(doc)) for (const g of e.st.groups) for (const m of g) {
    if (m.id !== node.key) continue;
    first ??= { st: e.st, m };
    if (m.defined) best = { st: e.st, m };
  }
  const at = best ?? first;
  if (!at) {
    // A subgraph with nothing in it, drawn as a box: its title is its text.
    const block = blockOf(doc, node.key);
    return block ? rebuild(doc, new Map([[block.start.st, [subgraphLine(node)]]])) : null;
  }
  const raw = `${nodeToken(node)}${at.m.cls === undefined ? '' : `:::${at.m.cls}`}`;
  const groups = at.st.groups.map((g) => g.map((m) => (m === at.m ? { ...m, raw } : m)));
  return rebuild(doc, new Map([[at.st, [written({ groups, links: at.st.links })]]]));
}

function addNode(given: Doc, node: FlowNode, parent: string | null): string {
  const doc = apart(given);
  const block = parent === null ? null : blockOf(doc, parent);
  if (block) return rebuild(doc, new Map(), [{ at: block.end.line.first, lines: [`${innerIndent(doc, parent ?? '', block.start)}${nodeToken(node)}`] }]);
  return rebuild(doc, new Map(), [{ at: endOf(doc), lines: [`${topIndent(doc)}${nodeToken(node)}`] }]);
}

function addEdge(doc: Doc, edge: FlowEdge, target: FlowModel): string {
  // An end the text does not name yet is written with its text and shape.
  const known = new Set([...doc.flow.nodes.map((n) => n.key), ...doc.flow.groups.map((g) => g.key)]);
  const token = (key: string): string => { const n = target.nodes.find((x) => x.key === key); return n && !known.has(key) ? nodeToken(n) : key; };
  return rebuild(doc, new Map(), [{ at: endOf(doc), lines: [`${topIndent(doc)}${token(edge.from)} ${linkToken(edge)} ${token(edge.to)}`] }]);
}

function addGroup(given: Doc, group: FlowGroup, target: FlowModel): string {
  const doc = apart(given);
  const indent = topIndent(doc);
  const known = new Set(doc.flow.nodes.map((n) => n.key));
  const members = group.members.map((m) => target.nodes.find((n) => n.key === m)).filter((n): n is FlowNode => !!n);
  // (The frames it holds are moved into it afterwards.)
  const lines = [`${indent}${subgraphLine(group)}`, ...members.map((n) => `${indent}  ${known.has(n.key) ? n.key : nodeToken(n)}`), `${indent}end`];
  return rebuild(doc, new Map(), [{ at: endOf(doc), lines }]);
}

/** The box `key` put into the frame `parent` (null: out of every frame). */
function moveNode(given: Doc, key: string, parent: string | null): string {
  const doc = apart(given);
  const edits = new Map<SourceStatement, string[]>();
  const inserts: { at: number; lines: string[] }[] = [];
  const parents = parentsOf(doc.flow);
  let token: string | null = null, stays = false, there = false;
  const out: string[] = [];
  for (const e of flows(doc)) {
    if (!says(e.st, key)) continue;
    if (e.inside === parent) { there = true; stays = true; continue; }
    if (e.inside === null) { stays = true; continue; }
    if (!e.st.links.length) {
      // A line of names: this one is taken off it.
      const mine = e.st.groups[0].find((m) => m.id === key);
      if (mine?.defined || mine?.cls !== undefined) token = mine.raw;
      const left = e.st.groups[0].filter((m) => m.id !== key);
      edits.set(e.st, left.length ? [left.map((m) => m.raw).join(' & ')] : []);
      continue;
    }
    // A line with links goes out of the frame whole; the other boxes it names stay in the frame by a line of their own.
    edits.set(e.st, []);
    out.push(e.st.text);
    stays = true;
    const block = blockOf(doc, e.inside);
    const names = [...new Set(e.st.groups.flat().map((m) => m.id))].filter((id) => id !== key && parents.get(id) === e.inside
      && !flows(doc).some((o) => o.st !== e.st && o.inside === e.inside && says(o.st, id)));
    if (block && names.length) inserts.push({ at: block.end.line.first, lines: names.map((id) => `${e.line.indent}${id}`) });
  }
  const top = topIndent(doc);
  if (out.length) inserts.push({ at: endOf(doc), lines: out.map((t) => `${top}${t}`) });
  const block = parent === null ? null : blockOf(doc, parent);
  if (block && !there) inserts.push({ at: block.end.line.first, lines: [`${innerIndent(doc, parent ?? '', block.start)}${token ?? key}`] });
  else if (!block && !stays) inserts.push({ at: endOf(doc), lines: [`${top}${token ?? key}`] });
  return rebuild(doc, edits, inserts);
}

/** The frame `key`, with all its lines, put into the frame `parent` (null: out of every frame). */
function moveGroup(given: Doc, key: string, parent: string | null): string | null {
  const doc = apart(given);
  const block = blockOf(doc, key);
  const into = parent === null ? null : blockOf(doc, parent);
  if (!block || (parent !== null && !into)) return null;
  const a = block.start.line.first, b = block.end.line.last;
  const at = into ? into.end.line.first : endOf(doc);
  if (at > a && at <= b) return null;
  const lines = [...doc.lines];
  const cut = lines.splice(a - 1, b - a + 1);
  lines.splice((at > b ? at - cut.length : at) - 1, 0, ...cut);
  return lines.join('\n');
}

/**
 * `text` changed so that it says `target`, line by line where it can; `rewritten` when it had to be written
 * anew from the contents (the person's comments and order are then lost).
 */
export function reconcileText(text: string, target: FlowModel): { text: string; rewritten: boolean } {
  let cur = text;
  const step = (change: (doc: Doc) => string | null): void => {
    const next = change(load(cur));
    if (next !== null) cur = next;
  };
  const diff = () => diffFlow(load(cur).flow, target);
  try {
    if (sameFlow(load(cur).flow, target)) return { text, rewritten: false };
    for (const e of diff().removedEdges) step((doc) => { const found = locate(doc, e); return found ? relinked(doc, found, null) : null; });
    for (const key of diff().removedNodes) step((doc) => removeNode(doc, key));
    for (const key of diff().removedGroups) step((doc) => removeGroup(doc, key));
    for (const g of diff().addedGroups) step((doc) => addGroup(doc, g, target));
    const parents = parentsOf(target);
    for (const n of diff().addedNodes) step((doc) => addNode(doc, n, parents.get(n.key) ?? null));
    // What stands in what: one move at a time, until the text says the frames as they are.
    const names = [...target.groups.map((g) => g.key), ...target.nodes.map((n) => n.key)];
    for (let turn = 0; turn < names.length * 2 + 4; turn++) {
      const doc = load(cur);
      const now = parentsOf(doc.flow);
      const wrong = names.find((k) => (now.get(k) ?? null) !== (parents.get(k) ?? null));
      if (wrong === undefined) break;
      const to = parents.get(wrong) ?? null;
      const next = target.groups.some((g) => g.key === wrong) ? moveGroup(doc, wrong, to) : moveNode(doc, wrong, to);
      if (next === null || next === cur) break;
      cur = next;
    }
    for (const c of diff().changedNodes) step((doc) => { const n = target.nodes.find((x) => x.key === c.key); return n ? setNode(doc, n) : null; });
    for (const c of diff().changedGroups) {
      if (c.label === undefined) continue;
      step((doc) => { const block = blockOf(doc, c.key); return block ? rebuild(doc, new Map([[block.start.st, [subgraphLine({ key: c.key, label: c.label ?? c.key })]]])) : null; });
    }
    for (const e of diff().addedEdges) step((doc) => addEdge(doc, e, target));
    for (const e of diff().changedEdges) step((doc) => { const found = locate(doc, e); return found ? relinked(doc, found, linkToken(e)) : null; });
    if (diff().direction !== undefined) step((doc) => {
      const head = doc.entries.find((e) => e.st.kind === 'head');
      return head ? rebuild(doc, new Map([[head.st, [`${/^\w+/.exec(head.st.text)?.[0] ?? 'flowchart'} ${target.direction}`]]])) : null;
    });
    if (sameFlow(load(cur).flow, target)) return { text: cur, rewritten: false };
  } catch (e) {
    if (!(e instanceof Bail)) throw e;
  }
  return { text: writeFlow(target), rewritten: true };
}
