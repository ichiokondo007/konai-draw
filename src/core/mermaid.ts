// Reading a flowchart written as text (the `flowchart` / `graph` notation many LLMs write) into what the
// `diagram` operation takes: nodes, edges and groups, each named by the id the text gives it. Only reading is
// here: nothing is drawn or laid out, and no element is known. What the text says that has no counterpart is
// left out and listed in notes; what cannot be read refuses the whole text with its line.
import type { FlowDirection } from './types.ts';

type Fields = Record<string, unknown>;
export type MermaidResult =
  | { ok: true; diagram: { nodes: Fields[]; edges: Fields[]; groups: Fields[]; layout: FlowDirection }; notes: string[] }
  | { ok: false; error: string };

/** A box named in a statement, as it is written there: `api[API]:::hot` (defined: with its text or shape). */
export interface SourceMention { id: string; raw: string; defined: boolean; cls?: string }
/** A link as it is written (`-->|text|`), and what it says. */
export interface SourceLink { raw: string; line: boolean; dashed: boolean; thick: boolean; both: boolean; unseen: boolean; label: string }
/** One statement of the text and what it said. */
export type SourceStatement =
  | { kind: 'head'; text: string }
  | { kind: 'subgraph'; text: string; key: string; label: string }
  | { kind: 'end'; text: string }
  | { kind: 'flow'; text: string; groups: SourceMention[][]; links: SourceLink[] }
  | { kind: 'other'; text: string; word: string };
/** The lines of the text (1-based, `first` to `last`: a quoted text may run over several) that hold statements, with their indent. */
export interface SourceLine { first: number; last: number; indent: string; statements: SourceStatement[] }

/** The longest text read. */
export const MAX_MERMAID_TEXT = 20000;
const MAX_KEY = 64;

class Refusal extends Error {}
function refuse(line: number, message: string): never {
  throw new Refusal(line ? `line ${line}: ${message}` : message);
}
/** A table's entry by a name the text wrote (never something every object has). */
const entry = <T>(table: Readonly<Record<string, T>>, name: string): T | undefined => (Object.hasOwn(table, name) ? table[name] : undefined);

const DIRECTIONS: Readonly<Record<string, FlowDirection>> = { TB: 'TB', TD: 'TB', BT: 'BT', LR: 'LR', RL: 'RL' };
/** The other kinds of diagram the notation has: known, and not read. */
const OTHER_KINDS = /^(classDiagram|stateDiagram|gantt|pie|journey|gitGraph|timeline|quadrantChart|requirementDiagram|C4\w*|sankey|xychart|block|packet|kanban|architecture|zenuml|radar|treemap)(-[\w-]+)?(?=\s|$)/;

type Shape = { shape?: string; rounded?: true; note?: string };
/** Brackets around a node's text, longest first: what opens, what may close, and the shape each closing gives. */
const BRACKETS: readonly { open: string; close: readonly [string, Shape][] }[] = [
  { open: '(((', close: [[')))', { shape: 'ellipse' }]] },
  { open: '((', close: [['))', { shape: 'ellipse' }]] },
  { open: '([', close: [['])', { shape: 'pill' }]] },
  { open: '[(', close: [[')]', { shape: 'cylinder' }]] },
  { open: '[[', close: [[']]', { note: 'the subroutine shape is drawn as a rectangle' }]] },
  { open: '[/', close: [['/]', { shape: 'parallelogram' }], ['\\]', { shape: 'trapezoid' }]] },
  { open: '[\\', close: [['\\]', { shape: 'parallelogram' }], ['/]', { shape: 'trapezoid' }]] },
  { open: '{{', close: [['}}', { shape: 'hexagon' }]] },
  { open: '(', close: [[')', { rounded: true }]] },
  { open: '[', close: [[']', {}]] },
  { open: '{', close: [['}', { shape: 'diamond' }]] },
  { open: '>', close: [[']', { note: 'the flag shape is drawn as a rectangle' }]] },
];
/** The shape names of the `id@{ shape: … }` form that have a counterpart. */
const NAMED_SHAPES: Readonly<Record<string, Shape>> = (() => {
  const out: Record<string, Shape> = {};
  const put = (names: string, shape: Shape): void => {
    for (const n of names.split(' ')) out[n] = shape;
  };
  put('rect rectangle proc process', {});
  put('rounded event', { rounded: true });
  put('stadium pill terminal', { shape: 'pill' });
  put('cyl cylinder database db', { shape: 'cylinder' });
  put('circle circ sm-circ small-circle start dbl-circ double-circle fr-circ framed-circle stop', { shape: 'ellipse' });
  put('diam diamond decision question', { shape: 'diamond' });
  put('hex hexagon prepare', { shape: 'hexagon' });
  put('lean-r lean-right in-out lean-l lean-left out-in', { shape: 'parallelogram' });
  put('trap-b trapezoid trapezoid-bottom priority trap-t trapezoid-top inv-trapezoid manual', { shape: 'trapezoid' });
  put('doc document docs documents st-doc stacked-document lin-doc lined-document', { shape: 'document' });
  put('cloud', { shape: 'cloud' });
  return out;
})();

