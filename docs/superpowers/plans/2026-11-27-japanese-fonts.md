# 日本語の手書きフォント Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yusei Magic・Yomogi・Zen Kurenaido を同梱し、文字ごとにフォントを切り替えられるようにする。

**Architecture:** フォントの一覧と CSS 指定の組み立ては `src/core/fonts.js`（DOM なし）に置く。文字要素は `fontFamily`（フォント id）を持つ。Fontsource の woff2 は文字範囲ごとに遅れて読み込まれるので、「読み込みを待つ → 全文字の幅を測り直して、undo 履歴の今の状態だけを差し替える」仕組み（`fixTextSizes`）を1つ作り、文字の確定・フォント変更・ファイルを開いた直後・undo/redo・フォント読み込み完了のすべてでそれを使う。

**Tech Stack:** Electron 45、素の ES モジュール、Canvas 2D、Fontsource（`@fontsource/yusei-magic` 5.3.0、`@fontsource/yomogi` 5.3.0、`@fontsource/zen-kurenaido` 5.3.1）、`node --test`。

**Spec:** `docs/superpowers/specs/2026-11-27-japanese-fonts-design.md`

## Global Constraints

- フォント id / family / 表示名：`yusei-magic` / `Yusei Magic` / マーカー、`yomogi` / `Yomogi` / ペン、`zen-kurenaido` / `Zen Kurenaido` / 筆ペン。この順で並べる。
- `DEFAULT_FONT = 'yusei-magic'`。
- CSS フォント指定は `` `${size}px "${family}", "Yusei Magic", sans-serif` ``。
- 文字要素だけが `fontFamily` を持つ。図形・線・画像には持たせない。
- ファイル形式の version は 2 のまま。
- 古いファイルの測り直しは undo の1手にせず、未保存の印も付けない。
- Excalidraw のフォント・アイコン・文言を使わない。Xiaolai を使わない。PC のフォント、文字サイズのプリセット、文字の配置、「…」の一覧は作らない。
- 画面の文言は日本語。

## Review Focus

1. 日本語の文字を書いた直後、フォントの読み込みが終わる前に確定しても、読み込み後に選択枠が字の幅に合う（Task 2 のスモーク「new text frame fits after fonts load」で押さえる）。
2. 文字と図形を一緒に選んでフォントを押しても、図形に `fontFamily` が付かず、文字だけが変わる（Task 3 のスモークで押さえる）。
3. `fontFamily` に知らない値（`"Comic Sans"`、数値）が入ったファイルを開いても、Yusei Magic で表示される（Task 1 のユニットテストで押さえる）。
4. フォントを変えた後に undo/redo を繰り返しても、選択枠が字の幅とずれない（Task 3 のスモークで押さえる）。
5. 古いファイルを開いた直後に「新規」を押しても、「保存しますか？」と聞かれない（Task 2 のスモーク「opening an old file does not count as an unsaved change」で押さえる）。

---

### Task 1: フォント一覧とデータの補正（純粋ロジック）

**Files:**
- Create: `src/core/fonts.js`
- Modify: `src/core/elements.js`（文字要素の `fontFamily`、`measureText` の測り関数に id を渡す）
- Modify: `src/core/scene.js`（`cleanElement` の文字で `fontFamily` を補正）
- Modify: `src/core/history.js`（`amend` を追加）
- Test: `tests/fonts.test.js`、`tests/elements.test.js`・`tests/scene.test.js`・`tests/history.test.js` に追記

**Interfaces:**
- Produces（`src/core/fonts.js`）:
  - `FONTS: { id: string, family: string, label: string }[]`（Global Constraints の3つ、この順）
  - `DEFAULT_FONT = 'yusei-magic'`
  - `isFontId(value): boolean`
  - `fontFamilyOf(id): string` — 知らない id は Yusei Magic の family。
  - `cssFont(fontSize: number, fontId: string): string` — Global Constraints の形。知らない id は既定のフォント。
- Produces（`src/core/elements.js`）: `createElement('text', …)` の結果に `fontFamily: DEFAULT_FONT`。`measureText(el, measure)` は `measure(line, el.fontSize, el.fontFamily)` と3引数で呼ぶ。
- Produces（`src/core/history.js`）: `history.amend(elements)` — 今の状態だけを差し替える。過去・未来はそのまま、undo の段数も増えない。

