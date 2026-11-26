# konai-draw Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 手書き風の見た目で図を描き、ファイルに保存できる Electron デスクトップアプリを作る。

**Architecture:** ロジック（要素、当たり判定、履歴、直列化、表示変換）は `src/core/` の DOM 非依存 ES モジュールにして `node --test` で検証する。レンダラ（`src/render.js`, `src/app.js`）は core を使って Canvas に rough.js で描く。ファイル操作は Electron のメインプロセスが IPC で受ける。

**Tech Stack:** Electron 45, roughjs 4.6（MIT）, 素の JavaScript（ES modules、バンドラなし）, node:test。

**Spec:** `docs/superpowers/specs/2026-11-27-konai-draw-design.md`（受け入れ基準は `../re-excalidraw/clone/parity.md`）

## Global Constraints

- 既存製品の名称・アイコン・フォント・文言・コードを流用しない。UI 文言は日本語で独自に書く。
- 依存は `electron`（dev）と `roughjs` のみ。
- 既定スタイル: strokeColor `#1e1e1e`, backgroundColor `transparent`, fillStyle `solid`, strokeWidth `2`, strokeStyle `solid`, roughness `1`, rounded `true`, opacity `100`。
- テキスト既定: fontSize `20`, 行の高さ `1.25` 倍。
- ズーム範囲 `0.1`〜`30`、刻み `0.1`。
- ファイル形式: `{ type: "konai-draw", version: 1, elements, appState }`。
- Electron は `contextIsolation: true`, `nodeIntegration: false`。

## Review Focus

1. 壊れた、または別形式の JSON を開く → アプリは落ちず、エラーを表示して現在の絵を保つ（Task 4 のテスト）。
2. 幅や高さが 0 または負になるドラッグ（右下から左上へ）→ 正規化された図形になり、極小（3px 未満）は作られない（Task 1 のテスト）。
3. 何も履歴がない状態の undo / redo → 何も起きない（Task 3 のテスト）。
4. ズーム中の当たり判定とリサイズ → 画面座標とシーン座標の変換が往復で一致する（Task 4 のテスト）。
5. 未保存の変更があるままウィンドウを閉じる → 自動保存から次回起動時に復元される（Task 5 の手動確認）。

---

### Task 1: プロジェクト雛形と要素モデル

**Files:**
- Create: `package.json`, `.gitignore`, `src/core/elements.js`
- Test: `tests/elements.test.js`

**Interfaces:**
- Produces:
  - `DEFAULT_STYLE` （Global Constraints の既定値を持つ凍結オブジェクト）
  - `createElement(type, x, y, style?, rng?) -> Element`：`id`（ランダム文字列）, `type`, `x`, `y`, `width: 0`, `height: 0`, `angle: 0`, `seed`（1〜2^31 の整数）, スタイル一式。`line`/`arrow`/`freedraw` は `points: [[0,0]]`、`arrow` は `endArrowhead: "arrow"`、`text` は `text: ""`, `fontSize: 20`, `textAlign: "left"`
  - `sizeFromDrag(el, x0, y0, x1, y1) -> Element`：図形は正規化した x,y,width,height。線は `points: [[0,0],[x1-x0,y1-y0]]` と外接矩形の width/height
  - `addPoint(el, x, y) -> Element`（freedraw 用。x,y と width/height を外接矩形に保ちつつ points を相対座標で持つ）
  - `isTooSmall(el) -> boolean`（図形は幅と高さの両方が 3 未満、線は長さ 3 未満、freedraw は点が 2 未満、text は空文字）
  - `bounds(el) -> {x, y, width, height}`（線と freedraw は points から計算）
  - `measureText(el, measure) -> {width, height}`（`measure(text, fontSize)` は行の幅を返す関数。高さは 行数 × fontSize × 1.25）
  - `placeText(clickX, clickY, fontSize) -> {x, y}`（x はクリック位置、y は `clickY - fontSize*1.25/2`）

