import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, sceneWarnings } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { DrawElement } from '../src/core/types.ts';
import { measureDrawing } from '../eval/lib/metrics.ts';
import type { Expect } from '../eval/lib/metrics.ts';
import { mermaidReady } from '../eval/lib/mermaid.ts';
import { stepsOf, withoutPictures } from '../eval/lib/transcript.ts';

let n = 0;
function scene(ops: unknown[], from: readonly DrawElement[] = []): DrawElement[] {
  const r = applyOps(from, ops, { measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.elements;
}
const WEB = { op: 'diagram', layout: 'LR',
  nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'lb', label: 'ロードバランサー' }, { key: 'web1', label: 'Web 1' }, { key: 'web2', label: 'Web 2' }, { key: 'db', label: 'DB', shape: 'cylinder' }],
  edges: [{ from: 'user', to: 'lb', label: 'HTTPS' }, { from: 'lb', to: 'web1' }, { from: 'lb', to: 'web2' }, { from: 'web1', to: 'db' }, { from: 'web2', to: 'db' }],
  groups: [{ key: 'app', label: 'Web サーバー', members: ['web1', 'web2'] }] };
const EXPECT: Expect = {
  boxes: [
    { name: 'user', text: ['利用者', 'ユーザー'], shape: ['person'] }, { name: 'lb', text: ['ロードバランサー', 'LB'] },
    { name: 'web1', text: ['Web'] }, { name: 'web2', text: ['Web'] }, { name: 'db', text: ['DB', 'データベース'], shape: ['cylinder'] },
  ],
  links: [['user', 'lb'], ['lb', 'web1'], ['lb', 'web2'], ['web1', 'db'], ['web2', 'db']],
  texts: [['HTTPS', 'https']],
  groups: [{ holds: ['web1', 'web2'] }],
};

test('a drawing that has everything asked for: all found, no warnings, it passes', () => {
  const m = measureDrawing(scene([WEB]), { expect: EXPECT });
  assert.ok(m.complete && m.pass);
  assert.deepEqual([m.boxes, m.links, m.texts, m.shapes, m.groups, m.images].map((c) => [c.found, c.total, c.missing]), [[5, 5, []], [5, 5, []], [1, 1, []], [2, 2, []], [1, 1, []], [0, 0, []]]);
  // A line from anywhere to a box (a way back in a flowchart), and pictures asked for that are not there.
  const more = measureDrawing(scene([WEB]), { expect: { boxes: EXPECT.boxes, links: [['*', 'db'], ['*', 'user']], minImages: 2 } });
  assert.deepEqual([more.links, more.images, more.pass], [{ found: 1, total: 2, missing: ['*>user'] }, { found: 0, total: 2, missing: ['2 more'] }, false]);
  assert.deepEqual(m.warnings, { overlap: 0, label: 0, lineAcross: 0, looseEnd: 0, pins: 0, text: 0, total: 0 });
  assert.ok(m.passBefore);
  assert.deepEqual([m.crossings, m.looseLines, m.keyShare], [0, 0, 1]);
  assert.deepEqual(m.elements, { total: 11, byType: { person: 1, rectangle: 4, cylinder: 1, arrow: 5 } });
  assert.ok(m.size && m.size.width > m.size.height && m.size.height > 100);
});

