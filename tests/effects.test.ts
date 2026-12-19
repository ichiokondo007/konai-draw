import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EFFECT_KINDS, EFFECT_SIZES, FILLABLE_EFFECTS, createEffect, effectFromDrag, effectParts, partOutline, partPath, placedEffect, readEffectPrefs,
} from '../src/core/effects.ts';
import { ELEMENT_TYPES, STYLE_SECTIONS, DEFAULT_STYLE } from '../src/core/elements.ts';
import { hitTest } from '../src/core/hit.ts';
import { isBindable } from '../src/core/bindings.ts';
import { parse, serialize, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { TOOLS, returnsToSelection } from '../src/core/tools.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { clampWindow, readWindowPositions } from '../src/core/windows.ts';
import type { EffectElement, EffectKind } from '../src/core/types.ts';

let n = 0;
const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
const effect = (kind: EffectKind, width: number, height: number, x = 100, y = 50): EffectElement => ({ ...createEffect(x, y, kind, {}, rng), width, height });
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng });

test('ten kinds, an element type and a tool that hands back; the fillable five; style rows; never bound to', () => {
  assert.deepEqual([...EFFECT_KINDS], ['exclaim', 'sparkle', 'burst', 'accent', 'bars', 'heart', 'check', 'swoosh', 'scribble', 'puff']);
  assert.deepEqual([...FILLABLE_EFFECTS].sort(), ['bars', 'exclaim', 'heart', 'puff', 'sparkle']);
  assert.ok(ELEMENT_TYPES.includes('effect') && TOOLS.includes('effect'));
  assert.equal(returnsToSelection('effect', false), true);
  assert.equal(returnsToSelection('effect', true), false);
  assert.deepEqual(STYLE_SECTIONS.effect, ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity']);
  assert.equal(isBindable(effect('heart', 64, 58)), false);
});

test('every kind at any box: marks, finite numbers, inside the box', () => {
  for (const kind of EFFECT_KINDS) {
    for (const [w, h] of [[64, 64], [1, 200], [400, 20], [0, 0], [300, 300]]) {
      const el = effect(kind, w, h);
      const parts = effectParts(el);
      assert.ok(parts.length > 0, kind);
      for (const part of parts) {
        const d = partPath(part);
        assert.ok(!/NaN|Infinity/.test(d), `${kind} ${w}x${h}: ${d}`);
        for (const [px, py] of partOutline(part)) {
          assert.ok(Number.isFinite(px) && Number.isFinite(py), kind);
          // Curves may bow a little past their points; never far out of the box.
          const slack = 0.06 * Math.max(w, h) + 1;
          assert.ok(px >= el.x - slack && px <= el.x + w + slack && py >= el.y - slack && py <= el.y + h + slack, `${kind} ${w}x${h} at ${px},${py}`);
        }
      }
    }
  }
});

test('a click places the usual size centred; a drag sizes it, Shift in the kind\'s proportions', () => {
  const el = placedEffect(effect('heart', 0, 0), 200, 100);
  assert.deepEqual([el.x, el.y, el.width, el.height], [200 - 32, 100 - 29, 64, 58]);
  const dragged = effectFromDrag(effect('burst', 0, 0), 10, 10, 110, 30, false);
  assert.deepEqual([dragged.x, dragged.y, dragged.width, dragged.height], [10, 10, 100, 20]);
  const kept = effectFromDrag(effect('burst', 0, 0), 10, 10, 110, 30, true);
  assert.ok(Math.abs(kept.width / kept.height - EFFECT_SIZES.burst.width / EFFECT_SIZES.burst.height) < 1e-9 && kept.width === 100);
  const back = effectFromDrag(effect('check', 0, 0), 100, 100, 40, 60, false);
  assert.deepEqual([back.x, back.y, back.width, back.height], [40, 60, 60, 40]);
});

test('clicks: on a heart\'s line and inside it; not outside; focus lines not in their empty middle; turned ones where drawn', () => {
  const heart = effect('heart', 100, 90, 0, 0);
  assert.ok(hitTest(heart, 50, 50));
  assert.ok(hitTest(heart, 4, 30));
  assert.ok(!hitTest(heart, 2, 88));
  const burst = effect('burst', 200, 140, 0, 0);
  assert.ok(hitTest(burst, 200, 70));
  assert.ok(!hitTest(burst, 100, 70));
  // Turned a quarter: the burst's right end is now at the bottom of where it is drawn.
  const turned = { ...burst, angle: Math.PI / 2 };
  assert.ok(hitTest(turned, 100, 170));
  assert.ok(!hitTest(turned, 200, 70));
});

test('the file keeps an effect; an unknown or missing kind is left out, the rest opens', () => {
  const el = effect('sparkle', 64, 64);
  const r = parse(serialize([el], DEFAULT_APP_STATE));
  assert.ok(r.ok && r.elements.length === 1);
  if (r.ok) assert.deepEqual(r.elements[0], el);
  const raw = JSON.parse(serialize([el, { ...el, id: 'b' }, { ...el, id: 'c' }], DEFAULT_APP_STATE));
  raw.elements[0].kind = 'star';
  delete raw.elements[1].kind;
  const bad = parse(JSON.stringify(raw));
  assert.ok(bad.ok && bad.elements.length === 1 && bad.elements[0].id === 'c');
});

test('ops: an effect made at its usual size or a given one; a bad kind refused; describe gives its kind', () => {
  const r = applyOps([], [
    { op: 'create', element: { type: 'effect', kind: 'exclaim', x: 10, y: 20 } },
    { op: 'create', element: { type: 'effect', kind: 'burst', x: 0, y: 0, width: 300, height: 200, style: { strokeColor: 'red' } } },
  ], ctx());
  assert.ok(r.ok, r.ok ? '' : r.error);
  if (!r.ok) return;
  const [a, b] = r.elements;
  assert.ok(a.type === 'effect' && a.kind === 'exclaim' && a.width === 80 && a.height === 64 && a.x === 10);
  assert.ok(b.type === 'effect' && b.width === 300 && b.strokeColor !== DEFAULT_STYLE.strokeColor);
  assert.equal(applyOps([], [{ op: 'create', element: { type: 'effect', kind: 'star', x: 0, y: 0 } }], ctx()).ok, false);
  assert.equal(describeScene(r.elements, 0).elements[0].kind, 'exclaim');
});

test('prefs: the window closed and the first kind unless saved', () => {
  assert.deepEqual(readEffectPrefs({}), { effectsOpen: false, currentEffectKind: 'exclaim' });
  assert.deepEqual(readEffectPrefs({ effectsOpen: true, currentEffectKind: 'heart' }), { effectsOpen: true, currentEffectKind: 'heart' });
  assert.deepEqual(readEffectPrefs({ effectsOpen: 'yes', currentEffectKind: 'star' }), { effectsOpen: false, currentEffectKind: 'exclaim' });
});

test('windows stay in sight: wholly inside when they fit, else their bar can still be grabbed', () => {
  const area = { x: 0, y: 50, width: 1000, height: 700 };
  const size = { width: 240, height: 300 };
  assert.deepEqual(clampWindow({ x: 300, y: 200 }, size, area), { x: 300, y: 200 });
  assert.deepEqual(clampWindow({ x: -500, y: -40 }, size, area), { x: 0, y: 50 });
  assert.deepEqual(clampWindow({ x: 5000, y: 5000 }, size, area), { x: 760, y: 450 });
  // A window too big for a small page: 40 px of it across, its bar below the top and above the bottom.
  const small = { x: 0, y: 50, width: 200, height: 150 };
  const p = clampWindow({ x: 5000, y: 5000 }, size, small);
  assert.deepEqual(p, { x: 160, y: 172 });
  assert.deepEqual(clampWindow({ x: -5000, y: 0 }, size, small), { x: -200, y: 50 });
  assert.deepEqual(readWindowPositions({ windowPositions: { palette: { x: 10, y: 20 }, effects: { x: 'a', y: 2 }, other: { x: 1, y: 1 } } }), { palette: { x: 10, y: 20 } });
  assert.deepEqual(readWindowPositions({ windowPositions: 3 }), {});
});

test('a press that moved under 6 screen px is a click (it places the usual size); a preset fills a heart, not a tick', async () => {
  const { effectIsClick } = await import('../src/core/effects.ts');
  assert.ok(effectIsClick(effect('heart', 4, 0), 1));
  assert.ok(!effectIsClick(effect('heart', 8, 0), 1));
  assert.ok(effectIsClick(effect('heart', 10, 2), 0.5));
  const r = applyOps([], [
    { op: 'create', element: { type: 'effect', kind: 'heart', x: 0, y: 0, style: { preset: 'card', color: 'red' } } },
    { op: 'create', element: { type: 'effect', kind: 'check', x: 0, y: 0, style: { preset: 'card', color: 'red' } } },
  ], ctx());
  assert.ok(r.ok, r.ok ? '' : r.error);
  if (!r.ok) return;
  assert.notEqual(r.elements[0].backgroundColor, 'transparent');
  assert.equal(r.elements[1].backgroundColor, DEFAULT_STYLE.backgroundColor);
});