- [ ] **Step 1: 失敗するテストを書く**

`tests/fonts.test.js`:
```js
test('three bundled fonts in a fixed order', () => {
  assert.deepEqual(FONTS.map((f) => f.id), ['yusei-magic', 'yomogi', 'zen-kurenaido']);
  assert.deepEqual(FONTS.map((f) => f.family), ['Yusei Magic', 'Yomogi', 'Zen Kurenaido']);
  assert.deepEqual(FONTS.map((f) => f.label), ['マーカー', 'ペン', '筆ペン']);
  assert.equal(DEFAULT_FONT, 'yusei-magic');
});
test('isFontId accepts only bundled ids', () => {
  assert.ok(isFontId('yomogi')); assert.ok(!isFontId('Yomogi')); assert.ok(!isFontId(5)); assert.ok(!isFontId(undefined));
});
test('cssFont names the font with Yusei Magic as the fallback', () => {
  assert.equal(cssFont(20, 'yomogi'), '20px "Yomogi", "Yusei Magic", sans-serif');
  assert.equal(cssFont(12.5, 'nope'), '12.5px "Yusei Magic", "Yusei Magic", sans-serif');
});
```
`tests/elements.test.js` に:
```js
test('text elements start in the default font, shapes have none', () => {
  assert.equal(createElement('text', 0, 0).fontFamily, 'yusei-magic');
  assert.equal(createElement('rectangle', 0, 0).fontFamily, undefined);
});
test('measureText passes the font to the measure function', () => {
  const seen = [];
  measureText({ ...createElement('text', 0, 0), text: 'あ\nb', fontFamily: 'yomogi' }, (line, size, font) => { seen.push([line, size, font]); return 10; });
  assert.deepEqual(seen, [['あ', 20, 'yomogi'], ['b', 20, 'yomogi']]);
});
```
`tests/scene.test.js` に（Review Focus 3）:
```js
test('parse keeps known fonts and repairs missing or unknown ones', () => {
  const t = (o) => ({ type: 'text', x: 0, y: 0, text: 'あ', ...o });
  const r = parse(JSON.stringify({ type: 'konai-draw', elements: [t({ fontFamily: 'zen-kurenaido' }), t({}), t({ fontFamily: 'Comic Sans' }), t({ fontFamily: 3 }), { type: 'rectangle', x: 0, y: 0, width: 5, height: 5, fontFamily: 'yomogi' }] }));
  assert.deepEqual(r.elements.map((e) => e.fontFamily), ['zen-kurenaido', 'yusei-magic', 'yusei-magic', 'yusei-magic', undefined]);
});
```
`tests/history.test.js` に:
```js
test('amend replaces the present without adding an undo step', () => {
  const h = createHistory([{ id: 'a', w: 1 }]);
  h.commit([{ id: 'a', w: 2 }]);
  h.amend([{ id: 'a', w: 3 }]);
  assert.deepEqual(h.current(), [{ id: 'a', w: 3 }]);
  assert.deepEqual(h.undo(), [{ id: 'a', w: 1 }]);
  assert.equal(h.canUndo(), false);
  assert.deepEqual(h.redo(), [{ id: 'a', w: 3 }]);
});
```

- [ ] **Step 2: 失敗を確認** — `npm test` → 新しいテストが FAIL。

- [ ] **Step 3: 実装** — Interfaces どおり。`cleanElement` の文字は `isFontId(raw.fontFamily) ? raw.fontFamily : DEFAULT_FONT`。文字以外の要素は `fontFamily` を写さない。

- [ ] **Step 4: 通過を確認** — `npm test` → 全件 PASS。

- [ ] **Step 5: コミット**
```bash
git add src/core/fonts.js src/core/elements.js src/core/scene.js src/core/history.js tests/
git commit -m "feat: bundled font list and per-text font field"
```

---

### Task 2: フォントの同梱・描画・測り直し

**Files:**
- Modify: `package.json` / `package-lock.json`（`npm install @fontsource/yusei-magic@5.3.0 @fontsource/yomogi@5.3.0 @fontsource/zen-kurenaido@5.3.1`）
- Modify: `src/index.html`（3つの Fontsource CSS を `<link>` で読む）
- Modify: `src/render.js`（`TEXT_FONT` をやめ、`fontFor(fontSize, fontId)` は `cssFont` を返す。`drawText` は要素のフォントで描く）
- Modify: `src/app.js`（測り関数・入力欄・`fixTextSizes`・読み込み待ち・書き出し）
- Create: `THIRD_PARTY_LICENSES.md`、Modify: `README.md`（参照を1行）
- Modify: `scripts/smoke.cjs`