test('a Mermaid diagram counts as the boxes, lines, frames and words it shows, each where it is seen', async () => {
  const shown = async (text: string, expect: Expect) => {
    await mermaidReady([{ type: 'mermaid', code: text } as DrawElement]);
    return measureDrawing(scene([{ op: 'mermaid', text, x: 500, y: -300 }]), { expect });
  };
  const flow = 'flowchart LR\n  user[/利用者/] -->|HTTPS| lb[ロードバランサー]\n  subgraph Webサーバー\n    w1[Web 1]\n    w2[Web 2]\n  end\n  lb --> w1 & w2\n  w1 & w2 --> db[(DB)]';
  const m = await shown(flow, EXPECT);
  assert.ok(m.pass);
  assert.deepEqual([m.boxes.found, m.links.found, m.texts.found, m.shapes.missing, m.groups.found, m.elements.total], [5, 5, 1, ['user'], 1, 1]);
  // What the text does not say is missing: a line the other way, a word, a frame round others.
  const less = await shown(flow.replace('user[/利用者/] -->|HTTPS| lb[ロードバランサー]', 'lb[ロードバランサー] --> user[/利用者/]').replace('    w2[Web 2]\n  end', '  end\n  w2[Web 2]'), EXPECT);
  assert.deepEqual([less.links.missing, less.texts.missing, less.groups.missing, less.pass], [['user>lb'], ['HTTPS'], ['web1+web2'], false]);
  // A text not drawn shows nothing.
  const broken = measureDrawing([{ ...scene([{ op: 'mermaid', text: flow }])[0], code: `${flow}\n  a ->> b` } as DrawElement], { expect: EXPECT });
  assert.deepEqual([broken.boxes.found, broken.pass, broken.warnings.total], [0, false, 1]);

  const boxes = (...names: string[]) => names.map((name) => ({ name, text: [name] }));
  const seq = 'sequenceDiagram\n  actor 客\n  participant 店\n  客->>店: 注文\n  店-->>客: 確認\n  客->>店: 支払い\n  Note over 客: 後日';
  const order = [['注文'], ['確認'], ['支払い']];
  const s = await shown(seq, { boxes: boxes('客', '店'), links: [['客', '店'], ['店', '客']], texts: [['後日']], order });
  assert.ok(s.pass, JSON.stringify(s));
  assert.deepEqual((await shown(seq, { boxes: boxes('客', '店'), order: [order[1], order[0]] })).order?.missing, ['注文 is not below the one before']);
  const er = await shown('erDiagram\n  C["顧客"] {\n    string メール\n  }\n  O["注文"]\n  C ||--o{ O : 出す', { boxes: [{ name: 'c', text: ['顧客'], shape: ['table'] }, { name: 'o', text: ['注文'], shape: ['table'] }], links: [['c', 'o']], undirected: true, texts: [['メール'], ['出す']] });
  assert.ok(er.pass && er.shapes.missing.length === 0, JSON.stringify(er));
  const tree = { boxes: boxes('計画', '調査', '聞き取り', '試作'), undirected: true };
  const map = await shown('mindmap\n  root((計画))\n    調査\n      聞き取り\n    試作', { ...tree, links: [['計画', '調査'], ['調査', '聞き取り'], ['計画', '試作'], ['試作', '聞き取り']] });
  assert.deepEqual(map.links.missing, ['試作>聞き取り']);
  const state = await shown('stateDiagram-v2\n  [*] --> 待機\n  待機 --> 実行 : 開始', { boxes: boxes('待機', '実行'), links: [['待機', '実行']], texts: [['開始']] });
  assert.ok(state.pass, JSON.stringify(state));
  const klass = await shown('classDiagram\n  class Animal {\n    +String name\n  }\n  Animal <|-- Dog', { boxes: boxes('Animal', 'Dog'), links: [['Animal', 'Dog']], undirected: true, texts: [['name']] });
  assert.ok(klass.pass, JSON.stringify(klass));
});

test('what is missing is named: a box, a link, a link drawn the wrong way, a shape, a group, a text', () => {
  const els = scene([{ op: 'diagram', layout: 'LR',
    nodes: [{ key: 'user', label: 'ユーザー' }, { key: 'lb', label: 'LB' }, { key: 'web1', label: 'Web サーバー A' }, { key: 'db', label: 'データベース', shape: 'cylinder' }],
    edges: [{ from: 'user', to: 'lb' }, { from: 'lb', to: 'web1' }, { from: 'db', to: 'web1' }] }]);
  const m = measureDrawing(els, { expect: EXPECT });
  assert.ok(m.complete && !m.pass);
  assert.deepEqual(m.boxes, { found: 4, total: 5, missing: ['web2'] });
  // db → web1 is drawn against the direction asked for; the links of the missing box are missing too.
  assert.deepEqual(m.links, { found: 2, total: 5, missing: ['lb>web2', 'web1>db', 'web2>db'] });
  assert.deepEqual(m.shapes, { found: 1, total: 2, missing: ['user'] });
  assert.deepEqual(m.groups, { found: 0, total: 1, missing: ['web1+web2'] });
  assert.deepEqual(m.texts, { found: 0, total: 1, missing: ['HTTPS'] });
  // With no direction asked for, the same line is found; a plain line counts either way in any case.
  assert.equal(measureDrawing(els, { expect: { ...EXPECT, undirected: true } }).links.found, 3);
  const plain = scene([{ op: 'diagram', nodes: [{ key: 'web1', label: 'Web' }, { key: 'db', label: 'DB' }], edges: [{ from: 'db', to: 'web1', kind: 'line' }] }]);
  assert.equal(measureDrawing(plain, { expect: { boxes: [{ name: 'web1', text: ['Web'] }, { name: 'db', text: ['DB'] }], links: [['web1', 'db']] } }).links.found, 1);
});

