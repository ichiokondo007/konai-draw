import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import { insidePolygon } from '../src/core/hit.ts';
import { BOX_SHAPES, SHAPE_CATALOG, shapeIconBox, SHAPE_HELP, SHAPE_NAMES, isBoxShape, isShapeName, shapeOf, shapeOutline, shapeParts, shapeTextBox } from '../src/core/shapes.ts';
import type { Box, DrawElement } from '../src/core/types.ts';

const BOXES: Box[] = [{ x: 100, y: 50, width: 160, height: 80 }, { x: -30, y: 10, width: 60, height: 200 }, { x: 0, y: 0, width: 400, height: 40 }];
/** Every number pair of a path's data (absolute coordinates; an arc's radii, turn and flags are left out). */
function pathPoints(d: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of d.matchAll(/([MLCQAZ])([^MLCQAZ]*)/g)) {
    const n = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (m[1] === 'A') for (let i = 0; i + 6 < n.length; i += 7) out.push([n[i + 5], n[i + 6]]);
    else for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
  }
  return out;
}

test('the catalogue: twelve shapes, each named once, with what a person reads and what it means', () => {
  assert.deepEqual(SHAPE_NAMES, ['rectangle', 'ellipse', 'diamond', 'cylinder', 'cloud', 'person', 'document', 'hexagon', 'parallelogram', 'trapezoid', 'pill', 'triangle']);
  assert.deepEqual(SHAPE_CATALOG.map((s) => s.name), SHAPE_NAMES);
  assert.deepEqual(BOX_SHAPES, SHAPE_NAMES.slice(3));
  for (const s of SHAPE_CATALOG) {
    assert.ok(s.label.length > 0 && s.meaning.length > 0 && s.size[0] > 0 && s.size[1] > 0, s.name);
    assert.ok(SHAPE_HELP.includes(s.name), `${s.name} is in the help for agents`);
  }
  assert.equal(new Set(SHAPE_CATALOG.map((s) => s.label)).size, 12);
  assert.ok(isBoxShape('cloud') && !isBoxShape('rectangle') && !isBoxShape('star') && isShapeName('rectangle') && !isShapeName('blockArrow') && !isShapeName(5));
});

test('every shape stays in its box: what is drawn, its outline, and where its text goes', () => {
  for (const shape of BOX_SHAPES) {
    for (const box of BOXES) {
      const inBox = ([x, y]: readonly [number, number], slack = 0.5) => x >= box.x - slack && x <= box.x + box.width + slack && y >= box.y - slack && y <= box.y + box.height + slack;
      const outline = shapeOutline(shape, box);
      assert.ok(outline.length >= (shape === 'triangle' ? 3 : 4), `${shape}: an outline of ${outline.length} points`);
      for (const p of outline) assert.ok(inBox(p), `${shape}: outline point ${p} in ${JSON.stringify(box)}`);
      assert.ok(insidePolygon(box.x + box.width / 2, box.y + box.height / 2, outline), `${shape}: the centre is inside the outline`);
      const t = shapeTextBox(shape, box);
      assert.ok(t.width > 0 && t.height > 0 && inBox([t.x, t.y]) && inBox([t.x + t.width, t.y + t.height]), `${shape}: text box ${JSON.stringify(t)}`);
      const parts = shapeParts(shape, box);
      assert.ok(parts.length >= 1 && parts[0].fill, `${shape}: its first part is its body`);
      for (const part of parts) {
        const pts = pathPoints(part.d);
        assert.ok(part.d.startsWith('M') && pts.length >= 2, `${shape}: ${part.d}`);
        for (const p of pts) assert.ok(inBox(p, 1), `${shape}: drawn point ${p} in ${JSON.stringify(box)}`);
      }
    }
  }
  // The three older shapes have parts too (for their small pictures), no outline of this kind.
  for (const shape of ['rectangle', 'ellipse', 'diamond'] as const) assert.ok(shapeParts(shape, BOXES[0]).length === 1);
});

test('shapes differ from each other and from the plain box', () => {
  const box = BOXES[0];
  const drawn = SHAPE_NAMES.map((s) => shapeParts(s, box).map((p) => p.d).join(' '));
  assert.equal(new Set(drawn).size, 12);
  // A hexagon's and a pill's outline leave the box's corners out; a person's text is in its lower part.
  for (const shape of ['hexagon', 'pill', 'cloud', 'parallelogram', 'trapezoid'] as const) assert.ok(!insidePolygon(box.x + 1, box.y + 1, shapeOutline(shape, box)), shape);
  assert.ok(shapeTextBox('person', box).y >= box.y + box.height / 2);
  assert.ok(shapeTextBox('cylinder', box).y > box.y && shapeTextBox('document', box).height < box.height);
});

test('shapeOf: the name an agent uses', () => {
  const rect = { ...createElement('rectangle', 0, 0), width: 10, height: 10 };
  const of = (el: DrawElement) => shapeOf(el);
  assert.equal(of(rect), 'rectangle');
  assert.equal(of({ ...rect, shape: 'cylinder' }), 'cylinder');
  assert.equal(of({ ...createElement('ellipse', 0, 0) }), 'ellipse');
  assert.equal(of({ ...createElement('diamond', 0, 0) }), 'diamond');
  assert.equal(of({ ...createElement('text', 0, 0), text: 'x' }), null);
  assert.equal(of({ ...createElement('arrow', 0, 0) }), null);
});

test('the small pictures: each shape in a 24 × 24 view; a pill is plainly a capsule, not an ellipse', () => {
  for (const s of SHAPE_CATALOG) {
    const b = shapeIconBox(s.name);
    assert.ok(b.x >= 1 && b.y >= 1 && b.x + b.width <= 23 && b.y + b.height <= 23, `${s.name}: ${JSON.stringify(b)}`);
  }
  const pill = shapeIconBox('pill'), ellipse = shapeIconBox('ellipse');
  // Much longer than high, so its top and bottom show as straight lines at least as long as its two round ends together.
  assert.ok(pill.width >= pill.height * 2.4, JSON.stringify(pill));
  assert.ok(pill.width - pill.height >= pill.height, 'the straight part is at least as long as the round ends');
  assert.ok(pill.height < ellipse.height && pill.width > ellipse.width, 'flatter and longer than the ellipse beside it');
  assert.ok(shapeParts('pill', pill)[0].d.includes('L') && !shapeParts('ellipse', ellipse)[0].d.includes('L'));
  assert.ok(shapeIconBox('person').height > shapeIconBox('person').width);
});
