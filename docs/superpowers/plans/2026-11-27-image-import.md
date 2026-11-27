# 画像の取り込み Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PNG・JPEG・SVG・GIF・WebP を貼り付け・ドロップ・メニューで取り込み、`.konai` に埋め込んで保存・復元・書き出しできるようにする。

**Architecture:** 新しい要素型 `image` は `fileId` だけを持ち、画像データはファイルの `files` 置き場（`{ [fileId]: { mimeType, dataURL } }`）に1回分だけ入る。置き場は実行時 `imageStore` が持ち、undo 履歴には入れない。純粋ロジック（配置・縮小サイズ・縦横比リサイズ・直列化・置き場の掃除）は `src/core/` に置いてユニットテストし、DOM が要る部分（デコード・描画・取り込み操作）はスモークテストで確かめる。

**Tech Stack:** Electron 45、素の ES モジュール、Canvas 2D、rough.js、`node --test`。

**Spec:** `docs/superpowers/specs/2026-11-27-image-import-design.md`

## Global Constraints

- 対応 MIME：`image/png`, `image/jpeg`, `image/svg+xml`, `image/gif`, `image/webp`。それ以外は読み込み時に捨てる。
- 元ファイルの上限 20MB（20 * 1024 * 1024 バイト）。超えたら取り込まずトースト。
- ビットマップの長い辺が 4096px を超えたら 4096px に縮める（縦横比維持）。SVG は縮めない。縮めた画像は JPEG なら JPEG、それ以外は PNG。
- アニメーション GIF は最初のコマだけ（取り込み時に PNG へ変換する）。
- `fileId` は画像データ（最終的に保存するバイト列）の SHA-256 の先頭 40 桁の16進。
- `FILE_VERSION` = 2。version 1 のファイルはそのまま開ける。
- 置く大きさ：元のピクセル数をそのままシーン座標に。画面に見えている範囲の 80% を超えるなら収まるまで縮める。SVG で大きさが取れなければ 200×200。
- メニュー「ファイル > 画像を挿入…」、ショートカット `CmdOrCtrl+I`。
- 画面の文言は日本語。既存製品のアイコン・図形集・名称を流用しない。取り込んだ画像のスクリプトを実行しない（画像は必ず `<img>` / `createImageBitmap` 経由で読み、DOM に SVG を差し込まない）。

## Review Focus

1. テキスト編集中の Ctrl+V は今まで通り文字の貼り付けになり、画像は取り込まれない。
2. 壊れた画像（拡張子だけ `.png` のテキストなど）を取り込もうとすると、トーストが出て要素は増えず、コンソールエラーも出ない。
3. 不正な `files` 項目（許可外の MIME、`data:` で始まらない、MIME と dataURL の食い違い）を含むファイルを開いても落ちず、その項目だけ捨てられ、参照する画像は「画像が見つかりません」表示になる。
4. 画像を消して保存した後でも、undo で画像要素が戻れば画像が表示され、もう一度保存するとデータも書かれる（実行時の置き場は消さない）。
5. ファイルを開いた直後、画像の読み込みが終わる前に PNG 書き出ししても、画像が写る。（保存ダイアログが絡むので自動化せず、Task 4 Step 6 の手確認で見る。コード上は Task 3 の `whenLoaded` 待ちで担保する。）

---

### Task 1: 純粋ロジック（画像要素・配置・縦横比リサイズ）

**Files:**
- Create: `src/core/images.js`
- Modify: `src/core/elements.js`（`ELEMENT_TYPES` に `image`、`createImageElement` を追加）
- Modify: `src/core/hit.js`（`hitTest` の `image`、`resizeBoxKeepAspect` を追加）
- Test: `tests/images.test.js`、`tests/hit.test.js` に追記

**Interfaces:**
- Produces（`src/core/images.js`）:
  - `IMAGE_MIME_TYPES: string[]`（Global Constraints の5つ）
  - `MAX_IMAGE_BYTES = 20 * 1024 * 1024`、`MAX_IMAGE_SIDE = 4096`、`FALLBACK_IMAGE_SIZE = 200`
  - `isImageMime(type: string): boolean`
  - `fitWithin(width: number, height: number, max = MAX_IMAGE_SIDE): { width, height }` — 長い辺が max 以下ならそのまま、超えれば縮める（整数に丸める）。
  - `placementSize(natural: { width, height }, visible: { width, height }): { width, height }` — 0 や非有限なら 200×200。そうでなければ `k = min(1, 0.8*vw/w, 0.8*vh/h)` を掛ける。
  - `placeImages(sizes: {width,height}[], center: [x, y], step = 20): { x, y }[]` — i 番目は中心が `center + [i*step, i*step]` になる左上座標。
  - `async computeFileId(bytes: Uint8Array): Promise<string>` — `globalThis.crypto.subtle.digest('SHA-256', …)` の先頭 40 桁16進。
  - `pruneFiles(files: Record<string, FileEntry>, elements): Record<string, FileEntry>` — どの `image` 要素も参照していない項目を除いた新しいオブジェクト。`FileEntry = { mimeType: string, dataURL: string }`。