test('finding boxes: wording in any width or case, the smallest match (not the frame), never one element twice, a link to either of two', () => {
  const els = scene([{ op: 'diagram',
    nodes: [{ key: 'a', label: 'ＡＰＩ　サーバー' }, { key: 'b', label: 'api gateway' }, { key: 'q', label: 'キュー' }],
    edges: [{ from: 'b', to: 'q' }],
    groups: [{ key: 'g', label: 'API', members: ['a', 'b'] }] }]);
  const expect: Expect = { boxes: [{ name: 'gw', text: ['API Gateway', 'ゲートウェイ'] }, { name: 'api', text: ['api サーバー', 'API'] }, { name: 'queue', text: ['queue', 'キュー'] }], links: [['gw|api', 'queue'], ['api|gw', 'queue']], groups: [{ text: ['API'], holds: ['gw', 'api'] }] };
  const m = measureDrawing(els, { expect });
  assert.deepEqual([m.boxes.found, m.links.found, m.groups.found], [3, 2, 1]);
  // Two boxes asked for with the same words need two elements.
  const two = measureDrawing(els, { expect: { boxes: [{ name: 'q1', text: ['キュー'] }, { name: 'q2', text: ['キュー'] }] } });
  assert.deepEqual(two.boxes, { found: 1, total: 2, missing: ['q2'] });
  // A table is found by any of its cells; a text by its words; a box with a picture by its label, and a line to the picture counts.
  const mixed = scene([
    { op: 'create', ref: 't', element: { type: 'table', x: 0, y: 0, rows: [['顧客', '型'], ['id', 'int']] } },
    { op: 'create', ref: 'n', element: { type: 'note', x: 400, y: 0, text: '注意: 夜間は停止' } },
    { op: 'connect', from: 't', to: 'n' },
  ]);
  const mm = measureDrawing(mixed, { expect: { boxes: [{ name: 'customer', text: ['顧客'] }, { name: 'memo', text: ['夜間'] }], links: [['customer', 'memo']] } });
  assert.deepEqual([mm.boxes.found, mm.links.found], [2, 1]);
});

test('a link is a link when the drawing joins the two its own way: through a step of its own, to a second box of the same words, to a pin inside a part', () => {
  // A decision the request did not name stands between the check and what follows it.
  const through = scene([{ op: 'diagram', layout: 'LR',
    nodes: [{ key: 'scan', label: '検査' }, { key: 'ok', label: '結果は？', shape: 'diamond' }, { key: 'deploy', label: 'デプロイ' }, { key: 'notify', label: '通知' }, { key: 'other', label: 'ビルド' }],
    edges: [{ from: 'scan', to: 'ok' }, { from: 'ok', to: 'deploy' }, { from: 'ok', to: 'notify' }, { from: 'other', to: 'scan' }] }]);
  const flow: Expect = { boxes: [{ name: 'scan', text: ['検査'] }, { name: 'deploy', text: ['デプロイ'] }, { name: 'notify', text: ['通知'] }, { name: 'build', text: ['ビルド'] }], links: [['scan', 'deploy'], ['scan', 'notify'], ['build', 'deploy'], ['deploy', 'scan']] };
  // Not through another box that was asked for (build → scan → … → deploy is no line from build to deploy), and not backwards.
  assert.deepEqual(measureDrawing(through, { expect: flow }).links, { found: 2, total: 4, missing: ['build>deploy', 'deploy>scan'] });
  // Two ends drawn where one was asked for: a line to either is a line to "the end".
  const ends = scene([{ op: 'diagram', nodes: [{ key: 'save', label: '保存' }, { key: 'back', label: '差し戻し' }, { key: 'e1', label: '終了', shape: 'pill' }, { key: 'e2', label: '終了', shape: 'pill' }], edges: [{ from: 'save', to: 'e1' }, { from: 'back', to: 'e2' }] }]);
  assert.equal(measureDrawing(ends, { expect: { boxes: [{ name: 'save', text: ['保存'] }, { name: 'back', text: ['差し戻し'] }, { name: 'end', text: ['終了'] }], links: [['save', 'end'], ['back', 'end']] } }).links.found, 2);
  // A part drawn as a box with its name written beside it and its pins as little boxes inside: a wire between pins joins the parts.
  const parts = scene([
    { op: 'create', element: { type: 'text', x: 60, y: -40, text: 'マイコン' } }, { op: 'create', ref: 'mcu', element: { type: 'rectangle', x: 0, y: 0, width: 200, height: 200 } },
    { op: 'create', ref: 'p1', element: { type: 'rectangle', x: 130, y: 40, width: 70, height: 30, labels: { center: 'GPIO4' } } },
    { op: 'create', ref: 'sensor', element: { type: 'rectangle', x: 400, y: 0, width: 200, height: 200, labels: { top: 'センサー' } } },
    { op: 'create', ref: 'p2', element: { type: 'rectangle', x: 400, y: 40, width: 70, height: 30, labels: { center: 'DATA' } } },
    { op: 'create', ref: 'led', element: { type: 'rectangle', x: 400, y: 300, width: 100, height: 80, labels: { center: 'LED' } } },
    { op: 'connect', from: 'p1', to: 'p2' },
  ]);
  const wires = measureDrawing(parts, { expect: { boxes: [{ name: 'mcu', text: ['マイコン'] }, { name: 'sensor', text: ['センサー'] }, { name: 'led', text: ['LED'] }], links: [['mcu', 'sensor'], ['mcu', 'led']], undirected: true } });
  assert.deepEqual([wires.boxes.found, wires.links], [3, { found: 1, total: 2, missing: ['mcu>led'] }]);
});

