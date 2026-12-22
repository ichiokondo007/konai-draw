// Live sync's merge: the file changed outside while the drawing is open. What the file changed is taken, what
// the person changed is kept, and what both changed stays the person's and is counted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE, createElement } from '../src/core/elements.ts';
import { changesBetween, mergeLive, printOf, printsOf } from '../src/core/liveSync.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { DrawElement } from '../src/core/types.ts';

const ctx = { measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' };
const run = (els: readonly DrawElement[], ops: unknown[]): DrawElement[] => { const r = applyOps(els, ops, ctx); if (!r.ok) throw new Error(r.error); return r.elements; };
/** A drawing as it comes from a file: every element a new object. */
const fromFile = (els: readonly DrawElement[]): DrawElement[] => { const r = parse(serialize(els, {})); assert.ok(r.ok); return r.ok ? r.elements : []; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, `no ${k}`); return el; };
const keys = (els: readonly DrawElement[], ids: readonly string[]): string[] => ids.map((id) => els.find((e) => e.id === id)?.key ?? id).sort();

const START = run([], [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }] }]);

test('the file changed, the person did nothing: what changed is taken, what did not is the very object that was there', () => {
  const mine = fromFile(START), base = printsOf(mine);
  const theirs = fromFile(run(START, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'cache', label: 'Cache' }], edges: [{ from: 'api', to: 'cache' }] }, { op: 'update', id: 'db', set: { label: 'PostgreSQL' } }]));
  const m = mergeLive(base, mine, theirs);
  assert.deepEqual(keys(m.elements, m.added), ['api>cache', 'cache']);
  assert.deepEqual(keys(m.elements, m.changed), ['db']);
  assert.deepEqual([m.removed, m.conflicts], [[], []]);
  assert.equal(key(m.elements, 'web'), key(mine, 'web'), 'the same object');
  assert.equal(key(m.elements, 'web>api'), key(mine, 'web>api'));
  assert.equal(key(m.elements, 'db'), key(theirs, 'db'));
  assert.deepEqual(m.elements.map((e) => e.id), theirs.map((e) => e.id), 'in the file\'s order');
  // Nothing changed at all: nothing to do, every object as it was.
  const same = mergeLive(base, mine, fromFile(START));
  assert.deepEqual([same.added, same.changed, same.removed, same.conflicts], [[], [], [], []]);
  assert.ok(same.elements.every((e, i) => e === mine[i]));
  // The file took something away.
  const less = mergeLive(base, mine, fromFile(run(START, [{ op: 'delete', ids: ['db'] }])));
  assert.deepEqual(keys(mine, less.removed), ['db']);
  assert.deepEqual(keys(less.elements, less.changed), ['api>db'], 'the line that was tied to it came loose');
  assert.equal(less.elements.some((e) => e.key === 'db'), false);
});

test('a box the file moved takes its lines along without counting them; text the app measured anew is no change of the person\'s', () => {
  const mine = fromFile(START), base = printsOf(mine);
  // The app has measured a label again and led a tied line again (what it does to every file it opens).
  const led = mine.map((e) => (e.key === 'web>api' ? { ...e, x: e.x + 3, width: e.width - 3 } as DrawElement : e));
  const theirs = fromFile(run(START, [{ op: 'move', ids: ['db'], dx: 0, dy: 200 }]));
  const m = mergeLive(base, led, theirs);
  assert.deepEqual(keys(m.elements, m.changed), ['db']);
  assert.deepEqual(m.conflicts, []);
  assert.equal(key(m.elements, 'web>api'), key(led, 'web>api'), 'the app\'s own line stays');
  // The same element with its fields in another order (as the app holds what a file names otherwise) is the same.
  const api = key(mine, 'api');
  assert.equal(printOf(api), printOf(Object.fromEntries(Object.entries(api).reverse()) as unknown as DrawElement));
  assert.equal(printOf(api), printOf({ ...api, nothing: undefined } as unknown as DrawElement));
  const text = fromFile(run([], [{ op: 'create', element: { type: 'text', key: 't', x: 0, y: 0, text: '日本語の文字' } }]));
  assert.equal(printOf(text[0]), printOf({ ...text[0], width: text[0].width + 12, height: text[0].height + 2 } as DrawElement));
  assert.notEqual(printOf(text[0]), printOf({ ...text[0], x: 5 } as DrawElement));
});

