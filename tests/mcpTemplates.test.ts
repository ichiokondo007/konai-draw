// Templates through the MCP server's tools: the folders they are read from, list_templates, the template
// operation on a file, the hint on a drawing begun from nothing, the part of the instructions that names them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';
import { templatesGuide } from '../src/mcp/guide.ts';
import { isRecord, parse } from '../src/core/scene.ts';
import { EVAL_TEMPLATES, evalTemplateText, writeEvalTemplates } from '../eval/lib/templates.ts';

const data = (r: ToolResult): Record<string, unknown> => {
  assert.ok(r.ok, r.ok ? '' : r.error);
  const d = r.ok ? r.data : null;
  assert.ok(d && typeof d === 'object');
  return { ...d };
};
interface Listed { id: string; name: string; kind?: string; how?: string; elements: number; slots: { key: string; hint?: string; now: string }[] }
const listed = (d: Record<string, unknown>): Listed[] => d.templates as Listed[];

function sandbox(run: (dir: string, userData: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-mcp-tpl-'));
    const userData = join(top, '.userdata'), dir = join(top, 'work');
    for (const d of [userData, dir]) mkdirSync(d, { recursive: true });
    try { await run(dir, userData); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}

test('list_templates: the working folder\'s templates, then the user\'s; found by words, tag and kind; each with its slots', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  // Where people put none: the few that come with konai-draw.
  const own = listed(data(await tools.listTemplates('')));
  assert.deepEqual(own.map((t) => t.id), ['three-tier', 'approval-flow', 'request-reply', 'before-after', 'idea-map', 'fishbone', 'json-structure', 'er-overview', 'manual', 'wireframe']);
  assert.deepEqual(own.map((t) => t.kind), [undefined, 'swimlane', 'sequence', undefined, 'mindmap', 'fishbone', 'json', 'er', 'manual', 'wireframe']);
  // One made by a kind says how: the operation that made it, which makes the same drawing when given as it is.
  for (const t of own) {
    assert.equal(typeof t.how, t.kind ? 'string' : 'undefined', t.id);
    if (!t.how) continue;
    const op: unknown = JSON.parse(t.how);
    assert.equal(isRecord(op) && op.op, t.kind, t.id);
    const made = data(await tools.applyOps(`how-${t.id}.konai`, [op]));
    const file = parse(readFileSync(join(dir, `how-${t.id}.konai`), 'utf8'));
    assert.deepEqual([made.warnings, file.ok && file.elements.length], [[], t.elements], t.id);
  }
  assert.ok(JSON.stringify(own).length < 9500, `the list stays short: ${JSON.stringify(own).length}`);
  assert.match(String(data(await tools.listTemplates('zzz')).note), /nothing matches/);
  writeEvalTemplates(dir);
  // The user's own: one more, and one with an id the folder has too (the folder's stands).
  mkdirSync(join(userData, 'templates'));
  writeFileSync(join(userData, 'templates', 'mine.konai'), evalTemplateText({ ...EVAL_TEMPLATES[2], meta: { ...EVAL_TEMPLATES[2].meta, name: '自分の比較' } }));
  writeFileSync(join(userData, 'templates', 'three-tier.konai'), evalTemplateText({ ...EVAL_TEMPLATES[0], meta: { ...EVAL_TEMPLATES[0].meta, name: 'user copy' } }));
  writeFileSync(join(dir, 'konai-draw.templates', 'broken.konai'), 'not a drawing');
  const all = data(await tools.listTemplates(''));
  assert.deepEqual(listed(all).map((t) => t.id), ['approval-flow', 'before-after', 'three-tier', 'mine', 'request-reply', 'idea-map', 'fishbone', 'json-structure', 'er-overview', 'manual', 'wireframe']);
  assert.equal(listed(all).find((t) => t.id === 'three-tier')?.name, '3 層の構成図');
  assert.ok(Array.isArray(all.tags) && all.tags.includes('構成図'));
  assert.deepEqual(listed(data(await tools.listTemplates('承認'))).map((t) => t.id), ['approval-flow']);
  assert.deepEqual(listed(data(await tools.listTemplates('', undefined, 'swimlane'))).map((t) => t.id), ['approval-flow']);
  assert.deepEqual(listed(data(await tools.listTemplates('', undefined, 'sequence'))).map((t) => t.id), ['request-reply']);
  assert.deepEqual(listed(data(await tools.listTemplates('', 'web'))).map((t) => t.id), ['three-tier']);
  const tier = listed(data(await tools.listTemplates('構成図')))[0];
  assert.deepEqual(tier.slots.map((s) => [s.key, s.now]), [['lb', 'ロードバランサー'], ['app1', 'アプリ 1'], ['app2', 'アプリ 2'], ['db', 'データベース']]);
  assert.match(tier.slots[0].hint ?? '', /入口/);
  assert.equal(JSON.stringify(all).includes('"elements":['), false, 'no drawings in the list');
}));

