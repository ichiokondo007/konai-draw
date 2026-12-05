import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LABEL_POSITIONS, canHoldLabels, labelColor, labelPosAt, lineLabelLayout, readLabelFields, readLineLabelFields, shapeLabelLayout } from '../src/core/labels.ts';
import { createElement } from '../src/core/elements.ts';
import { parse, serialize } from '../src/core/scene.ts';
import type { LinearElement, Point } from '../src/core/types.ts';

/** Every character half the font size wide. */
const measure = (text: string, size: number): number => text.length * size / 2;
const box = { x: 100, y: 50, width: 200, height: 100 };

test('nine positions; the shapes and pictures hold labels, not texts, notes, lines, braces', () => {
  assert.deepEqual([...LABEL_POSITIONS], ['center', 'top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight']);
  for (const t of ['rectangle', 'diamond', 'ellipse', 'freeshape'] as const) assert.ok(canHoldLabels(createElement(t, 0, 0)), t);
  for (const t of ['text', 'line', 'arrow', 'freedraw', 'blur'] as const) assert.equal(canHoldLabels(createElement(t, 0, 0)), false, t);
});

test('the position a double click means: the box cut in three both ways', () => {
  assert.equal(labelPosAt(box, 200, 100), 'center');
  assert.equal(labelPosAt(box, 290, 55), 'topRight');
  assert.equal(labelPosAt(box, 105, 145), 'bottomLeft');
  assert.equal(labelPosAt(box, 200, 60), 'top');
  assert.equal(labelPosAt(box, 110, 100), 'left');
});

test('the centre label wraps to the inside width and sits in the middle both ways', () => {
  const l = shapeLabelLayout(box, 'center', 'D30V30F5\n12V→5V', 20, 'konai-font', measure);
  assert.deepEqual(l.lines, ['D30V30F5', '12V→5V']);
  assert.equal(l.align, 'center');
  assert.equal(l.x, 200);
  assert.equal(l.fontSize, 20);
  assert.equal(l.y, 100 - 25);
  // A long line wraps inside the padding (184 wide: 18 characters of 10).
  assert.equal(shapeLabelLayout(box, 'center', 'abcdefghij klmnopqrst', 20, 'konai-font', measure).lines.length, 2);
});

test('edge labels: smaller, not wrapped, tucked into their corner or side', () => {
  const tr = shapeLabelLayout(box, 'topRight', 'VOUT', 20, 'konai-font', measure);
  assert.deepEqual([tr.align, tr.x, tr.y, tr.fontSize], ['right', 292, 58, 14]);
  const bl = shapeLabelLayout(box, 'bottomLeft', 'GND', 20, 'konai-font', measure);
  assert.deepEqual([bl.align, bl.x, bl.y], ['left', 108, 150 - 8 - 14 * 1.25]);
  const b = shapeLabelLayout(box, 'bottom', '7:GND', 20, 'konai-font', measure);
  assert.deepEqual([b.align, b.x], ['center', 200]);
  const r = shapeLabelLayout(box, 'right', 'DOUT', 20, 'konai-font', measure);
  assert.deepEqual([r.align, r.x, r.y], ['right', 292, 100 - 14 * 1.25 / 2]);
});

test('the colour is the line\'s; no line gives a dark text', () => {
  assert.equal(labelColor({ strokeColor: '#e03131' }), '#e03131');
  assert.equal(labelColor({ strokeColor: 'transparent' }), '#1e1e1e');
});

const line = (points: Point[], extra: Partial<LinearElement> = {}): LinearElement => ({ ...createElement('arrow', 0, 0), points, label: '+12V', ...extra });

