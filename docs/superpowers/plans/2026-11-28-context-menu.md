# 右クリックメニュー（第1段） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 図形のコピー・切り取り・貼り付け、重なり順、スタイルのコピー／貼り付けを作り、それらと既存の複製・削除・すべて選択をアプリ内の右クリックメニューとキーで使えるようにする。

**Architecture:** 純粋ロジック（重なり順、クリップボードの JSON、スタイルの抜き出しと適用）は `src/core/` の新しい2ファイルに置いてユニットテストする。クリップボードは必ずページの `copy` / `cut` / `paste` イベントを通す：キーは Chromium がそのままイベントにし、メニューの項目は IPC でメインプロセスに `webContents.copy()/cut()/paste()` を頼んで同じイベントを起こす（このリポジトリの Electron 45.5 は、メインプロセスの `clipboard` が非同期の別 API になっていて、`readImage` も無いため使わない）。メニューは `index.html` の `.island` の DOM を1つ置き、`src/contextMenu.js` が開閉とキー操作を受け持つ。

**Tech Stack:** Electron 45、素の ES モジュール、Canvas 2D、`node --test`、スモークテスト `scripts/smoke.cjs`（headless）。

**Spec:** `docs/superpowers/specs/2026-11-28-context-menu-design.md`

## Global Constraints

- メニューの言葉とキー（この順、`──` は区切り）：切り取り Ctrl+X／コピー Ctrl+C／貼り付け Ctrl+V／複製 Ctrl+D／削除 Delete ── 最前面へ Ctrl+Shift+↑／ひとつ前へ Ctrl+↑／ひとつ後ろへ Ctrl+↓／最背面へ Ctrl+Shift+↓ ── スタイルをコピー Ctrl+Alt+C／スタイルを貼り付け Ctrl+Alt+V。何もない所：貼り付け Ctrl+V／すべて選択 Ctrl+A。
- クリップボードの JSON：`{ "type": "konai-draw/clipboard", "version": 1, "elements": [...], "files": {...} }`。
- スタイルの項目：`strokeColor`, `backgroundColor`, `fillStyle`, `strokeWidth`, `strokeStyle`, `roughness`, `rounded`, `opacity`, `fontFamily`。貼るのは要素の種類のスタイルパネルに出る項目（今の `SECTIONS_BY_TYPE`）だけ。
- 図形を変える操作は1回の undo で戻る。何も変わらなければ undo の手を増やさない。
- 既存製品の名称・アイコン・文言・コードを流用しない。対象外：PNG としてコピー、反転、グループ化、ロック、リンク、グリッド、背景色、外の文字の貼り付け。
- 画面の文言は日本語。

## Review Focus

1. 文字の編集中や透明度スライダーにフォーカスがあるときの Ctrl+C / X / V は文字の操作のまま（Task 2 のスモーク「typing keeps its own copy and paste」）。
2. 何も選んでいないときの Ctrl+C は、クリップボードを空の図形で上書きしない（Task 2 のスモーク「copy with nothing selected leaves the clipboard alone」）。
3. 外をクリックしてメニューを閉じたとき、そのクリックで選択が外れたり描き始めたりしない（Task 3 のスモーク「closing click does nothing else」）。
4. 画面の右下の端で右クリックしても、メニュー全体が画面内に出る（Task 3 のスモーク「menu stays on screen at the corner」）。
5. 壊れた・他所の JSON（`{"type":"konai-draw/clipboard","elements":"x"}`、ふつうの文字）を貼っても落ちず、何もしない（Task 1 のユニットテスト）。

---

### Task 1: 純粋ロジック（重なり順・クリップボード・スタイル）

**Files:**
- Create: `src/core/order.js`, `src/core/clipboard.js`
- Modify: `src/core/elements.js`（`STYLE_SECTIONS` を `app.js` の `SECTIONS_BY_TYPE` から移す）, `src/app.js`（`SECTIONS_BY_TYPE` を import に置き換える）
- Test: `tests/order.test.js`, `tests/clipboard.test.js`

