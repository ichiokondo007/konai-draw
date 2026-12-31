// Mermaid texts that are not flowcharts but one of the diagram kinds (kinds.ts): a sequenceDiagram, an erDiagram
// and a mindmap are read into that kind's operation — the mermaid operation then hands it on, so the text is
// drawn as the kind draws it. Only what the kinds draw is read; the rest (notes, loops, activations, classes,
// icons) is left out and said. Pure, no DOM.

type Op = Record<string, unknown>;
export type MermaidKindResult = { ok: true; op: Op; notes: string[]; names?: [string, string][] } | { ok: false; error: string };

const HEAD = /^(sequenceDiagram|erDiagram|mindmap)\s*$/;
/** A name as a key: its spaces and what a key cannot hold closed up. */
const keyOf = (name: string): string => name.trim().replace(/[\s>]+/g, '_').slice(0, 64) || 'x';
const unquote = (s: string): string => s.trim().replace(/^"(.*)"$/, '$1').replace(/<br\s*\/?>/gi, '\n');

interface Line { n: number; indent: number; text: string }
/** The lines that say something, with their numbers and indents; the first of them when it names a kind. */
function linesOf(text: string): { kind: string; lines: Line[] } | null {
  const lines: Line[] = [];
  let front = false, kind: string | null = null;
  text.split('\n').forEach((raw, i) => {
    const t = raw.trim();
    if (t === '---' && kind === null) { front = !front; return; }
    if (front || t === '' || t.startsWith('```') || t.startsWith('%%')) return;
    if (kind === null) {
      kind = HEAD.exec(t)?.[1] ?? '';
      return;
    }
    lines.push({ n: i + 1, indent: raw.replace(/\t/g, '  ').search(/\S/), text: t });
  });
  return kind ? { kind, lines } : null;
}

class Refusal extends Error {}
const refuse = (n: number, why: string): never => { throw new Refusal(n ? `line ${n}: ${why}` : why); };

function sequence(lines: readonly Line[], notes: string[]): Op {
  const actors: { key: string; label: string; shape?: string }[] = [];
  const messages: Op[] = [];
  const left = new Set<string>();
  const actor = (name: string, label?: string, shape?: string) => {
    const key = keyOf(name);
    const was = actors.find((a) => a.key === key);
    if (was) {
      if (label !== undefined) was.label = label;
      if (shape) was.shape = shape;
    } else actors.push({ key, label: label ?? name.trim(), ...(shape ? { shape } : {}) });
    return key;
  };
  for (const l of lines) {
    const who = /^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(l.text);
    if (who) {
      actor(who[2], who[3] === undefined ? undefined : unquote(who[3]), who[1] === 'actor' ? 'person' : undefined);
      continue;
    }
    // A message: from, an arrow (-- is a dashed line: an answer; -) is one not waited for), to, and its words.
    const m = /^(.+?)\s*(--?)(>>|>|\)|x)\s*([+-]?)\s*(.+?)\s*:\s*(.*)$/.exec(l.text);
    if (m) {
      if (m[4]) left.add('activations');
      if (m[3] === '>' || m[3] === 'x') left.add('lines with no head or a cross (drawn as arrows)');
      const kind = m[2] === '--' ? 'reply' : m[3] === ')' ? 'async' : 'call';
      messages.push({ from: actor(m[1]), to: actor(m[5]), label: unquote(m[6]), ...(kind === 'call' ? {} : { kind }) });
      continue;
    }
    const word = /^(\w+)/.exec(l.text)?.[1] ?? '';
    if (/^(note|loop|alt|else|opt|par|and|critical|option|break|rect|end|activate|deactivate|autonumber|title|box|create|destroy|link|links)$/i.test(word)) {
      left.add(word.toLowerCase() === 'note' ? 'notes' : /^(activate|deactivate)$/i.test(word) ? 'activations' : /^(autonumber|title|link|links|create|destroy)$/i.test(word) ? word : 'frames (loop, alt…)');
      continue;
    }
    refuse(l.n, `not a message ("A->>B: text"), a participant or an actor: ${l.text.slice(0, 60)}`);
  }
  if (!messages.length) refuse(0, 'the sequenceDiagram has no messages ("A->>B: text")');
  if (left.size) notes.push(`mermaid: left out: ${[...left].join(', ')} (a sequence diagram here is actors and messages)`);
  return { op: 'sequence', actors, messages };
}