test('the person changed things that are not saved yet: both sides\' changes stand side by side', () => {
  const opened = fromFile(START), base = printsOf(opened);
  // The person moved web and drew a note; the file gained a cache and renamed db.
  const mine = run(opened, [{ op: 'move', ids: ['web'], dx: -80, dy: 0 }, { op: 'create', element: { type: 'note', key: 'memo', x: 0, y: 300, text: 'あとで確認' } }]);
  const theirs = fromFile(run(START, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'cache', label: 'Cache' }], edges: [{ from: 'api', to: 'cache' }] }, { op: 'update', id: 'db', set: { label: 'PostgreSQL' } }]));
  const m = mergeLive(base, mine, theirs);
  assert.equal(key(m.elements, 'web').x, key(mine, 'web').x, 'the person\'s move is kept');
  assert.ok(key(m.elements, 'memo'), 'the person\'s note is kept');
  assert.ok(key(m.elements, 'cache') && key(m.elements, 'api>cache'));
  assert.equal((key(m.elements, 'db') as { labels?: { center?: string } }).labels?.center, 'PostgreSQL');
  assert.deepEqual(m.conflicts, []);
  assert.equal(m.elements.at(-1)?.key, 'memo', 'what the person added lies on top');
});

test('both changed one thing: the person\'s stays and it is counted; taken away on one side and changed on the other, the person\'s wish stands', () => {
  const opened = fromFile(START), base = printsOf(opened);
  const mine = run(opened, [{ op: 'update', id: 'api', set: { label: '注文 API' } }, { op: 'delete', ids: ['db'] }]);
  const theirs = fromFile(run(START, [{ op: 'update', id: 'api', set: { label: 'Gateway' } }, { op: 'update', id: 'db', set: { label: 'MySQL' } }, { op: 'delete', ids: ['web'] }]));
  const m = mergeLive(base, mine, theirs);
  assert.equal((key(m.elements, 'api') as { labels?: { center?: string } }).labels?.center, '注文 API');
  assert.equal(m.elements.some((e) => e.key === 'db'), false, 'what the person took away stays away');
  assert.equal(m.elements.some((e) => e.key === 'web'), false, 'what the file took away and the person left alone is gone');
  assert.deepEqual(m.conflicts.map((c) => c.key ?? c.id).sort(), ['api', 'db']);
  // The person changed a thing the file took away: it stays.
  const kept = mergeLive(base, run(opened, [{ op: 'update', id: 'web', set: { label: '画面' } }]), fromFile(run(START, [{ op: 'delete', ids: ['web'] }])));
  assert.equal((key(kept.elements, 'web') as { labels?: { center?: string } }).labels?.center, '画面');
  assert.deepEqual(kept.conflicts.map((c) => c.key), ['web']);
  // Both made the same change: no conflict.
  const agreed = mergeLive(base, run(opened, [{ op: 'update', id: 'api', set: { label: 'Gateway' } }]), fromFile(run(START, [{ op: 'update', id: 'api', set: { label: 'Gateway' } }])));
  assert.deepEqual(agreed.conflicts, []);
  // A conflict given to the file's side.
  assert.equal((m.conflicts.find((c) => c.key === 'api')?.theirs as { labels?: { center?: string } }).labels?.center, 'Gateway');
  assert.equal(m.conflicts.find((c) => c.key === 'db')?.theirs?.key, 'db');
});

