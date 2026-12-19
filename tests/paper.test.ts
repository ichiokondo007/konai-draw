// The paper's colour: its names, the operation, what the MCP tools keep in the file and say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PAPER_COLORS, paperColor } from '../src/core/look.ts';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { parse } from '../src/core/scene.ts';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';

const ctx = (background?: string) => ({ measure: (t: string, size: number) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...(background ? { background } : {}) });
const data = (r: ToolResult): Record<string, unknown> => { assert.ok(r.ok, r.ok ? '' : r.error); return { ...(r.ok ? r.data as object : {}) }; };

test('the paper colours by name: white, cream, light gray, light blue; any #rrggbb too', () => {
  assert.deepEqual(PAPER_COLORS.map((p) => [p.id, p.color]), [['white', '#ffffff'], ['cream', '#fbf6e9'], ['gray', '#f3f4f6'], ['blue', '#eef6fb']]);
  assert.deepEqual([paperColor('cream'), paperColor('WHITE'), paperColor('#ABCDEF'), paperColor('#abc')], ['#fbf6e9', '#ffffff', '#abcdef', null]);
  for (const bad of ['transparent', 'paper', '', 7, null]) assert.equal(paperColor(bad), null);
});

test('the paper operation gives the drawing its paper colour; the one written last stands, a theme\'s paper too', () => {
  const box = { op: 'create', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'A' } } };
  const r = applyOps([], [box, { op: 'paper', color: 'cream' }], ctx());
  assert.ok(r.ok && r.paper === '#fbf6e9');
  const none = applyOps([], [box], ctx());
  assert.ok(none.ok && none.paper === undefined);
  const themed = applyOps([], [{ op: 'paper', color: 'blue' }, { op: 'theme', name: 'pencil' }, box], ctx());
  assert.ok(themed.ok && themed.paper === '#fbf6e9' && themed.theme === 'pencil');
  const over = applyOps([], [{ op: 'theme', name: 'pencil' }, { op: 'paper', color: '#eeeeee' }, box], ctx());
  assert.ok(over.ok && over.paper === '#eeeeee');
  // A theme with no paper of its own leaves the paper as it is.
  const plain = applyOps([], [{ op: 'theme', name: 'standard' }, box], ctx());
  assert.ok(plain.ok && plain.paper === undefined);
  for (const [op, why] of [[{ op: 'paper', color: 'sand' }, /paper: color must be white, cream, gray, blue or #rrggbb/], [{ op: 'paper' }, /paper: color must be/], [{ op: 'paper', color: 'cream', size: 'A4' }, /size: not a field of paper/]] as const) {
    const bad = applyOps([], [op], ctx());
    assert.ok(!bad.ok && why.test(bad.error), bad.ok ? '' : bad.error);
  }
});

test('a text is read against the paper an operation gave (dark paper makes dark text hard to read)', () => {
  const text = { op: 'create', element: { type: 'text', x: 0, y: 0, text: 'title' } };
  const dark = applyOps([], [{ op: 'paper', color: '#1f2937' }, text], ctx());
  assert.ok(dark.ok && dark.hints.some((h) => h.startsWith('hard to read')));
  const light = applyOps([], [{ op: 'paper', color: 'cream' }, text], ctx());
  assert.ok(light.ok && light.hints.length === 0);
});

test('MCP: the paper is kept with the file and said by describe when it is not white', async () => {
  const top = mkdtempSync(join(tmpdir(), 'konai-paper-'));
  try {
    const dir = join(top, 'work'), userData = join(top, 'ud');
    mkdirSync(dir); mkdirSync(userData);
    const tools = createTools({ cwd: dir, userDataDir: userData });
    const made = data(await tools.applyOps('d.konai', [{ op: 'paper', color: 'cream' }, { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0 } }]));
    assert.equal(made.paper, '#fbf6e9');
    const file = parse(readFileSync(join(dir, 'd.konai'), 'utf8'));
    assert.ok(file.ok && file.appState.viewBackgroundColor === '#fbf6e9');
    assert.equal(data(await tools.describe('d.konai')).paper, '#fbf6e9');
    // A later call that says nothing of the paper leaves it.
    data(await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0 } }]));
    assert.equal(data(await tools.describe('d.konai')).paper, '#fbf6e9');
    data(await tools.applyOps('d.konai', [{ op: 'paper', color: 'white' }]));
    assert.equal(data(await tools.describe('d.konai')).paper, undefined);
    // A theme's paper, then a paper written after it.
    data(await tools.applyOps('t.konai', [{ op: 'diagram', theme: '色鉛筆', nodes: [{ key: 'a', label: 'A' }] }]));
    assert.equal(data(await tools.describe('t.konai')).paper, '#fbf6e9');
    data(await tools.applyOps('t.konai', [{ op: 'paper', color: 'blue' }]));
    assert.equal(data(await tools.describe('t.konai')).paper, '#eef6fb');
    assert.equal(data(await tools.describe('t.konai')).theme, 'pencil');
  } finally { rmSync(top, { recursive: true, force: true }); }
});
