// What an agent is told about drawing: the start of the instructions (all a client may give the model) holds every
// operation; the rest is in the guide; a refusal says how the kind is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_GUIDE_START, guideText, instructionsFor } from '../src/mcp/guide.ts';
import { MANUAL } from '../src/mcp/manual.ts';
import { KIND_FORMS, KIND_NAMES, plainReason } from '../src/core/kindBase.ts';
import { applyOps } from '../src/core/ops.ts';
import type { OpsResult } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { DEFAULT_FONT } from '../src/core/fonts.ts';
import { SHAPE_NAMES } from '../src/core/shapes.ts';
import { emptySettings } from '../src/core/settings.ts';
import type { Template } from '../src/core/templates.ts';
import { tableMeasure } from '../src/mcp/measure.ts';

const run = (op: Record<string, unknown>): OpsResult => applyOps([], [op], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: DEFAULT_FONT });
/** Every operation there is, as the refusal of an unknown one lists them. */
const OPS = (() => {
  const r = run({ op: 'no-such' });
  const list = /op must be (.*), not no-such/.exec(r.ok ? '' : r.error)?.[1] ?? '';
  return list.split(/, | or /);
})();
/** What one operation's refusal says. */
const refusal = (op: Record<string, unknown>): string => { const r = run(op); assert.ok(!r.ok, JSON.stringify(op)); return r.ok ? '' : r.error; };

test('the start of the instructions is short enough to reach the model, and holds every operation, shape and kind\'s form', () => {
  const said = instructionsFor(emptySettings(), []);
  // (Claude Code gives the model the first 4,096 characters.)
  assert.ok(MAX_GUIDE_START <= 3800);
  assert.ok(said.length <= MAX_GUIDE_START, `${said.length} characters`);
  assert.ok(OPS.length >= 30, OPS.join());
  for (const op of OPS) assert.match(said, new RegExp(`op:"${op}"|[ |]${op}(\\|tableDelete)? \\{`), `${op} is not in the instructions`);
  for (const kind of KIND_NAMES) assert.ok(said.includes(KIND_FORMS[kind]), kind);
  for (const shape of SHAPE_NAMES) assert.match(said, new RegExp(`\\b${shape}\\b`));
  assert.ok(said.indexOf('guide(') > 0 && said.indexOf('guide(') < 400, 'the guide is named at the start');
});

test('whatever the setup holds, the instructions stay as short, and say where the rest is', () => {
  const s = emptySettings();
  s.mcp.instructions = 'ラベルは日本語で。';
  assert.ok(instructionsFor(s, []).endsWith('ラベルは日本語で。'));
  s.mcp.instructions = '🙂'.repeat(1000);
  s.defaults.theme = 'spec';
  s.defaults.direction = 'LR';
  for (let n = 0; n < 50; n++) s.themes.push({ id: `team-${n}`, name: `チームのとても長い名前 ${n}`, roles: {} });
  const templates = Array.from({ length: 100 }, (_, n): Template => ({ id: `usual-${n}`, name: `いつもの構成図 ${n}`, description: '', tags: [], source: 'project', slots: [], elements: [], files: {}, appState: {} } as unknown as Template));
  // With no words of the user's the templates have the room that is left.
  const wide = instructionsFor(emptySettings(), templates);
  assert.ok(wide.length <= MAX_GUIDE_START && wide.length > MAX_GUIDE_START - 100, `${wide.length} characters`);
  // Every length of the user's words: never too long, and whole, or cut after a whole sentence or line and said so.
  for (let n = 1; n <= 200; n++) for (const kept of [[], templates]) {
    const words = 'ラベルは日本語で。\n'.repeat(n).trim();
    const t = instructionsFor({ ...emptySettings(), mcp: { ...s.mcp, instructions: words } }, kept);
    assert.ok(t.length <= MAX_GUIDE_START && (t.endsWith(`):\n${words}`) || /ラベルは日本語で。\n\[More: read guide\(\{topic:"setup"\}\) before you draw\]$/.test(t)), `${n}: ${t.length} characters`);
  }
  const said = instructionsFor(s, templates);
  assert.ok(said.length <= MAX_GUIDE_START, `${said.length} characters`);
  assert.match(said, /new drawings: spec; direction LR/);
  assert.match(said, /more: guide templates/);
  assert.match(said, /more: guide themes/);
  // One sentence too long to go in whole: not a part of it, only where it is.
  assert.ok(!said.includes('🙂'));
  assert.match(said, /The user has asks of their own: read guide\(\{topic:"setup"\}\) before you draw\.$/);
  const rest = guideText('setup', s, templates);
  assert.ok('text' in rest && rest.text.includes(s.mcp.instructions));
});