test('warnings are counted over the whole finished drawing, by kind', () => {
  const els = scene([
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 200, height: 100, labels: { center: 'A' } } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 150, y: 50, width: 200, height: 100, labels: { center: 'B' } } },
    { op: 'create', ref: 'c', element: { type: 'rectangle', x: 600, y: 0, width: 40, height: 30, labels: { center: 'a label far too long for this little box' } } },
    { op: 'create', ref: 'd', element: { type: 'rectangle', x: 0, y: 400, width: 100, height: 60 } },
    { op: 'create', ref: 'e', element: { type: 'rectangle', x: 300, y: 400, width: 100, height: 60 } },
    { op: 'create', ref: 'f', element: { type: 'rectangle', x: 600, y: 400, width: 100, height: 60 } },
    { op: 'connect', from: 'd', to: 'f' },
  ]);
  // A later change elsewhere: apply_ops would say nothing of the old faults; the count still has them.
  const later = scene([{ op: 'create', element: { type: 'text', x: 0, y: 900, text: 'later' } }], els);
  assert.equal(sceneWarnings(later, approxMeasure).length, 3);
  assert.deepEqual(measureDrawing(later, { expect: { boxes: [] } }).warnings, { overlap: 1, label: 1, lineAcross: 1, looseEnd: 0, pins: 0, text: 0, total: 3 });
  assert.ok(!measureDrawing(later, { expect: { boxes: [] } }).pass);
});

test('line crossings: two lines that cross count once; lines from one box do not; loose ends are counted', () => {
  const els = scene([
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 80, height: 60 } }, { op: 'create', ref: 'b', element: { type: 'rectangle', x: 400, y: 300, width: 80, height: 60 } },
    { op: 'create', ref: 'c', element: { type: 'rectangle', x: 400, y: 0, width: 80, height: 60 } }, { op: 'create', ref: 'd', element: { type: 'rectangle', x: 0, y: 300, width: 80, height: 60 } },
    { op: 'connect', from: 'a', to: 'b' }, { op: 'connect', from: 'c', to: 'd' }, { op: 'connect', from: 'a', to: 'c' }, { op: 'connect', from: 'a', to: 'd' },
    { op: 'create', element: { type: 'arrow', x: 0, y: 0, points: [[600, 0], [700, 100]] } }, { op: 'create', element: { type: 'line', x: 0, y: 0, points: [[700, 0], [600, 100]] } },
  ]);
  const m = measureDrawing(els, { expect: { boxes: [] } });
  assert.deepEqual([m.crossings, m.looseLines], [2, 2]);
  // The four boxes took their refs as keys, the four lines between them are called from>to; the two loose ones have no name.
  assert.equal(m.keyShare, 0.8);
});

test('an empty or missing drawing is not complete, and nothing divides by zero', () => {
  const m = measureDrawing([], { expect: EXPECT });
  assert.ok(!m.complete && !m.pass);
  assert.deepEqual([m.boxes.found, m.elements.total, m.size, m.keyShare, m.crossings], [0, 0, null, 0, 0]);
  const none = measureDrawing(null, { expect: EXPECT });
  assert.ok(!none.complete && !none.pass && none.boxes.total === 5);
});

test('an edit of a keyed drawing: the old boxes keep their ids; a box deleted and made again does not', () => {
  const start = scene([WEB]);
  const expect: Expect = { boxes: [...EXPECT.boxes, { name: 'cache', text: ['キャッシュ', 'Redis'] }], links: [['web1', 'cache']] };
  const good = scene([{ op: 'diagram', nodes: [{ key: 'cache', label: 'キャッシュ', shape: 'cylinder' }], edges: [{ from: 'web1', to: 'cache' }] }], start);
  const m = measureDrawing(good, { expect, edit: {} }, start);
  assert.deepEqual(m.edit, { boxIdsKept: { found: 6, total: 6, missing: [] }, targetChanged: null, othersUnchanged: null });
  assert.ok(m.pass);
  const redone = scene([{ op: 'delete', ids: ['db'] }, { op: 'diagram', nodes: [{ key: 'db', label: 'DB', shape: 'cylinder' }, { key: 'cache', label: 'キャッシュ' }], edges: [{ from: 'web1', to: 'db' }, { from: 'web2', to: 'db' }, { from: 'web1', to: 'cache' }] }], start);
  const r = measureDrawing(redone, { expect, edit: {} }, start);
  assert.deepEqual(r.edit?.boxIdsKept, { found: 5, total: 6, missing: ['DB'] });
  assert.ok(r.boxes.found === 6 && !r.pass);
});