- Produces（`src/core/elements.js`）: `createImageElement(fileId: string, x, y, width, height, rng = Math.random)` — `createElement('image', …)` と同じ共通フィールド（`DEFAULT_STYLE` 込み）に `fileId`, `width`, `height` を入れたもの。
- Produces（`src/core/hit.js`）: `resizeBoxKeepAspect(box, handle, dx, dy): box` — 角ハンドル（`nw`,`ne`,`se`,`sw`）は対角を固定し縦横比を保つ。辺ハンドルは `resizeBox` と同じ結果。

- [ ] **Step 1: 失敗するテストを書く**

`tests/images.test.js`:
```js
test('isImageMime accepts only the five types', () => {
  for (const t of ['image/png', 'image/jpeg', 'image/svg+xml', 'image/gif', 'image/webp']) assert.ok(isImageMime(t));
  for (const t of ['image/bmp', 'text/plain', '', 'application/json']) assert.ok(!isImageMime(t));
});
test('fitWithin keeps small images and shrinks the long side to 4096', () => {
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(8192, 4096), { width: 4096, height: 2048 });
  assert.deepEqual(fitWithin(1000, 9000), { width: 455, height: 4096 });
});
test('placementSize keeps natural size, shrinks to 80% of the view, falls back to 200', () => {
  assert.deepEqual(placementSize({ width: 100, height: 50 }, { width: 1000, height: 800 }), { width: 100, height: 50 });
  assert.deepEqual(placementSize({ width: 2000, height: 1000 }, { width: 1000, height: 800 }), { width: 800, height: 400 });
  assert.deepEqual(placementSize({ width: 0, height: 0 }, { width: 1000, height: 800 }), { width: 200, height: 200 });
  assert.deepEqual(placementSize({ width: NaN, height: 10 }, { width: 1000, height: 800 }), { width: 200, height: 200 });
});
test('placeImages centres each image and offsets the next by 20', () => {
  assert.deepEqual(placeImages([{ width: 100, height: 50 }, { width: 10, height: 10 }], [500, 400]),
    [{ x: 450, y: 375 }, { x: 515, y: 415 }]);
});
test('computeFileId is 40 hex chars and depends only on the bytes', async () => {
  const a = await computeFileId(new Uint8Array([1, 2, 3]));
  assert.match(a, /^[0-9a-f]{40}$/);
  assert.equal(a, await computeFileId(new Uint8Array([1, 2, 3])));
  assert.notEqual(a, await computeFileId(new Uint8Array([1, 2, 4])));
});
test('pruneFiles drops entries no image refers to', () => {
  const files = { a: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, b: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AQ==' } };
  const els = [createImageElement('a', 0, 0, 10, 10), createImageElement('a', 5, 5, 10, 10), createElement('rectangle', 0, 0)];
  assert.deepEqual(Object.keys(pruneFiles(files, els)), ['a']);
  assert.equal(Object.keys(files).length, 2); // input untouched
});
test('createImageElement has the shared fields and the file reference', () => {
  const el = createImageElement('abc', 1, 2, 30, 40);
  assert.equal(el.type, 'image'); assert.equal(el.fileId, 'abc');
  assert.deepEqual([el.x, el.y, el.width, el.height, el.opacity, el.angle], [1, 2, 30, 40, 100, 0]);
  assert.ok(el.seed > 0 && typeof el.id === 'string');
});
```