**Interfaces:**
- Produces（`src/core/elements.js`）：`STYLE_SECTIONS: { [type]: string[] }`（今の `SECTIONS_BY_TYPE` と同じ中身）。
- Produces（`src/core/order.js`）：`bringToFront(elements, ids: Set<string>)`, `sendToBack(elements, ids)`, `bringForward(elements, ids)`, `sendBackward(elements, ids)` → 新しい配列。`canRaise(elements, ids): boolean`（選択がすでに末尾にかたまっていなければ true）, `canLower(elements, ids): boolean`。
- Produces（`src/core/clipboard.js`）：
  - `CLIPBOARD_TYPE = 'konai-draw/clipboard'`
  - `makeClipboard(elements, files): string` — 上の JSON。`files` は `pruneFiles` で使う分だけ。
  - `readClipboard(text): { elements, files } | null` — 型が違う・壊れている・要素が0個なら null。要素と画像は `parse` と同じ検査を通す（`parse(JSON.stringify({ type: FILE_TYPE, elements, files }))` を再利用してよい）。
  - `placePasted(elements, [cx, cy], rng = Math.random): elements` — 全体の外枠（`unionBounds`）の中心を `(cx, cy)` に合わせ、各要素に新しい `id` / `seed`。
  - `pickStyle(el): object` — Global Constraints の項目のうち `el` が持つもの。
  - `applyStyleTo(el, style): el` — `STYLE_SECTIONS[el.type]` にあり `style` にもある項目だけを上書き。変わらなければ同じオブジェクトを返す。

- [ ] **Step 1: 失敗するテストを書く**

`tests/order.test.js`（要素は `{ id }` だけで足りる。`ids = (s) => new Set(s.split(''))`、`order = (els) => els.map((e) => e.id).join('')`）:
```js
const els = 'abcde'.split('').map((id) => ({ id }));
test('bring to front keeps the picked ones in order', () => assert.equal(order(bringToFront(els, ids('bd'))), 'acebd'));
test('send to back keeps the picked ones in order', () => assert.equal(order(sendToBack(els, ids('bd'))), 'bdace'));
test('forward moves each picked one above its next neighbour', () => assert.equal(order(bringForward(els, ids('bd'))), 'acbed'));
test('forward leaves a block already on top alone', () => assert.equal(order(bringForward(els, ids('de'))), 'abcde'));
test('backward moves each picked one below its previous neighbour', () => assert.equal(order(sendBackward(els, ids('bd'))), 'badce'));
test('backward leaves a block already at the bottom alone', () => assert.equal(order(sendBackward(els, ids('ab'))), 'abcde'));
test('can raise / lower', () => {
  assert.equal(canRaise(els, ids('de')), false); assert.equal(canRaise(els, ids('ce')), true);
  assert.equal(canLower(els, ids('ab')), false); assert.equal(canLower(els, ids('ac')), true);
});
```

`tests/clipboard.test.js`:
```js
test('clipboard round-trips elements and only the pictures they use', () => {
  const rect = sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 50, 40);
  const img = createImageElement('f1', 10, 10, 20, 20);
  const files = { f1: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, f2: { mimeType: 'image/png', dataURL: 'data:image/png;base64,BB==' } };
  const text = makeClipboard([rect, img], files);
  assert.equal(JSON.parse(text).type, 'konai-draw/clipboard');
  assert.deepEqual(Object.keys(JSON.parse(text).files), ['f1']);
  const back = readClipboard(text);
  assert.deepEqual(back.elements, [rect, img]); assert.deepEqual(Object.keys(back.files), ['f1']);
});
test('foreign or broken clipboard text reads as null', () => {
  for (const t of ['', 'hello', '{"type":"konai-draw","elements":[]}', '{"type":"konai-draw/clipboard","elements":"x"}', '{"type":"konai-draw/clipboard","elements":[{"type":"blob"}]}']) assert.equal(readClipboard(t), null, t);
});
test('pasted elements are centred on the point with fresh ids and seeds', () => {
  const a = sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 40, 20);
  const [p] = placePasted([a], [100, 100]);
  assert.deepEqual([p.x, p.y, p.width, p.height], [80, 90, 40, 20]);
  assert.notEqual(p.id, a.id); assert.notEqual(p.seed, a.seed);
});
test('style picks only style fields and applies only what the type shows', () => {
  const rect = { ...createElement('rectangle', 0, 0, { strokeColor: '#e03131', backgroundColor: '#a5d8ff', strokeWidth: 4, rounded: true }) };
  const style = pickStyle(rect);
  assert.equal(style.x, undefined); assert.equal(style.strokeColor, '#e03131'); assert.equal(style.fontFamily, undefined);
  const text = { ...createElement('text', 0, 0), fontFamily: 'yomogi' };
  const t2 = applyStyleTo(text, { ...style, fontFamily: 'zen-kurenaido' });
  assert.equal(t2.strokeColor, '#e03131'); assert.equal(t2.backgroundColor, text.backgroundColor); assert.equal(t2.fontFamily, 'zen-kurenaido');
  assert.equal(applyStyleTo(text, pickStyle(text)), text);
  const line = applyStyleTo(createElement('line', 0, 0), style);
  assert.equal(line.strokeWidth, 4); assert.equal(line.rounded, undefined);
});
```

