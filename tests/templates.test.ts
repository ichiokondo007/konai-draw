// Templates: what a file says of itself as one, finding one, and the template operation — the drawing it makes
// of an empty one, the copy it puts beside what is there, the slots written over, what it refuses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { freeTemplateName, layeredTemplates, nameTaken, rankTemplates, readTemplate, slotElement, takenInTemplate, templateIdFrom, templateListing, templateNamed, templateText, templatesNear } from '../src/core/templates.ts';
import type { Template } from '../src/core/templates.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { DrawElement } from '../src/core/types.ts';

const base = (more: Partial<OpsContext> = {}): OpsContext => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...more });
const made = (ops: unknown[], c: OpsContext = base()) => { const r = applyOps([], ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };

/** A three-tier drawing: user → lb → app → db, with a title. */
const tiers = made([
  { op: 'create', element: { type: 'text', key: 'title', x: 0, y: -60, text: '3 層の構成図' } },
  { op: 'diagram', layout: 'LR', nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'lb', label: 'ロードバランサー' }, { key: 'app', label: 'アプリ' }, { key: 'db', label: 'データベース', shape: 'cylinder' }],
    edges: [{ from: 'user', to: 'lb' }, { from: 'lb', to: 'app', label: 'HTTP' }, { from: 'app', to: 'db' }] },
]);
const META = { name: '3 層の構成図', description: '利用者 → 入口 → アプリ → データベース。Web の構成を説明するときに。', tags: ['構成図', 'web'],
  slots: [{ key: 'lb', hint: '入口の名前' }, { key: 'app', hint: 'アプリの名前' }, { key: 'db', hint: 'データベースの名前' }, { key: 'gone', hint: 'not there' }] };
const tiersText = templateText(tiers.elements, { theme: 'spec' }, {}, META);
const TIERS = readTemplate(tiersText, 'three-tier', 'user') as Template;
const seq = made([{ op: 'sequence', actors: ['利用者', 'Web'], messages: [{ from: '利用者', to: 'Web', label: '開く' }] }]);
const SEQ = readTemplate(templateText(seq.elements, { kinds: seq.kinds }, {}, { name: 'やり取りの型', description: '2 者のやり取り', tags: ['シーケンス'], slots: [] }), 'talk', 'project') as Template;
const all = [TIERS, SEQ];
const ctx = (more: Partial<OpsContext> = {}): OpsContext => base({ template: (id) => templateNamed(all, id) ?? `no template ${id}`, ...more });
const run = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()) => { const r = applyOps(els, ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, `no ${k}`); return el; };
const label = (el: DrawElement): string => ('labels' in el ? el.labels?.center ?? '' : '');

test('a template is a drawing that says what it is: name, description, tags, slots (one whose element is gone is dropped)', () => {
  assert.equal(TIERS.name, '3 層の構成図');
  assert.deepEqual(TIERS.tags, ['構成図', 'web']);
  assert.deepEqual(TIERS.slots.map((s) => s.key), ['lb', 'app', 'db']);
  assert.equal(TIERS.appState.theme, 'spec');
  assert.equal(TIERS.elements.length, tiers.elements.length);
  // An ordinary drawing in the folder is a template called by its file's name, with no slots.
  const plain = readTemplate(serialize(tiers.elements, {}), 'my-drawing', 'user');
  assert.equal(plain?.name, 'my-drawing');
  assert.deepEqual(plain?.slots, []);
  assert.equal(readTemplate('{"type":"konai-draw","elements":[]}', 'empty', 'user'), null);
  assert.equal(readTemplate('not json', 'x', 'user'), null);
});

