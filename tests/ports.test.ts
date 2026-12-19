import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, sizeFromDrag } from '../src/core/elements.ts';
import { portPoint, updateBoundArrows, unbindMissing, placeOnOutline } from '../src/core/bindings.ts';
import { freshPortId, portPlace, portPlaces, portsNamed, readPorts } from '../src/core/ports.ts';
import { addedPort, renamedPort, withoutPort } from '../src/core/portEdits.ts';
import { parse, serialize } from '../src/core/scene.ts';
import type { Binding, DrawElement, LinearElement, Point, Port, ShapeElement, ShapeType } from '../src/core/types.ts';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const shape = (type: ShapeType, id: string, x: number, y: number, w: number, h: number, o: Partial<ShapeElement> = {}): ShapeElement => (
  { ...sizeFromDrag(createElement(type, 0, 0), x, y, x + w, y + h), id, ...o }
);
const line = (id: string, pts: Point[], o: Partial<LinearElement> = {}): LinearElement => {
  const [x0, y0] = pts[0];
  return { ...createElement('line', x0, y0), id, x: x0, y: y0, points: pts.map(([x, y]): Point => [x - x0, y - y0]), ...o };
};
const abs = (el: DrawElement): Point[] => {
  assert.ok(el.type === 'arrow' || el.type === 'line');
  return el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
};
const ports: Port[] = [{ id: 'VIN', side: 'left' }, { id: 'GND', side: 'left' }, { id: 'TX', side: 'right', at: 0.25 }, { id: 'RX', name: 'rx', side: 'right' }];

test('ports of a side without a place share it out evenly, in their order; a place given is kept', () => {
  const at = Object.fromEntries(portPlaces(ports).map((p) => [p.port.id, p.at]));
  assert.ok(near(at.VIN, 1 / 3) && near(at.GND, 2 / 3));
  assert.equal(at.TX, 0.25);
  assert.equal(at.RX, 0.5);
  assert.deepEqual(portPlace(ports, 'GND'), { side: 'left', at: 2 / 3 });
  assert.equal(portPlace(ports, 'nope'), null);
  assert.deepEqual(portPlaces(undefined), []);
});

test('a name means every port with that id or that name; new ids do not repeat', () => {
  assert.deepEqual(portsNamed(ports, 'RX').map((p) => p.id), ['RX']);
  assert.deepEqual(portsNamed(ports, 'rx').map((p) => p.id), ['RX']);
  const gnd: Port[] = [{ id: 'GND', side: 'left' }, { id: 'GND#2', name: 'GND', side: 'right' }];
  assert.deepEqual(portsNamed(gnd, 'GND').map((p) => p.id), ['GND', 'GND#2']);
  assert.deepEqual(portsNamed(gnd, 'GND#2').map((p) => p.id), ['GND#2']);
  assert.deepEqual(portsNamed([{ id: 'a', name: 'GND', side: 'left' }, { id: 'b', name: 'GND', side: 'left' }], 'GND').map((p) => p.id), ['a', 'b']);
  assert.equal(freshPortId('GND', new Set()), 'GND');
  assert.equal(freshPortId('GND', new Set(['GND', 'GND#2'])), 'GND#3');
});

test('ports read from a file: bad ones and repeats dropped, a name equal to the id not kept', () => {
  const read = readPorts({ ports: [{ id: 'A', side: 'left', at: 0.2 }, { id: 'A', side: 'right' }, { id: 'B', side: 'up' }, { id: '', side: 'top' }, 7, { id: 'C', name: 'C', side: 'top', at: 4 }, { id: 'D', name: '', side: 'bottom' }] });
  assert.deepEqual(read, { ports: [{ id: 'A', side: 'left', at: 0.2 }, { id: 'C', side: 'top' }, { id: 'D', name: '', side: 'bottom' }] });
  assert.deepEqual(readPorts({ ports: [] }), {});
  assert.deepEqual(readPorts({}), {});
});

test('a port is on its shape\'s outline and follows a resize and a turn', () => {
  const box = shape('rectangle', 'mcu', 100, 100, 200, 300, { ports });
  assert.deepEqual(portPoint(box, 'VIN', 0), [100, 200]);
  assert.deepEqual(portPoint(box, 'TX', 0), [300, 175]);
  const bigger = { ...box, width: 400, height: 600 };
  assert.deepEqual(portPoint(bigger, 'VIN', 0), [100, 300]);
  assert.deepEqual(portPoint(bigger, 'TX', 0), [500, 250]);
  const turned = { ...box, angle: Math.PI / 2 };
  const p = portPoint(turned, 'VIN', 0);
  // The left side's point (100, 200), a quarter turn clockwise round the centre (200, 250).
  assert.ok(p && near(p[0], 250) && near(p[1], 150), String(p));
  assert.equal(portPoint(box, 'nope', 0), null);
  const round = shape('ellipse', 'e', 0, 0, 200, 100, { ports: [{ id: 'p', side: 'top' }] });
  assert.deepEqual(portPoint(round, 'p', 0), [100, 0]);
});