test('the user\'s words have their room before the names of themes and templates, however long those are', () => {
  const s = emptySettings();
  for (let n = 0; n < 50; n++) s.themes.push({ id: `team-${'x'.repeat(50)}-${n}`, name: '名'.repeat(64), roles: {} });
  s.defaults.theme = s.themes[0].id;
  s.defaults.direction = 'LR';
  const long = { id: 'q'.repeat(64), name: '名'.repeat(64), description: '説'.repeat(100), tags: [], source: 'project', slots: [] } as unknown as Template;
  s.mcp.instructions = `${'あ'.repeat(90)}。${'い'.repeat(88)}。${'う'.repeat(300)}。`;
  const said = instructionsFor(s, [long]);
  assert.ok(said.length <= MAX_GUIDE_START);
  assert.ok(said.includes(`${'あ'.repeat(90)}。\n[More:`) || said.includes(`${'い'.repeat(88)}。`), said.slice(-400));
  assert.ok(!said.includes('う'), 'no half of a sentence');
  assert.match(said, /icon \(list_icons\): in a rectangle only/);
  assert.match(said, /layout:"keep" moves nothing, new boxes go under what they join/);
});

test('the guide gives a part by its name or an operation\'s, all of it with no topic, and lists the topics when there is none such', () => {
  const s = emptySettings();
  const all = guideText(undefined, s, []);
  assert.ok('text' in all);
  // (A result longer than 50,000 characters is put into a file by Claude Code.)
  assert.ok(all.text.length < 30000);
  for (const part of Object.values(MANUAL)) assert.ok(all.text.includes(part));
  for (const op of OPS) {
    const part = guideText(op, s, []);
    assert.ok('text' in part && part.text.includes(op), op);
  }
  for (const [word, part] of [[' Ports ', 'ports'], ['WIRING', 'ports'], ['icon', 'diagram'], ['Shape', 'diagram'], ['tableInsert', 'table'], ['color', 'style'], ['Mindmap', 'kinds'], ['PNG', 'export']] as const) assert.deepEqual(guideText(word, s, []), { text: MANUAL[part] }, word);
  const none = guideText('no-such', s, []);
  assert.ok('error' in none && none.error.includes('ports') && none.error.includes('all of it'));
});