test('what changed between two drawings, by the names an agent uses', () => {
  const after = run(START, [{ op: 'update', id: 'api', set: { label: 'Gateway' } }, { op: 'delete', ids: ['db'] }, { op: 'create', element: { type: 'note', x: 0, y: 300, text: 'memo' } }]);
  const c = changesBetween(START, after);
  assert.deepEqual([c.changed.sort(), c.removed], [['api', 'api>db'], ['db']]);
  assert.equal(c.added.length, 1);
  assert.equal(c.added[0], after.at(-1)?.id, 'one without a key is named by its id');
  assert.deepEqual(changesBetween(START, fromFile(START)), { added: [], changed: [], removed: [] });
});

// ---- stage 3: what merely moved, and the order in which what was added appears ----
import { movedOnly, revealPlan } from '../src/core/liveSync.ts';

test('what merely moved: the same thing standing elsewhere — not what was reworded, not a move of less than 4 px; a frame may change its size with it', () => {
  const before = fromFile(run([], [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }], groups: [{ key: 'back', label: '裏側', members: ['api', 'db'] }] },
    { op: 'create', element: { type: 'text', key: 'title', x: 0, y: -120, text: '構成' } }]));
  const after = fromFile(run(before, [{ op: 'move', ids: ['web'], dx: -90, dy: 0 }, { op: 'move', ids: ['api'], dx: 2, dy: 1 }, { op: 'move', ids: ['title'], dx: 0, dy: 40 },
    { op: 'update', id: 'db', set: { label: 'PostgreSQL', x: key(before, 'db').x + 200 } }, { op: 'update', id: 'back', set: { x: key(before, 'back').x - 10, width: key(before, 'back').width + 230 } }]));
  const ids = after.filter((el, i) => printOf(el) !== printOf(before[i])).map((el) => el.id);
  const m = movedOnly(before, after, ids);
  assert.deepEqual(keys(after, m.moved.map((v) => v.id)), ['back', 'title', 'web']);
  assert.deepEqual(keys(after, m.still), ['api'], 'a move one would not see');
  const web = m.moved.find((v) => v.id === key(after, 'web').id);
  assert.deepEqual([web?.from.x, web?.to.x], [key(before, 'web').x, key(before, 'web').x - 90]);
  const back = m.moved.find((v) => v.id === key(after, 'back').id);
  assert.equal((back?.to.width ?? 0) - (back?.from.width ?? 0), 230, 'a frame that holds things may grow as it moves');
  assert.equal(m.moved.some((v) => v.id === key(after, 'db').id), false, 'reworded: a change, not a move');
  // A box that changed its size (and holds nothing) is changed, not moved.
  const grown = fromFile(run(before, [{ op: 'update', id: 'web', set: { width: 300 } }]));
  assert.deepEqual(movedOnly(before, grown, [key(grown, 'web').id]), { moved: [], still: [] });
});