`tests/hit.test.js` に追記:
```js
test('image hits anywhere inside its box', () => {
  const img = createImageElement('f', 100, 100, 80, 40);
  assert.ok(hitTest(img, 140, 120)); assert.ok(!hitTest(img, 300, 120));
});
test('resizeBoxKeepAspect keeps the ratio on corners and anchors the opposite corner', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 };
  assert.deepEqual(resizeBoxKeepAspect(box, 'se', 50, 0), { x: 0, y: 0, width: 150, height: 75 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'nw', -50, 0), { x: -50, y: -25, width: 150, height: 75 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'sw', 0, 50), { x: -100, y: 0, width: 200, height: 100 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'e', 30, 99), resizeBox(box, 'e', 30, 99));
});
```

- [ ] **Step 2: 失敗を確認** — `npm test` → 新しいテストが import エラーで FAIL。

- [ ] **Step 3: 実装** — 上の Interfaces どおり。`resizeBoxKeepAspect` は、自由リサイズの結果の幅・高さそれぞれの倍率のうち、元から大きく変わった方（`|k-1|` が大きい方）を両方に使い、対角を固定する。最小サイズ 1。`hitTest` の `image` は境界チェックを通ったら `true`（`text` と同じ）。`cleanElement` はまだ触らない（Task 2）。

- [ ] **Step 4: 通過を確認** — `npm test` → 全件 PASS（既存 40 件＋新規）。

- [ ] **Step 5: コミット**
```bash
git add src/core/images.js src/core/elements.js src/core/hit.js tests/images.test.js tests/hit.test.js
git commit -m "feat: image element, placement and aspect-preserving resize logic"
```

---

### Task 2: ファイル形式 version 2（`files` 置き場）

**Files:**
- Modify: `src/core/scene.js`
- Test: `tests/scene.test.js` に追記・既存の version 期待値を更新

**Interfaces:**
- Consumes: `isImageMime`, `pruneFiles`（Task 1）
- Produces:
  - `serialize(elements, appState, files = {})` — `{ type, version: 2, elements, appState, files: pruneFiles(files, elements) }`。
  - `parse(text)` の成功結果に `files: Record<string, FileEntry>` を追加（無ければ `{}`）。
  - `cleanElement` が `image` を受け付ける：`fileId` が空でない文字列、かつ `width > 0` と `height > 0` でなければ捨てる。

- [ ] **Step 1: 失敗するテストを書く**

```js
test('serialize writes version 2 and only referenced files', () => {
  const img = createImageElement('f1', 0, 0, 10, 10);
  const files = { f1: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, f2: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AQ==' } };
  const raw = JSON.parse(serialize([img, { ...img, id: 'x' }], DEFAULT_APP_STATE, files));
  assert.equal(raw.version, 2); assert.deepEqual(Object.keys(raw.files), ['f1']);
  const r = parse(JSON.stringify(raw)); assert.deepEqual(r.files, { f1: files.f1 }); assert.equal(r.elements.length, 2);
});
test('version 1 files without files still open', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', version: 1, elements: [] }));
  assert.ok(r.ok); assert.deepEqual(r.files, {});
});
test('parse drops bad file entries and bad image elements', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', version: 2,
    elements: [{ type: 'image', x: 0, y: 0, width: 10, height: 10, fileId: 'ok' }, { type: 'image', x: 0, y: 0, width: 10, height: 10 },
      { type: 'image', x: 0, y: 0, width: 0, height: 10, fileId: 'ok' }, { type: 'image', x: 0, y: 0, width: 10, height: 10, fileId: 'gone' }],
    files: { ok: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, bmp: { mimeType: 'image/bmp', dataURL: 'data:image/bmp;base64,AA==' },
      liar: { mimeType: 'image/png', dataURL: 'data:text/html;base64,AA==' }, notdata: { mimeType: 'image/png', dataURL: 'http://x/a.png' }, junk: 5 } }));
  assert.deepEqual(Object.keys(r.files), ['ok']);
  assert.deepEqual(r.elements.map((e) => e.fileId), ['ok', 'gone']); // missing data keeps the element
});
```
既存テスト `serialize then parse round-trips` の `raw.version` 期待値を 2 に変える。

- [ ] **Step 2: 失敗を確認** — `npm test` → 上記が FAIL。

- [ ] **Step 3: 実装** — `FILE_VERSION = 2`。`files` の各項目は「オブジェクトで、`isImageMime(mimeType)`、`dataURL` が文字列で `data:${mimeType};base64,` または `data:${mimeType},`（SVG の URL エンコード形）で始まる」ものだけ残す。`files` が配列やオブジェクト以外なら `{}`。

- [ ] **Step 4: 通過を確認** — `npm test` → 全件 PASS。