test('an end tied to a port sits on it, touching the outline, whatever the line\'s route', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100, { ports: [{ id: 'out', side: 'right', at: 0.2 }] });
  const b = shape('rectangle', 'b', 300, 0, 100, 100, { ports: [{ id: 'in', side: 'left', at: 0.8 }] });
  for (const route of ['straight', 'elbow', 'curve'] as const) {
    const l = line('l', [[0, 0], [1, 1]], { route, startBinding: { elementId: 'a', port: 'out' }, endBinding: { elementId: 'b', port: 'in' } });
    const pts = abs(updateBoundArrows([a, b, l])[2]);
    assert.deepEqual(pts[0], [100, 20], route);
    assert.deepEqual(pts[pts.length - 1], [300, 80], route);
  }
  // The shape resized: the end is where the port now is.
  const l = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', port: 'out' }, endBinding: { elementId: 'b', port: 'in' } });
  const pts = abs(updateBoundArrows([{ ...a, height: 200 }, b, l])[2]);
  assert.deepEqual(pts[0], [100, 40]);
});

test('free ends on a side keep clear of the fixed places on it', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100, { ports: [{ id: 'p', side: 'right', at: 0.5 }] });
  const b = shape('rectangle', 'b', 300, 0, 100, 100);
  const c = shape('rectangle', 'c', 300, 200, 100, 100);
  const fixed = line('f', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', port: 'p' }, endBinding: { elementId: 'b' } });
  const free = line('g', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', side: 'right' }, endBinding: { elementId: 'c' } });
  const out = updateBoundArrows([a, b, c, fixed, free]);
  assert.deepEqual(abs(out[3])[0], [100, 50]);
  // Alone it would sit at 0.5 too: it takes the middle of the half its even share falls in.
  assert.deepEqual(abs(out[4])[0], [104, 75]);
  // With a place given by `at` instead of a port, the same.
  const at = line('f', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', side: 'right', at: 0.5 }, endBinding: { elementId: 'b' } });
  assert.deepEqual(abs(updateBoundArrows([a, b, c, at, free])[4])[0], [104, 75]);
  // Without a fixed place, as before: two free ends at thirds.
  const free2 = line('h', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', side: 'right' }, endBinding: { elementId: 'b' } });
  const both = updateBoundArrows([a, b, c, free2, free]);
  assert.ok(near(abs(both[3])[0][1], 100 / 3) && near(abs(both[4])[0][1], 200 / 3));
});

test('two straight lines between the same two boxes run side by side instead of on each other', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const b = shape('rectangle', 'b', 300, 0, 100, 100);
  const bind = (id: string): Binding => ({ elementId: id });
  const l1 = line('l1', [[0, 0], [1, 1]], { startBinding: bind('a'), endBinding: bind('b') });
  const l2 = line('l2', [[0, 0], [1, 1]], { startBinding: bind('b'), endBinding: bind('a') });
  const out = updateBoundArrows([a, b, l1, l2]);
  const [p1, p2] = [abs(out[2]), abs(out[3])];
  // Level, 12 apart, each from outline to outline (4 out).
  assert.ok(near(p1[0][1], p1[1][1]) && near(p2[0][1], p2[1][1]));
  assert.ok(near(Math.abs(p1[0][1] - p2[0][1]), 12), `${p1[0][1]} ${p2[0][1]}`);
  assert.ok(near(p1[0][0], 104, 1e-3) && near(p1[1][0], 296, 1e-3) && near(p2[0][0], 296, 1e-3) && near(p2[1][0], 104, 1e-3));
  // One line alone runs centre to centre as before.
  const alone = abs(updateBoundArrows([a, b, l1])[2]);
  assert.ok(near(alone[0][1], 50) && near(alone[1][1], 50));
  // Laid out again, nothing moves (the same objects).
  const again = updateBoundArrows(out);
  assert.equal(again[2], out[2]);
  assert.equal(again[3], out[3]);
});

test('two elbows between the same two boxes share the facing sides', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const b = shape('rectangle', 'b', 300, 0, 100, 100);
  const l1 = line('l1', [[0, 0], [1, 1]], { route: 'elbow', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } });
  const l2 = line('l2', [[0, 0], [1, 1]], { route: 'elbow', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } });
  const out = updateBoundArrows([a, b, l1, l2]);
  const [p1, p2] = [abs(out[2]), abs(out[3])];
  assert.ok(near(p1[0][1], 100 / 3) && near(p2[0][1], 200 / 3), `${p1[0]} ${p2[0]}`);
  assert.ok(near(p1[0][0], 104) && near(p1[p1.length - 1][0], 296));
  // One elbow alone leaves the middle, as before.
  assert.deepEqual(abs(updateBoundArrows([a, b, l1])[2]), [[104, 50], [296, 50]]);
  // Elbows fanning out of one side to different boxes still share their first stretch (a tree).
  const c = shape('rectangle', 'c', 300, 200, 100, 100);
  const l3 = line('l3', [[0, 0], [1, 1]], { route: 'elbow', startBinding: { elementId: 'a' }, endBinding: { elementId: 'c' } });
  const fan = updateBoundArrows([a, b, c, l1, l3]);
  assert.deepEqual([abs(fan[3])[0], abs(fan[4])[0]], [[104, 50], [104, 50]]);
});

