import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement, sizeFromDrag } from '../src/core/elements.ts';
import { topElementAt } from '../src/core/hit.ts';
import { pickAt } from '../src/core/pick.ts';
import { updateBoundArrows } from '../src/core/bindings.ts';
import type { DrawElement } from '../src/core/types.ts';

/** Ten px a character, whatever the font: a label's box can be worked out by hand. */
const measure = (text: string, size: number) => text.length * size / 2;
const box = (id: string, x: number, y: number, o = {}): DrawElement => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + 160, y + 80), id, ...o });
/** a (300,250) → b (600,250), the arrow joined to both and drawn after them, its ends where the app puts them. */
const joined = (aStyle = {}, bStyle = {}) => {
  const a = box('a', 300, 250, aStyle), b = box('b', 600, 250, bStyle);
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 464, 290, 596, 290), id: 'ab', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } };
  return updateBoundArrows([a, b, arrow]);
};
const idAt = (els: readonly DrawElement[], x: number, y: number) => pickAt(els, x, y, 6, measure)?.id ?? null;

test('the side of a box where a joined arrow meets it picks the box, not the arrow', () => {
  const els = joined();
  const arrow = els[2];
  assert.ok(arrow.type === 'arrow' && Math.abs(arrow.x - 464) < 0.01, 'the end stops 4 px short of the side');
  // What the press used to take: the arrow, drawn above the box and within reach of its end.
  assert.equal(topElementAt(els, 460, 290)?.id, 'ab');
  assert.equal(idAt(els, 460, 290), 'a');
  assert.equal(idAt(els, 600, 290), 'b');
  // A little inside and outside the side, still on it.
  assert.equal(idAt(els, 456, 292), 'a');
  assert.equal(idAt(els, 462, 292), 'a');
  // Beside the line, past its end: the line's.
  assert.equal(idAt(els, 466, 288), 'ab');
});

test('the arrow is still picked along its line, away from the sides it is joined to', () => {
  const els = joined();
  assert.equal(idAt(els, 530, 290), 'ab');
  assert.equal(idAt(els, 470, 290), 'ab');
  assert.equal(idAt(els, 590, 293), 'ab');
});

test('a filled box too is picked on the side where the arrow meets it; inside it as before', () => {
  const els = joined({ backgroundColor: '#ffc9c9' });
  assert.equal(idAt(els, 460, 290), 'a');
  assert.equal(idAt(els, 380, 290), 'a');
});

test('an end fixed on a point inside a filled box is the line\'s, not the box\'s side', () => {
  const a = box('a', 300, 250, { backgroundColor: '#ffc9c9' });
  // The end is in the middle of the box (an anchor): 80 px from every side.
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 380, 290, 700, 290), id: 'ab', startBinding: { elementId: 'a', anchor: [0.5, 0.5] } };
  assert.equal(idAt([a, arrow as DrawElement], 382, 290), 'ab');
});

test('an arrow that is not joined keeps the press at its end, even on a box\'s side', () => {
  const a = box('a', 300, 250);
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 464, 290, 596, 290), id: 'free' };
  assert.equal(idAt([a, arrow], 460, 290), 'free');
});

test('a picture is picked on its edge where a joined line meets it', () => {
  const img: DrawElement = { ...createImageElement('f', 300, 250, 160, 80), id: 'img' };
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 464, 290, 596, 290), id: 'ab', startBinding: { elementId: 'img' } };
  const els = [img, arrow as DrawElement];
  assert.equal(idAt(els, 460, 290), 'img');
  assert.equal(idAt(els, 470, 290), 'ab');
});

test('a box without a background is picked on its words, and only there inside it', () => {
  // 'DB' at size 20: 20 px wide, 25 px high (the line height), in the middle of 600..760 × 250..330.
  const b = box('b', 600, 250, { labels: { center: 'DB' } });
  assert.equal(topElementAt([b], 680, 290), null);
  assert.equal(idAt([b], 680, 290), 'b');
  assert.equal(idAt([b], 672, 282), 'b');
  // Beside the words on their own line, above and below them: the empty inside.
  assert.equal(idAt([b], 660, 290), null);
  assert.equal(idAt([b], 700, 290), null);
  assert.equal(idAt([b], 630, 270), null);
  assert.equal(idAt([b], 680, 315), null);
  // Without a way to measure text (no editor), as before.
  assert.equal(pickAt([b], 680, 290, 6), null);
});