test('a line label sits at the middle: above a level stretch, right of an upright one, on the line when asked', () => {
  const level = lineLabelLayout(line([[0, 0], [200, 0]]), measure);
  assert.ok(level);
  assert.deepEqual([level.align, level.x, level.y, level.fontSize], ['center', 100, -6 - 14 * 1.25, 14]);
  const up = lineLabelLayout(line([[0, 0], [0, 200]]), measure);
  assert.ok(up);
  assert.deepEqual([up.align, up.x, up.y], ['left', 6, 100 - 14 * 1.25 / 2]);
  const on = lineLabelLayout(line([[0, 0], [200, 0]], { labelSide: 'on' }), measure);
  assert.ok(on);
  assert.deepEqual([on.align, on.x, on.y], ['center', 100, -14 * 1.25 / 2]);
  // An elbow: the middle of its middle section.
  const elbow = lineLabelLayout(line([[0, 0], [100, 0], [100, 300], [400, 300]], { route: 'elbow' }), measure);
  assert.ok(elbow);
  assert.deepEqual([elbow.align, elbow.x, elbow.y], ['left', 106, 150 - 14 * 1.25 / 2]);
  assert.equal(lineLabelLayout(line([[0, 0], [200, 0]], { label: '' }), measure), null);
});

test('files: labels kept; unknown positions, empty texts and bad sizes or fonts dropped', () => {
  assert.deepEqual(readLabelFields({ labels: { center: 'API', topRight: 'VOUT', middle: 'x', bottom: '', left: 5 }, labelSize: 28, labelFont: 'yomogi' }),
    { labels: { center: 'API', topRight: 'VOUT' }, labelSize: 28, labelFont: 'yomogi' });
  assert.deepEqual(readLabelFields({ labels: { bottom: '  ' }, labelSize: -1, labelFont: 'comic' }), {});
  assert.deepEqual(readLineLabelFields({ label: 'GP0', labelSide: 'on', labelSize: 14 }), { label: 'GP0', labelSide: 'on', labelSize: 14 });
  assert.deepEqual(readLineLabelFields({ label: '', labelSide: 'under' }), {});
  const rect = { ...createElement('rectangle', 0, 0), labels: { center: 'D30V30F5\n12V→5V', topRight: 'VOUT' }, labelSize: 20, labelFont: 'konai-font' as const };
  const arrow = { ...line([[0, 0], [100, 0]]), label: '+12V→VIN', labelSide: 'on' as const };
  const r = parse(serialize([rect, arrow], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [rect, arrow]);
});

test('one label read and set: an empty text takes it away, and the last one the whole field', async () => {
  const { labelOf, withLabel } = await import('../src/core/labels.ts');
  const rect = createElement('rectangle', 0, 0);
  const a = withLabel(rect, 'center', 'API');
  assert.equal(labelOf(a, 'center'), 'API');
  const b = withLabel(a, 'topRight', 'VOUT');
  assert.deepEqual(b.type === 'rectangle' && b.labels, { center: 'API', topRight: 'VOUT' });
  const c = withLabel(withLabel(b, 'center', '  '), 'topRight', '');
  assert.equal(c.type === 'rectangle' && 'labels' in c, false);
  const arrow = createElement('arrow', 0, 0);
  const d = withLabel(arrow, 'line', 'GP0');
  assert.equal(labelOf(d, 'line'), 'GP0');
  assert.equal('label' in withLabel(d, 'line', ''), false);
  // Anything else is left as it is.
  const text = createElement('text', 0, 0);
  assert.equal(withLabel(text, 'center', 'x'), text);
  assert.equal(labelOf(text, 'center'), '');
});

test('the boxes labels take up, for an export to keep them whole', async () => {
  const { labelBoxes } = await import('../src/core/labels.ts');
  const rect = { ...createElement('rectangle', 100, 50), width: 200, height: 100, labels: { topLeft: 'a very long pin name, longer than the box' } };
  const [b] = labelBoxes(rect, measure);
  // Left aligned at 108, 41 characters of 7: past the rectangle's right edge.
  assert.ok(b && Math.abs(b.x - 108) < 1e-9 && b.x + b.width > 300, JSON.stringify(b));
  const arrow = line([[0, 0], [200, 0]]);
  const [a] = labelBoxes(arrow, measure);
  assert.ok(a && a.y < -6 && a.y + a.height <= -6 + 1e-9, JSON.stringify(a));
  assert.deepEqual(labelBoxes(createElement('rectangle', 0, 0), measure), []);
  // A turned shape's label box is turned too: the box round it.
  const turned = { ...rect, angle: Math.PI / 2 };
  const [t] = labelBoxes(turned, measure);
  assert.ok(t && t.height > t.width, JSON.stringify(t));
});