test('a refused kind says its form on one line', () => {
  for (const kind of KIND_NAMES) {
    const said = refusal({ op: kind, nonsense: 1 });
    assert.ok(said.includes(KIND_FORMS[kind]) && /nonsense: not a field/.test(said), said);
    assert.match(refusal({ op: kind }), new RegExp(`\\{op:"${kind}"`));
  }
  assert.match(refusal({ op: 'mindmap', root: { label: 'A', children: [{ title: 'B' }] } }), /root\.children\[0\]\.title: not a field[^\n]*\nThe form: \{op:"mindmap"/);
});

/** A form as it is written ({key, label?, kind?:"a"|"b", parts:[{…}, {…}]}) read into a tree. */
type Form = { fields: { name: string; optional: boolean; form: Form | null }[] } | { list: Form[] } | { one: Form[] } | { value: unknown } | { word: string };
function readForm(text: string): Form {
  let at = 0;
  const space = (): void => { while (/\s/.test(text[at] ?? '')) at++; };
  const take = (c: string): boolean => { space(); if (!text.startsWith(c, at)) return false; at += c.length; return true; };
  const word = (): string => { space(); const w = /^\w+/.exec(text.slice(at))?.[0]; assert.ok(w, `a word at ${text.slice(at, at + 30)}`); at += w.length; return w; };
  const single = (): Form => {
    space();
    if (take('{')) {
      const fields: { name: string; optional: boolean; form: Form | null }[] = [];
      do { const name = word(), optional = take('?'); fields.push({ name, optional, form: take(':') ? form() : null }); } while (take(','));
      assert.ok(take('}'), text.slice(at));
      return { fields };
    }
    if (take('[')) {
      const list: Form[] = [];
      do { if (!take('…')) list.push(form()); } while (take(','));
      assert.ok(take(']'), text.slice(at));
      return { list };
    }
    const quoted = /^"[^"]*"/.exec(text.slice(at))?.[0];
    if (quoted) { at += quoted.length; return { value: JSON.parse(quoted) }; }
    const w = word();
    return w === 'true' ? { value: true } : { word: w };
  };
  const form = (): Form => { const all = [single()]; while (take('|')) all.push(single()); return all.length > 1 ? { one: all } : all[0]; };
  const out = form();
  space();
  assert.equal(at, text.length, text.slice(at));
  return out;
}
/** What stands for a field no value is written for; every list of things with a key has two of them (…1 and …2) to lead from and to. */
const SAMPLES: Record<string, unknown> = {
  value: { a: 1, b: [{ c: 2 }] }, items: ['a', 'b'], columns: ['a', 'b'], rows: [['a', 'b']], children: [{ label: 'x' }], parts: [{ type: 'text', label: 'x' }], members: ['a'],
  type: 'button', lane: 'lanes1', shape: 'ellipse', width: 200,
};
/** An operation written by its form: with the optional field `left` out ('*': with none of them), of values to choose from the `nth`. */
function written(f: Form, left: string, nth: number, name = '', copy = 1): unknown {
  if ('value' in f) {
    // (The words of a form that stand for a place: a column of a table, a part of a screen.)
    const place = { 'table.column': name === 'to' || (name === 'fk' && copy === 1) ? 'tables2.name' : 'tables1.name', 'screen.partKey': 'screens1.parts1', screen: 'screens2' } as Record<string, unknown>;
    return typeof f.value === 'string' && Object.hasOwn(place, f.value) ? place[f.value] : f.value;
  }
  if ('one' in f) return written(f.one[nth % f.one.length], left, nth, name, copy);
  if ('word' in f) return f.word;
  if ('list' in f) return f.list.flatMap((entry, i) => ('fields' in entry && entry.fields.some((x) => x.name === 'key') && f.list.length === 1 ? [1, 2].map((n) => written(entry, left, nth, name, n)) : [written(entry, left, nth, name, i + 1)]));
  return Object.fromEntries(f.fields.filter((x) => !(x.optional && (left === '*' || left === x.name)) && x.name !== 'before' && x.name !== 'after').map((x) => [x.name,
    x.form ? written(x.form, left, nth, x.name, copy)
    : x.name === 'key' ? `${name}${copy}`
    : x.name === 'from' || x.name === 'to' ? `${name === 'messages' ? 'actors' : 'steps'}${x.name === 'from' ? 1 : 2}`
    : name === 'columns' && x.name === 'name' ? 'name'
    : SAMPLES[x.name] ?? 'words']));
}
const optionals = (f: Form): string[] => ('fields' in f ? f.fields.flatMap((x) => [...(x.optional ? [x.name] : []), ...(x.form ? optionals(x.form) : [])]) : 'list' in f ? f.list.flatMap(optionals) : 'one' in f ? f.one.flatMap(optionals) : []);