test('the order in which what was added appears: boxes along the flow, a line after both its ends, a frame with the first thing it holds; never longer than 1.2 s', () => {
  const all = fromFile(run([], [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }], groups: [{ key: 'g', label: '枠', members: ['b', 'c'] }] }]));
  const p = revealPlan(all, all, 'LR');
  const at = (k: string) => p.at.get(key(all, k).id) ?? -1;
  assert.deepEqual([at('a'), at('b'), at('c')], [0, 60, 120], 'left to right, 60 ms apart');
  assert.equal(at('g'), at('b'), 'the frame comes with the first thing in it');
  assert.equal(at('a>b'), at('b') + 40, 'a line after both its ends');
  assert.equal(at('b>c'), at('c') + 40);
  assert.equal(p.each, 120);
  assert.equal(p.total, at('b>c') + 120);
  // A line to a box that was there before waits only for the new end.
  const more = fromFile(run(all, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'd', label: 'D' }], edges: [{ from: 'a', to: 'd' }] }]));
  const added = more.filter((el) => !all.some((o) => o.id === el.id));
  const q = revealPlan(added, more, 'LR');
  assert.deepEqual([q.at.get(key(more, 'd').id), q.at.get(key(more, 'a>d').id)], [0, 40]);
  // Top to bottom when the drawing runs so.
  const tb = fromFile(run([], [{ op: 'diagram', layout: 'TB', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] }]));
  assert.ok((revealPlan(tb, tb, 'TB').at.get(key(tb, 'a').id) ?? 9) < (revealPlan(tb, tb, 'TB').at.get(key(tb, 'b').id) ?? 0));
  // Many: the times are drawn together so that all is there by 1.2 s; very many come all at once.
  const many = fromFile(run([], [{ op: 'diagram', layout: 'LR', nodes: Array.from({ length: 60 }, (_, i) => ({ key: `n${i}`, label: `N${i}` })) }]));
  const r = revealPlan(many, many, 'LR');
  assert.ok(r.total <= 1200 && r.total > 1000, String(r.total));
  assert.ok(Math.max(...r.at.values()) + r.each <= 1200);
  const crowd = fromFile(run([], [{ op: 'diagram', layout: 'LR', nodes: Array.from({ length: 160 }, (_, i) => ({ key: `n${i}`, label: `N${i}` })) }]));
  const s = revealPlan(crowd, crowd, 'LR');
  assert.deepEqual([new Set(s.at.values()).size, s.each, s.total], [1, 200, 200]);
  assert.deepEqual(revealPlan([], all, 'LR'), { at: new Map(), each: 120, total: 0 });
});

import { readLivePrefs } from '../src/core/liveSync.ts';

test('how the person wants changes shown, as kept in the preferences: what is good is taken, the rest is the usual', () => {
  assert.deepEqual(readLivePrefs({}), { motion: 'auto', reveal: true, follow: true, pinned: false });
  assert.deepEqual(readLivePrefs({ live: { motion: 'off', reveal: false, follow: false, pinned: true } }), { motion: 'off', reveal: false, follow: false, pinned: true });
  assert.deepEqual(readLivePrefs({ live: { motion: 'fast', reveal: 'yes', pinned: 1 } }), { motion: 'auto', reveal: true, follow: true, pinned: false });
  assert.deepEqual(readLivePrefs({ live: 'x' }), { motion: 'auto', reveal: true, follow: true, pinned: false });
});

// ---- stage 3-3: what merely moved slides to its place ----
import { SLIDE, easeOut, slideFrame } from '../src/core/liveSync.ts';
import { isLinear } from '../src/core/bindings.ts';

test('a slide: moved elements on their way (fast first, then slower), the lines tied to them led to where they stand; the rest untouched', () => {
  const before = fromFile(run([], [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }] }]));
  const after = fromFile(run(before, [{ op: 'move', ids: ['web'], dx: 0, dy: 300 }]));
  const web = key(after, 'web'), was = key(before, 'web');
  const moves = movedOnly(before, after, [web.id]).moved;
  assert.equal(moves.length, 1);
  assert.deepEqual([SLIDE.ms, SLIDE.most], [240, 200]);
  assert.deepEqual([easeOut(-1), easeOut(0), easeOut(1), easeOut(2)], [0, 0, 1, 1]);
  assert.ok(easeOut(0.5) > 0.8, 'most of the way in the first half');
  // At the start it stands where it stood; its line starts where it started.
  const first = slideFrame(after, moves, 0);
  assert.equal(key(first, 'web').y, was.y);
  const lineOf = (els: readonly DrawElement[]) => els.find((el) => isLinear(el) && el.startBinding?.elementId === web.id);
  const lineWas = before.find((el) => isLinear(el) && el.startBinding?.elementId === was.id);
  assert.ok(lineWas && lineOf(first));
  assert.ok(Math.abs((lineOf(first)?.y ?? 0) - lineWas.y) < 2 && Math.abs((lineOf(first)?.x ?? 0) - lineWas.x) < 2, 'the tied line starts where it started');
  // Half-way through the time it is most of the way there, and its line has come with it.
  const mid = slideFrame(after, moves, 0.5);
  const y = key(mid, 'web').y;
  assert.ok(y > was.y + 150 && y < web.y, `on its way (${y})`);
  const midLine = lineOf(mid), endLine = lineOf(after);
  assert.ok(midLine && endLine && isLinear(midLine) && isLinear(endLine));
  const startY = (el: DrawElement) => (isLinear(el) ? el.y + el.points[0][1] : 0);
  assert.ok(startY(midLine) > startY(lineWas) + 100 && startY(midLine) < startY(endLine) + 1, 'the line follows the box');
  // What does not move, and no line of which moves, is the very same object; at the end the list itself comes back.
  assert.equal(key(mid, 'db'), key(after, 'db'));
  const other = after.find((el) => isLinear(el) && el.startBinding?.elementId === key(after, 'api').id);
  assert.equal(mid.find((el) => el.id === other?.id), other);
  assert.equal(slideFrame(after, moves, 1), after);
  assert.equal(slideFrame(after, [], 0.3), after);
});

