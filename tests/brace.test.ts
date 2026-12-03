import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRACE_DIRECTIONS, braceOutline, bracePath, createBrace, readBraceStyle } from '../src/core/brace.ts';
import { ELEMENT_TYPES, STYLE_SECTIONS } from '../src/core/elements.ts';
import { hitTest, eraserHits } from '../src/core/hit.ts';
import { isBindable } from '../src/core/bindings.ts';
import { canHoldFills } from '../src/core/fill.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { SHAPE_TOOLS, returnsToSelection } from '../src/core/tools.ts';
import { applyStyleTo } from '../src/core/clipboard.ts';
import type { BraceElement, Point } from '../src/core/types.ts';

const noRandom = () => 0.5;
const brace = (direction: BraceElement['direction']): BraceElement => ({ ...createBrace(100, 50, {}, { direction }, noRandom), width: 40, height: 200 });

test('the brace is an element type and a shape of the shapes button, a line\'s style rows and its direction', () => {
  assert.ok(ELEMENT_TYPES.includes('brace'));
  assert.ok(SHAPE_TOOLS.includes('brace'));
  assert.equal(returnsToSelection('brace', false), true);
  assert.deepEqual(STYLE_SECTIONS.brace, ['strokeColor', 'strokeWidth', 'strokeStyle', 'roughness', 'direction', 'opacity']);
  assert.deepEqual([...BRACE_DIRECTIONS], ['left', 'right', 'up', 'down']);
});

test('the next brace style: its direction, left by default', () => {
  assert.deepEqual(readBraceStyle(undefined), { direction: 'left' });
  assert.deepEqual(readBraceStyle({ direction: 'up' }), { direction: 'up' });
  assert.deepEqual(readBraceStyle({ direction: 'sideways' }, { direction: 'down' }), { direction: 'down' });
});

const has = (pts: readonly Point[], [x, y]: Point) => pts.some((p) => Math.abs(p[0] - x) < 1e-6 && Math.abs(p[1] - y) < 1e-6);

test('its point is at the middle of the side it faces; its ends at the far corners', () => {
  const box = { left: [[100, 150], [140, 50], [140, 250]], right: [[140, 150], [100, 50], [100, 250]] } as const;
  for (const d of ['left', 'right'] as const) {
    const pts = braceOutline(brace(d));
    for (const p of box[d]) assert.ok(has(pts, [p[0], p[1]]), `${d} ${p}`);
  }
  const wide = (direction: BraceElement['direction']): BraceElement => ({ ...brace(direction), width: 200, height: 40 });
  assert.ok(has(braceOutline(wide('up')), [200, 50]) && has(braceOutline(wide('up')), [100, 90]) && has(braceOutline(wide('up')), [300, 90]));
  assert.ok(has(braceOutline(wide('down')), [200, 90]) && has(braceOutline(wide('down')), [100, 50]));
  const d = bracePath(brace('left'));
  assert.ok(d.startsWith('M 140 50') && (d.match(/Q/g) ?? []).length === 4 && !d.includes('NaN'), d);
});

test('a click on its line picks it, inside its box does not; arrows connect to it; it holds no fills', () => {
  const el = brace('left');
  assert.ok(hitTest(el, 100, 150));
  assert.ok(hitTest(el, 120, 100));
  assert.equal(hitTest(el, 135, 150), false);
  assert.ok(eraserHits(el, 120, 100));
  assert.ok(isBindable(el));
  assert.equal(canHoldFills(el), false);
});

test('a file keeps a brace; an unknown direction is left', () => {
  const el = brace('down');
  const r = parse(serialize([el], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [el]);
  const raw = JSON.parse(serialize([el], {}));
  raw.elements[0].direction = 'sideways';
  const odd = parse(JSON.stringify(raw));
  assert.ok(odd.ok && odd.elements[0].type === 'brace' && odd.elements[0].direction === 'left');
});

test('its direction is pasted with its style', () => {
  assert.equal(applyStyleTo(brace('left'), { direction: 'up' }).direction, 'up');
});