- [ ] **Step 2: 失敗を確かめる** — Run: `npm test` / Expected: FAIL（`order.js` / `clipboard.js` が無い）

- [ ] **Step 3: 実装** — Interfaces の通り。`bringForward` は末尾から先頭へ走査し、選ばれた要素の直後が選ばれていない要素なら入れ替える（`sendBackward` はその逆向き）。`STYLE_SECTIONS` を移したら `app.js` の参照を置き換える。

- [ ] **Step 4: 通ることを確かめる** — Run: `npm test` / Expected: 全件 PASS

- [ ] **Step 5: Commit** — `feat: stacking order, clipboard format and style copy logic`

---

### Task 2: 操作とキー（コピー・切り取り・貼り付け・重なり順・スタイル）

**Files:**
- Modify: `src/app.js`, `main.cjs`, `preload.cjs`, `README.md`
- Test: `scripts/smoke.cjs`（`draw` ステップの最後の「Last edit」の前に足す）

**Interfaces:**
- Consumes: Task 1 の全部。
- Produces（`src/app.js`、Task 3 が呼ぶ）：
  - `copySelected()`, `cutSelected()`, `pasteAt(point: [x, y] | null)` — どれも `api.editCommand('copy' | 'cut' | 'paste')` を呼び、実際の処理は `copy` / `cut` / `paste` イベントの受け手が行う。`pasteAt` は次の `paste` イベントで使う位置を覚えてから呼ぶ。
  - `reorder(fn)`（`fn` は Task 1 の4関数のどれか）、`copyStyle(el | null)`（null なら選択の中で一番上）、`pasteStyle()`、`duplicateSelected()`, `deleteSelected()`, `selectAll()`（今の Ctrl+A の中身を関数にしたもの）。
  - `state.copiedStyle: object | null`。
  - `canPaste(): Promise<boolean>` — `navigator.clipboard.read()` で `text/plain` が `readClipboard` で読めるか、`image/*` があれば true。読めなかったら（例外）true。
- Produces（`preload.cjs`）：`editCommand(name)` → `ipcRenderer.send('edit-command', name)`。`main.cjs` は `'copy' | 'cut' | 'paste'` のときだけ `event.sender[name]()` を呼ぶ。

- [ ] **Step 1: 失敗するスモークテストを書く**