test('an edit of one thing among look-alikes: the left one renamed and recoloured, everything else exactly as it was', () => {
  const start = scene([
    { op: 'create', ref: 'l', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'Worker' } } }, { op: 'create', ref: 'r', element: { type: 'rectangle', x: 300, y: 0, labels: { center: 'Worker' } } },
    { op: 'create', ref: 'q', element: { type: 'diamond', x: 150, y: 200, labels: { center: 'Queue' } } }, { op: 'connect', from: 'l', to: 'q' }, { op: 'connect', from: 'r', to: 'q' },
  ]);
  const edit = { target: { text: ['Worker'], pick: 'left' as const, newText: ['旧 Worker', 'Worker (旧)'], restyled: true }, othersFixed: true };
  const expect: Expect = { boxes: [{ name: 'old', text: ['旧 Worker', 'Worker (旧)'] }, { name: 'worker', text: ['Worker'] }, { name: 'queue', text: ['Queue'] }], links: [['old', 'queue'], ['worker', 'queue']] };
  const left = start[0].id, right = start[1].id;
  const good = scene([{ op: 'label', id: left, slot: 'center', text: '旧 Worker' }, { op: 'update', id: left, set: { backgroundColor: 'red.2' } }], start);
  const m = measureDrawing(good, { expect, edit }, start);
  assert.deepEqual([m.edit?.targetChanged, m.edit?.othersUnchanged], [true, { found: 3, total: 3, missing: [] }]);
  assert.ok(m.pass);
  // The wrong one changed; the right one changed but another moved too; renamed but not recoloured.
  const wrong = measureDrawing(scene([{ op: 'label', id: right, slot: 'center', text: '旧 Worker' }, { op: 'update', id: right, set: { backgroundColor: 'red.2' } }], start), { expect, edit }, start);
  assert.ok(wrong.edit?.targetChanged === false && !wrong.pass);
  const moved = measureDrawing(scene([{ op: 'label', id: left, slot: 'center', text: '旧 Worker' }, { op: 'update', id: left, set: { backgroundColor: 'red.2' } }, { op: 'move', ids: [start[2].id], dx: 0, dy: 40 }], start), { expect, edit }, start);
  assert.ok(moved.edit?.targetChanged === true && moved.edit.othersUnchanged?.found === 1 && !moved.pass, JSON.stringify(moved.edit));
  const plain = measureDrawing(scene([{ op: 'label', id: left, slot: 'center', text: '旧 Worker' }], start), { expect, edit }, start);
  assert.equal(plain.edit?.targetChanged, false);
});

const line = (o: unknown): string => JSON.stringify(o);
const RECORD = [
  line({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-5', claude_code_version: '2.1.332' }),
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__konai-draw__apply_ops', input: { file: 'a.konai', ops: [{ op: 'diagram', nodes: [] }, { op: 'create' }, { op: 'connect' }] } }] } }),
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: [{ type: 'text', text: 'operation 0: a diagram needs nodes, edges or groups' }] }] } }),
  line({ type: 'assistant', message: { content: [{ type: 'text', text: 'again' }, { type: 'tool_use', id: 't2', name: 'mcp__konai-draw__apply_ops', input: { file: 'a.konai', ops: [{ op: 'diagram', nodes: [{ key: 'a' }] }] } }] } }),
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: '{"revision":"x","ids":[],"refs":{},"warnings":["overlap: a and b","label too big for its shape: c"]}' }] }] } }),
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't3', name: 'mcp__konai-draw__render', input: { file: 'a.konai' } }, { type: 'tool_use', id: 't4', name: 'mcp__konai-draw__render', input: { file: 'a.konai', showIds: true } }, { type: 'tool_use', id: 't5', name: 'mcp__konai-draw__describe', input: { file: 'a.konai' } }, { type: 'tool_use', id: 't6', name: 'mcp__konai-draw__undo', input: {} }, { type: 'tool_use', id: 't7', name: 'mcp__konai-draw__list_icons', input: { query: 'db' } }] } }),
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't8', name: 'mcp__konai-draw__guide', input: { topic: 'ports' } }, { type: 'tool_use', id: 't9', name: 'mcp__konai-draw__guide', input: {} }] } }),
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't3', content: [{ type: 'image', source: { type: 'base64', data: 'A'.repeat(5000) } }] }] } }),
  'not json at all',
  line({ type: 'result', subtype: 'success', is_error: false, num_turns: 4, duration_ms: 12500, total_cost_usd: 0.0425, usage: { input_tokens: 10, output_tokens: 700, cache_read_input_tokens: 9000, cache_creation_input_tokens: 800 } }),
];

