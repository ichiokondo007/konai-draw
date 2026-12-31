// What the Mermaid editor's window is made of, without the page: the samples, the kind a text names, the text's
// own undo, and an element given another text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MERMAID_KINDS, createMermaidElement, createUndrawnMermaid, withMermaidCode } from '../src/core/mermaidElement.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import { MERMAID_SAMPLES, isMermaidSample, mermaidKindOf } from '../src/core/mermaidSamples.ts';
import { createTextHistory } from '../src/core/textHistory.ts';
import type { TextState } from '../src/core/textHistory.ts';
import { centerOf, rotatePoint } from '../src/core/rotate.ts';
import { inkOn } from '../src/core/warnings.ts';

test('each kind has a short sample in Japanese that is drawn as that kind, with nothing left out', async () => {
  await loadMermaid();
  for (const kind of MERMAID_KINDS) {
    const text = MERMAID_SAMPLES[kind], r = renderMermaid(text);
    assert.ok(r.ok, `${kind}: ${r.ok ? '' : r.reason}`);
    assert.equal(r.kind, kind);
    assert.deepEqual([...r.warnings, ...mermaidParts(r.svg, { seed: 1 }).warnings], [], kind);
    assert.equal(mermaidKindOf(text), kind);
    assert.ok(/[ぁ-ん一-龠]/.test(text) && text.split('\n').length <= 15 && isMermaidSample(text));
  }
  assert.equal(isMermaidSample(`${MERMAID_SAMPLES.er} `), false);
});

test('the kind a text names, readable or not', () => {
  assert.equal(mermaidKindOf('graph TD\n a ->'), 'flowchart');
  assert.equal(mermaidKindOf('\n\n%% 覚え書き\n%%{init: {"theme":\n"dark"}}%%\nstateDiagram\n'), 'state');
  assert.equal(mermaidKindOf('---\ntitle: x\n---\nclassDiagram'), 'class');
  for (const other of ['', 'gantt\n title x', 'graphs', 'constructor', '%% only', '注文 --> 発送', '---\ntitle: x']) assert.equal(mermaidKindOf(other), null, other);
});

test('the text box\'s own undo: letters typed on are one step, anything else a step of its own', () => {
  const at = (text: string): TextState => ({ text, start: text.length, end: text.length });
  const h = createTextHistory(at(''));
  assert.equal(h.undo(), null);
  h.record(at('a'), 'insertText', 0);
  h.record(at('ab'), 'insertText', 500);
  h.record(at('ab\n'), 'insertLineBreak', 600);
  h.record(at('ab\nc'), 'insertText', 700);
  h.record(at('ab\ncd'), 'insertText', 5000);
  h.record(at('ab\nc'), 'deleteContentBackward', 5100);
  const back = [];
  for (let s = h.undo(); s; s = h.undo()) back.push(s.text);
  assert.deepEqual(back, ['ab\ncd', 'ab\nc', 'ab\n', 'ab', '']);
  assert.equal(h.redo()?.text, 'ab');
  assert.equal(h.redo()?.text, 'ab\n');
  // Written on from there: what was undone is gone; the first letter after an undo is a step.
  h.record(at('ab\nx'), 'insertText', 5200);
  assert.equal(h.redo(), null);
  assert.equal(h.undo()?.text, 'ab\n');
  // The same text again (a word of the IME dropped) is no step.
  h.record(at('ab\n'), 'composition', 5300);
  assert.equal(h.redo()?.text, 'ab\nx');
});

test('an element given another text keeps its corner as seen, its scale and all else', () => {
  const el = { ...createMermaidElement('a', { kind: 'flowchart', width: 100, height: 50 }, 10, 20), width: 200, height: 100, key: 'k', strokeColor: '#e03131' };
  const next = withMermaidCode(el, 'b', { kind: 'er', width: 60, height: 90 });
  assert.deepEqual(next, { ...el, code: 'b', kind: 'er', width: 120, height: 180, naturalWidth: 60, naturalHeight: 90 });
  // Turned: the corner where it is seen.
  const turned = { ...el, angle: 1 }, after = withMermaidCode(turned, 'b', { kind: 'er', width: 60, height: 90 });
  const corner = (e: typeof turned) => rotatePoint([e.x, e.y], centerOf(e), 1);
  corner(turned).forEach((v, i) => assert.ok(Math.abs(v - corner({ ...turned, ...after })[i]) < 1e-9));
  // A box of other proportions than the diagram's: the scale it is drawn at.
  assert.equal(withMermaidCode({ ...el, width: 400 }, 'b', { kind: 'er', width: 60, height: 90 }).width, 120);
  // A text that cannot be drawn: kept in the box there was, of no kind; mended later at the same scale.
  const broken = withMermaidCode(el, 'x ->', null);
  assert.deepEqual([broken.code, 'kind' in broken, broken.width, broken.naturalWidth], ['x ->', false, 200, 100]);
  assert.equal(withMermaidCode(broken, 'b', { kind: 'er', width: 60, height: 90 }).width, 120);
  const first = createUndrawnMermaid('x ->', 1, 2);
  assert.deepEqual([first.code, first.width, first.height, 'kind' in first], ['x ->', 320, 200, false]);
});

test('a new diagram\'s lines can be seen on the paper', () => {
  assert.equal(inkOn('#ffffff', '#1e1e1e'), '#1e1e1e');
  assert.equal(inkOn('#ffffff', '#e03131'), '#e03131');
  assert.equal(inkOn('#1f2937', '#1e1e1e'), '#ffffff');
  assert.equal(inkOn('#fbf6e9', '#ffffff'), '#1e1e1e');
  // The next shape's line may be なし: a diagram drawn with that would show none of its lines and words.
  assert.equal(inkOn('#ffffff', 'transparent'), '#1e1e1e');
  assert.equal(inkOn('#1f2937', 'transparent'), '#ffffff');
});