**Interfaces:**
- Consumes: Task 1 の `cssFont`, `FONTS`, `DEFAULT_FONT`, `measureText(el, measure)` の3引数、`history.amend`
- Produces（`src/app.js`）:
  - `measure(text, fontSize, fontId)` — 既存の測り関数に id を足す。
  - `fixTextSizes(): void` — 全文字要素を今のフォントで測り直し、幅・高さが 0.5px 以上変わった物だけ差し替える。変わった物があれば `setElements` して `history.amend(state.elements)`、再描画。`state.dirty` は変えない。
  - `async loadTextFonts(elements): Promise<void>` — 各文字要素について `document.fonts.load(cssFont(fontSize, fontFamily), text)` を待つ。
  - `document.fonts` の `loadingdone` で `fixTextSizes()`。`loadScene` の最後、`undo`・`redo` の後、`finishEditing` の確定後に `loadTextFonts(該当文字).then(fixTextSizes)`。
  - `exportPng` は描く前に `await loadTextFonts(state.elements)`。
  - 新しい文字は `editing.fontFamily`（Task 3 までは `DEFAULT_FONT`）で作り、入力欄の `style.font` も `fontFor(size, editing.fontFamily)`。

- [ ] **Step 1: スモークテストに失敗するチェックを書く**

draw ステップ、`typeText(330, 580, 'てがき test')` の直後に:
```js
await sleep(500);
const typed = (await els()).find((e) => e.type === 'text');
check('new text is in Yusei Magic', typed.fontFamily === 'yusei-magic' && await js(`document.fonts.check('20px "Yusei Magic"', 'てがき')`));
check('new text frame fits after fonts load', Math.abs(typed.width - await js(`(() => { const c = document.createElement('canvas').getContext('2d'); c.font = '20px "Yusei Magic", "Yusei Magic", sans-serif'; return c.measureText('てがき test').width; })()`)) < 0.5, String(typed.width));
```
restore ステップ、PNG 書き出しのチェックの後、`no console errors` の前に（Review Focus 5）:
```js
const oldPath = path.join(profile, 'old.konai');
fs.writeFileSync(oldPath, JSON.stringify({ type: 'konai-draw', version: 1, elements: [{ id: 'old1', type: 'text', x: 10, y: 10, width: 5, height: 25, text: '旧ファイルの文字', fontSize: 20 }], appState: {} }));
nextOpen = { canceled: false, filePaths: [oldPath] };
wc.send('menu', 'open'); await sleep(1500);
const old = (await els()).find((e) => e.id === 'old1');
check('old text is re-measured in the new font', !!old && old.fontFamily === 'yusei-magic' && old.width > 50, old && String(old.width));
check('opening an old file does not count as an unsaved change', !(await js(`window.__konaiDebug.state.dirty`)) && !(await js(`window.__konaiDebug.history.canUndo()`)));
```
（`no console errors` が CSP 違反・フォント読み込み失敗も拾う。）

- [ ] **Step 2: 失敗を確認** — `npm run smoke` → 新しいチェックが FAIL（`fontFamily` が無い・幅が 5 のまま）。

- [ ] **Step 3: フォントを入れる** — 上のバージョンで `npm install`。`src/index.html` に `../node_modules/@fontsource/<name>/400.css` を3つ `<link>`（`style.css` より前）。

- [ ] **Step 4: 描画・測り・待ちを実装** — Interfaces どおり。`drawText` は `ctx.font = fontFor(el.fontSize, el.fontFamily)`。

- [ ] **Step 5: ライセンス文書** — `THIRD_PARTY_LICENSES.md` に rough.js（MIT）と3フォント（OFL-1.1、各パッケージの `LICENSE` にある著作権者名をそのまま写す、OFL 全文は `node_modules/@fontsource/<name>/LICENSE` にあると書く）。`README.md` の末尾に「同梱しているライブラリとフォントのライセンスは THIRD_PARTY_LICENSES.md を参照」。