test('each kind is made by an operation written just as its form says: with all of it, without any one of what may be left out, with none of it', () => {
  for (const kind of KIND_NAMES) {
    const form = readForm(KIND_FORMS[kind]);
    for (const left of ['', '*', ...new Set(optionals(form))]) for (let nth = 0; nth < 3; nth++) {
      const op = written(form, left, nth) as Record<string, unknown>;
      // (What names a thing goes with it: a relation or a link names a column or a part that has its key.)
      if (kind === 'er' && (left === 'columns')) delete op.relations;
      if (kind === 'wireframe' && left === 'key') delete op.links;
      if (kind === 'sequence' && left === 'actors') op.messages = [{ from: 'a', to: 'b' }];
      const r = run(op);
      assert.ok(r.ok, `${kind} without ${left || 'nothing'}: ${r.ok ? '' : r.error}\n${JSON.stringify(op)}`);
    }
  }
  // before / after: a message or an actor put into a sequence that is drawn.
  const drawn = run({ op: 'sequence', actors: [{ key: 'a' }, { key: 'b' }], messages: [{ key: 'one', from: 'a', to: 'b' }] });
  assert.ok(drawn.ok);
  const put = applyOps(drawn.elements, [{ op: 'sequence', actors: [{ key: 'c', after: 'a' }], messages: [{ from: 'a', to: 'c', before: 'one' }, { from: 'c', to: 'b', after: 'one' }] }], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: DEFAULT_FONT, kinds: drawn.kinds });
  assert.ok(put.ok, put.ok ? '' : put.error);
});

test('a person is told the reason of a refusal alone, without how it is written for an agent', () => {
  for (const kind of KIND_NAMES) for (const op of [{ op: kind }, { op: kind, nonsense: 1 }]) {
    const said = plainReason(refusal(op));
    assert.ok(said.length > 10 && !said.includes('{op:') && !said.includes('form'), said);
  }
  assert.equal(plainReason('group: ids must be a list'), 'group: ids must be a list');
});

test('a refused change of a table\'s cells says where the guide has it', () => {
  const table = run({ op: 'create', element: { type: 'table', key: 't', x: 0, y: 0, rows: [['a', 'b']] } });
  assert.ok(table.ok);
  for (const op of [{ op: 'update', id: 't', set: { cells: [{ row: 0, col: 0, colour: 'red' }] } }, { op: 'update', id: 't', set: { rows: [['c', 'd']] } }, { op: 'tableInsert', id: 't' }]) {
    const r = applyOps(table.elements, [op], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: DEFAULT_FONT });
    assert.ok(!r.ok && r.error.includes('guide({topic:"table"})'), r.ok ? 'taken' : r.error);
  }
});

test('a mind map\'s nodes take text for label, and a whole outline as text; both at once are refused', () => {
  const labels = (op: Record<string, unknown>): unknown => {
    const r = run(op);
    assert.ok(r.ok, r.ok ? '' : r.error);
    // What the drawing remembers is written with label, as the window reads it.
    return r.ok ? r.kinds?.[0].spec.root : null;
  };
  const tree = { label: 'A', children: [{ label: 'B', children: [{ label: 'C' }] }, { label: 'D' }] };
  assert.deepEqual(labels({ op: 'mindmap', root: { text: 'A', children: [{ text: 'B', children: [{ text: 'C' }] }, { label: 'D' }] } }), tree);
  assert.deepEqual(labels({ op: 'mindmap', text: 'A', children: tree.children }), tree);
  assert.deepEqual(labels({ op: 'mindmap', text: 'A\n  B\n    C\n  D' }), tree);
  assert.match(refusal({ op: 'mindmap', text: 'A\nB' }), /not an outline/);
  assert.match(refusal({ op: 'mindmap', root: { label: 'A', children: [{ label: 'B', text: 'C' }] } }), /root\.children\[0\]\.text and root\.children\[0\]\.label say the same thing/);
});

test('an ER relation takes type for kind; both at once are refused', () => {
  const tables = [{ key: 'a', columns: [{ name: 'id', pk: true }] }, { key: 'b', columns: [{ name: 'a_id' }] }];
  const r = run({ op: 'er', tables, relations: [{ from: 'a.id', to: 'b.a_id', type: '1-n' }] });
  assert.ok(r.ok, r.ok ? '' : r.error);
  assert.deepEqual(r.ok && r.kinds?.[0].spec.relations, [{ from: 'a.id', to: 'b.a_id', kind: '1-n' }]);
  assert.match(refusal({ op: 'er', tables, relations: [{ from: 'a.id', to: 'b.a_id', type: '1-n', kind: '1-n' }] }), /relations\[0\]\.type: not a field/);
});

test('the server hands these instructions to the client', () => {
  assert.match(readFileSync(new URL('../src/mcp/server.ts', import.meta.url), 'utf8'), /instructions: instructionsFor\(/);
});
