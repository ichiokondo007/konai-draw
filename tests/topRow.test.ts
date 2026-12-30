// The top row: what the top left says of the drawing (its file's name, 無題, the mark of unsaved changes), and where
// the name and the zoom's buttons go beside the bars. (That the page shows it so: the smoke's usability step.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { docName, topRowLayout, LIVE_ROOM, NAME_GAP, NAME_MIN, TOP_ROW_EDGE, ZOOM_EDGE, ZOOM_GAP } from '../src/core/topRow.ts';

test('a drawing with no file is 無題', () => {
  assert.deepEqual(docName(null, false), { name: '無題', unsaved: false, shown: '無題', tip: '無題（まだファイルに保存していません）' });
});
test('a saved drawing is named by its file, not by its path; the path is the tooltip', () => {
  const d = docName('/home/someone/図/hoge.konai', false);
  assert.equal(d.name, 'hoge.konai');
  assert.equal(d.shown, 'hoge.konai');
  assert.equal(d.tip, '/home/someone/図/hoge.konai');
  assert.equal(docName('C:\\図\\hoge.konai', false).name, 'hoge.konai');
});
test('unsaved changes are marked ●, with a file and without, and the tooltip says so', () => {
  assert.equal(docName(null, true).shown, '● 無題');
  // A drawing with no file bears its name as a draft; a file's drawing its file's name, whatever it was called as a draft.
  assert.deepEqual(docName(null, true, '無題 2'), { name: '無題 2', unsaved: true, shown: '● 無題 2', tip: '無題 2（まだファイルに保存していません）\n● 保存していない変更があります' });
  assert.equal(docName('/home/someone/図/hoge.konai', false, '無題 2').name, 'hoge.konai');
  const d = docName('/d/hoge.konai', true);
  assert.equal(d.shown, '● hoge.konai');
  assert.equal(d.unsaved, true);
  assert.equal(d.name, 'hoge.konai');
  assert.match(d.tip, /^\/d\/hoge\.konai\n● 保存していない変更があります$/);
});

test('in a window of 1280 the name has the room left of the bars and the zoom stands right of them', () => {
  const l = topRowLayout({ barsLeft: 199, barsRight: 1082, zoomWidth: 166, rowRight: 1280 });
  assert.deepEqual(l, { nameWidth: 199 - NAME_GAP - TOP_ROW_EDGE, zoomLeft: 1082 + ZOOM_GAP, zoomRight: 1082 + ZOOM_GAP + 166, liveBelow: true });
});
test('the name never reaches the bars and the zoom never leaves the row, whatever the window\'s width', () => {
  for (let width = 640; width <= 2600; width += 7) {
    const barsLeft = (width - 883) / 2, barsRight = barsLeft + 883;
    const l = topRowLayout({ barsLeft, barsRight, zoomWidth: 166, rowRight: width });
    if (l.nameWidth !== null) assert.ok(l.nameWidth >= NAME_MIN && TOP_ROW_EDGE + l.nameWidth + NAME_GAP <= barsLeft, `name at ${width}`);
    if (l.zoomLeft !== null) assert.ok(l.zoomLeft >= barsRight + ZOOM_GAP && l.zoomLeft + 166 + ZOOM_EDGE <= width && l.zoomRight === l.zoomLeft + 166, `zoom at ${width}`);
    else assert.equal(l.zoomRight, null);
  }
});
test('with no room right of the bars the zoom goes to the bottom left; with too little left of them the name is not shown', () => {
  // A window of 1000: the bars leave 58 px each side.
  assert.deepEqual(topRowLayout({ barsLeft: 58.5, barsRight: 941.5, zoomWidth: 166, rowRight: 1000 }), { nameWidth: null, zoomLeft: null, zoomRight: null, liveBelow: false });
  // A drawer beside the bars ends the row: the zoom would lie under it.
  assert.equal(topRowLayout({ barsLeft: 29, barsRight: 912, zoomWidth: 166, rowRight: 940 }).zoomLeft, null);
  // One pixel decides.
  assert.equal(topRowLayout({ barsLeft: 199, barsRight: 1082, zoomWidth: 166, rowRight: 1082 + ZOOM_GAP + 166 + ZOOM_EDGE }).zoomLeft, 1090);
  assert.equal(topRowLayout({ barsLeft: 199, barsRight: 1082, zoomWidth: 166, rowRight: 1082 + ZOOM_GAP + 166 + ZOOM_EDGE - 1 }).zoomLeft, null);
});
test('the mark of the file\'s tie keeps its place at the top right only when the zoom is clear of it', () => {
  const wide = topRowLayout({ barsLeft: 700, barsRight: 1583, zoomWidth: 166, rowRight: 2283 });
  assert.equal(wide.liveBelow, false);
  assert.ok((wide.zoomRight ?? 0) <= 2283 - LIVE_ROOM);
  assert.equal(topRowLayout({ barsLeft: 199, barsRight: 1082, zoomWidth: 166, rowRight: 1280 }).liveBelow, true);
});

