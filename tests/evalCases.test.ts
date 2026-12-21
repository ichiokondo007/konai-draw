// Layer 1 of the evaluation set: every case's model answer is replayed through the MCP server's tools (no LLM)
// and counted; the numbers must be the ones in the case's expected.json. A change in how konai-draw lays out or
// draws shows here first. When a change is meant: node eval/expected.ts (look), then --write, and commit the difference.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caseOps, expectedOf, loadCases, replay, startOpsOf } from '../eval/lib/cases.ts';

const cases = loadCases();

test('the evaluation set: seventeen cases, each with a request, something to expect and a model answer', () => {
  assert.equal(cases.length, 41);
  assert.deepEqual(cases.map((c) => c.order), cases.map((_, i) => i + 1));
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const c of cases) {
    assert.ok(/^[a-z0-9-]+$/.test(c.id) && c.title && c.kind && c.features.length, c.id);
    // A request is what a person would write: Japanese, and nothing about the tool's operations.
    assert.ok(c.prompt.length >= 40 && /[ぁ-んァ-ヶ一-龠]/.test(c.prompt), c.id);
    assert.ok(!/apply_ops|"op"|describe|showIds|layout:/.test(c.prompt), `${c.id}: the request names the tool's own words`);
    assert.ok(c.expect.boxes.length >= 3 && new Set(c.expect.boxes.map((b) => b.name)).size === c.expect.boxes.length, c.id);
    const names = new Set(c.expect.boxes.map((b) => b.name));
    for (const [from, to] of c.expect.links ?? []) for (const end of [from, to]) for (const name of end.split('|')) assert.ok(name === '*' || names.has(name), `${c.id}: link end ${name} is no box`);
    for (const g of c.expect.groups ?? []) for (const name of g.holds) assert.ok(names.has(name), `${c.id}: group member ${name} is no box`);
    assert.ok(caseOps(c.id, 'golden')?.length, `${c.id}: no model answer`);
    assert.ok(!c.edit === !startOpsOf(c), `${c.id}: an edit has a start drawing, and only an edit`);
    if (c.start) assert.ok(cases.some((o) => o.id === c.start), `${c.id}: starts from an unknown case`);
  }
});

for (const kase of cases) {
  test(`evaluation case ${kase.order} ${kase.id}: the model answer gives the numbers written down`, async () => {
    const { metrics } = await replay(kase);
    assert.ok(metrics.complete);
    // Everything asked for is in the model answer, whatever else its numbers are.
    for (const part of [metrics.boxes, metrics.links, metrics.texts, metrics.shapes, metrics.groups, metrics.images]) assert.deepEqual(part.missing, []);
    if (metrics.edit) assert.deepEqual([metrics.edit.boxIdsKept.missing, metrics.edit.targetChanged !== false, metrics.edit.othersUnchanged?.missing ?? []], [[], true, []]);
    assert.deepEqual(metrics, expectedOf(kase.id), `${kase.id}: its numbers changed — look with: node eval/expected.ts ${kase.id}`);
  });
}

test('the model answers pass their own cases, but for the two that show what the layout cannot do yet', () => {
  const failing = cases.filter((c) => !expectedOf(c.id)?.pass).map((c) => c.id);
  // from-mermaid: one line of the text's own flow runs over the frame; large: lines between four frames.
  assert.deepEqual(failing, ['from-mermaid', 'large']);
  const none = { looseEnd: 0, pins: 0, text: 0 };
  assert.deepEqual([expectedOf('from-mermaid')?.warnings, expectedOf('large')?.warnings], [{ overlap: 0, label: 0, lineAcross: 1, ...none, total: 1 }, { overlap: 0, label: 0, lineAcross: 9, ...none, total: 9 }]);
  // The model answers have no warning of the kinds added on 2026-12-19: each passes or fails as it did by the rule before.
  for (const c of cases) assert.equal(expectedOf(c.id)?.pass, expectedOf(c.id)?.passBefore, c.id);
});