- [ ] **Step 1:** `package.json` を作る：`"type": "module"`, `"main": "main.cjs"`, scripts `start: "electron ."`, `test: "node --test tests/"`、依存 `roughjs@^4.6.6`、dev 依存 `electron@^45`。`.gitignore` に `node_modules/`。`npm install`。
- [ ] **Step 2: 失敗するテストを書く**（`tests/elements.test.js`）

```js
test('createElement applies default style', () => {
  const el = createElement('rectangle', 10, 20);
  assert.equal(el.strokeColor, '#1e1e1e'); assert.equal(el.backgroundColor, 'transparent');
  assert.equal(el.fillStyle, 'solid'); assert.equal(el.strokeWidth, 2);
  assert.equal(el.roughness, 1); assert.equal(el.opacity, 100); assert.ok(el.seed > 0);
});
test('sizeFromDrag normalizes reverse drag', () => {
  const el = sizeFromDrag(createElement('ellipse', 0, 0), 100, 100, 40, 70);
  assert.deepEqual([el.x, el.y, el.width, el.height], [40, 70, 60, 30]);
});
test('sizeFromDrag keeps direction for arrows', () => {
  const el = sizeFromDrag(createElement('arrow', 0, 0), 100, 100, 40, 70);
  assert.deepEqual(el.points, [[0, 0], [-60, -30]]); assert.deepEqual([el.x, el.y], [100, 100]);
});
test('isTooSmall rejects 2px shapes and empty text', () => {
  assert.ok(isTooSmall(sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 2, 2)));
  assert.ok(!isTooSmall(sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 50, 2)));
  assert.ok(isTooSmall(createElement('text', 0, 0)));
});
test('bounds of a reverse arrow', () => {
  const el = sizeFromDrag(createElement('arrow', 0, 0), 100, 100, 40, 70);
  assert.deepEqual(bounds(el), { x: 40, y: 70, width: 60, height: 30 });
});
test('placeText centres the line on the click', () => {
  assert.deepEqual(placeText(700, 650, 20), { x: 700, y: 637.5 });
});
test('style argument overrides defaults and seeds differ', () => {
  const a = createElement('rectangle', 0, 0, { fillStyle: 'hachure' }); const b = createElement('rectangle', 0, 0);
  assert.equal(a.fillStyle, 'hachure'); assert.notEqual(a.id, b.id);
});
```

- [ ] **Step 3:** `npm test` → 失敗（モジュールなし）を確認。
- [ ] **Step 4:** `src/core/elements.js` を実装。
- [ ] **Step 5:** `npm test` → 全て PASS。
- [ ] **Step 6:** `git commit -m "feat: element model"`

### Task 2: 当たり判定・移動・リサイズ

**Files:**
- Create: `src/core/hit.js`
- Test: `tests/hit.test.js`

**Interfaces:**
- Consumes: `bounds(el)`（Task 1）
- Produces:
  - `hitTest(el, x, y, tolerance = 6) -> boolean`：背景が `transparent` の図形は輪郭から tolerance 以内のみ、塗りありは内部も当たり。ひし形・楕円はそれぞれの形で判定。線・矢印・freedraw は各線分までの距離。text は外接矩形内
  - `topElementAt(elements, x, y, tolerance?) -> Element | null`（配列の後ろ＝前面を優先）
  - `elementsInBox(elements, box) -> Element[]`（外接矩形が box に完全に含まれるもの）
  - `HANDLES = ['nw','n','ne','e','se','s','sw','w']`
  - `handleAt(box, x, y, size = 8) -> string | null`
  - `resize(el, handle, dx, dy) -> Element`：外接矩形を変え、線と freedraw は points を同じ比率で拡縮。text は fontSize を高さの比で拡縮。反転した場合は正規化。最小サイズ 1
  - `move(el, dx, dy) -> Element`

- [ ] **Step 1: 失敗するテストを書く**