test('the steps of a session, read from its record', () => {
  assert.deepEqual(stepsOf(RECORD), {
    finished: true, stop: 'success', model: 'claude-sonnet-5-5', cli: '2.1.332',
    applyOps: 2, refused: 1, ops: 4, opKinds: { diagram: 2, create: 1, connect: 1 }, warningsSeen: 2,
    render: 2, renderIds: 1, describe: 1, undo: 1, listIcons: 1, listTemplates: 0, guide: 2, guideTopics: ['ports', ''], selectedSaid: 0, userChangesSaid: 0, exports: 0, exportsRefused: 0, otherTools: 0,
    turns: 4, seconds: 12.5, costUsd: 0.0425, tokens: { input: 10, output: 700, cacheRead: 9000, cacheWrite: 800 },
  });
  // A session cut short (over its cap, or killed): what was done is still counted.
  const cut = stepsOf([...RECORD.slice(0, 5), line({ type: 'result', subtype: 'error_max_budget_usd', is_error: true, num_turns: 2, duration_ms: 3000, total_cost_usd: 0.5 })]);
  assert.deepEqual([cut.finished, cut.stop, cut.applyOps, cut.costUsd], [false, 'error_max_budget_usd', 2, 0.5]);
  const killed = stepsOf(RECORD.slice(0, 3));
  assert.deepEqual([killed.finished, killed.stop, killed.applyOps, killed.turns, killed.costUsd], [false, null, 1, null, null]);
  assert.deepEqual(stepsOf([]).applyOps, 0);
});

test('a record is kept without its pictures', () => {
  const kept = withoutPictures(RECORD[7]);
  assert.ok(kept.length < 400 && kept.includes('"data":"(5000 characters left out)"') && JSON.parse(kept).message.content[0].content[0].type === 'image');
  assert.equal(withoutPictures(RECORD[1]), RECORD[1]);
  assert.equal(withoutPictures('not json at all'), 'not json at all');
});

test('wires from pin to pin: by ports, by little boxes on a part, by the text at a wire\'s end, and over a rail', () => {
  const expect = {
    boxes: [{ name: 'mcu', text: ['MCU'] }, { name: 'sensor', text: ['Sensor'] }, { name: 'led', text: ['LED'] }],
    pinLinks: [['mcu', 'GPIO4', 'sensor', 'DATA'], ['mcu', 'GND', 'sensor', 'GND'], ['mcu', 'GND', 'led', '-|K']] as [string, string, string, string][],
    tied: true,
  };
  const parts = [
    { op: 'create', ref: 'mcu', element: { type: 'rectangle', key: 'mcu', x: 0, y: 0, width: 160, height: 240, labels: { top: 'MCU' }, ports: { right: ['GPIO4', 'GND'] } } },
    { op: 'create', ref: 'sensor', element: { type: 'rectangle', key: 'sensor', x: 400, y: 0, width: 160, height: 120, labels: { top: 'Sensor' }, ports: { left: ['DATA', 'GND'] } } },
    { op: 'create', ref: 'led', element: { type: 'rectangle', key: 'led', x: 400, y: 300, width: 100, height: 80, labels: { top: 'LED' }, ports: { left: ['+', '-'] } } },
  ];
  // By ports, the grounds joined on a rail.
  const byPorts = scene([...parts,
    { op: 'connect', from: 'mcu.GPIO4', to: 'sensor.DATA', kind: 'line' },
    { op: 'create', ref: 'gnd', element: { type: 'line', points: [[200, 450], [700, 450]] } },
    { op: 'connect', from: 'mcu.GND', to: 'gnd', kind: 'line', route: 'elbow' },
    { op: 'connect', from: 'sensor.GND', to: 'gnd', kind: 'line', toAt: 0.9 },
    { op: 'connect', from: 'led.-', to: 'gnd', kind: 'line', route: 'elbow' },
  ]);
  const m = measureDrawing(byPorts, { expect });
  assert.deepEqual(m.pinLinks, { found: 3, total: 3, missing: [] });
  // The rail drawn as a bar with a dot where each wire joins it: the dots are joints of the bar. Without the bar, three dots join nothing.
  const dotted = (bar: unknown[]) => scene([...parts,
    { op: 'connect', from: 'mcu.GPIO4', to: 'sensor.DATA', kind: 'line' },
    ...bar,
    ...[['j1', 250], ['j2', 620], ['j3', 330]].map(([key, x]) => ({ op: 'create', element: { type: 'ellipse', key, x, y: 449, width: 12, height: 12 } })),
    { op: 'connect', from: 'mcu.GND', to: 'j1', kind: 'line', route: 'elbow' },
    { op: 'connect', from: 'sensor.GND', to: 'j2', kind: 'line', route: 'elbow' },
    { op: 'connect', from: 'led.-', to: 'j3', kind: 'line', route: 'elbow' },
  ]);
  const joined = measureDrawing(dotted([{ op: 'create', element: { type: 'rectangle', key: 'gnd', x: 200, y: 450, width: 500, height: 10 } }]), { expect });
  assert.deepEqual([joined.pinLinks, joined.looseLines], [{ found: 3, total: 3, missing: [] }, 0]);
  assert.deepEqual(measureDrawing(dotted([]), { expect }).pinLinks.missing, ['mcu.GND>sensor.GND', 'mcu.GND>led.-']);
  // The rail drawn as a line with the dots on it: the same (leftovers, 2026-12-22).
  const onLine = measureDrawing(dotted([{ op: 'create', element: { type: 'line', key: 'gnd', points: [[200, 455], [700, 455]] } }]), { expect });
  assert.deepEqual([onLine.pinLinks, onLine.looseLines], [{ found: 3, total: 3, missing: [] }, 0]);
  // The rail has free ends and is no loose line; the wires on it do not cross each other.
  assert.deepEqual([m.looseLines, m.pass], [0, true]);
  // The wrong pin: named.
  const wrong = measureDrawing(scene([...parts, { op: 'connect', from: 'mcu.GND', to: 'sensor.DATA', kind: 'line' }]), { expect });
  assert.deepEqual(wrong.pinLinks.missing, ['mcu.GPIO4>sensor.DATA', 'mcu.GND>sensor.GND', 'mcu.GND>led.-']);
  assert.ok(!wrong.pass && wrong.passBefore, 'the rule before did not look at pins');
  // A wire that stops short of the parts is tied to nothing: no wire from pin to pin, and loose.
  const loose = measureDrawing(scene([...parts, { op: 'create', element: { type: 'line', points: [[200, 80], [360, 40]] } }]), { expect });
  assert.deepEqual([loose.pinLinks.found, loose.looseLines, loose.pass], [0, 1, false]);
  // One made by coordinates from port to port is tied to those ports.
  const drawn = measureDrawing(scene([...parts, { op: 'create', element: { type: 'line', points: [[160, 80], [400, 40]] } }]), { expect });
  assert.deepEqual([drawn.pinLinks.missing, drawn.looseLines], [['mcu.GND>sensor.GND', 'mcu.GND>led.-'], 0]);
  // Pins as texts beside sides and places (the way before ports): the text nearest each end names the pin.
  const byTexts = scene([
    { op: 'create', ref: 'mcu', element: { type: 'rectangle', x: 0, y: 0, width: 160, height: 240, labels: { top: 'MCU' } } },
    { op: 'create', ref: 'sensor', element: { type: 'rectangle', x: 400, y: 0, width: 160, height: 120, labels: { top: 'Sensor' } } },
    { op: 'create', element: { type: 'text', x: 100, y: 110, text: 'GPIO4', fontSize: 14 } },
    { op: 'create', element: { type: 'text', x: 410, y: 50, text: 'DATA', fontSize: 14 } },
    { op: 'connect', from: 'mcu', to: 'sensor', kind: 'line', fromSide: 'right', fromAt: 0.5, toSide: 'left', toAt: 0.5 },
  ]);
  assert.deepEqual(measureDrawing(byTexts, { expect }).pinLinks.missing, ['mcu.GND>sensor.GND', 'mcu.GND>led.-']);
});