// ---- leftovers (2026-12-22): what moved and was reworked slides too ----
import { carriedMoves } from '../src/core/liveSync.ts';
import { canHoldLabels } from '../src/core/labels.ts';

test('what moved and was reworked is carried to its place: its new self from where it stood, middle on middle; not a line, not what stands where it stood', () => {
  const before = fromFile(run([], [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }] }]));
  const after = fromFile(run(before, [
    { op: 'update', id: 'db', set: { label: 'PostgreSQL 16 (primary)', x: key(before, 'db').x + 200, width: 260 } },
    { op: 'update', id: 'web', set: { label: 'Web 画面' } },
    { op: 'update', id: 'api', set: { label: 'API v2', x: key(before, 'api').x + 2 } },
    { op: 'update', id: 'api>db', set: { label: 'SQL' } },
  ]));
  const ids = after.filter((el, i) => printOf(el) !== printOf(before[i])).map((el) => el.id);
  // None of them merely moved.
  assert.deepEqual(movedOnly(before, after, ids).moved, []);
  const carried = carriedMoves(before, after, ids);
  assert.deepEqual(keys(after, carried.map((v) => v.id)), ['db'], 'the reworded box that stands elsewhere; not the one reworded in its place, not the one 2 px aside, not the line');
  const was = key(before, 'db'), db = key(after, 'db');
  // Its new size all the way; at the start its middle is where the old middle was.
  assert.deepEqual([carried[0].from.width, carried[0].from.height], [db.width, db.height]);
  assert.equal(carried[0].from.x + db.width / 2, was.x + was.width / 2);
  assert.equal(carried[0].from.y + db.height / 2, was.y + was.height / 2);
  assert.deepEqual(carried[0].to, { x: db.x, y: db.y, width: db.width, height: db.height });
  // Shown on its way with its new words, its line led to where it is.
  const mid = slideFrame(after, carried, 0.2);
  const shown = key(mid, 'db');
  assert.ok(shown.x > carried[0].from.x && shown.x < db.x);
  assert.equal(canHoldLabels(shown) ? shown.labels?.center : '', 'PostgreSQL 16 (primary)');
});

test('a key given to an element is no change of the person\'s: the file\'s change is taken and the key stays', () => {
  const a = { ...createElement('rectangle', 0, 0), id: 'a', width: 100, height: 60 }, b = { ...createElement('rectangle', 200, 0), id: 'b', width: 100, height: 60 };
  const base = printsOf([a, b]);
  // The person's pane named both; the file moved a and took b away.
  const merged = mergeLive(base, [{ ...a, key: 'n1' }, { ...b, key: 'n2' }], [{ ...a, x: 50 }]);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.elements.map((el) => [el.id, el.key, el.x]), [['a', 'n1', 50]]);
  assert.deepEqual([merged.changed, merged.removed], [['a'], ['b']]);
  // A key and something else changed is the person's change still.
  const both = mergeLive(base, [{ ...a, key: 'n1', x: 9 }, b], [{ ...a, x: 50 }, b]);
  assert.equal(both.conflicts.length, 1);
});