```js
const rect = (o = {}) => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), 100, 100, 200, 160), ...o });
test('transparent rectangle hits on the edge only', () => {
  assert.ok(hitTest(rect(), 100, 130)); assert.ok(!hitTest(rect(), 150, 130));
});
test('filled rectangle hits inside', () => {
  assert.ok(hitTest(rect({ backgroundColor: '#ffc9c9' }), 150, 130));
});
test('ellipse corner of the box is a miss even when filled', () => {
  const el = { ...sizeFromDrag(createElement('ellipse', 0, 0), 0, 0, 100, 60), backgroundColor: '#ffc9c9' };
  assert.ok(!hitTest(el, 3, 3)); assert.ok(hitTest(el, 50, 30));
});
test('diamond centre hit only when filled', () => {
  const el = sizeFromDrag(createElement('diamond', 0, 0), 0, 0, 100, 100);
  assert.ok(!hitTest(el, 50, 50)); assert.ok(hitTest(el, 25, 25));
});
test('line hits near the segment', () => {
  const el = sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 100);
  assert.ok(hitTest(el, 52, 50)); assert.ok(!hitTest(el, 80, 20));
});
test('topElementAt prefers the last element', () => {
  const a = rect({ backgroundColor: '#fff' }), b = rect({ backgroundColor: '#000' });
  assert.equal(topElementAt([a, b], 150, 130), b); assert.equal(topElementAt([a, b], 500, 500), null);
});
test('resize from se grows, from nw moves origin', () => {
  const r = resize(rect(), 'se', 20, 10); assert.deepEqual([r.x, r.y, r.width, r.height], [100, 100, 120, 70]);
  const q = resize(rect(), 'nw', 20, 10); assert.deepEqual([q.x, q.y, q.width, q.height], [120, 110, 80, 50]);
});
test('resize past the opposite edge normalizes', () => {
  const r = resize(rect(), 'e', -150, 0); assert.deepEqual([r.x, r.width], [50, 50]);
});
test('resize scales line points', () => {
  const el = sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 50);
  assert.deepEqual(resize(el, 'se', 100, 50).points, [[0, 0], [200, 100]]);
});
test('handleAt finds corners', () => {
  const box = { x: 100, y: 100, width: 100, height: 60 };
  assert.equal(handleAt(box, 200, 160), 'se'); assert.equal(handleAt(box, 150, 100), 'n'); assert.equal(handleAt(box, 150, 130), null);
});
test('elementsInBox requires full containment', () => {
  assert.equal(elementsInBox([rect()], { x: 90, y: 90, width: 200, height: 200 }).length, 1);
  assert.equal(elementsInBox([rect()], { x: 150, y: 90, width: 200, height: 200 }).length, 0);
});
```

- [ ] **Step 2:** `npm test` → 失敗を確認。
- [ ] **Step 3:** `src/core/hit.js` を実装。
- [ ] **Step 4:** `npm test` → PASS。
- [ ] **Step 5:** `git commit -m "feat: hit testing, move and resize"`

### Task 3: 履歴（undo / redo）

**Files:**
- Create: `src/core/history.js`
- Test: `tests/history.test.js`

**Interfaces:**
- Produces: `createHistory(initialElements, limit = 200)` → `{ current(), commit(elements), undo(), redo(), canUndo(), canRedo(), reset(elements) }`。`commit` は直前と同じ内容（JSON 比較）なら何もしない。`undo`/`redo` は新しい現在の配列を返し、できないときは現在の配列をそのまま返す。`commit` で redo 側は捨てる。

- [ ] **Step 1: 失敗するテストを書く**