test('finding one: by id or name; ranked by tag, then name, then description; near names for one that is not there', () => {
  assert.equal(templateNamed(all, 'three-tier'), TIERS);
  assert.equal(templateNamed(all, '3 層の構成図'), TIERS);
  assert.equal(templateNamed(all, '３ 層の構成図'), TIERS);
  assert.equal(templateNamed(all, 'nothing'), null);
  assert.deepEqual(rankTemplates(all, '').map((t) => t.id), ['three-tier', 'talk']);
  assert.deepEqual(rankTemplates(all, 'web').map((t) => t.id), ['three-tier']);
  assert.deepEqual(rankTemplates(all, 'やり取り').map((t) => t.id), ['talk']);
  assert.deepEqual(rankTemplates(all, '', null, 'sequence').map((t) => t.id), ['talk']);
  assert.deepEqual(rankTemplates(all, '', '構成図').map((t) => t.id), ['three-tier']);
  assert.deepEqual(templatesNear(all, '3層の図').map((t) => t.id), ['three-tier']);
  const listed = templateListing(TIERS);
  assert.deepEqual((listed.slots as { key: string; now: string }[]).map((s) => [s.key, s.now]), [['lb', 'ロードバランサー'], ['app', 'アプリ'], ['db', 'データベース']]);
  assert.equal(templateListing(SEQ).kind, 'sequence');
  // The working folder's goes before the user's of the same id.
  const mine = { ...TIERS, name: 'mine', source: 'project' as const };
  assert.equal(layeredTemplates([mine], [TIERS, SEQ]).length, 2);
  assert.equal(layeredTemplates([mine], [TIERS, SEQ])[0].name, 'mine');
  assert.equal(templateIdFrom('3 層の構成図', []), '3-層の構成図');
  assert.equal(templateIdFrom('a/b:c', ['a-b-c']), 'a-b-c-2');
});

test('template on an empty drawing: the template is the drawing — its places, keys, theme; slots written over; the rest as it was', () => {
  const r = run([], [{ op: 'template', id: '3 層の構成図', fill: { lb: 'API ゲートウェイ', db: 'MySQL' } }]);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.elements.length, TIERS.elements.length);
  assert.equal(label(key(r.elements, 'lb')), 'API ゲートウェイ');
  assert.equal(label(key(r.elements, 'db')), 'MySQL');
  assert.equal(label(key(r.elements, 'app')), 'アプリ');
  assert.equal(r.theme, 'spec');
  const was = key(TIERS.elements, 'user'), now = key(r.elements, 'user');
  assert.equal(now.x, was.x);
  assert.notEqual(now.id, was.id);
  // The lines are tied to the copies.
  const ids = new Set(r.elements.map((e) => e.id));
  for (const el of r.elements) if (el.type === 'arrow') assert.ok(el.startBinding && ids.has(el.startBinding.elementId) && el.endBinding && ids.has(el.endBinding.elementId));
  assert.ok(r.refs.lb, 'the placed elements can be named by their keys');
  // Later operations of the same list name what was placed.
  const more = run([], [{ op: 'template', id: 'three-tier' }, { op: 'update', id: 'app', set: { label: '注文 API' } }]);
  assert.equal(label(key(more.elements, 'app')), '注文 API');
});

test('template in a drawing that holds things: beside them (or at x, y); the same one again needs a prefix; the theme stays the drawing\'s', () => {
  const first = run([], [{ op: 'create', element: { type: 'rectangle', key: 'mine', x: 0, y: 0, width: 100, height: 60 } }, { op: 'template', id: 'three-tier' }]);
  const box = key(first.elements, 'mine');
  for (const el of first.elements) if (el !== box) assert.ok(el.x >= box.x + box.width + 100, `${el.key ?? el.type} is beside what was there`);
  assert.match(refused(first.elements, [{ op: 'template', id: 'three-tier' }]), /already has an element called .*prefix/);
  const second = run(first.elements, [{ op: 'template', id: 'three-tier', prefix: 'b', x: 0, y: 600, fill: { lb: 'B の入口' } }]);
  assert.equal(label(key(second.elements, 'b.lb')), 'B の入口');
  assert.equal(label(key(second.elements, 'lb')), 'ロードバランサー');
  assert.equal(Math.min(...second.elements.filter((e) => e.key?.startsWith('b.')).map((e) => e.y)) >= 590, true);
  // A drawing with a theme keeps it.
  const themed = run(first.elements, [{ op: 'template', id: 'three-tier', prefix: 'c' }], ctx({ theme: 'standard' }));
  assert.equal(themed.theme, undefined);
});

test('a template made with a kind brings the kind: the kind\'s operation goes on from it', () => {
  const r = run([], [{ op: 'template', id: 'talk' }]);
  assert.equal(r.kinds?.[0]?.kind, 'sequence');
  const more = run(r.elements, [{ op: 'sequence', actors: ['利用者', 'Web'], messages: [{ from: '利用者', to: 'Web', label: '開く' }, { from: 'Web', to: '利用者', label: '画面', kind: 'reply' }] }], ctx({ kinds: r.kinds }));
  assert.equal(key(more.elements, '利用者').id, key(r.elements, '利用者').id, 'the actor is the one the template placed');
  assert.deepEqual(more.warnings, []);
});