test('the template operation on a file: placed by id or name, slots written, kept with its kind; a name that is none says what there is', sandbox(async (dir, userData) => {
  writeEvalTemplates(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const r = data(await tools.applyOps('a.konai', [{ op: 'template', id: '3 層の構成図', fill: { lb: 'API ゲートウェイ', db: 'MySQL' } }]));
  assert.deepEqual(r.warnings, []);
  assert.equal(r.hints, undefined);
  const file = parse(readFileSync(join(dir, 'a.konai'), 'utf8'));
  assert.ok(file.ok && file.elements.some((e) => e.key === 'lb' && 'labels' in e && e.labels?.center === 'API ゲートウェイ'));
  const flow = data(await tools.applyOps('b.konai', [{ op: 'template', id: 'approval-flow', fill: { applicant: '社員' } }]));
  assert.deepEqual(flow.warnings, []);
  const d = data(await tools.describe('b.konai'));
  assert.deepEqual(d.kinds, [{ key: 'swimlane', kind: 'swimlane' }]);
  const bad = await tools.applyOps('c.konai', [{ op: 'template', id: '承認' }]);
  assert.ok(!bad.ok && /no template 承認: near it: approval-flow \(承認の流れ\)/.test(bad.error), bad.ok ? '' : bad.error);
  const undone = data(await tools.undo('a.konai'));
  assert.ok(undone.revision);
}));

test('a drawing begun from nothing where there are templates is told of them once; where there are none nothing is said', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const box = [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } }];
  assert.equal(data(await tools.applyOps('a.konai', box)).hints, undefined);
  writeEvalTemplates(dir);
  const first = data(await tools.applyOps('b.konai', box));
  assert.match(String((first.hints as string[])[0]), /^templates: this setup has 3 \(approval-flow \(承認の流れ\)/);
  assert.equal(data(await tools.applyOps('b.konai', box)).hints, undefined);
}));

test('the instructions name the templates there are when the server starts — and say nothing of templates when there are none', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  assert.equal(templatesGuide(await tools.templates()), '');
  writeEvalTemplates(dir);
  const guide = templatesGuide(await tools.templates());
  assert.match(guide, /\{op:"template", id, fill\?/);
  assert.match(guide, /- three-tier \(3 層の構成図\): 利用者 → 入口 .* — slots: lb, app1, app2, db/);
  assert.match(guide, /- approval-flow \(承認の流れ\).*\[swimlane\]/);
  assert.ok(guide.length < 1800, String(guide.length));
}));

test('the templates that come with konai-draw: each is placed with no warning, and each of its slots can be written over', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  for (const t of listed(data(await tools.listTemplates('')))) {
    const fill = Object.fromEntries(t.slots.map((s, i) => [s.key, `文字 ${i + 1}`]));
    const r = data(await tools.applyOps(`${t.id}.konai`, [{ op: 'template', id: t.id, fill }]));
    assert.deepEqual(r.warnings, [], t.id);
    const text = readFileSync(join(dir, `${t.id}.konai`), 'utf8');
    for (const words of Object.values(fill)) assert.ok(text.includes(words), `${t.id}: ${words}`);
    for (const s of t.slots) assert.ok(s.now && !text.includes(`"${s.now}"`), `${t.id}: ${s.key} no longer says ${s.now}`);
  }
  // konai-draw's own are not named in the instructions, nor pressed on a new drawing.
  assert.equal(templatesGuide(await tools.templates()), '');
  assert.equal(data(await tools.applyOps('new.konai', [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } }])).hints, undefined);
}));

test('a template file changed by an agent is still that template: its name, description, tags and slots stay in it', sandbox(async (dir, userData) => {
  writeEvalTemplates(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const at = join(dir, 'konai-draw.templates', 'three-tier.konai'), said = (): unknown => JSON.parse(readFileSync(at, 'utf8')).template;
  const before = said();
  data(await tools.applyOps('konai-draw.templates/three-tier.konai', [{ op: 'create', element: { type: 'text', x: 0, y: 900, text: '補足' } }]));
  assert.deepEqual(said(), before);
}));
