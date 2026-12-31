// What an agent is told about drawing: the start of the instructions (all a client may give the model) holds every
// operation; the rest is in the guide; a refusal says how the kind is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_GUIDE_START, guideText, instructionsFor } from '../src/mcp/guide.ts';
import { MANUAL } from '../src/mcp/manual.ts';
import { KIND_FORMS, KIND_NAMES } from '../src/core/kindBase.ts';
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
  for (const op of OPS) assert.match(said, new RegExp(`op:"${op}"| ${op} \\{`), `${op} is not in the instructions`);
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
  // Every length of the user's words: never too long, and whole or said to be cut.
  for (let n = 1; n <= 2000; n += 7) for (const kept of [[], templates]) {
    const asked = { ...emptySettings(), mcp: { ...s.mcp, instructions: 'あ'.repeat(n) } }, t = instructionsFor(asked, kept);
    assert.ok(t.length <= MAX_GUIDE_START && (t.endsWith(`\n${'あ'.repeat(n)}`) || t.endsWith('before you draw]')), `${n}: ${t.length} characters`);
  }
  const said = instructionsFor(s, templates);
  assert.ok(said.length <= MAX_GUIDE_START, `${said.length} characters`);
  assert.match(said, /new drawings: spec; direction LR/);
  assert.match(said, /usual-0 \(いつもの構成図 0\).* more: guide templates/);
  assert.match(said, /more: guide themes/);
  assert.match(said, /the rest: guide\(\{topic:"setup"\}\)/);
  assert.doesNotMatch(said, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/, 'no half of a pair');
  assert.ok(said.split('🙂').length > 60, 'the user\'s words keep some room');
  const rest = guideText('setup', s, templates);
  assert.ok('text' in rest && rest.text.includes(s.mcp.instructions));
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