const COLOR_NAMES: Readonly<Record<string, string>> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080',
  pink: '#ffc0cb', brown: '#a52a2a', gray: '#808080', grey: '#808080', cyan: '#00ffff', magenta: '#ff00ff', navy: '#000080', teal: '#008080',
  lightblue: '#add8e6', lightgreen: '#90ee90', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', lightyellow: '#ffffe0', lightpink: '#ffb6c1',
  silver: '#c0c0c0', gold: '#ffd700', lime: '#00ff00', aqua: '#00ffff', skyblue: '#87ceeb', salmon: '#fa8072', tomato: '#ff6347', beige: '#f5f5dc',
  none: 'transparent', transparent: 'transparent',
};
/** A colour as the text may write it, as #rrggbb (or transparent); null when it is none read here. */
function colorOf(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{3,4}$/.test(v)) return `#${[...v.slice(1, 4)].map((c) => c + c).join('')}`;
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v)) return v.slice(0, 7);
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,[^)]*)?\)$/.exec(v);
  if (rgb) {
    const parts = [rgb[1], rgb[2], rgb[3]].map(Number);
    return parts.every((n) => n <= 255) ? `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('')}` : null;
  }
  return entry(COLOR_NAMES, v) ?? null;
}

const ENTITIES: Readonly<Record<string, string>> = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'" };
/** A node's or a link's text as plain text: line breaks kept, markup and icon names dropped. */
function plainText(raw: string): string {
  let t = raw.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1).trim();
  if (t.length >= 2 && t.startsWith('`') && t.endsWith('`')) {
    t = t.slice(1, -1).replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/(^|[^\p{L}\p{N}])_(.+?)_(?=[^\p{L}\p{N}]|$)/gu, '$1$2');
  }
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-zA-Z][^>]*>/g, '');
  t = t.replace(/\b(?:fa[bsrl]?|mdi):[\w-]+[ \t]*/g, '');
  t = t.replace(/[#&](\w+);/g, (all, name: string) => {
    if (/^#?\d+$/.test(name)) return String.fromCodePoint(Number(name.replace('#', '')));
    return entry(ENTITIES, name) ?? all;
  });
  return t.split('\n').map((l) => l.trim()).join('\n').trim();
}

const ID_CHAR = /[\p{L}\p{N}_]/u;
const HEAD = '(>|[xo](?=\\s|$))';
const START = '([<xo](?=[-=]))?';
/** A link with nothing written in it. */
const LINK = new RegExp(`^${START}(?:(-{2,})${HEAD}|(-{3,})|(={2,})${HEAD}|(={3,})|-(\\.+)-${HEAD}?|(~{3,}))`);
/** A link with its text written in it: -- text -->, -. text .->, == text ==>. */
const TEXT_LINKS: readonly { re: RegExp; dashed?: true; thick?: true }[] = [
  { re: new RegExp(`^${START}--(?![->])\\s*(.+?)\\s*-{2,}${HEAD}?`) },
  { re: new RegExp(`^${START}-\\.(?![-.])\\s*(.+?)\\s*\\.+-${HEAD}?`), dashed: true },
  { re: new RegExp(`^${START}==(?![=>])\\s*(.+?)\\s*={2,}${HEAD}?`), thick: true },
];
type Link = { unseen?: true; line?: true; dashed?: true; thick?: true; both?: true; marked?: true; label?: string };

type Node = { key: string; label?: string; shape?: Shape; classes: [string, number][]; own: Record<string, string> };
type Group = { key: string; label: string; line: number; members: { group: boolean; id: string }[]; classes: [string, number][]; own: Record<string, string> };