- [ ] **Step 5: コミット**
```bash
git add src/core/scene.js tests/scene.test.js
git commit -m "feat: file format v2 with an embedded image store"
```

---

### Task 3: 表示・保存・貼り付け（端から端まで1経路）

**Files:**
- Create: `src/imageStore.js`（DOM：読み込み済み画像のキャッシュ）
- Create: `src/importImage.js`（DOM：バイト列 → 置き場の項目）
- Modify: `src/render.js`（`image` の描画、`drawElement` / `drawScene` に画像の参照先を渡す）
- Modify: `src/app.js`（置き場の保持、保存・復元・自動保存・書き出し、貼り付け、スタイルパネル、デバッグフック）
- Modify: `scripts/smoke.cjs`

**Interfaces:**
- Consumes: Task 1 の全関数、Task 2 の `serialize(elements, appState, files)` / `parse().files`
- Produces（`src/imageStore.js`）: `createImageStore(onLoad: () => void)` が返す
  - `add(fileId: string, entry: FileEntry): void`（既にあれば何もしない）
  - `replaceAll(files: Record<string, FileEntry>): void`
  - `files(): Record<string, FileEntry>`
  - `get(fileId): HTMLImageElement | 'loading' | 'missing'` — 読み込み失敗も `'missing'`。読み込み完了・失敗のたびに `onLoad()`。
  - `whenLoaded(fileIds: string[]): Promise<void>` — 全部が読み込み済みか失敗になったら解決。
- Produces（`src/importImage.js`）: `async decodeImage(bytes: Uint8Array, mimeType: string): Promise<{ fileId, entry: FileEntry, width, height }>` — 読めなければ `Error('画像として読めませんでした')`。上限超過は `Error('20MB を超える画像は取り込めません')`。許可外の型は `Error('この形式の画像は取り込めません')`。
- Produces（`src/render.js`）: `drawElement(ctx, rc, el, images)`、`drawScene(…, opts)` の `opts.images`。`images` は `{ get(fileId) }`。
- Produces（`src/app.js`）: `async importImages(items: { bytes: Uint8Array, mimeType: string }[], center: [x, y] | null): Promise<void>` — center が null なら画面中央。まとめて1回の `commit()`、置いた画像を選択状態にし、ツールを選択に戻す。失敗した項目ごとにトースト（最後の1件だけ出れば十分）。`window.__konaiDebug` に `images`（ストア）と `sceneText` を足す。

- [ ] **Step 1: スモークテストに失敗するチェックを書く**

`scripts/smoke.cjs` に、ページ内で画像を作って貼り付けるヘルパーを足す:
```js
// A pasted or dropped image, made in the page: a w×h PNG, or raw bytes with a given type.
const pngFile = (w, h, name = 'shot.png') => `await new Promise((ok) => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const g = c.getContext('2d'); g.fillStyle = '#1971c2'; g.fillRect(0, 0, ${w}, ${h}); c.toBlob((b) => ok(new File([b], ${JSON.stringify(name)}, { type: 'image/png' }))); })`;
const paste = (fileExpr) => js(`(async () => { const dt = new DataTransfer(); dt.items.add(${fileExpr}); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); })()`);
```
draw ステップの「Last edit」の楕円の直前に:
```js
await paste(pngFile(120, 60)); await sleep(400);
list = await els(); const img = list[list.length - 1];
check('pasted screenshot becomes an image at natural size', img.type === 'image' && img.width === 120 && img.height === 60, `${img.type} ${img.width}x${img.height}`);
check('image data is in the store', await js(`Object.keys(window.__konaiDebug.images.files()).length === 1`));
```
restore ステップ: 最初のチェックの期待値を `list.length === 10` に変え、続けて:
```js
const restored = list.find((e) => e.type === 'image');
check('image and its data come back after restart', !!restored && await js(`window.__konaiDebug.images.get(${JSON.stringify(restored?.fileId)}) instanceof HTMLImageElement`));
```
テキスト編集中の貼り付け（Review Focus 1）と壊れた画像（Review Focus 2）を restore ステップの末尾、`no console errors` の前に:
```js
const before = (await els()).length;
await key('t'); await clickAt(600, 700); await sleep(150);
await paste(pngFile(10, 10));
await sleep(300);
check('paste while typing does not add an image', (await els()).filter((e) => e.type === 'image').length === 1);
await key('Escape');
await paste(`new File([new TextEncoder().encode('not an image')], 'fake.png', { type: 'image/png' })`); await sleep(300);
check('a broken image is refused with a message', (await els()).length === before && !(await js(`document.getElementById('toast').hidden`)));
```
Review Focus 4 も restore ステップに:
```js
const imgEl = (await els()).find((e) => e.type === 'image');
await clickAt(...toScreenAt1(imgEl)); await key('Delete');
check('saved text has no image data once the image is gone', await js(`Object.keys(JSON.parse(window.__konaiDebug.sceneText()).files).length === 0`));
await key('z', ['control']);
check('undo brings the image back with its data', await js(`Object.keys(JSON.parse(window.__konaiDebug.sceneText()).files).length === 1`));
```
（`toScreenAt1(el)` は `const w = await view(); return [el.x + el.width / 2 + w.scrollX, el.y + el.height / 2 + w.scrollY];` で、ズームを 100% に戻した後でだけ使う。このチェックは消しゴムのチェックの後に置く。）

