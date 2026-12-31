// A Mermaid element handled as any other: picked, moved, resized (its proportions kept), turned, copied, and tied to
// lines by its box. Nothing here reads Mermaid: a diagram not drawn yet, or never, is handled the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindableAt, endPoints, isBindable, updateBoundArrows } from '../src/core/bindings.ts';
import { applyStyleTo, makeClipboard, pickStyle, placePasted, readClipboard } from '../src/core/clipboard.ts';
import { DEFAULT_STYLE, STYLE_SECTIONS, bounds, createElement } from '../src/core/elements.ts';
import { HANDLES, elementsInBox, eraserHits, handlePositions, hitTest, move, resizeRotated, scaleInGroup } from '../src/core/hit.ts';
import type { Handle } from '../src/core/hit.ts';
import { createMermaidElement } from '../src/core/mermaidElement.ts';
import { mermaidLoaded } from '../src/core/mermaidEngine.ts';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { pickAt } from '../src/core/pick.ts';
import { rotateElements } from '../src/core/rotate.ts';
import type { DrawElement, MermaidElement, Point } from '../src/core/types.ts';

let n = 0;
const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng });
/** A diagram of 400 × 200 at 100, 100 — one whose text cannot be drawn is no different. */
const diagram = (over: Partial<MermaidElement> = {}): MermaidElement => ({ ...createMermaidElement('gantt\n  title x', { kind: 'flowchart', width: 400, height: 200 }, 100, 100, rng), id: 'm', ...over });
const close = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} is not ${b}`);
const box = (el: DrawElement) => { const b = bounds(el); return [b.x, b.y, b.width, b.height]; };

test('it is picked anywhere in its box, turned with it; a box drawn round it takes it', () => {
  const el = diagram();
  assert.ok(hitTest(el, 300, 200) && hitTest(el, 102, 102) && !hitTest(el, 300, 320));
  assert.equal(pickAt([el], 300, 200)?.id, 'm');
  const turned = diagram({ angle: Math.PI / 2 });
  assert.ok(hitTest(turned, 300, 20) && !hitTest(turned, 120, 200));
  assert.deepEqual(elementsInBox([el], { x: 90, y: 90, width: 420, height: 220 }), [el]);
  assert.deepEqual(elementsInBox([el], { x: 90, y: 90, width: 300, height: 220 }), []);
  // What is drawn on it can be erased without it, as on a picture: only its edge takes it away.
  assert.ok(!eraserHits(el, 300, 200) && eraserHits(el, 300, 101));
});

test('resized from any handle it keeps its proportions, the place opposite the handle staying, turned or not', () => {
  const opposite: Record<Handle, Handle> = { nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e' };
  for (const angle of [0, 0.7]) {
    const el = diagram({ angle });
    for (const handle of HANDLES) {
      for (const [dx, dy] of [[60, 25], [-90, 10], [-900, -900]]) {
        const r = resizeRotated(el, handle, dx, dy);
        close(r.width / r.height, 2, `${handle} ${angle}`);
        const was = handlePositions(bounds(el), angle)[opposite[handle]], now = handlePositions(bounds(r), angle)[opposite[handle]];
        close(now[0], was[0], `${handle} ${angle} x`);
        close(now[1], was[1], `${handle} ${angle} y`);
      }
    }
  }
  assert.deepEqual(box(resizeRotated(diagram(), 'e', 200, 0)), [100, 50, 600, 300]);
  assert.deepEqual(box(resizeRotated(diagram(), 'se', 100, 0)), [100, 100, 500, 250]);
});

test('stretched in a group it keeps its proportions, in the middle of its room', () => {
  assert.deepEqual(box(scaleInGroup(diagram(), { x: 100, y: 100, width: 800, height: 200 }, { x: 100, y: 100, width: 1600, height: 200 })), [300, 100, 400, 200]);
  assert.deepEqual(box(scaleInGroup(diagram(), { x: 0, y: 0, width: 800, height: 400 }, { x: 0, y: 0, width: 1600, height: 800 })), [200, 200, 800, 400]);
  const turned = scaleInGroup(diagram({ angle: 0.5 }), { x: 0, y: 0, width: 800, height: 400 }, { x: 0, y: 0, width: 800, height: 900 });
  close(turned.width / turned.height, 2);
});

test('a line is tied to its box, and comes along when it is moved, resized and turned', () => {
  const el = diagram();
  assert.ok(isBindable(el));
  assert.equal(bindableAt([el], [504, 200], 8), el);
  assert.equal(bindableAt([el], [300, 200], 8), null, 'a big one is tied to by its edge, as a picture is');
  const line = { ...createElement('arrow', 800, 200, {}, rng), id: 'l', points: [[0, 0], [-250, 0]] as Point[], endBinding: { elementId: 'm' } };
  const end = (m: MermaidElement) => { const l = updateBoundArrows([m, line])[1]; assert.ok(l.type === 'arrow'); return endPoints(l)[1]; };
  assert.deepEqual(end(el), [504, 200]);
  assert.deepEqual(end(move(el, 50, 0)), [554, 200]);
  assert.deepEqual(end(resizeRotated(el, 'e', 100, 0)), [604, 200]);
  const [turned] = rotateElements([el], new Set(['m']), [300, 200], Math.PI / 2);
  assert.ok(turned.type === 'mermaid');
  close(end(turned)[0], 404);
  // On its outline, where a line arrives, the diagram is picked, not the line; along the line the line is.
  const both = updateBoundArrows([el, line]);
  assert.equal(pickAt(both, 501, 203)?.id, 'm');
  assert.equal(pickAt(both, 600, 200)?.id, 'l');
});

test('copied and pasted, the text and the size come along; the copy is another element', () => {
  const el = diagram({ key: 'plan', angle: 0.3 });
  const read = readClipboard(makeClipboard([el], {}));
  assert.ok(read);
  const [copy] = placePasted(read.elements, [0, 0], rng);
  assert.ok(copy.type === 'mermaid' && copy.id !== el.id && copy.key === undefined);
  assert.deepEqual([copy.code, copy.width, copy.height, copy.angle, copy.naturalWidth], [el.code, 400, 200, 0.3, 400]);
});

test('the panel has the style of its boxes and lines; a style copied from a shape gives it those, never no line at all', () => {
  assert.deepEqual(STYLE_SECTIONS.mermaid, ['strokeColor', 'fontFamily', 'labelSize', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'roughness', 'opacity']);
  const el = diagram();
  assert.deepEqual([pickStyle(el).strokeColor, pickStyle(el).opacity, pickStyle(el).strokeStyle], ['#1e1e1e', 100, undefined]);
  const styled = applyStyleTo(el, { strokeColor: '#ffffff', backgroundColor: '#ffc9c9', strokeWidth: 4, opacity: 50, strokeStyle: 'dashed', rounded: true });
  assert.deepEqual(styled, { ...el, strokeColor: '#ffffff', backgroundColor: '#ffc9c9', strokeWidth: 4, opacity: 50 });
  assert.equal(applyStyleTo(el, { strokeColor: 'transparent' }), el);
});

test('MCP: connect ties a line to it; update, duplicate, group, reorder and delete work, its proportions kept', () => {
  const run = (els: readonly DrawElement[], ops: unknown[]) => { const r = applyOps(els, ops, ctx()); assert.ok(r.ok, r.ok ? '' : r.error); return r; };
  const made = run([diagram({ key: 'plan' })], [
    { op: 'create', element: { type: 'rectangle', key: 'box', x: 700, y: 160, width: 160, height: 80 } },
    { op: 'connect', key: 'tie', from: 'box', to: 'plan' },
  ]);
  assert.deepEqual(made.warnings, []);
  const named = (els: readonly DrawElement[], key: string) => { const el = els.find((e) => e.key === key); assert.ok(el, key); return el; };
  const end = (els: readonly DrawElement[]) => { const l = named(els, 'tie'); assert.ok(l.type === 'arrow' && l.endBinding?.elementId === 'm'); return endPoints(l)[1]; };
  assert.deepEqual(end(made.elements), [504, 200]);
  assert.deepEqual(end(run(made.elements, [{ op: 'move', ids: ['plan'], dx: 40, dy: 0 }]).elements), [544, 200]);
  const size = (set: object) => box(named(run(made.elements, [{ op: 'update', id: 'plan', set }]).elements, 'plan'));
  assert.deepEqual(size({ width: 200 }), [100, 100, 200, 100]);
  assert.deepEqual(size({ height: 400, x: 0 }), [0, 100, 800, 400]);
  assert.deepEqual(size({ width: 1000, height: 100 }), [100, 100, 200, 100]);
  assert.equal(named(run(made.elements, [{ op: 'update', id: 'plan', set: { strokeColor: '#e03131' } }]).elements, 'plan').strokeColor, '#e03131');
  const refused = applyOps(made.elements, [{ op: 'update', id: 'plan', set: { strokeStyle: 'dashed' } }], ctx());
  assert.ok(!refused.ok && /not a field of mermaid/.test(refused.error));
  const twice = run(made.elements, [{ op: 'duplicate', ids: ['plan'] }, { op: 'group', ids: ['plan', 'box'] }, { op: 'reorder', ids: ['plan'], to: 'front' }]).elements;
  assert.deepEqual(twice.filter((e) => e.type === 'mermaid').map((e) => e.code), ['gantt\n  title x', 'gantt\n  title x']);
  const gone = run(made.elements, [{ op: 'delete', ids: ['plan'] }]).elements;
  assert.deepEqual(gone.map((e) => (e.type === 'arrow' ? e.endBinding : e.key)), ['box', null]);
});

test('none of this read Mermaid', () => assert.equal(mermaidLoaded(), false));