/** Splits a line at the `;` that end statements: not the ones in quotes, nor the one that ends `#quot;`. A `%%` outside quotes starts a comment to the end. */
function statements(line: string): string[] {
  const out: string[] = [];
  let from = 0, quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === '%' && !quoted && line[i + 1] === '%') {
      line = line.slice(0, i);
      break;
    } else if (c === ';' && !quoted && !/[#&]\w+$/.test(line.slice(from, i))) {
      out.push(line.slice(from, i));
      from = i + 1;
    }
  }
  out.push(line.slice(from));
  return out.map((s) => s.trim()).filter((s) => s !== '');
}

/** `fill:#f96,stroke:#333` as the two colours read; the rest goes to notes. */
function colorsOf(text: string, note: (m: string) => void): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of text.replace(/;$/, '').split(/,(?![^(]*\))/)) {
    const at = part.indexOf(':');
    const name = (at < 0 ? part : part.slice(0, at)).trim(), value = at < 0 ? '' : part.slice(at + 1).trim();
    if (!name) continue;
    if (name !== 'fill' && name !== 'stroke') {
      note(`${name} is left out (only fill and stroke are read)`);
      continue;
    }
    const c = colorOf(value);
    if (c === null) note(`${name}:${value} is not a colour read here, left out`);
    else if (name === 'stroke' && c === 'transparent') note('stroke:none is left out');
    else out[name] = c;
  }
  return out;
}

/** `source`: filled with the map of the text — which lines said what (for changing the text where it says it: mermaidPatch.ts). */
export function parseMermaid(text: string, source?: SourceLine[]): MermaidResult {
  try {
    return read(text, source);
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, error: e.message };
    throw e;
  }
}