test('template refusals say what there is', () => {
  assert.match(refused([], [{ op: 'template', id: 'nothing' }]), /no template nothing/);
  assert.match(refused([], [{ op: 'template', id: 'three-tier', fill: { user: 'x' } }]), /no slot user; its slots: lb \(入口の名前\), app/);
  assert.match(refused([], [{ op: 'template', id: 'three-tier', colour: 1 }]), /colour: not a field of template/);
  assert.match(refused([], [{ op: 'template', id: 'three-tier', fill: { lb: 3 } }]), /fill\.lb must be a text/);
  assert.match(refused([], [{ op: 'template', id: 'three-tier', theme: 'nope' }]), /no theme nope/);
  const r = applyOps([], [{ op: 'template', id: 'three-tier' }], base());
  assert.ok(!r.ok && /not available/.test(r.error));
});

test('a slot of a template made with a kind is written through the kind: the kind knows the new words, and nothing is covered', () => {
  const lanes = made([{ op: 'swimlane', lanes: [{ key: 'a', label: '申請者' }, { key: 'b', label: '承認者' }],
    steps: [{ key: 'apply', lane: 'a', label: '申請する' }, { key: 'check', lane: 'b', label: '確認する' }, { key: 'ok', lane: 'b', label: '承認？', shape: 'diamond' }, { key: 'fix', lane: 'a', label: '直す' }],
    edges: [{ from: 'apply', to: 'check' }, { from: 'check', to: 'ok' }, { from: 'ok', to: 'fix', label: 'いいえ' }, { from: 'fix', to: 'check' }] }]);
  assert.deepEqual(lanes.warnings, [], 'a line that leads back past a step does not run through it');
  const FLOW = readTemplate(templateText(lanes.elements, { kinds: lanes.kinds }, {}, { name: '流れ', description: '', tags: [], slots: [{ key: 'a', hint: '' }, { key: 'apply', hint: '' }] }), 'flow', 'user') as Template;
  const c = base({ template: () => FLOW });
  const r = run([], [{ op: 'template', id: 'flow', fill: { a: '社員', apply: '経費をまとめて申請する（領収書つき）' } }], c);
  assert.deepEqual(r.warnings, []);
  const band = key(r.elements, 'a');
  assert.deepEqual(Object.values('labels' in band ? band.labels ?? {} : {}), ['社員'], 'the band has its one title, written over');
  assert.equal(label(key(r.elements, 'apply')), '経費をまとめて申請する（領収書つき）');
  assert.equal(JSON.stringify(r.kinds?.[0]?.spec).includes('社員'), true, 'the kind remembers the new words');
});

test('a drawing opened from a template keeps what the template says of itself, in its file, also of a slot whose element is gone', () => {
  const opened = parse(tiersText);
  assert.ok(opened.ok);
  assert.deepEqual(opened.appState.template, { name: META.name, description: META.description, tags: META.tags, slots: META.slots.slice(0, 3) });
  // Changed (a slot's element deleted) and kept by the app, or in a file: read again it is all there.
  const less = opened.elements.filter((el) => el.key !== 'db');
  const text = serialize(less, opened.appState, {});
  assert.equal('template' in JSON.parse(text).appState, false, 'it lies beside appState, where a template has it');
  const again = parse(text);
  assert.ok(again.ok);
  assert.deepEqual(again.appState.template?.slots.map((s) => s.key), ['lb', 'app', 'db']);
  assert.deepEqual(readTemplate(text, 'x', 'user')?.slots.map((s) => s.key), ['lb', 'app'], 'as a template it has the slots that are there');
  // An ordinary drawing says nothing, and its file is as it always was.
  const plain = parse(serialize(tiers.elements, {}));
  assert.ok(plain.ok);
  assert.equal(plain.appState.template, undefined);
  assert.equal('template' in JSON.parse(serialize(tiers.elements, {})), false);
  for (const raw of [null, 3, [], {}, { name: '' }, { slots: [{ key: 'lb' }] }]) {
    const r = parse(JSON.stringify({ ...JSON.parse(text), template: raw }));
    assert.ok(r.ok && r.appState.template === undefined, JSON.stringify(raw));
  }
});