- [ ] **Step 2: 失敗を確認** — `npm run smoke` → 新しいチェックが FAIL（終了コード 1）。

- [ ] **Step 3: `src/imageStore.js` と `src/importImage.js` を実装** — `decodeImage`：上限・型チェック → `createImageBitmap(new Blob([bytes], { type }))` で大きさを得る（SVG は `<img>` で読み、`naturalWidth` が 0 なら大きさ不明として `width/height = 0` を返す）。GIF、または `fitWithin` で縮む必要があるビットマップは `OffscreenCanvas` に描き直し、JPEG は `image/jpeg`（品質 0.92）、それ以外は `image/png` で書き出す。最終バイト列から `computeFileId`、dataURL を作る。

- [ ] **Step 4: `src/render.js` を実装** — `image` は `images.get(el.fileId)` が画像なら `ctx.drawImage(img, x, y, w, h)`（`globalAlpha` は既存どおり）。`'loading'` なら何も描かない。`'missing'` なら灰色の破線の枠と中央に「画像が見つかりません」（12px、システムフォント）。

- [ ] **Step 5: `src/app.js` を配線**
  - `const images = createImageStore(requestDraw)`。`sceneText` は `serialize(state.elements, {...}, images.files())`。`loadScene` で `images.replaceAll(result.files ?? {})`。新規作成では `replaceAll({})`。
  - `SECTIONS_BY_TYPE.image = ['opacity']`。
  - `exportPng` は描く前に `await images.whenLoaded(画像要素の fileId 一覧)`、`drawElement(octx, orc, el, images)`。
  - `document` の `paste`：対象がテキスト編集欄か `input` なら何もしない。`clipboardData.files` から `isImageMime` の物を集め、無ければ何もしない。あれば `preventDefault()` して `importImages(…, null)`。
  - 配置は `placementSize(元の大きさ, 見えている範囲のシーン座標サイズ = innerWidth/zoom × innerHeight/zoom)` と `placeImages`。

- [ ] **Step 6: 通過を確認** — `npm test` → 全件 PASS。`npm run smoke` → 全チェック ok、終了コード 0。

- [ ] **Step 7: コミット**
```bash
git add src/imageStore.js src/importImage.js src/render.js src/app.js scripts/smoke.cjs
git commit -m "feat: show, save and paste images"
```

---

### Task 4: ドロップ・メニュー・縦横比リサイズ・書き出し

**Files:**
- Modify: `main.cjs`（メニュー項目、`open-images` IPC）
- Modify: `preload.cjs`（`openImages`）
- Modify: `src/app.js`（ドロップ、メニュー、リサイズ）
- Modify: `scripts/smoke.cjs`

**Interfaces:**
- Consumes: `importImages`（Task 3）、`resizeBoxKeepAspect`（Task 1）、`MAX_IMAGE_BYTES` の値（main.cjs は CJS なので同じ値を定数で持つ）
- Produces:
  - IPC `open-images` → `null`（キャンセル）または `{ items: { name, mimeType, bytes: Uint8Array }[], tooLarge: string[] }`。複数選択可。フィルタ名「画像」、拡張子 `png jpg jpeg svg gif webp`。MIME は拡張子から決める。20MB を超えるものは読まずに `tooLarge` に名前を入れる。
  - `window.konai.openImages()`。
  - メニュー「ファイル」の「開く…」の後に `item('画像を挿入…', 'CmdOrCtrl+I', 'insertImage')`。`MENU_ACTIONS.insertImage`。