function read(text: string, source?: SourceLine[]): MermaidResult {
  if (text.length > MAX_MERMAID_TEXT) refuse(0, `the text is at most ${MAX_MERMAID_TEXT} characters`);
  const notes: string[] = [];
  let lineNo = 0;
  const note = (message: string, line = lineNo): void => {
    notes.push(`mermaid: line ${line}: ${message}`);
  };

  const nodes = new Map<string, Node>();
  const closed: Group[] = [], open: Group[] = [];
  const groupKeys = new Set<string>();
  const links: { from: string; to: string; link: Link }[] = [];
  const classes = new Map<string, Record<string, string>>();
  /** class and style lines name nodes and subgraphs that may come after them. */
  const classed: { id: string; name: string; line: number }[] = [], styled: { id: string; colors: Record<string, string> }[] = [];
  let layout: FlowDirection | null = null;

  const goodKey = (key: string, what: string): string => {
    if (key.length > MAX_KEY) refuse(lineNo, `${what} ${key.slice(0, 20)}… is too long (at most ${MAX_KEY} characters)`);
    return key;
  };
  /** A node named in a statement: known from now on, and in the subgraph being written. */
  const seen = (id: string): Node => {
    if (open.some((g) => g.key === id)) refuse(lineNo, `${id} is a subgraph and cannot be inside itself`);
    let node = nodes.get(id);
    if (!node) {
      node = { key: goodKey(id, 'id'), classes: [], own: {} };
      nodes.set(id, node);
    }
    const inner = open.at(-1);
    if (inner && !inner.members.some((m) => !m.group && m.id === id)) inner.members.push({ group: false, id });
    return node;
  };

  /** One statement of nodes and links: a --> b & c -- text --> d. */
  const flow = (s: string): { groups: SourceMention[][]; links: SourceLink[] } => {
    const said: { groups: SourceMention[][]; links: SourceLink[] } = { groups: [], links: [] };
    let i = 0;
    const space = (): void => {
      while (i < s.length && /\s/.test(s[i])) i++;
    };
    const unreadable = (): never => refuse(lineNo, `cannot read "${s.slice(i, i + 40)}"`);
    const node = (): string => {
      const from = i;
      while (i < s.length && (ID_CHAR.test(s[i]) || ((s[i] === '-' || s[i] === '.') && i > from && i + 1 < s.length && ID_CHAR.test(s[i + 1])))) i++;
      if (i === from) unreadable();
      const idEnd = i;
      const n = seen(s.slice(from, i));
      if (s.startsWith('@{', i)) {
        const end = closing(s, i + 2, ['}']);
        if (!end) return unreadable();
        const body = s.slice(i + 2, end.at);
        const fields: Record<string, string> = {};
        for (const m of body.matchAll(/([\w-]+)\s*:\s*(?:"([^"]*)"|([^,"]+))/g)) fields[m[1]] = (m[2] ?? m[3]).trim();
        if (fields.shape !== undefined) {
          const known = entry(NAMED_SHAPES, fields.shape);
          n.shape = known ?? {};
          if (!known) note(`shape ${fields.shape} is drawn as a rectangle`);
        }
        if (fields.label !== undefined) n.label = plainText(fields.label);
        i = end.at + 1;
      } else {
        const bracket = BRACKETS.find((b) => s.startsWith(b.open, i));
        if (bracket) {
          const end = closing(s, i + bracket.open.length, bracket.close.map(([c]) => c));
          if (!end) return unreadable();
          const shape = bracket.close.find(([c]) => c === end.close)?.[1] ?? {};
          n.shape = shape;
          if (shape.note) note(shape.note);
          const label = plainText(s.slice(i + bracket.open.length, end.at));
          if (label) n.label = label;
          i = end.at + end.close.length;
        }
      }
      const defined = i > idEnd;
      const cls = /^:::([\w-]+)/.exec(s.slice(i));
      if (cls) {
        n.classes.push([cls[1], lineNo]);
        i += cls[0].length;
      }
      mentions.push({ id: n.key, raw: s.slice(from, i), defined, ...(cls ? { cls: cls[1] } : {}) });
      return n.key;
    };
    let mentions: SourceMention[] = [];
    const nodeGroup = (): string[] => {
      mentions = [];
      said.groups.push(mentions);
      const out = [node()];
      for (space(); s[i] === '&'; space()) {
        i++;
        space();
        out.push(node());
      }
      return out;
    };
    const link = (): Link => {
      const at = i;
      const rest = s.slice(i);
      let out: Link | null = null, start: string | undefined, head: string | undefined;
      const whole = LINK.exec(rest);
      if (whole) {
        i += whole[0].length;
        start = whole[1];
        // The groups of LINK: 2 3 an arrow, 4 a line, 5 6 a thick arrow, 7 a thick line, 8 9 dotted, 10 unseen.
        head = whole[3] ?? whole[6] ?? whole[9];
        if (whole[10]) out = { unseen: true };
        else if (whole[2]) out = {};
        else if (whole[4]) out = { line: true };
        else if (whole[5]) out = { thick: true };
        else if (whole[7]) out = { line: true, thick: true };
        else out = { dashed: true, ...(head ? {} : { line: true }) };
      } else {
        for (const form of TEXT_LINKS) {
          const m = form.re.exec(rest);
          if (!m) continue;
          i += m[0].length;
          start = m[1];
          head = m[3];
          out = { label: plainText(m[2]), ...(form.dashed ? { dashed: true } : {}), ...(form.thick ? { thick: true } : {}), ...(head ? {} : { line: true }) };
          break;
        }
      }
      if (!out) return unreadable();
      if (head === 'x' || head === 'o' || start === 'x' || start === 'o') out.marked = true;
      if (start === '<' && head) out.both = true;
      space();
      const label = /^\|\s*(?:"([^"]*)"|([^|]*))\s*\|/.exec(s.slice(i));
      if (label) {
        out.label = plainText(label[1] ?? label[2]);
        i += label[0].length;
      }
      said.links.push({ raw: s.slice(at, i).trim(), line: !!out.line, dashed: !!out.dashed, thick: !!out.thick, both: !!out.both, unseen: !!out.unseen, label: out.label ?? '' });
      return out;
    };

    space();
    let from = nodeGroup();
    for (space(); i < s.length; space()) {
      const l = link();
      space();
      if (i >= s.length) refuse(lineNo, 'a link needs a box after it');
      const to = nodeGroup();
      if (l.unseen) note('an unseen link (~~~) is left out');
      else {
        if (l.marked) note('a round or crossed line end is drawn as an arrow');
        for (const a of from) {
          for (const b of to) {
            // A line here joins two different boxes.
            if (a === b) note(`a link from ${a} to itself is left out`);
            else links.push({ from: a, to: b, link: l });
          }
        }
      }
      from = to;
    }
    return said;
  };

  // The lines that are no statements: code fences, the front matter, comments and directives.
  const lines = text.split(/\r?\n/);
  let frontMatter = false, skipUntilBrace = false;
  for (let n = 0; n < lines.length; n++) {
    lineNo = n + 1;
    let line = lines[n].trim();
    if (frontMatter) {
      if (line === '---') frontMatter = false;
      continue;
    }
    if (skipUntilBrace) {
      if (line.includes('}')) skipUntilBrace = false;
      continue;
    }
    if (line === '' || line.startsWith('```') || line.startsWith('%%')) continue;
    if (layout === null && line === '---') {
      frontMatter = true;
      continue;
    }
    // A quoted text may go on over the next lines: they are one statement, said at its first line.
    const first = lineNo;
    while ((line.split('"').length - 1) % 2 === 1 && n + 1 < lines.length) line += `\n${lines[++n].trim()}`;
    const here: SourceStatement[] = [];
    source?.push({ first, last: n + 1, indent: /^\s*/.exec(lines[first - 1])?.[0] ?? '', statements: here });
    for (const s of statements(line)) {
      if (layout === null) {
        const head = /^(flowchart|graph)(?:\s+(\S+))?$/.exec(s);
        if (!head) {
          const other = OTHER_KINDS.exec(s);
          if (other) refuse(0, `only flowchart / graph, sequenceDiagram, erDiagram and mindmap are read (this is a ${other[0]})`);
          refuse(lineNo, 'a flowchart starts with "flowchart" or "graph"');
        }
        const direction: FlowDirection | undefined = head[2] === undefined ? 'TB' : entry(DIRECTIONS, head[2]);
        if (!direction) refuse(lineNo, `direction ${head[2]} is not one of TB, TD, BT, LR, RL`);
        layout = direction;
        here.push({ kind: 'head', text: s });
        continue;
      }
      const word = /^(subgraph|direction|classDef|class|style|click|linkStyle|accTitle|accDescr)(?=\s|:|$)/.exec(s)?.[1];
      const rest = word ? s.slice(word.length).trim() : '';
      if (s === 'end') {
        const done = open.pop();
        if (!done) refuse(lineNo, 'end without a subgraph');
        else closed.push(done);
        here.push({ kind: 'end', text: s });
      } else if (word === 'subgraph') {
        const withId = /^([^\s[\]"]+)\s*\[(.*)\]$/.exec(rest);
        const title = plainText(withId ? withId[2] : rest);
        const key = goodKey(withId ? withId[1] : title.replace(/\s+/g, '_') || `subgraph${groupKeys.size + 1}`, 'subgraph');
        if (key.includes('>')) refuse(lineNo, `subgraph ${key}: an id has no >`);
        if (groupKeys.has(key)) refuse(lineNo, `subgraph ${key} is written twice`);
        if (open.some((g) => g.members.some((m) => !m.group && m.id === key))) refuse(lineNo, `${key} is a subgraph and cannot be inside itself`);
        groupKeys.add(key);
        open.at(-1)?.members.push({ group: true, id: key });
        open.push({ key, label: title || key, line: lineNo, members: [], classes: [], own: {} });
        here.push({ kind: 'subgraph', text: s, key, label: title || key });
      } else if (word === 'direction') {
        note(open.length ? 'direction inside a subgraph is left out (the whole diagram goes one way)' : 'direction is left out');
      } else if (word === 'classDef') {
        const m = /^(\S+)\s+(.*)$/.exec(rest);
        if (!m) refuse(lineNo, `cannot read "${s.slice(0, 40)}"`);
        else {
          const colors = colorsOf(m[2], note);
          for (const name of m[1].split(',')) classes.set(name, colors);
        }
      } else if (word === 'class') {
        const m = /^(\S+)\s+([\w-]+)$/.exec(rest.replace(/;$/, ''));
        if (!m) refuse(lineNo, `cannot read "${s.slice(0, 40)}"`);
        else for (const id of m[1].split(',')) if (id) classed.push({ id, name: m[2], line: lineNo });
      } else if (word === 'style') {
        const m = /^(\S+)\s+(.*)$/.exec(rest);
        if (!m) refuse(lineNo, `cannot read "${s.slice(0, 40)}"`);
        else {
          const colors = colorsOf(m[2], note);
          for (const id of m[1].split(',')) if (id) styled.push({ id, colors });
        }
      } else if (word) {
        note(`${word} is left out`);
        if (word === 'accDescr' && rest.includes('{') && !rest.includes('}')) skipUntilBrace = true;
      } else here.push({ kind: 'flow', text: s, ...flow(s) });
      if (word && word !== 'subgraph') here.push({ kind: 'other', text: s, word });
    }
  }
  if (layout === null) refuse(0, 'nothing to read (a flowchart starts with "flowchart" or "graph")');
  const unended = open.at(-1);
  if (unended) refuse(unended.line, `subgraph ${unended.key} has no end`);

  // A name that is a subgraph's is the frame, wherever it was written; a subgraph with nothing in it is a box.
  // A node named in several subgraphs is in the one that ended first.
  for (const key of groupKeys) nodes.delete(key);
  const taken = new Set<string>();
  const groups: Group[] = [];
  for (const g of closed) {
    g.members = g.members.filter((m) => (m.group ? true : !groupKeys.has(m.id) && !taken.has(m.id)));
    for (const m of g.members) if (!m.group) taken.add(m.id);
    if (g.members.length) groups.push(g);
    else {
      nodes.set(g.key, { key: g.key, label: g.label, classes: g.classes, own: g.own });
    }
  }
  if (!nodes.size) refuse(0, 'nothing to read (the flowchart has no boxes)');

  // Colours: the default class, then the classes in the order given, then the node's own style.
  const groupOf = new Map(groups.map((g) => [g.key, g]));
  const target = (id: string): Node | Group | undefined => nodes.get(id) ?? groupOf.get(id);
  for (const c of classed) target(c.id)?.classes.push([c.name, c.line]);
  for (const s of styled) {
    const t = target(s.id);
    if (t) Object.assign(t.own, s.colors);
  }
  const styleOf = (t: Node | Group, isNode: boolean, shape?: Shape): Fields | undefined => {
    const colors: Record<string, string> = isNode ? { ...classes.get('default') } : {};
    for (const [name, line] of t.classes) {
      const c = classes.get(name);
      if (c) Object.assign(colors, c);
      else note(`class ${name} is not defined, left out`, line);
    }
    Object.assign(colors, t.own);
    const style: Fields = {};
    if (shape?.rounded) style.rounded = true;
    if (colors.fill) Object.assign(style, colors.fill === 'transparent' ? { backgroundColor: 'transparent' } : { backgroundColor: colors.fill, fillStyle: 'solid' });
    if (colors.stroke) style.strokeColor = colors.stroke;
    return Object.keys(style).length ? style : undefined;
  };

  const count = new Map<string, number>();
  return {
    ok: true,
    diagram: {
      nodes: [...nodes.values()].map((n) => {
        const style = styleOf(n, true, n.shape);
        return { key: n.key, label: n.label ?? n.key, ...(n.shape?.shape ? { shape: n.shape.shape } : {}), ...(style ? { style } : {}) };
      }),
      edges: links.map(({ from, to, link }) => {
        const pair = `${from}>${to}`, nth = (count.get(pair) ?? 0) + 1;
        count.set(pair, nth);
        const style = { ...(link.dashed ? { strokeStyle: 'dashed' } : {}), ...(link.thick ? { strokeWidth: 4 } : {}) };
        return {
          from, to, key: nth === 1 ? pair : `${pair}#${nth}`,
          ...(link.label ? { label: link.label } : {}), ...(link.line ? { kind: 'line' } : {}),
          ...(Object.keys(style).length ? { style } : {}), ...(link.both ? { startArrowhead: 'arrow' } : {}),
        };
      }),
      groups: groups.map((g) => {
        const style = styleOf(g, false);
        return { key: g.key, label: g.label, members: g.members.map((m) => m.id), ...(style ? { style } : {}) };
      }),
      layout: layout ?? 'TB',
    },
    notes,
  };
}

/** Where the text after an opening bracket ends: a quoted text at its quote, else at the first closing. */
function closing(s: string, from: number, closes: readonly string[]): { at: number; close: string } | null {
  let i = from;
  while (i < s.length && /\s/.test(s[i])) i++;
  if (s[i] === '"') {
    const quote = s.indexOf('"', i + 1);
    if (quote < 0) return null;
    i = quote + 1;
    while (i < s.length && /\s/.test(s[i])) i++;
    const close = [...closes].sort((a, b) => b.length - a.length).find((c) => s.startsWith(c, i));
    return close ? { at: i, close } : null;
  }
  let best: { at: number; close: string } | null = null;
  for (const close of closes) {
    const at = s.indexOf(close, from);
    if (at >= 0 && (!best || at < best.at)) best = { at, close };
  }
  return best;
}