test('a slot saved from an element with no key is found by the element: in the drawing only, never in the template', () => {
  const els = made([{ op: 'create', element: { type: 'text', x: 0, y: 0, text: '補足' } }]).elements;
  const slot = { key: '補足', hint: 'h', of: els[0].id };
  assert.equal(slotElement(slot, els), els[0]);
  assert.equal(slotElement({ ...slot, of: 'gone' }, els), undefined);
  assert.equal(slotElement(slot, [{ ...els[0], key: 'other' }]), undefined, 'one that has a key of its own by now is another slot');
  const meta = { name: 'n', description: '', tags: [], slots: [slot] };
  const back = parse(serialize(els, { template: meta }));
  assert.deepEqual(back.ok && back.appState.template, meta);
  assert.deepEqual(JSON.parse(templateText([{ ...els[0], key: '補足' }], {}, {}, meta)).template.slots, [{ key: '補足', hint: 'h' }]);
});

test('a name that is taken: one of the user\'s own may be replaced, konai-draw\'s and a folder\'s may not; a free name is offered', () => {
  const builtin = { ...TIERS, id: 'manual', name: '手順書', source: 'builtin' as const };
  const a = { ...TIERS, id: 'a', name: '構成図' }, b = { ...TIERS, id: 'b', name: '構成図' }, c = { ...TIERS, id: 'c', name: '共有' };
  const own = [a, b, c], list = [SEQ, ...own, builtin];
  assert.equal(nameTaken('新しい', own, list), null);
  assert.deepEqual(nameTaken(' 共有 ', own, list), { by: 'own', template: c });
  // Of two with one name: the one the drawing is of; when that is not known, none is chosen.
  assert.deepEqual(nameTaken('構成図', own, list, 'b'), { by: 'own', template: b });
  assert.equal(nameTaken('構成図', own, list)?.by, 'unclear');
  assert.equal(nameTaken('構成図', own, list, 'gone')?.by, 'unclear');
  for (const name of ['手順書', 'Manual', 'やり取りの型', 'talk']) assert.equal(nameTaken(name, own, list)?.by, 'fixed', name);
  // One of the user's that had the name already (an older konai-draw let it) may be replaced as any other.
  const old = { ...a, name: '手順書' };
  assert.equal(nameTaken('手順書', [old], [old, builtin])?.by, 'own');
  // One that a folder's of the same id stands before is not seen: written over, nothing seen would change.
  const shared = { ...c, source: 'project' as const };
  assert.deepEqual(nameTaken('共有', own, layeredTemplates([shared], own), 'c'), { by: 'fixed', template: shared });
  assert.equal(nameTaken('共有', own, layeredTemplates([{ ...shared, id: 'other' }], own), 'c')?.by, 'own', 'both are seen');
  assert.equal(freeTemplateName('構成図', ['構成図']), '構成図 2');
  assert.equal(freeTemplateName('構成図 2', ['構成図', '構成図 3']), '構成図 4');
  assert.ok(freeTemplateName('あ'.repeat(64), []).length <= 64);
});

test('a file taken in: a template by its own name, a drawing by its file\'s — also one that remembers a template —, and a number where the name is taken', () => {
  const plain = serialize(tiers.elements, {}), remembers = serialize(tiers.elements, { templateMemo: { name: '構成図', description: 'd', tags: [], slots: [], id: '構成図' } });
  for (const text of [plain, remembers]) {
    const got = takenInTemplate(text, '注文', ['構成図'], ['構成図']);
    assert.deepEqual(got && [got.id, got.name, got.text], ['注文', '注文', text]);
    assert.equal(readTemplate(text, '注文', 'user')?.name, '注文');
  }
  const back = parse(remembers);
  assert.ok(back.ok && back.appState.template === undefined && back.appState.templateMemo?.id === '構成図');
  const second = takenInTemplate('\ufeff' + tiersText, 'three', ['a'], [META.name]);
  assert.deepEqual(second && [second.id, second.name, second.was], ['three', `${META.name} 2`, META.name]);
  const t = readTemplate(second?.text ?? '', 'three', 'user');
  assert.deepEqual(t && [t.name, t.description, t.slots.length, t.elements.length], [`${META.name} 2`, META.description, 3, tiers.elements.length]);
  assert.equal(takenInTemplate('x', 'a', [], []), null);
});