test('a place on an outline: the side and the share of it nearest a point, the middle taking what is near it', () => {
  const box = shape('rectangle', 'a', 0, 0, 200, 100);
  assert.deepEqual(placeOnOutline(box, [60, -3], 8), { side: 'top', at: 0.3 });
  assert.deepEqual(placeOnOutline(box, [104, 2], 8), { side: 'top', at: 0.5 });
  assert.deepEqual(placeOnOutline(box, [203, 80], 8), { side: 'right', at: 0.8 });
  // Deep inside: no place (the end is tied to the shape as a whole).
  assert.equal(placeOnOutline(box, [100, 50], 8), null);
});

test('a binding whose port is not there falls back to the shape; a file keeps ports and port bindings', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100, { ports: [{ id: 'p', side: 'right' }] });
  const b = shape('rectangle', 'b', 300, 0, 100, 100);
  const good = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', port: 'p' }, endBinding: { elementId: 'b' } });
  const bad = line('m', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', port: 'gone' }, endBinding: { elementId: 'b', port: 'none' } });
  const out = unbindMissing([a, b, good, bad]);
  assert.equal(out[2], good);
  assert.ok(out[3].type === 'line');
  assert.deepEqual([out[3].startBinding, out[3].endBinding], [{ elementId: 'a' }, { elementId: 'b' }]);
  const read = parse(serialize(updateBoundArrows([a, b, good]), {}));
  assert.ok(read.ok);
  if (!read.ok) return;
  assert.ok(read.elements[0].type === 'rectangle');
  assert.deepEqual(read.elements[0].ports, [{ id: 'p', side: 'right' }]);
  assert.ok(read.elements[2].type === 'line');
  assert.deepEqual(read.elements[2].startBinding, { elementId: 'a', port: 'p' });
  // A file from before has neither: read as it was.
  const old = parse(serialize([shape('rectangle', 'x', 0, 0, 10, 10)], {}));
  assert.ok(old.ok && !('ports' in old.elements[0]));
});

test('a port added, renamed and taken away by hand: the lines on it follow', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100, { ports: [{ id: 'P1', side: 'left' }] });
  const b = shape('rectangle', 'b', 300, 0, 100, 100);
  const added = addedPort([a, b], 'a', 'right', 0.25);
  assert.ok(added);
  if (!added) return;
  assert.equal(added.portId, 'P2');
  assert.ok(added.elements[0].type === 'rectangle');
  assert.deepEqual(added.elements[0].ports, [{ id: 'P1', side: 'left' }, { id: 'P2', side: 'right', at: 0.25 }]);
  assert.equal(added.elements[1], b);
  const l = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', port: 'P2' }, endBinding: { elementId: 'b' } });
  const named = renamedPort([...added.elements, l], 'a', 'P2', 'TX');
  assert.ok(named[0].type === 'rectangle' && named[2].type === 'line');
  assert.deepEqual(named[0].ports, [{ id: 'P1', side: 'left' }, { id: 'TX', side: 'right', at: 0.25 }]);
  assert.deepEqual(named[2].startBinding, { elementId: 'a', port: 'TX' });
  // A name another port has: a numbered id, the name shown.
  const twice = renamedPort(named, 'a', 'P1', 'TX');
  assert.ok(twice[0].type === 'rectangle');
  assert.deepEqual(twice[0].ports?.[0], { id: 'TX#2', name: 'TX', side: 'left' });
  // No name: nothing shown, the id kept.
  const bare = renamedPort(named, 'a', 'TX', '');
  assert.ok(bare[0].type === 'rectangle' && bare[2].type === 'line');
  assert.deepEqual(bare[0].ports?.[1], { id: 'TX', name: '', side: 'right', at: 0.25 });
  assert.deepEqual(bare[2].startBinding, { elementId: 'a', port: 'TX' });
  // Taken away: the line stays on that side at that place.
  const gone = withoutPort(named, 'a', 'TX');
  assert.ok(gone[0].type === 'rectangle' && gone[2].type === 'line');
  assert.deepEqual(gone[0].ports, [{ id: 'P1', side: 'left' }]);
  assert.deepEqual(gone[2].startBinding, { elementId: 'a', side: 'right', at: 0.25 });
  assert.equal(addedPort([b, { ...createElement('text', 0, 0), id: 't' }], 't', 'left', 0.5), null);
});