`scripts/smoke.cjs` の `draw` ステップに、新しい図形を3つ（重ねて）描いてから確かめる。`ids = () => (await els()).map((e) => e.id)` の順で重なりを見る。チェック名と中身：
- `copy then paste adds a copy under the mouse`：1つ選んで `key('c', ['control'])`、マウスを (700, 650) に動かして `key('v', ['control'])` → 要素が1つ増え、新しい要素が選ばれ、外枠の中心が `toScene` で (700, 650) の点（±1）。`key('z', ['control'])` で増えた分が消える。
- `cut removes and paste brings it back`：`key('x', ['control'])` で1つ減り、`key('v', ['control'])` で戻り、undo 2回で元の id の並び。
- `copy with nothing selected leaves the clipboard alone`：Escape で選択を外して Ctrl+C → Ctrl+V で前にコピーした物が貼られる。
- `pasted image survives a new drawing`：画像を選んで Ctrl+C、`wc.send('menu', 'new')`（`msgResponse` を「破棄」に当たる値にする。今の `confirm-discard` の答えの並びを読んで決める）→ Ctrl+V で画像要素が1つ、`images.get(fileId)` が出る。（このチェックが `draw` ステップの残りの数え方を崩すなら、`restore` ステップの最後に置く）
- `stacking keys`：3つ重ねた一番下を選び `key('Up', ['control', 'shift'])` で末尾へ、`key('Down', ['control'])` で1つ下へ、`key('Down', ['control', 'shift'])` で先頭へ、`key('Up', ['control'])` で1つ上へ。それぞれ並びを確かめ、1回の undo で直前の並び。一番上の要素で `Ctrl+Shift+↑` を押しても undo の手が増えない（`history.canUndo` の前後ではなく、undo 1回で並びが変わることで見る）。
- `style copy and paste`：赤・太い四角を選んで `key('c', ['control', 'alt'])`、楕円と文字を選んで `key('v', ['control', 'alt'])` → 楕円の `strokeColor` と `strokeWidth` が同じ、文字は `strokeColor` だけ同じでフォントそのまま。undo 1回で両方戻る。`state.currentStyle.strokeColor` も赤。
- `typing keeps its own copy and paste`：文字の編集中に Ctrl+A・Ctrl+C・Ctrl+V しても要素の数が変わらない。

`key` は今の関数のまま（`keyCode` に `'Up'` / `'Down'` を渡せる）。

- [ ] **Step 2: 失敗を確かめる** — Run: `npm run smoke` / Expected: 上のチェックが FAIL

- [ ] **Step 3: 実装**
  - `copy` / `cut` イベント（`document`）：入力欄・編集中・選択なしなら何もしない（`preventDefault` もしない）。それ以外は `e.clipboardData.setData('text/plain', makeClipboard(selected(), images.files()))`、`preventDefault`。`cut` はそのあと `deleteSelected()`。
  - `paste` イベント：今の画像の処理の前に、`text/plain` を `readClipboard` で読めたら `placePasted` して追加・選択・ツールを選択に・`commit()`・`images.add` で `files` を置き場へ・`fixTextSizes()` の流れ（文字のフォントを待つ処理は今の `loadTextFonts` / `refitText` を使う）。位置は `pasteAt` が覚えた点、無ければマウスの最後の位置（キャンバスの `pointermove` で常に覚える。キャンバスの外に出たら（`pointerleave`）忘れる）、無ければ画面の中央。画像の貼り付けも同じ位置を使う（`importImages` の `center`）。
  - キー：`mod && key === 'c' && e.altKey` → `copyStyle(null)`、`… 'v' && e.altKey` → `pasteStyle()`（どちらも `preventDefault`）。`mod && (ArrowUp | ArrowDown)` → Shift の有無で4関数。どれも「Ctrl 付きはメニューに任せる」分岐より前に置く。Ctrl+C / X / V はキーでは扱わない（イベントに任せる）。
  - `pasteStyle`：`applyStyleTo` を選んだ要素に。`fontFamily` が変わった文字は `measureText` で測り直す（`applyFont` と同じ）。`currentStyle` に `fontFamily` 以外を、`currentFont` に `fontFamily` を入れて `savePrefs()`。
  - `reorder`：並びが変わったときだけ `setElements` + `commit()`。
  - README の「操作」の表に：切り取り / コピー / 貼り付け Ctrl+X / Ctrl+C / Ctrl+V、ひとつ前へ / ひとつ後ろへ Ctrl+↑ / Ctrl+↓、最前面へ / 最背面へ Ctrl+Shift+↑ / Ctrl+Shift+↓、スタイルのコピー / 貼り付け Ctrl+Alt+C / Ctrl+Alt+V、右クリックでメニュー。画像の行の「貼り付け Ctrl+V」はそのまま。

- [ ] **Step 4: 通ることを確かめる** — Run: `sh -c 'npm test && npm run smoke'` / Expected: 全件 ok、`PROBLEMS []`

- [ ] **Step 5: Commit** — `feat: copy, cut and paste shapes, stacking order and style copy from the keyboard`