```js
test('undo and redo walk the stack', () => {
  const h = createHistory([]); h.commit([{ id: 'a' }]); h.commit([{ id: 'a' }, { id: 'b' }]);
  assert.equal(h.undo().length, 1); assert.equal(h.undo().length, 0); assert.equal(h.redo().length, 1);
});
test('undo with no history is a no-op', () => {
  const h = createHistory([{ id: 'a' }]); assert.equal(h.canUndo(), false); assert.equal(h.undo().length, 1); assert.equal(h.redo().length, 1);
});
test('commit clears redo and ignores identical states', () => {
  const h = createHistory([]); h.commit([{ id: 'a' }]); h.undo(); h.commit([{ id: 'b' }]);
  assert.equal(h.canRedo(), false); h.commit([{ id: 'b' }]); h.undo(); assert.equal(h.canUndo(), false);
});
test('limit drops the oldest entries', () => {
  const h = createHistory([], 3); for (let i = 1; i <= 5; i++) h.commit([{ id: i }]);
  let n = 0; while (h.canUndo()) { h.undo(); n++; } assert.equal(n, 3);
});
```

- [ ] **Step 2:** 失敗を確認 → **Step 3:** 実装 → **Step 4:** PASS → **Step 5:** `git commit -m "feat: history"`

### Task 4: シーンの直列化と表示変換

**Files:**
- Create: `src/core/scene.js`, `src/core/view.js`
- Test: `tests/scene.test.js`, `tests/view.test.js`

**Interfaces:**
- Produces（scene）:
  - `serialize(elements, appState) -> string`（Global Constraints の形式、2 スペース整形）
  - `parse(text) -> { ok: true, elements, appState } | { ok: false, error: string }`：JSON でない、`type !== "konai-draw"`、`elements` が配列でない場合は `ok: false`。未知の type の要素と必須の数値（x, y）が数値でない要素は捨てる。欠けたスタイルは `DEFAULT_STYLE` で補う
  - `DEFAULT_APP_STATE = { viewBackgroundColor: '#ffffff', zoom: 1, scrollX: 0, scrollY: 0 }`
- Produces（view）:
  - `MIN_ZOOM = 0.1`, `MAX_ZOOM = 30`, `ZOOM_STEP = 0.1`
  - `toScene(view, sx, sy) -> [x, y]`, `toScreen(view, x, y) -> [sx, sy]`（`view = { zoom, scrollX, scrollY }`、`screen = (scene + scroll) * zoom`）
  - `zoomAt(view, newZoom, sx, sy) -> view`（範囲に丸め、画面上の点 sx,sy の下のシーン座標を保つ）
  - `pan(view, dxScreen, dyScreen) -> view`

- [ ] **Step 1: 失敗するテストを書く**

```js
test('serialize then parse round-trips', () => {
  const els = [sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 50, 40)];
  const r = parse(serialize(els, DEFAULT_APP_STATE)); assert.ok(r.ok); assert.deepEqual(r.elements, els);
  assert.equal(JSON.parse(serialize(els, DEFAULT_APP_STATE)).type, 'konai-draw');
});
test('parse rejects garbage and foreign files without throwing', () => {
  assert.equal(parse('not json').ok, false); assert.equal(parse('{"type":"other","elements":[]}').ok, false);
  assert.equal(parse('{"type":"konai-draw","elements":5}').ok, false); assert.equal(parse('null').ok, false);
});
test('parse drops bad elements and fills missing style', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', version: 1, elements: [{ id: 'a', type: 'rectangle', x: 1, y: 2, width: 3, height: 4 }, { type: 'alien', x: 0, y: 0 }, { type: 'ellipse', x: 'no', y: 0 }] }));
  assert.equal(r.elements.length, 1); assert.equal(r.elements[0].strokeColor, '#1e1e1e'); assert.deepEqual(r.appState, DEFAULT_APP_STATE);
});
test('screen and scene conversions round-trip', () => {
  const v = { zoom: 2.5, scrollX: -40, scrollY: 13 }; const [sx, sy] = toScreen(v, 123, 456);
  const [x, y] = toScene(v, sx, sy); assert.ok(Math.abs(x - 123) < 1e-9 && Math.abs(y - 456) < 1e-9);
});
test('zoomAt keeps the point under the cursor and clamps', () => {
  const v = zoomAt({ zoom: 1, scrollX: 0, scrollY: 0 }, 2, 300, 200);
  assert.deepEqual(toScene(v, 300, 200), [300, 200]);
  assert.equal(zoomAt(v, 99, 0, 0).zoom, 30); assert.equal(zoomAt(v, 0.001, 0, 0).zoom, 0.1);
});
```

