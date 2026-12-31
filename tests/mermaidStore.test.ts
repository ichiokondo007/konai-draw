// A Mermaid element read, made ready to draw (mermaidStore.ts) and drawn (render/mermaid.ts, on the recording context).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMermaid, mermaidLoaded, renderMermaid } from '../src/core/mermaidEngine.ts';
import { MERMAID_KINDS, createMermaidElement } from '../src/core/mermaidElement.ts';
import { DEFAULT_APP_STATE, parse, serialize } from '../src/core/scene.ts';
import { createSvgContext } from '../src/core/svgContext.ts';
import type { MermaidElement } from '../src/core/types.ts';
import { createMermaidStore } from '../src/mermaidStore.ts';
import type { MermaidSource } from '../src/mermaidStore.ts';
import { SIX_PATH, makeSix } from './fixtures/makeMermaidSix.ts';

// (Named so that the type check of the tests, which knows no page, does not follow them. The drawing code needs a Path2D to be there.)
(globalThis as { Path2D?: unknown }).Path2D ??= class { /* a path nobody draws */ };
const [roughName, drawingName] = ['roughjs', '../src/render/mermaid.ts'];
const rough = (await import(roughName)).default;
const { drawMermaid } = await import(drawingName);

const FLOW = 'flowchart LR\n  a["1 < 2 & 3"] -->|t| b';
const element = (code: string, over: Partial<MermaidElement> = {}): MermaidElement => ({ ...createMermaidElement(code, { kind: 'flowchart', width: 200, height: 100 }, 10, 20, () => 0), id: 'm1', seed: 7, ...over });
/** What drawing the element writes down. */
function drawnAs(el: MermaidElement, source?: MermaidSource, background = '#ffffff'): string {
  const ctx = createSvgContext((text) => ({ width: text.length * 8, drop: 0 }));
  const c = ctx as unknown as CanvasRenderingContext2D;
  drawMermaid(c, rough.canvas({ getContext: () => c } as unknown as HTMLCanvasElement), el, source, background);
  return ctx.svg(400, 300);
}

// (First: what is loaded stays loaded.)
test('until Mermaid is read a diagram is its frame; then it is drawn, and the caller is told to draw again', async () => {
  let again = 0, shown = () => {};
  const store = createMermaidStore(() => { again++; }, () => new Promise((ok) => { shown = ok; }));
  const el = element(FLOW);
  assert.equal(store.get(el), 'loading');
  const frame = drawnAs(el, store);
  assert.equal([...frame.matchAll(/<(path|text)/g)].length, 1);
  assert.match(frame, /stroke-dasharray="4 4"/);
  assert.equal(drawnAs(el), frame, 'without a source: its frame too');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([again, mermaidLoaded()], [0, false], 'nothing is read before the frame is shown');
  shown();
  await store.whenLoaded([el]);
  assert.equal(again, 1);
  const drawn = store.get(el);
  assert.ok(drawn !== 'loading' && drawn.ok);
  // Moved or resized, it is not made again; with another text or seed it is, at once now.
  assert.equal(store.get({ ...el, x: 99, width: 400 }), drawn);
  const other = store.get({ ...el, code: 'flowchart LR\n  c --> d' });
  assert.ok(other !== 'loading' && other.ok && other.parts.some((p) => p.type === 'text' && p.text === 'c'));
  // (The seed alone: what was kept just before has the same text.)
  const seven = store.get({ ...el, seed: 7 }), eight = store.get({ ...el, seed: 8 });
  assert.deepEqual(seven, drawn);
  assert.notDeepEqual(eight, drawn);
  // Words are words, whatever is written in them.
  assert.match(drawnAs(el, store), />1 &lt; 2 &amp; 3</);
  assert.equal(again, 1);
});