---

### Task 3: 右クリックメニュー

**Files:**
- Create: `src/contextMenu.js`
- Modify: `src/index.html`（`<div id="context-menu" class="island" role="menu" hidden>`）, `src/style.css`, `src/app.js`
- Test: `scripts/smoke.cjs`

**Interfaces:**
- Consumes: Task 2 の関数と `canPaste`。
- Produces（`src/contextMenu.js`）：`createContextMenu(root: HTMLElement, { onClose })` → `{ open(items, clientX, clientY), close(), isOpen() }`。`items` は `{ id, label, keys, enabled, run }` か `'separator'` の配列。各項目は `<button role="menuitem" data-item="<id>">` に `label` と `<kbd>`、押せないときは `aria-disabled="true"`。

項目の `id`：`cut`, `copy`, `paste`, `duplicate`, `delete`, `front`, `forward`, `backward`, `back`, `copyStyle`, `pasteStyle`, `selectAll`。

- [ ] **Step 1: 失敗するスモークテストを書く**

右クリックは `wc.sendInputEvent({ type: 'mouseDown' / 'mouseUp', button: 'right', … })`。項目は `document.querySelector('#context-menu [data-item=…]')` を `click()`。チェック：
- `right-click on an unselected shape selects it and opens the object menu`：項目の id の並びが Global Constraints の順。
- `right-click inside a selection keeps it`：2つ選んで一方を右クリック → `selectedIds.size === 2`。
- `right-click on empty canvas clears the selection and offers paste and select all`。
- `menu items do the same as the keys`：コピー → 何もない所で右クリック → 貼り付けで、右クリックした点に中心が来る。最前面へ、スタイルをコピー／貼り付け、削除、すべて選択を1つずつ。
- `topmost shape cannot be raised`：`front` と `forward` が `aria-disabled="true"`。スタイルをまだコピーしていない新しい起動では `pasteStyle` が押せない（Task 2 のチェックより前に置くか、`state.copiedStyle = null` に戻してから）。
- `menu closes with Escape and an outside click; closing click does nothing else`：外を左クリックして閉じた後も選択がそのまま、要素の数もそのまま。
- `menu stays on screen at the corner`：(1275, 795) で右クリック → `getBoundingClientRect()` の right ≤ `innerWidth`、bottom ≤ `innerHeight`。
- `arrow keys move between enabled items and Enter runs one`：↓ で最初の押せる項目にフォーカス、押せない項目は飛ばす、Enter で実行。

- [ ] **Step 2: 失敗を確かめる** — Run: `npm run smoke` / Expected: 上のチェックが FAIL

- [ ] **Step 3: 実装**
  - `canvas` の `contextmenu`：`preventDefault`。`pointerdown` の `button === 2`：`editing` か `action` があれば何もしない。当たった要素が未選択ならそれだけを選ぶ。何もない所なら選択を外す。`await canPaste()` のあとで項目を作って `open`。
  - メニューを開いている間：`window` の `pointerdown`（capture）でメニューの外なら閉じて、そのイベントを止める（`stopPropagation` と `preventDefault`）。ただし右ボタンなら閉じたあとでその位置の新しいメニューを出す。`wheel`, `resize`, `blur` で閉じる。キーは `contextMenu.js` が受けて、`keydown` をキャンバスへ渡さない（app.js の keydown の先頭で `menu.isOpen()` なら return）。
  - 位置：`clientX/Y` に左上、はみ出す分を左・上にずらす（0 未満にはしない）。
  - 見た目：今の `.island`、項目は左に言葉、右に `<kbd>`（`--muted` の色）。押せない項目は薄い色、`cursor: default`。
  - 項目の `run` は先にメニューを閉じてから呼ぶ。貼り付けは `pasteAt(右クリックした点のシーン座標)`。スタイルをコピーは右クリックした要素から（`copyStyle(hit)`）。

- [ ] **Step 4: 通ることを確かめる** — Run: `sh -c 'npm test && npm run smoke'` / Expected: 全件 ok、`PROBLEMS []`

- [ ] **Step 5: Commit** — `feat: right-click menu for editing, stacking and style copy`