- [ ] **Step 6: 通過を確認** — `npm test` → 全件 PASS。`npm run smoke` → 全チェック ok、終了コード 0。

- [ ] **Step 7: コミット**
```bash
git add package.json package-lock.json src/index.html src/render.js src/app.js THIRD_PARTY_LICENSES.md README.md scripts/smoke.cjs
git commit -m "feat: bundle handwritten Japanese fonts and draw text in them"
```

---

### Task 3: スタイルパネルのフォント切り替えと記憶

**Files:**
- Modify: `src/index.html`（パネルに「フォント」の欄）
- Modify: `src/style.css`（フォントボタンの字の大きさ程度）
- Modify: `src/app.js`（`SECTIONS_BY_TYPE.text`、`state.currentFont`、`applyStyle`、設定の保存と読み込み）
- Modify: `scripts/smoke.cjs`

**Interfaces:**
- Consumes: `FONTS`, `isFontId`, `fontFamilyOf`（Task 1）、`fixTextSizes`, `loadTextFonts`, `measure`（Task 2）
- Produces:
  - パネル：`<section data-section="fontFamily"><h3>フォント</h3><div class="row" data-prop="fontFamily">` の中に、`FONTS` から作るボタン（`data-value` = id、中身「あ」、`style.fontFamily` = family、`title` と `aria-label` = 「<family>（<label>）」）。
  - `SECTIONS_BY_TYPE.text = ['strokeColor', 'fontFamily', 'opacity']`。
  - `state.currentFont`（初期値 `DEFAULT_FONT`）。文字ツールのときのパネル表示は `{ ...state.currentStyle, fontFamily: state.currentFont }`。
  - `applyStyle('fontFamily', id)`：`state.currentFont = id`、`api.savePrefs({ currentStyle, currentFont })`。選択中の**文字だけ**を `fontFamily` 変更＋`measureText` で測り直して `commit()`（1手）。その後 `loadTextFonts(変えた文字).then(fixTextSizes)`。
  - 起動時：`prefs.currentFont` が `isFontId` なら `state.currentFont` に入れる（`currentStyle` の検査とは別経路）。
  - 新しい文字の `editing.fontFamily` は `state.currentFont`。既存の文字を編集するときはその文字の `fontFamily`。

- [ ] **Step 1: スモークテストに失敗するチェックを書く**

draw ステップ、Task 2 で足したチェックの直後に（Review Focus 2・4）:
```js
const rectId = (await els())[0].id;
await js(`window.__konaiDebug.state.selectedIds = new Set([${JSON.stringify(typed.id)}, ${JSON.stringify(rectId)}])`);
await click('[data-prop="fontFamily"] [data-value="yomogi"]'); await sleep(500);
let after = await els();
const t1 = after.find((e) => e.id === typed.id);
check('font button changes the selected text', t1.fontFamily === 'yomogi' && Math.abs(t1.width - typed.width) > 0.5, `${typed.width}→${t1.width}`);
check('font button leaves shapes alone', after.find((e) => e.id === rectId).fontFamily === undefined);
await key('z', ['control']); await sleep(200);
check('undo restores font and width', (await els()).find((e) => e.id === typed.id).fontFamily === 'yusei-magic' && Math.abs((await els()).find((e) => e.id === typed.id).width - typed.width) < 0.5);
await key('z', ['control', 'shift']); await sleep(200);
check('redo brings the new font back with its width', (await els()).find((e) => e.id === typed.id).width === t1.width);
await key('Escape');
```
（このあと draw ステップの既存チェックは件数だけを見るので影響しない。最後に選んだ Yomogi が設定に残る。）

restore ステップ、`small text created` のチェックの直後に:
```js
check('the last chosen font is remembered after restart', t.fontFamily === 'yomogi', t.fontFamily);
```

- [ ] **Step 2: 失敗を確認** — `npm run smoke` → 新しいチェックが FAIL（ボタンが無い）。

- [ ] **Step 3: 実装** — Interfaces どおり。

- [ ] **Step 4: 通過を確認** — `npm test` → 全件 PASS。`npm run smoke` を3回続けて → 毎回全チェック ok、終了コード 0。

- [ ] **Step 5: コミット**
```bash
git add src/index.html src/style.css src/app.js scripts/smoke.cjs
git commit -m "feat: switch text fonts from the style panel and remember the last one"
```
