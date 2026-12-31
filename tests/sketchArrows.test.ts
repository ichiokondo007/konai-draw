import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOSE_DISTANCE } from '../src/core/freeshape.ts';
import { sketchedLine } from '../src/core/sketch.ts';
import { ARROWS, OTHERS } from './strokeKinds.ts';
import type { Kind } from './strokeKinds.ts';
import { drawn, ranged, seeded, turnedBy } from './strokes.ts';

const COUNT = 400;
/** Of COUNT strokes of this kind (any way round, any hand), the share taken for an arrow, in %. One let go near its start is closed: no line's. */
function arrows(kind: Kind, zoom = 1): number {
  let found = 0;
  for (let i = 0; i < COUNT; i++) {
    const r = ranged(seeded(i * 7919 + 1));
    const { corners, round } = kind(r);
    const points = turnedBy(drawn(corners, r, round === undefined ? {} : { round }), r(0, 360), r(0, 1) < 0.5);
    const [a, b] = [points[0], points[points.length - 1]];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= CLOSE_DISTANCE) continue;
    if (sketchedLine(points.map(([x, y]) => [x / zoom, y / zoom]), 1 / zoom)?.arrow) found++;
  }
  return (found / COUNT) * 100;
}

test('a line and its head in one stroke, to one side or both, of any size and way round, is an arrow', () => {
  for (const [name, kind] of Object.entries(ARROWS)) {
    // Short lines and small heads are as small as the hand's shake.
    const least = /短い|小さい/.test(name) ? 85 : 95;
    const got = arrows(kind);
    assert.ok(got >= least, `${name}: ${got}%`);
  }
});

test('a line, an L, a tick, a zigzag, an unfinished shape or a letter is no arrow', () => {
  for (const [name, kind] of Object.entries(OTHERS)) {
    const got = arrows(kind);
    assert.ok(got <= 1.5, `${name}: ${got}%`);
  }
});

test('the pen’s flick at the end of a line is measured on the screen', () => {
  for (const zoom of [0.25, 1, 4]) assert.ok(arrows(OTHERS['線・終わりが小さくはねる'], zoom) <= 1, `${zoom}`);
});