test('six kinds in one drawing: the first frame has their frames only, Mermaid is read after it, and none is refused on the way', async () => {
  await loadMermaid();
  const file = parse(readFileSync(SIX_PATH, 'utf8'));
  assert.ok(file.ok);
  const six = file.elements as MermaidElement[];
  const did: string[] = [];
  let shown = () => {}, ready = false;
  const frame = new Promise<void>((ok) => { shown = ok; });
  const store = createMermaidStore(() => { did.push('again'); }, () => frame, {
    load: async () => { did.push('read'); ready = true; },
    render: (text, set) => (ready ? renderMermaid(text, set) : { ok: false, code: 'not-loaded', reason: 'not yet' }),
  });
  const states = () => six.map((el) => { const r = store.get(el); return r === 'loading' ? 'loading' : r.ok ? 'drawn' : r.reason; });
  assert.equal(six.length, 6);
  assert.deepEqual(states(), Array(6).fill('loading'));
  // (Whatever is under way that waits for no frame has run by then.)
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([states(), did], [Array(6).fill('loading'), []]);
  shown();
  await store.whenLoaded(six);
  assert.deepEqual(states(), Array(6).fill('drawn'));
  assert.deepEqual(did, [...Array(6).fill('read'), ...Array(6).fill('again')]);
});

test('a text that asks for a theme is drawn once that is read', async () => {
  await loadMermaid();
  const store = createMermaidStore(() => undefined);
  const el = element('%%{init: {"theme":"neutral"}}%%\nflowchart LR\n  a --> b');
  assert.equal(store.get(el), 'loading');
  await store.whenLoaded([el]);
  const drawn = store.get(el);
  assert.ok(drawn !== 'loading' && drawn.ok);
});

test('a load that failed shows why, and is tried again when the diagram is waited for', async () => {
  await loadMermaid();
  let loads = 0, ready = false, again = 0;
  const store = createMermaidStore(() => { again++; }, undefined, {
    load: async () => { if (++loads === 1) throw new Error('gone'); ready = true; },
    render: (text) => (ready ? renderMermaid(text) : { ok: false, code: 'not-loaded', reason: 'not yet' }),
  });
  const el = element(FLOW);
  await store.whenLoaded([el]);
  const failed = store.get(el);
  assert.ok(failed !== 'loading' && !failed.ok && /could not be loaded: gone/.test(failed.reason));
  assert.equal(store.get(el), failed);
  assert.equal(loads, 1);
  await store.whenLoaded([el]);
  const drawn = store.get(el);
  assert.ok(drawn !== 'loading' && drawn.ok);
  assert.deepEqual([loads, again], [2, 2]);
});

test('a text that cannot be drawn: its frame, with the line and the reason', async () => {
  await loadMermaid();
  const store = createMermaidStore(() => undefined);
  const bad = drawnAs(element('flowchart LR\n  a --> b\n  c -->', { width: 900 }), store);
  assert.match(bad, /Mermaid 図を描けません/);
  assert.match(bad, /3 行目: /);
  assert.match(drawnAs(element('gantt\n  title x', { width: 900 }), store), /gantt/);
  // No room for words: the frame alone.
  assert.doesNotMatch(drawnAs(element('hello', { height: 10 }), store), /<text/);
});

test('it is drawn in its box: enlarged with it, its proportions kept, boxes with no colour of their own on the paper', async () => {
  await loadMermaid();
  const store = createMermaidStore(() => undefined);
  const natural = renderMermaid(FLOW);
  assert.ok(natural.ok);
  const at = (el: MermaidElement) => /<text[^>]*transform="matrix\(([^)]*)\)"/.exec(drawnAs(el, store))![1].split(' ').map(Number);
  assert.deepEqual(at(element(FLOW, { width: natural.width * 2, height: natural.height * 2 })), [2, 0, 0, 2, 10, 20]);
  // A box of other proportions holds it in its middle.
  assert.deepEqual(at(element(FLOW, { width: natural.width, height: natural.height + 100 })), [1, 0, 0, 1, 10, 70]);
  assert.deepEqual(at(element(FLOW, { width: natural.width + 100, height: natural.height })), [1, 0, 0, 1, 60, 20]);
  const el = element(FLOW);
  assert.match(drawnAs(el, store, '#fbf6e9'), /fill="#fbf6e9"/);
  assert.match(drawnAs(el, store, '#eef6fb'), /fill="#eef6fb"/);
  assert.match(drawnAs(el, store, 'transparent'), /fill="#ffffff"/);
});

