// What an export is told: its scale, padding and background read and checked; the pixels it comes to; the part
// of a drawing that `only` names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { EXPORT_DEFAULTS, exportPart, exportScale, readExportOptions } from '../src/core/exportOptions.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { DrawElement } from '../src/core/types.ts';

const made = (ops: unknown[]): DrawElement[] => { const r = applyOps([], ops, { measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' }); if (!r.ok) throw new Error(r.error); return r.elements; };
const good = (raw: unknown) => { const r = readExportOptions(raw); assert.ok(typeof r !== 'string', String(r)); return r; };
const bad = (raw: unknown): string => { const r = readExportOptions(raw); assert.ok(typeof r === 'string'); return r; };

test('the options as they are when nothing is said, and as written', () => {
  assert.deepEqual(good({}), { scale: 2, padding: 16, background: null, only: null, embed: false, format: 'png' });
  assert.equal(good({ embed: true }).embed, true);
  assert.deepEqual(EXPORT_DEFAULTS, { scale: 2, padding: 16 });
  assert.deepEqual(good({ scale: 3, padding: 0, background: 'transparent', only: ['a', 'b'], embed: false }), { scale: 3, padding: 0, background: 'transparent', only: ['a', 'b'], embed: false, format: 'png' });
  assert.equal(good({ background: 'white' }).background, '#ffffff');
  assert.equal(good({ background: '#FFEEDD' }).background, '#ffeedd');
  assert.equal(good({ background: 'cream' }).background?.startsWith('#'), true);
});

test('what cannot be is refused, with what can', () => {
  assert.match(bad({ scale: 9 }), /scale must be a number from 1 to 4/);
  assert.match(bad({ padding: -1 }), /padding must be a number from 0 to 200/);
  assert.match(bad({ background: 'plaid' }), /background must be transparent, .*#rrggbb/);
  assert.match(bad({ only: [] }), /only must be a list of keys/);
  assert.match(bad({ only: 'a' }), /only must be a list of keys/);
  assert.match(bad({ embed: 'yes' }), /embed must be true or false/);
  assert.match(bad({ format: 'jpg' }), /format must be png or svg/);
  assert.equal(good({ format: 'svg' }).format, 'svg');
});

test('the scale is lowered when the picture would be longer than 8000 px', () => {
  assert.equal(exportScale({ width: 1000, height: 500 }, 2, 16), 2);
  assert.equal(exportScale({ width: 5000, height: 500 }, 2, 0), 1.6);
  assert.equal(exportScale({ width: 100000, height: 10 }, 4, 0), 0.08);
});

test('a part of a drawing: the things named, what a frame or a group holds, the lines between them; a name that is none is said', () => {
  const els = made([
    { op: 'diagram', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB' }, { key: 'cache', label: 'Cache' }],
      edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }, { from: 'api', to: 'cache' }], groups: [{ key: 'data', label: 'データ層', members: ['db', 'cache'] }] },
    { op: 'group', ids: ['web', 'api'], ref: 'front' },
  ]);
  const keys = (list: readonly DrawElement[]) => list.map((e) => e.key ?? e.type).sort();
  const frame = exportPart(els, ['data']);
  assert.ok(typeof frame !== 'string');
  assert.deepEqual(keys(frame), ['cache', 'data', 'db']);
  // Two things and the line between them; a line to a thing outside is left out.
  const two = exportPart(els, ['web', 'api']);
  assert.ok(typeof two !== 'string');
  assert.deepEqual(keys(two), ['api', 'web', 'web>api']);
  // In the drawing's order.
  assert.deepEqual(two.map((e) => e.id), els.filter((e) => two.includes(e)).map((e) => e.id));
  const none = exportPart(els, ['nothing']);
  assert.ok(typeof none === 'string' && /only: no element nothing/.test(none));
});