test('the empty inside of a box without a background picks what lies behind it; its words come first', () => {
  const behind = box('behind', 610, 255, { backgroundColor: '#ffc9c9', width: 140, height: 70 });
  const b = box('b', 600, 250, { labels: { center: 'DB' } });
  assert.equal(idAt([behind, b], 630, 270), 'behind');
  assert.equal(idAt([behind, b], 680, 290), 'b');
  // Words written on a side are picked where they are drawn, the other places stay empty.
  const top = box('t', 600, 250, { labels: { top: 'Frame' } });
  assert.equal(idAt([behind, top], 680, 266), 't');
  assert.equal(idAt([behind, top], 680, 300), 'behind');
});

test('the words of a turned box are picked where they are drawn', () => {
  // A quarter turn round (680, 290): the words stay in the middle.
  const b = box('b', 600, 250, { labels: { center: 'DB' }, angle: Math.PI / 2 });
  assert.equal(idAt([b], 680, 290), 'b');
  // The words now run down the page: 25 px wide, 20 px high.
  assert.equal(idAt([b], 690, 297), 'b');
  assert.equal(idAt([b], 680, 305), null);
  assert.equal(idAt([b], 696, 290), null);
});

test('words on two lines are each picked on their own width', () => {
  const b = box('b', 600, 250, { labels: { center: 'DB\nprimary' } });
  // 'DB' is 20 px wide on 265..290, 'primary' 70 px on 290..315.
  assert.equal(idAt([b], 655, 300), 'b');
  assert.equal(idAt([b], 655, 280), null);
  assert.equal(idAt([b], 685, 280), 'b');
});

test('nothing under the pointer is nothing', () => {
  assert.equal(idAt(joined(), 900, 900), null);
  assert.equal(idAt([], 0, 0), null);
});

// ---- A press does not lay out the words of shapes it is nowhere near ----

import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { DEFAULT_LABEL_SIZE, LABEL_POSITIONS, canHoldLabels, labelArea, shapeLabelLayout } from '../src/core/labels.ts';
import { hitTest } from '../src/core/hit.ts';
import { centerOf, rotatePoint } from '../src/core/rotate.ts';
import { lineOutline } from '../src/core/route.ts';
import type { LinearElement } from '../src/core/types.ts';

/** Elements made as the app and an agent make them (joined lines end where the app puts them). */
function made(ops: unknown[], m: (t: string, s: number, f: string) => number = measure): DrawElement[] {
  let n = 1, els: DrawElement[] = [];
  // (An operation list holds 500 at most.)
  for (let from = 0; from < ops.length; from += 400) {
    const r = applyOps(els, ops.slice(from, from + 400) as never, { measure: m, now: 1, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) } as never);
    assert.ok(r.ok, JSON.stringify(r).slice(0, 300));
    els = [...r.elements];
  }
  return els;
}
const keyAt = (els: readonly DrawElement[], x: number, y: number, tolerance = 6, m = measure) => pickAt(els, x, y, tolerance, m)?.key ?? null;
const clear = { backgroundColor: 'transparent' };

/** `n` boxes without a background in rows of 40, each with three texts, each joined to the one before it. */
function grid(n: number): DrawElement[] {
  const ops: unknown[] = [];
  for (let i = 0; i < n; i++) {
    ops.push({ op: 'create', ref: `n${i}`, element: { type: 'rectangle', x: (i % 40) * 220, y: Math.floor(i / 40) * 140, width: 160, height: 80, labels: { center: `サービス ${i} の長めの名前 with words`, topLeft: `IN${i}`, bottomRight: 'OUT' }, style: clear } });
    if (i % 40) ops.push({ op: 'connect', ref: `l${i}`, from: `n${i - 1}`, to: `n${i}`, kind: 'arrow' });
  }
  return made(ops);
}