test('hints are counted by kind and never fail a drawing; the rule before is kept beside the new one', () => {
  const els = scene([
    ...['a', 'b', 'c', 'd'].map((k, i) => ({ op: 'create', ref: k, element: { type: 'rectangle', x: (i % 2) * 400, y: Math.floor(i / 2) * 300, width: 120, height: 60, labels: { center: k.toUpperCase() } } })),
    { op: 'connect', from: 'a', to: 'd' }, { op: 'connect', from: 'b', to: 'c' },
  ]);
  const m = measureDrawing(els, { expect: { boxes: [{ name: 'a', text: ['A'] }] } });
  assert.deepEqual(m.hints, { cross: 1, contrast: 0, shape: 0, crowded: 0, looseOnLine: 0, total: 1 });
  assert.deepEqual([m.crossings, m.warnings.total, m.pass, m.passBefore], [1, 0, true, true]);
  // A text too small is a warning of the new kinds: it fails now, and would not have before.
  const small = measureDrawing(scene([{ op: 'create', element: { type: 'text', x: 0, y: 700, text: 'fine print', fontSize: 8 } }], els), { expect: { boxes: [{ name: 'a', text: ['A'] }] } });
  assert.deepEqual([small.warnings.text, small.pass, small.passBefore], [1, false, true]);
});

test('a theme asked for: in the theme it passes; a colour of one\'s own, or no stress where it was asked, does not', () => {
  const two = (extra: object, pay: object = { style: 'accent' }) => ({ op: 'diagram', ...extra, nodes: [{ key: 'api', label: 'API' }, { key: 'db', label: 'DB' }, { key: 'pay', label: '決済', ...pay }], edges: [{ from: 'api', to: 'db' }, { from: 'api', to: 'pay' }] });
  const expect: Expect = { boxes: [{ name: 'api', text: ['API'] }, { name: 'db', text: ['DB'] }, { name: 'pay', text: ['決済'] }], links: [['api', 'db'], ['api', 'pay']], theme: 'spec', accent: ['pay'] };
  const good = measureDrawing(scene([two({ theme: 'spec' })]), { expect });
  assert.deepEqual([good.theme, good.pass], [{ found: 5, total: 5, missing: [] }, true]);
  // No theme at all: every box and line is off it (the stressed box is stressed all the same).
  const none = measureDrawing(scene([two({})]), { expect });
  assert.equal(none.pass, false);
  assert.equal(none.theme?.found, 1);
  // In the theme, but one box in a colour of its own and nothing stressed.
  const own = measureDrawing(scene([two({ theme: 'spec' }, {}), { op: 'update', id: 'db', set: { backgroundColor: '#ff0000' } }]), { expect });
  assert.deepEqual(own.theme?.missing, ['DB #ff0000', '決済 is not stressed']);
  // Without a theme asked for there is no such count.
  assert.equal(measureDrawing(scene([two({})]), { expect: { boxes: expect.boxes } }).theme, undefined);
});