test('its lines, arrowheads and words are in its strokeColor; the colours written in the text stay, words readable', async () => {
  await loadMermaid();
  const store = createMermaidStore(() => undefined);
  const code = 'flowchart LR\n  a -->|free| b[tinted]\n  style b fill:#fff3bf,stroke:#ff0000';
  const inWhite = drawnAs(element(code, { strokeColor: '#ffffff' }), store, '#102030');
  const word = (svg: string, w: string) => new RegExp(`<text[^>]*fill="([^"]*)"[^>]*>${w}<`).exec(svg)?.[1];
  assert.deepEqual([word(inWhite, 'free'), word(inWhite, 'tinted')], ['#ffffff', '#1e1e1e']);
  assert.match(inWhite, /fill="#fff3bf"/);
  assert.deepEqual([...new Set([...inWhite.matchAll(/ stroke="(#[^"]*)"/g)].map((m) => m[1]))].sort(), ['#ff0000', '#ffffff']);
  // An ink that is read on the tint is used there too; the diagram is not made again for it.
  const made = store.get(element(code));
  const inRed = drawnAs(element(code, { strokeColor: '#e03131' }), store);
  assert.deepEqual([word(inRed, 'free'), word(inRed, 'tinted')], ['#e03131', '#e03131']);
  assert.doesNotMatch(inRed, /#1e1e1e/);
  assert.match(inRed, /#ff0000/);
  assert.equal(store.get(element(code)), made);
  // As it always was, unless it is changed.
  const usual = drawnAs(element(code), store);
  assert.deepEqual([word(usual, 'free'), word(usual, 'tinted')], ['#1e1e1e', '#1e1e1e']);
});

test('its fill and line are the element\'s: how it is filled, dashes and widths as any shape has them, whatever its size', async () => {
  await loadMermaid();
  const store = createMermaidStore(() => undefined), natural = renderMermaid('flowchart LR\n a -.-> b');
  assert.ok(natural.ok);
  const at = (scale: number, over: Partial<MermaidElement> = {}) => drawnAs(element('flowchart LR\n a -.-> b', { width: natural.width * scale, height: natural.height * scale, ...over }), store);
  // (Widths and dashes are written in the diagram's px: times its scale they are the drawing's.)
  assert.match(at(1), / stroke-width="2"/);
  assert.match(at(1), /stroke-dasharray="1.5 6"/);
  assert.match(at(2), /stroke-dasharray="0.75 3"/);
  assert.match(at(2), / stroke-width="1"/);
  assert.match(at(0.5), / stroke-width="2"/);
  const lines = (svg: string): number => svg.length;
  assert.ok(lines(at(1, { backgroundColor: '#ff8787', fillStyle: 'hachure' })) > lines(at(1, { backgroundColor: '#ff8787' })) * 1.3);
  assert.ok(lines(at(1, { backgroundColor: '#ff8787', fillStyle: 'hachure', fillDensity: 5 })) > lines(at(1, { backgroundColor: '#ff8787', fillStyle: 'hachure', fillDensity: 1 })));
  assert.match(at(1, { labelFont: 'klee-one' }), /Klee One/);
});

test('italic, bold and underlined words are drawn so', async () => {
  await loadMermaid();
  const store = createMermaidStore(() => undefined);
  const code = 'classDiagram\n  class A {\n    +eat()*\n    +count()$\n  }';
  const texts = [...drawnAs(element(code), store).matchAll(/<text[^>]*>[^<]*<\/text>(\n<path[^>]*>)?/g)].map((m) => m[0]);
  assert.deepEqual(texts.map((t) => [/>([^<]*)<\/text>/.exec(t)![1], /font-weight="bold"/.test(t), /font-style="italic"/.test(t), /stroke-width="1"/.test(t)]), [['A', true, false, false], ['+eat()', false, true, false], ['+count()', false, false, true]]);
});

test('the sample of the six kinds: as its maker writes it, the same when read and saved again, each drawn', async () => {
  const text = readFileSync(SIX_PATH, 'utf8');
  assert.equal(await makeSix(), text, 'run `node tests/fixtures/makeMermaidSix.ts` after an intended change');
  const r = parse(text);
  assert.ok(r.ok);
  assert.equal(serialize(r.elements, r.appState, r.files), text);
  const els = r.elements.filter((el) => el.type === 'mermaid');
  assert.deepEqual(els.map((el) => el.kind), [...MERMAID_KINDS]);
  const store = createMermaidStore(() => undefined);
  for (const el of els) {
    const drawn = store.get(el);
    assert.ok(drawn !== 'loading' && drawn.ok, el.code);
    assert.deepEqual([drawn.width, drawn.height], [el.naturalWidth, el.naturalHeight]);
  }
});

test('a file of 0.9.10: saved again it is the same, each diagram has the arrangement it had, and its colours', async () => {
  const text = readFileSync(new URL('./fixtures/mermaid-0.9.10.konai', import.meta.url), 'utf8'), r = parse(text);
  assert.ok(r.ok);
  assert.equal(serialize(r.elements, r.appState, r.files), text);
  const els = r.elements.filter((el) => el.type === 'mermaid'), store = createMermaidStore(() => undefined);
  assert.deepEqual(els.map((el) => el.kind), [...MERMAID_KINDS, 'flowchart']);
  await store.whenLoaded(els);
  for (const el of els) {
    const drawn = store.get(el);
    assert.ok(drawn !== 'loading' && drawn.ok, el.code);
    assert.deepEqual([drawn.width, drawn.height], [el.naturalWidth, el.naturalHeight], el.code);
    assert.ok(drawnAs(el, store).includes(el.strokeColor), el.code);
    for (const c of el.code.match(/#[0-9a-f]{6}\b/g) ?? []) assert.ok(drawnAs(el, store).includes(c), `${c} of ${el.code}`);
  }
  // A file of now, its new fields taken away by 0.9.10: read as that version's.
  const now = els.map((el) => ({ ...el, look: { box: { strokeColor: '#112233' } }, labelSize: 20, labelFont: 'klee-one' }));
  const old = JSON.parse(serialize(now, r.appState)) as { elements: Record<string, unknown>[] };
  for (const el of old.elements) for (const k of ['look', 'labelSize', 'labelFont', 'fillDensity', 'fillAngle']) delete el[k];
  const again = parse(JSON.stringify(old));
  assert.deepEqual(again.ok && again.elements, els);
});

test('reading: the text is kept whatever it says; what is missing is mended; without a text there is no element', () => {
  const read = (raw: Record<string, unknown>) => {
    const r = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ type: 'mermaid', id: 'm', x: 1, y: 2, ...raw }] }));
    assert.ok(r.ok);
    const [el] = r.elements;
    if (!el) return null;
    assert.ok(el.type === 'mermaid');
    // Read once, it stays as it is.
    const again = parse(serialize([el], DEFAULT_APP_STATE));
    assert.deepEqual(again.ok && again.elements, [el]);
    return [el.code, el.kind, el.width, el.height, el.naturalWidth, el.naturalHeight];
  };
  assert.deepEqual(read({ code: 'gantt\n x', kind: 'gantt', width: 30, height: 40, naturalWidth: 60, naturalHeight: 80 }), ['gantt\n x', undefined, 30, 40, 60, 80]);
  assert.deepEqual(read({ code: 'flowchart LR\n a -->', kind: 'flowchart', naturalWidth: -1 }), ['flowchart LR\n a -->', 'flowchart', 320, 200, 320, 200]);
  assert.deepEqual(read({ code: '', width: 50, height: 60 }), ['', undefined, 50, 60, 50, 60]);
  const long = 'x'.repeat(30000);
  assert.equal(read({ code: long })?.[0], long);
  // A place that is no number is 0: the text is not lost for it. (Any other element is left out, as it was.)
  const placed = (more: string) => {
    const r = parse(`{"type":"konai-draw","version":2,"elements":[{"id":"m","type":"mermaid","code":"flowchart LR","width":30,"height":40${more}},{"id":"r","type":"rectangle","width":30,"height":40${more}}]}`);
    return r.ok && r.elements.map((el) => [el.type, el.x, el.y]);
  };
  assert.deepEqual(placed(''), [['mermaid', 0, 0]]);
  assert.deepEqual(placed(',"x":"5","y":7'), [['mermaid', 0, 7]]);
  assert.deepEqual(placed(',"x":6,"y":1e999'), [['mermaid', 6, 0]]);
  assert.deepEqual(placed(',"x":6,"y":7'), [['mermaid', 6, 7], ['rectangle', 6, 7]]);
  assert.equal(read({ code: 5 }), null);
  assert.equal(read({}), null);
});

test('reading: its look, its words\' size and font are kept; a role or a value that is not known is dropped, the rest stays', () => {
  const read = (raw: Record<string, unknown>): MermaidElement => {
    const r = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ type: 'mermaid', id: 'm', x: 1, y: 2, width: 9, height: 9, code: 'flowchart LR', ...raw }] }));
    assert.ok(r.ok && r.elements[0]?.type === 'mermaid');
    const again = parse(serialize(r.elements, DEFAULT_APP_STATE));
    assert.deepEqual(again.ok && again.elements, r.elements);
    return r.elements[0];
  };
  const look = { box: { strokeColor: '#112233', fillStyle: 'hachure', fillDensity: 4, strokeWidth: 3 }, note: { backgroundColor: '#ffeeaa' } };
  const good = read({ look, labelSize: 20, labelFont: 'klee-one', fillStyle: 'pencil', fillDensity: 5, fillAngle: 30 });
  assert.deepEqual([good.look, good.labelSize, good.labelFont, good.fillDensity, good.fillAngle], [look, 20, 'klee-one', 5, 30]);
  const mended = read({ look: { box: { strokeColor: 'url(x)', strokeWidth: 3, fillStyle: 7 }, accent: { strokeColor: '#112233' }, cloud: {}, line: 5, text: { strokeColor: 4 } }, labelSize: -3, labelFont: 'nope', fillDensity: 9 });
  assert.deepEqual([mended.look, mended.labelSize, mended.labelFont, mended.fillDensity], [{ box: { strokeWidth: 3 } }, undefined, undefined, undefined]);
  for (const look of [null, [], 'box', 3, {}, { box: {} }]) assert.equal('look' in read({ look }), false);
});