test('a press lays out the words of the shapes near it only, however many shapes the drawing holds', () => {
  let calls = 0;
  const counting = (t: string, s: number) => { calls++; return measure(t, s); };
  const counted = (els: readonly DrawElement[], x: number, y: number) => { calls = 0; const key = pickAt(els, x, y, 6, counting)?.key ?? null; return { key, calls }; };
  const small = grid(200), big = grid(2000);
  // (A press that hits something stops there: the ones that go through every shape are those on empty canvas.)
  // Far from every shape: nothing is measured at all.
  assert.deepEqual(counted(big, -5000, -5000), { key: null, calls: 0 });
  assert.deepEqual(counted(big, 100000, 100000), { key: null, calls: 0 });
  // Between two boxes, above the arrow that joins them: the same few shapes are laid out in a drawing ten times as large.
  const inSmall = counted(small, 880 + 190, 300), inBig = counted(big, 880 + 190, 300);
  assert.equal(inSmall.key, null);
  assert.deepEqual(inBig, inSmall);
  assert.ok(inBig.calls > 0 && inBig.calls < 400, `measured ${inBig.calls} times`);
  // Between two rows of boxes, and on a word.
  const between = counted(big, 2000, 250);
  assert.ok(between.key === null && between.calls < 400, `measured ${between.calls} times`);
  // On the words of a box (5 × 140 down, 4 × 220 across: n204): it is picked.
  assert.equal(counted(big, 880 + 80, 700 + 40).key, 'n204');
  // What it was before: every text of every shape, for one press.
  let all = 0;
  for (const el of big) if (canHoldLabels(el) && el.labels) for (const pos of LABEL_POSITIONS) if (el.labels[pos]) shapeLabelLayout(labelArea(el, pos), pos, el.labels[pos] as string, 20, 'konai-font', () => { all++; return 10; });
  assert.ok(all > 50 * inBig.calls, `${all} against ${inBig.calls}`);
});

/** As onOwnText was before it left far shapes out: every text of the shape laid out, the point looked up in its lines. */
function onTextTheLongWay(el: DrawElement, px: number, py: number, m: typeof measure): boolean {
  if (!canHoldLabels(el) || !el.labels) return false;
  const [x, y] = el.angle ? rotatePoint([px, py], centerOf(el), -el.angle) : [px, py];
  return LABEL_POSITIONS.some((pos) => {
    const text = el.labels?.[pos];
    if (!text) return false;
    const l = shapeLabelLayout(labelArea(el, pos, m), pos, text, el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? 'konai-font', m);
    const row = Math.floor((y - l.y) / l.lineHeight);
    if (row < 0 || row >= l.lines.length) return false;
    const w = m(l.lines[row], l.fontSize);
    const left = l.align === 'left' ? l.x : l.align === 'right' ? l.x - w : l.x - w / 2;
    return w > 0 && x >= left && x <= left + w;
  });
}

test('words that run out of their shape are picked wherever they are drawn', () => {
  // A long name above a small box (centred on it: it runs out both ways), one beside it, a middle text of many
  // lines (higher than its box), words in a corner running out to the left, and a turned box.
  const long = 'とても長い名前のサービス（東日本リージョン・本番）';
  const shapes: DrawElement[] = [
    box('top', 1000, 1000, { width: 40, height: 40, labels: { top: long } }),
    box('left', 1000, 1300, { width: 40, height: 40, labels: { left: long, bottom: 'a\nb\nc\nd\ne\nf' } }),
    box('middle', 1000, 1600, { width: 60, height: 30, labels: { center: long } }),
    box('corner', 1000, 2200, { width: 40, height: 40, labels: { bottomRight: long, topLeft: long } }),
    box('turned', 1000, 2600, { width: 40, height: 40, labels: { top: long, center: long }, angle: 1 }),
    { ...box('picture', 1000, 3000, { labels: { bottom: long } }), type: 'ellipse' } as DrawElement,
  ];
  // Wide characters (every one a whole em, as kana and kanji are) and wider ones still.
  for (const m of [measure, (t: string, s: number) => t.length * s, (t: string, s: number) => t.length * s * 1.5]) {
    let on = 0;
    for (const el of shapes) {
      for (let x = el.x - 1200; x <= el.x + 1200; x += 7) {
        for (let y = el.y - 500; y <= el.y + 500; y += 5) {
          const want = hitTest(el, x, y, 6) || onTextTheLongWay(el, x, y, m);
          if (onTextTheLongWay(el, x, y, m)) on++;
          assert.equal(pickAt([el], x, y, 6, m) !== null, want, `${el.id} at ${x},${y}`);
        }
      }
    }
    assert.ok(on > 500, `only ${on} points were on words`);
  }
  // By hand: the name above the 40 px box is 25 characters of 14 px at 7 px each = 175 px, centred on x = 1020.
  assert.equal(idAt([shapes[0]], 1020 - 85, 1012), 'top');
  assert.equal(idAt([shapes[0]], 1020 + 85, 1012), 'top');
  assert.equal(idAt([shapes[0]], 1020 - 95, 1012), null);
  // The middle text wraps to 44 px: four characters a line, seven lines, 175 px high round y = 1615.
  assert.equal(idAt([shapes[2]], 1030, 1615 - 80), 'middle');
  assert.equal(idAt([shapes[2]], 1030, 1615 + 80), 'middle');
  assert.equal(idAt([shapes[2]], 1030, 1615 + 95), null);
});