- [ ] **Step 2:** 失敗を確認 → **Step 3:** 実装 → **Step 4:** PASS → **Step 5:** `git commit -m "feat: scene file format and view math"`

### Task 5: Electron シェルとファイル操作

**Files:**
- Create: `main.cjs`, `preload.cjs`, `src/index.html`（空のキャンバスだけ）

**Interfaces:**
- Produces（`window.konai`、preload が公開）:
  - `openFile() -> Promise<{ path, text } | null>`（フィルタ `*.konai`, `*.json`）
  - `saveFile(text, path | null) -> Promise<string | null>`（path が null なら保存ダイアログ、既定名 `無題.konai`。保存先のパスを返す）
  - `exportPng(dataUrl) -> Promise<string | null>`
  - `autosave(text) -> Promise<void>`（`app.getPath('userData')/autosave.konai` へ書く）
  - `loadAutosave() -> Promise<string | null>`
  - `loadPrefs() -> Promise<object>`, `savePrefs(obj) -> Promise<void>`（`userData/prefs.json`。読めなければ `{}`）
  - `onMenu(callback)`：メニューから `'new' | 'open' | 'save' | 'saveAs' | 'exportPng' | 'undo' | 'redo'` を受け取る
  - `setTitle(text)`
- メニュー（日本語）: ファイル［新規 Ctrl+N / 開く Ctrl+O / 保存 Ctrl+S / 名前を付けて保存 Ctrl+Shift+S / PNG で書き出し Ctrl+Shift+E / 終了］、編集［元に戻す Ctrl+Z / やり直し Ctrl+Shift+Z］、表示［開発者ツール］。ウィンドウ 1280×800、タイトル `konai-draw`。

- [ ] **Step 1:** `main.cjs`, `preload.cjs`, 最小の `src/index.html` を実装（IPC ハンドラは `ipcMain.handle`、ファイル読み書きの失敗は null を返しダイアログでエラー表示）。
- [ ] **Step 2: 起動確認** Run: `npm start` を起動して数秒後に終了。Expected: ウィンドウが開き、標準エラーに例外がない。
- [ ] **Step 3:** `git commit -m "feat: electron shell and file IPC"`

### Task 6: 描画とツール

**Files:**
- Create: `src/render.js`, `src/app.js`, `src/style.css`
- Modify: `src/index.html`

**Interfaces:**
- Consumes: Task 1〜4 の全関数、`window.konai`（Task 5）、`node_modules/roughjs/bundled/rough.esm.js`
- Produces:
  - `render.js`: `drawScene(ctx, rc, elements, view, { background, selectionIds, selectionBox, dpr })`、`drawElement(ctx, rc, el)`。rough のオプションは `seed: el.seed`, `roughness`, `stroke`, `strokeWidth`, `fill`（transparent なら省略）, `fillStyle`, `strokeLineDash`（dashed `[8,8]`, dotted `[1.5,6]`）。角丸の四角は半径 `min(w,h)*0.25`（上限 32）のパス。矢印の矢じりは長さ `min(30, 線の長さ/2)`、開き 20°の2本線。freedraw は中点を通る 2 次曲線で、太さ `strokeWidth*1.5`、丸い端。text は `'"Comic Sans MS", "Chalkboard SE", "Segoe Print", cursive'`。`ctx.globalAlpha = opacity/100`
  - `app.js`: 状態 `{ elements, selectedIds, tool, view, currentStyle, filePath, dirty }` とイベント処理