- [ ] **Step 1: スモークテストに失敗するチェックを書く**（restore ステップ、`no console errors` の前）
```js
const drop = (fileExpr, x, y) => js(`(async () => { const dt = new DataTransfer(); dt.items.add(${fileExpr}); const c = document.getElementById('canvas'); c.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y} })); c.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y} })); })()`);
await drop(pngFile(40, 20, 'icon.png'), 300, 300); await sleep(400);
let dropped = (await els()).at(-1);
check('dropped image is centred on the drop point', dropped.type === 'image' && dropped.x === 280 - v0.scrollX && dropped.y === 290 - v0.scrollY, `${dropped.x},${dropped.y}`);
const svg = `new File(['<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32" fill="red"/></svg>'], 'a.svg', { type: 'image/svg+xml' })`;
await drop(svg, 500, 300); await sleep(400);
check('SVG can be dropped', (await els()).at(-1).width === 64);
const count = (await els()).length;
await drop(`new File(['{}'], 'x.konai', { type: '' })`, 500, 300); await sleep(300);
check('dropping a non-image is ignored with a message', (await els()).length === count && !(await js(`document.getElementById('toast').hidden`)));
// Ten copies of one icon store its data once.
await clickAt(300, 300);
for (let i = 0; i < 9; i++) await key('d', ['control']);
check('ten copies share one stored image', await js(`(() => { const d = JSON.parse(window.__konaiDebug.sceneText()); return d.elements.filter((e) => e.fileId === ${JSON.stringify(dropped.fileId)}).length === 10 && Object.keys(d.files).length === 3; })()`));
// Corner resize keeps the ratio; Shift frees it.
await key('Escape'); await clickAt(300, 300);
const one = (await els()).find((e) => e.id === dropped.id);
const [cx, cy] = [one.x + one.width + v0.scrollX, one.y + one.height + v0.scrollY];
await drag([[cx, cy], [cx + 20, cy], [cx + 40, cy]]);
let r1 = (await els()).find((e) => e.id === dropped.id);
check('corner resize keeps the aspect ratio', Math.abs(r1.width / r1.height - 2) < 0.01 && r1.width > one.width, `${r1.width}x${r1.height}`);
```
（`v0 = await view()` はズームを 100% に戻した直後に取る。Shift 付きドラッグは `drag` に `modifiers: ['shift']` を渡せるよう、`drag(points, modifiers = [])` に引数を足して1件チェックする：`Math.abs(r2.width / r2.height - 2) > 0.1`。）

`ok` 件数とファイル数 3（貼り付け1・ドロップ PNG1・SVG1）の前提は Task 3 のチェック後の状態に合わせて実装者が調整してよい。

- [ ] **Step 2: 失敗を確認** — `npm run smoke` → 新しいチェックが FAIL。

- [ ] **Step 3: main.cjs / preload.cjs を実装** — Interfaces どおり。読めなかったファイルは `items` に入れずエラーダイアログも出さない（ページ側でトースト）。

- [ ] **Step 4: src/app.js を実装**
  - `window` の `dragover` と `drop` で常に `preventDefault()`（ファイルへのページ移動を防ぐ）。キャンバスへの `drop` で `dataTransfer.files` のうち `isImageMime` の物を `importImages(…, ドロップ位置のシーン座標)`。画像が1つも無ければトースト「画像ファイルだけを取り込めます」。
  - `MENU_ACTIONS.insertImage`：`api.openImages()` → `tooLarge` があればトースト、`items` を `importImages(…, null)`。
  - リサイズ：`resize` の pointermove で、選択が画像1つだけ・角ハンドル・`!e.shiftKey` のとき `resizeBoxKeepAspect`、それ以外は今の `resizeBox`。

- [ ] **Step 5: 通過を確認** — `npm test` → 全件 PASS。`npm run smoke` を 3 回続けて実行 → 毎回全チェック ok、終了コード 0。

- [ ] **Step 6: 手で確認**（自動化できないもの） — `npm start` で「画像を挿入…」（Ctrl+I）のダイアログから PNG・JPEG を複数選んで置ける。実際のスクリーンショットを Ctrl+V で貼れる。画像を含む `.konai` を開いた直後に PNG 書き出ししても画像が写る。結果を ledger に書く。

- [ ] **Step 7: コミット**
```bash
git add main.cjs preload.cjs src/app.js scripts/smoke.cjs
git commit -m "feat: drop and menu image import, aspect-preserving image resize"
```