test('a diagram whose drawing fails is a frame with the reason; the shapes after it are drawn', async () => {
  await loadMermaid();
  const drawn = renderMermaid(FLOW);
  assert.ok(drawn.ok);
  const thrower = createMermaidStore(() => undefined, undefined, { load: loadMermaid, render: () => { throw new Error('boom'); } });
  const broken = createMermaidStore(() => undefined, undefined, { load: loadMermaid, render: () => ({ ...drawn, others: () => { throw new Error('boom'); } }) });
  for (const store of [thrower, broken]) {
    const got = store.get(element(FLOW));
    assert.ok(got !== 'loading' && !got.ok && got.reason === 'boom');
    await store.whenLoaded([element(FLOW)]);
    assert.match(drawnAs(element(FLOW), store), /boom/);
  }
  // Nor does one whose parts cannot be painted throw.
  const odd: MermaidSource = { get: () => ({ ok: true, width: 10, height: 10, warnings: [], parts: [{ type: 'shape', form: 'path' }] as never }) };
  assert.match(drawnAs(element(FLOW), odd), /Mermaid 図を描けません/);
  assert.match(drawnAs(element(FLOW), odd), /Mermaid 図を描けません/);
});

test('while it is being resized it is not made again; its lines are as wide as they will be', async () => {
  await loadMermaid();
  const store = createMermaidStore(() => undefined), el = element(FLOW, { strokeWidth: 4, width: 400, height: 200 });
  const ctx = createSvgContext((text) => ({ width: text.length * 8, drop: 0 })), c = ctx as unknown as CanvasRenderingContext2D;
  const rc = rough.canvas({ getContext: () => c } as unknown as HTMLCanvasElement);
  let made = 0;
  for (const k of ['path', 'rectangle', 'polygon', 'line', 'linearPath', 'ellipse']) { const was = rc.generator[k].bind(rc.generator); rc.generator[k] = (...a: unknown[]) => { made++; return was(...a); }; }
  const draw = (e: MermaidElement, held: boolean): number => { made = 0; drawMermaid(c, rc, e, store, '#ffffff', undefined, held); return made; };
  const widths = (): string => [...ctx.svg(900, 900).matchAll(/stroke-width="([^"]+)"/g)].slice(-3).map((m) => Number(m[1]).toFixed(3)).join();
  const wider = { ...el, width: 800, height: 400 };
  assert.ok(draw(el, true) > 0, 'made once');
  assert.equal(draw(wider, true), 0);
  const held = widths();
  assert.ok(draw(wider, false) > 0, 'let go: made as it is');
  assert.equal(widths(), held);
  assert.equal(draw(wider, true), 0);
  assert.ok(draw({ ...wider, strokeColor: '#ff0000' }, true) > 0, 'another look is made at once');
});