振る舞い（テストが決めない部分）:
- ツールバー（上中央）の順とキー: 選択 V/1、四角 R/2、ひし形 D/3、楕円 O/4、矢印 A/5、直線 L/6、ペン P/7、文字 T/8、消しゴム E/0。各ボタンに `title` と `aria-label`。
- 図形・線を描き終えたら選択ツールに戻り、描いた要素を選択する。ペンと消しゴムは戻らない。
- 選択ツール: 要素上でドラッグ＝移動、ハンドルでリサイズ、空白でドラッグ＝範囲選択、Shift+クリックで追加選択、Delete/Backspace で削除、Ctrl+D で複製（+10,+10）、Ctrl+A で全選択、Escape で選択解除。
- 文字ツール: クリック位置に `placeText` で `<textarea>` を重ね、Escape またはフォーカス外しで確定。空なら作らない。選択ツールで文字をダブルクリックすると再編集。
- 消しゴム: 押している間に触れた要素を削除。
- ホイール＝パン、Ctrl+ホイール＝カーソル位置を中心にズーム。Space+ドラッグと中ボタンドラッグ＝パン。
- 操作の確定ごとに `history.commit`。Ctrl+Z / Ctrl+Shift+Z と左下のボタンで undo / redo（できないときはボタンを無効）。
- 左下にズーム表示（−／%／＋、% を押すと 100% に戻す）。
- テキスト入力中はツールのキーを無効にする。

- [ ] **Step 1:** `render.js`, `app.js`, `style.css`, `index.html` を実装。
- [ ] **Step 2:** `npm test` → 既存テストが全て PASS のまま。
- [ ] **Step 3: 起動確認** `npm start`。各ツールで1つずつ描き、移動、リサイズ、undo、ズームができること。開発者ツールのコンソールにエラーがないこと。
- [ ] **Step 4:** `git commit -m "feat: canvas rendering and tools"`

### Task 7: スタイルパネル、保存、書き出し

**Files:**
- Modify: `src/app.js`, `src/index.html`, `src/style.css`
- Create: `README.md`

**Interfaces:**
- Consumes: `window.konai`（Task 5）、`serialize` / `parse`（Task 4）

振る舞い:
- スタイルパネル（左）: 線色 `#1e1e1e #e03131 #2f9e44 #1971c2 #f08c00`、背景 `transparent #ffc9c9 #b2f2bb #a5d8ff #ffec99`、塗り方（斜線 hachure / 網掛け cross-hatch / ベタ solid。背景が transparent のときは非表示）、線の太さ 1/2/4、線の種類、粗さ 0/1/2（きっちり／ふつう／ラフ）、角（とがり／まる）、透明度スライダー 0〜100。図形ツールを選んでいるとき、または要素を選択しているときに表示。
- 変更は選択中の要素に適用し、`currentStyle` にも入れて次の図形の既定値にする。`currentStyle` は `savePrefs` で保存し、起動時に `loadPrefs` で戻す。
- 変更から 1 秒後に `autosave(serialize(...))`。起動時に `loadAutosave` → `parse` が ok なら復元。
- 開く: `parse` が `ok: false` のときは画面上部に「このファイルは開けませんでした」と表示し、現在の絵を保つ。
- 保存: `filePath` があれば上書き、なければダイアログ。タイトルは `ファイル名 — konai-draw`、未保存の変更があれば先頭に `●`。
- 新規: キャンバスを空にして `history.reset([])`。
- PNG 書き出し: 全要素の外接矩形＋余白 10px を、背景色つき・2 倍解像度のオフスクリーン canvas に描いて `exportPng`。要素がなければ何もしない。
- `README.md`: 起動方法、キー一覧、ファイル形式。

- [ ] **Step 1:** 実装。
- [ ] **Step 2:** `npm test` → PASS。
- [ ] **Step 3: 手動確認**（parity T-05〜T-13）: 背景色を選ぶと塗り方が出る／スタイルが次の図形に引き継がれ再起動後も残る／描いて閉じて再起動すると復元される／保存→新規→開くで元に戻る／壊れた JSON を開いてもエラー表示だけで絵が残る／PNG が書き出される。
- [ ] **Step 4:** `git commit -m "feat: style panel, files, autosave, export"`