function er(lines: readonly Line[], notes: string[]): Op {
  const tables: { key: string; name: string; columns: Op[] }[] = [];
  const relations: Op[] = [];
  const table = (name: string) => {
    const key = keyOf(unquote(name));
    let t = tables.find((x) => x.key === key);
    if (!t) { t = { key, name: unquote(name), columns: [] }; tables.push(t); }
    return t;
  };
  let open: { key: string; columns: Op[] } | null = null;
  const left = new Set<string>();
  for (const l of lines) {
    if (open) {
      if (l.text === '}') { open = null; continue; }
      // A column: its type, its name, then PK / FK / UK and a comment.
      // (A name alone, with no type, is a column too: what a table drawn without types is written as.)
      const lone = /^(\S+)((?:\s+(?:PK|FK|UK)\b,?)*)(?:\s+"[^"]*")?$/.exec(l.text);
      const c = lone ? [l.text, '', lone[1], lone[2]] : /^(\S+)\s+(\S+)(?:\s+(.*))?$/.exec(l.text);
      if (!c) { refuse(l.n, `not a column ("type name PK"): ${l.text.slice(0, 60)}`); continue; }
      const marks = (c[3] ?? '').replace(/"[^"]*"/g, '');
      if (/\bUK\b/.test(marks)) left.add('UK marks');
      if (/"[^"]*"\s*$/.test(l.text)) left.add('comments of columns');
      open.columns.push({ name: c[2], ...(c[1] ? { type: c[1] } : {}), ...(/\bPK\b/.test(marks) ? { pk: true } : {}), ...(/\bFK\b/.test(marks) ? { fk: true } : {}) });
      continue;
    }
    const rel = /^("[^"]+"|[^\s"]+)\s+([|}][|o])(--|\.\.)([|o][|{])\s+("[^"]+"|[^\s"]+)\s*(?::\s*(.*))?$/.exec(l.text);
    if (rel) {
      const a = table(rel[1]), b = table(rel[5]);
      const kind = `${rel[2].startsWith('}') ? 'n' : '1'}-${rel[4].endsWith('{') ? 'n' : '1'}`;
      const label = rel[6] === undefined ? '' : unquote(rel[6]);
      if (rel[3] === '..') left.add('the dashes of relations');
      if (rel[2] === '|o' || rel[4] === 'o|' || rel[2] === '}|' || rel[4] === '|{') left.add('whether an end may be none (0..1, 1..*)');
      relations.push({ from: a.key, to: b.key, kind, ...(label ? { label } : {}) });
      continue;
    }
    const block = /^("[^"]+"|[^\s"{[]+)\s*(?:\[([^\]]*)\]\s*)?(\{)?$/.exec(l.text);
    if (block) {
      const t = table(block[1]);
      if (block[2] !== undefined) t.name = unquote(block[2]);
      if (block[3]) open = t;
      continue;
    }
    const word = /^(direction|title|classDef|class|style|accTitle|accDescr)\b/.exec(l.text)?.[1];
    if (word) { left.add(word); continue; }
    refuse(l.n, `not a table ("NAME {"), a column or a relation ("A ||--o{ B : text"): ${l.text.slice(0, 60)}`);
  }
  if (!tables.length) refuse(0, 'the erDiagram has no tables');
  // A table written with no columns is drawn by its name alone (er: an overview).
  if (left.size) notes.push(`mermaid: left out: ${[...left].join(', ')}`);
  return { op: 'er', tables, ...(relations.length ? { relations } : {}) };
}

function mindmap(lines: readonly Line[], notes: string[], names: [string, string][]): Op {
  interface Node { key: string; label: string; children: Node[]; indent: number }
  let root: Node | null = null;
  const stack: Node[] = [];
  let left = false, shapes = false;
  const keys = new Set<string>();
  /** Its name: the id the text gives it, else its words (a line to it is named after both ends: kept short); a second of the name is numbered. */
  const named = (id: string): string => {
    const plain = keyOf(id).slice(0, 30);
    let key = plain;
    for (let n = 2; keys.has(key); n++) key = `${plain}-${n}`;
    keys.add(key);
    names.push([id.trim(), key]);
    return key;
  };
  for (const l of lines) {
    if (l.text.startsWith('::') || l.text.startsWith(':::')) { left = true; continue; }
    // A node: its words, with or without an id (in any script) and the marks of a shape round them.
    const shaped = /^([^()[\]{}]*?)\s*(?:\(\((.*)\)\)|\)\)(.*)\(\(|\)(.*)\(|\{\{(.*)\}\}|\[(.*)\]|\((.*)\))\s*(?::::.*)?$/.exec(l.text);
    const words = unquote((shaped ? shaped.slice(2).find((g) => g !== undefined) ?? '' : l.text).replace(/^`|`$/g, '').replace(/\*\*/g, ''));
    if (shaped) shapes = true;
    if (/:::[\w-]/.test(l.text)) left = true;
    const node: Node = { key: named(shaped?.[1] || words || l.text), label: words || l.text, children: [], indent: l.indent };
    if (!root) { root = node; stack.push(node); continue; }
    while (stack.length > 1 && stack[stack.length - 1].indent >= l.indent) stack.pop();
    if (stack.length === 1 && l.indent <= root.indent) refuse(l.n, 'a mindmap has one root: this line is not under it (indent it)');
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  if (!root) return refuse(0, 'the mindmap has no root');
  if (left) notes.push('mermaid: left out: icons and classes');
  if (shapes) notes.push('mermaid: the shapes of the nodes are not kept (a mind map here draws its own)');
  const plain = (n: Node): Op => ({ key: n.key, label: n.label, ...(n.children.length ? { children: n.children.map(plain) } : {}) });
  return { op: 'mindmap', root: plain(root) };
}

/** A Mermaid text of one of the kinds as that kind's operation; null when it is not one of them (a flowchart, or something else). */
export function parseMermaidKind(text: string): MermaidKindResult | null {
  const read = linesOf(text);
  if (!read) return null;
  const notes: string[] = [], names: [string, string][] = [];
  try {
    const op = read.kind === 'sequenceDiagram' ? sequence(read.lines, notes) : read.kind === 'erDiagram' ? er(read.lines, notes) : mindmap(read.lines, notes, names);
    return { ok: true, op, notes, ...(names.length ? { names } : {}) };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, error: e.message };
    throw e;
  }
}