test('pictures asked for by role: a box without the picture that suits it is missing', () => {
  const expect: Expect = { boxes: [{ name: 'db', text: ['DB'] }], icons: [['db', 'infra/n02.png']] };
  const m = measureDrawing(scene([{ op: 'create', element: { type: 'rectangle', key: 'db', x: 0, y: 0, labels: { center: 'DB' } } }]), { expect }, null, { 'infra/n02.png': 'abc' });
  assert.deepEqual([m.icons, m.pass], [{ found: 0, total: 1, missing: ['db: infra/n02.png'] }, false]);
});

test('a soft look asked for: pencil fills on half the boxes and round corners on half the plain ones; an area asked for: behind what it marks', () => {
  const nodes = [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C' }];
  const boxes = [{ name: 'a', text: ['A'] }, { name: 'b', text: ['B'] }, { name: 'c', text: ['C'] }];
  const soft = measureDrawing(scene([{ op: 'diagram', theme: '色鉛筆', nodes }]), { expect: { boxes, soft: { radius: 12 } } });
  assert.deepEqual([soft.soft, soft.pass], [{ found: 2, total: 2, missing: [] }, true]);
  const plain = measureDrawing(scene([{ op: 'diagram', nodes }]), { expect: { boxes, soft: { radius: 12 } } });
  assert.deepEqual([plain.soft?.missing, plain.pass], [['pencil fills 0/3', 'round corners 0/3'], false]);
  // One box of three in pencil, the corners written but small.
  const some = measureDrawing(scene([{ op: 'diagram', nodes: [{ ...nodes[0], style: { backgroundColor: 'skyBlue', fillStyle: 'pencil', cornerRadius: 4 } }, nodes[1], nodes[2]] }]), { expect: { boxes, soft: { radius: 12 } } });
  assert.deepEqual(some.soft?.missing, ['pencil fills 1/3', 'round corners 0/3']);
  const made = scene([{ op: 'diagram', nodes }]);
  const marked = measureDrawing(scene([{ op: 'create', element: { type: 'rectangle', contains: ['a', 'b'], style: { preset: 'pencil', color: 'yellow' } } }], made), { expect: { boxes, mark: ['a', 'b'] } });
  assert.deepEqual([marked.mark, marked.pass], [{ found: 2, total: 2, missing: [] }, true]);
  // A frame that is not filled is no area coloured in; an opaque area in front of the boxes is not behind them (see-through, it marks them).
  const framed = measureDrawing(scene([{ op: 'create', element: { type: 'rectangle', contains: ['a', 'b'], style: { backgroundColor: 'transparent' } } }], made), { expect: { boxes, mark: ['a', 'b'] } });
  assert.deepEqual(framed.mark?.missing, ['a', 'b']);
  const a = made.find((e) => e.key === 'a');
  const front = measureDrawing(scene([{ op: 'create', element: { type: 'rectangle', x: (a?.x ?? 0) - 10, y: (a?.y ?? 0) - 10, width: 400, height: 400, style: { preset: 'pencil', color: 'yellow' } } }], made), { expect: { boxes, mark: ['a'] } });
  assert.deepEqual(front.mark?.missing, ['a']);
});

test('an area coloured in may have a line of its own, or lie see-through over what it marks', () => {
  const nodes = [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C' }];
  const boxes = [{ name: 'a', text: ['A'] }, { name: 'b', text: ['B'] }, { name: 'c', text: ['C'] }];
  const made = scene([{ op: 'diagram', nodes }]);
  const lined = measureDrawing(scene([{ op: 'create', element: { type: 'rectangle', contains: ['a', 'b'], style: { backgroundColor: '#fff3b0', strokeColor: '#e0b400' } } }], made), { expect: { boxes, mark: ['a', 'b'] } });
  assert.deepEqual(lined.mark?.missing, []);
  const a = made.find((e) => e.key === 'a');
  const over = measureDrawing(scene([{ op: 'create', element: { type: 'rectangle', x: (a?.x ?? 0) - 10, y: (a?.y ?? 0) - 10, width: 400, height: 400, style: { backgroundColor: '#fef08a', opacity: 40 } } }], made), { expect: { boxes, mark: ['a'] } });
  assert.deepEqual(over.mark?.missing, []);
});