// ---- A short arrow at a small zoom: the line is the line's, the gap and the side are the box's ----

/** Points along a line as it is drawn, every `step`. */
function along(line: LinearElement, step: number): [number, number][] {
  const pts = lineOutline(line).map((p): [number, number] => (line.angle ? rotatePoint(p, centerOf(line), line.angle) : [p[0], p[1]]));
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = 0; d < len; d += step) out.push([a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
const lineOf = (els: readonly DrawElement[], key: string) => els.find((el) => el.key === key) as LinearElement;

for (const gap of [40, 24]) {
  for (const zoom of [0.1, 0.25, 0.5, 1]) {
    test(`boxes ${gap} px apart at ${zoom * 100}%: the arrow is picked all along its line, the boxes on their sides`, () => {
      const els = made([
        { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 160, height: 80, style: clear } },
        { op: 'create', ref: 'b', element: { type: 'rectangle', x: 160 + gap, y: 0, width: 160, height: 80, style: clear } },
        { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow' },
      ]);
      const tolerance = 6 / zoom;
      const line = lineOf(els, 'ab');
      assert.equal(Math.round(line.x), 164);
      assert.equal(Math.round(line.x + line.points[line.points.length - 1][0]), 160 + gap - 4);
      // Every point of the line, end to end.
      for (const [x, y] of along(line, 0.25)) assert.equal(keyAt(els, x, y, tolerance), 'ab', `on the line at ${x},${y}`);
      // The sides the arrow is joined to, and the gap between a side and the arrow's end.
      for (const dx of [0, 1, 2, 3, 3.9]) {
        assert.equal(keyAt(els, 160 + dx, 40, tolerance), 'a', `a's side + ${dx}`);
        assert.equal(keyAt(els, 160 + gap - dx, 40, tolerance), 'b', `b's side - ${dx}`);
      }
      // Along the side away from the arrow, and a little inside it: the box, as far as the press reaches it.
      // (Where the press reaches b's side as well — the boxes nearer than the pick's reach — b is on top, as before.)
      if (tolerance < gap) for (const dy of [3, 6, 20, 39]) assert.equal(keyAt(els, 160, 40 - dy, tolerance), 'a', `a's side, ${dy} up`);
      assert.equal(keyAt(els, 158, 40, tolerance), 'a');
    });
  }
}

test('the line is the line\'s at every zoom whatever its route, its width and the shape it is joined to', () => {
  const shapes = (type: string, shape?: string) => [
    { op: 'create', ref: 'a', element: { type, ...(shape ? { shape } : {}), x: 0, y: 0, width: 160, height: 80, style: clear } },
    { op: 'create', ref: 'b', element: { type, ...(shape ? { shape } : {}), x: 230, y: 150, width: 160, height: 80, style: clear } },
  ];
  const cases: [string, unknown[]][] = [
    ['straight, slanting', [...shapes('rectangle'), { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow' }]],
    ['elbow', [...shapes('rectangle'), { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow', route: 'elbow' }]],
    ['curve', [...shapes('rectangle'), { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow', route: 'curve' }]],
    ['thick', [...shapes('rectangle'), { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow', style: { strokeWidth: 8 } }]],
    ['diamonds', [...shapes('diamond'), { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow' }]],
    ['ellipses', [...shapes('ellipse'), { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'line' }]],
    ['cylinders', [...shapes('rectangle', 'cylinder'), { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow', route: 'elbow' }]],
  ];
  for (const [name, ops] of cases) {
    const els = made(ops);
    const line = lineOf(els, 'ab');
    const pts = along(line, 0.5);
    for (const zoom of [0.1, 0.25, 0.5, 1]) {
      const tolerance = 6 / zoom;
      // Every point of the line, end to end (but its very ends, where the outline is as near as the line).
      const taken = pts.map(([x, y]) => keyAt(els, x, y, tolerance));
      const first = taken.indexOf('ab'), last = taken.lastIndexOf('ab');
      assert.ok(first >= 0 && first <= 1 && last >= taken.length - 2, `${name} at ${zoom}: the line is taken from ${first / 2} px to ${(taken.length - 1 - last) / 2} px before its end: ${taken.slice(0, 12).join()} … ${taken.slice(-12).join()}`);
      assert.ok(taken.slice(first, last + 1).every((k) => k === 'ab'), `${name} at ${zoom}: ${[...new Set(taken)].join()}`);
      // Just past each end, towards the shape: the shape.
      const [s0, s1] = [pts[0], pts[1]], [e0, e1] = [pts[pts.length - 1], pts[pts.length - 2]];
      const past = (p: number[], q: number[], d: number): [number, number] => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]); return [p[0] + (p[0] - q[0]) * d / l, p[1] + (p[1] - q[1]) * d / l]; };
      assert.equal(keyAt(els, ...past(s0, s1, 2.5), tolerance), 'a', `${name} at ${zoom}: past the start`);
      assert.equal(keyAt(els, ...past(e0, e1, 2.5), tolerance), 'b', `${name} at ${zoom}: past the end`);
    }
  }
});

test('a turned line joined to a box: the distance to it is taken where it is drawn', () => {
  // Drawn level from (0,0) to (100,0) and turned a quarter round (50,0): it runs down x = 50 from -50 to 50,
  // and ends 4 px above the box.
  const b = box('b', 0, 54, { width: 100 });
  const line = { ...sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 0), id: 'l', angle: Math.PI / 2, endBinding: { elementId: 'b' } } as DrawElement;
  for (const zoom of [0.1, 0.25, 1]) {
    const pick = (x: number, y: number) => pickAt([b, line], x, y, 6 / zoom, measure)?.id ?? null;
    for (const y of [-40, 0, 20, 30, 40, 49.9]) assert.equal(pick(50, y), 'l', `at ${zoom}, y ${y}`);
    assert.equal(pick(50, 52), 'b');
    assert.equal(pick(50, 54), 'b');
    assert.equal(pick(53, 54), 'b');
  }
});

// ---- A box out of sight is not picked ----

test('where something lies over the side the arrow is joined to, the box under it is not picked', () => {
  const a = box('a', 0, 0), b = box('b', 300, 0);
  const cover = box('cover', 120, -20, { width: 80, height: 120, backgroundColor: '#ffc9c9' });
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 164, 40, 296, 40), id: 'ab', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } };
  const covered = updateBoundArrows([a, b, cover, arrow]);
  // a's side at x = 160 is under the cover: what is seen there is the arrow (and the cover beside it).
  for (const x of [158, 160, 162, 164]) assert.equal(idAt(covered, x, 40), 'ab', `x ${x}`);
  assert.equal(idAt(covered, 160, 60), 'cover');
  // b's side is in sight.
  assert.equal(idAt(covered, 300, 40), 'b');
  // The cover under the box instead: the box.
  assert.equal(idAt(updateBoundArrows([cover, a, b, arrow]), 160, 40), 'a');
  // Something without a background over the side hides nothing; nor does another line joined to it.
  const frame = box('frame', 100, -40, { width: 400, height: 160 });
  const second = { ...sizeFromDrag(createElement('arrow', 0, 0), 164, 44, 296, 70), id: 'ab2', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } };
  assert.equal(idAt(updateBoundArrows([a, b, frame, second, arrow]), 160, 40), 'a');
});