test('the page has the name and the zoom in the top row, and no save button: saving is the menu\'s', () => {
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="doc-name"[^>]*>.*id="doc-name-mark".*id="doc-name-text"/);
  assert.match(html, /<div id="zoom-bar"[^>]*>\s*<button id="zoom-out"[\s\S]*?<button id="zoom-reset"[\s\S]*?<button id="zoom-in"[\s\S]*?<button id="fit-view"/);
  assert.doesNotMatch(html, /id="footer"/);
  assert.deepEqual(html.match(/<button[^>]*id="(save|save-as|file-save)"/g) ?? [], []);
  const main = readFileSync(new URL('../src/main/main.ts', import.meta.url), 'utf8');
  assert.match(main, /item\('保存', 'CmdOrCtrl\+S', 'save'\)/);
  assert.match(main, /item\('名前を付けて保存…', 'CmdOrCtrl\+Shift\+S', 'saveAs'\)/);
});

test('a name with the signs of HTML in it is kept as it is written (the page shows it as letters)', () => {
  const d = docName('/d/<b>x</b>&amp;"q".konai'.replace('</b>', '<b>'), true);
  assert.equal(d.name, '<b>x<b>&amp;"q".konai');
  assert.equal(d.shown, '● <b>x<b>&amp;"q".konai');
});
test('the page never makes elements of the name: the top row\'s script writes text only', () => {
  const code = readFileSync(new URL('../src/editor/topRow.ts', import.meta.url), 'utf8');
  assert.deepEqual(code.match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment/g) ?? [], []);
  assert.match(code, /text\.textContent = doc\.name/);
});
test('the name is shown with room for a file\'s name or not at all: one limit, whatever the name', () => {
  assert.ok(NAME_MIN >= 120);
  // Just under the limit, and at it.
  assert.equal(topRowLayout({ barsLeft: TOP_ROW_EDGE + NAME_GAP + NAME_MIN - 1, barsRight: 1000, zoomWidth: 166, rowRight: 1100 }).nameWidth, null);
  assert.equal(topRowLayout({ barsLeft: TOP_ROW_EDGE + NAME_GAP + NAME_MIN, barsRight: 1000, zoomWidth: 166, rowRight: 1100 }).nameWidth, NAME_MIN);
  // (The layout is not told the name: 無題 and a file's name are shown at the same widths.)
  assert.equal(topRowLayout.length, 1);
});
test('the name\'s plate lets the pointer through — only its letters, a button, take it —, has no layer of its own, and comes right after the canvas in the page', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const rule = /#doc-name \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(rule, /pointer-events: none;/);
  // Only the letters' own box is pressed (it opens the list of drafts): nothing wider.
  assert.match(css, /#doc-name-text \{[^}]*pointer-events: auto; cursor: pointer; \}/);
  assert.doesNotMatch(/#doc-name-mark \{([^}]*)\}/.exec(css)?.[1] ?? '', /pointer-events/);
  assert.doesNotMatch(rule, /z-index/);
  assert.match(rule, /background: color-mix\(in srgb, var\(--paper/);
  // The mark of unsaved changes keeps its place when it is not shown.
  assert.match(css, /#doc-name-mark\[hidden\] \{ display: block; visibility: hidden; \}/);
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  assert.match(html, /<canvas id="canvas"[^>]*><\/canvas>\s*(<!--[\s\S]*?-->\s*)?<div id="doc-name" [^>]*data-tip-through/);
  // The letters are reached with Tab (right after the drawing), and show where the focus is.
  assert.match(html, /<span id="doc-name-text" role="button" tabindex="0">/);
  assert.match(css, /#doc-name-text:focus-visible \{ outline: /);
});
