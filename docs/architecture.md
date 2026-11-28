# konai-draw アーキテクチャ設計書

- 対象バージョン：0.1.0
- 作成日：2026-11-27
- 対象ブランチ：`feature/draw-commonWork`

## 1. 概要

konai-draw は、手書き風の見た目で図やメモを描けるデスクトップアプリです。サーバーもアカウントも使わず、すべてをローカルで処理します。

設計方針は次の4つです。

1. **ローカルで完結する**：通信は行わず、データは利用者のファイルとアプリのユーザーデータ領域だけに置く。
2. **依存を減らす**：実行時の依存は rough.js だけ。フレームワークもビルド工程も使わない。
3. **ロジックと画面を分ける**：DOM に依存しない純粋なロジックを `src/core/` に集め、Node.js だけでテストできるようにする。
4. **安全な既定値を使う**：Electron の sandbox と contextIsolation を有効にし、画面側に渡す API を最小限にする。

## 2. 技術スタック

### 2.1 全体

| 項目 | 内容 |
|---|---|
| アプリ種別 | デスクトップアプリ |
| 実行環境 | Electron（Chromium ＋ Node.js） |
| 言語 | JavaScript（ES2022 以降）。TypeScript は使っていない |
| ビルド・バンドラ | なし（ソースをそのまま読み込む） |
| パッケージ管理 | npm（`package-lock.json`） |
| ライセンス | MIT |

### 2.2 ランタイムと依存パッケージ

| 区分 | 技術 | バージョン | 用途 |
|---|---|---|---|
| ランタイム | Node.js | 20 以上（開発環境は 22.21.1） | 開発ツールとテストの実行 |
| デスクトップ基盤 | Electron | ^45.0.0（インストール済みは 45.5.0） | ウィンドウ、メニュー、ダイアログ、ファイル入出力 |
| 描画ライブラリ | rough.js | ^4.6.6 | 手書き風の線と塗り |

rough.js が内部で使うパッケージは hachure-fill、path-data-parser、points-on-curve、points-on-path です。

### 2.3 フロントエンド

| 項目 | 内容 |
|---|---|
| UI フレームワーク | なし（Vanilla JS で DOM を直接操作） |
| 描画 | HTML5 Canvas 2D API ＋ rough.js |
| スタイル | 素の CSS（`src/style.css`） |
| アイコン | HTML に直接書いた SVG |
| 文字入力 | キャンバスの上に重ねた `<textarea>` |
| フォント | システムの手書き風フォント（Comic Sans MS、Chalkboard SE、Segoe Print、Comic Neue、cursive） |

### 2.4 テスト

| 種類 | 技術 | コマンド |
|---|---|---|
| ユニットテスト | Node.js 組み込みのテストランナー（`node:test`、`node:assert/strict`） | `npm test` |
| スモークテスト（E2E） | Electron をヘッドレスで実行（`--ozone-platform=headless`） | `npm run smoke` |

Lint、フォーマッタ、CI はまだ用意していません。

## 3. システム構成

### 3.1 プロセス構成

```mermaid
flowchart LR
  subgraph Main["Main プロセス（Node.js）"]
    M[main.cjs<br/>ウィンドウ・メニュー・IPC]
    FS[(ファイルシステム)]
    M --> FS
  end
  subgraph Renderer["Renderer プロセス（Chromium, sandbox）"]
    P[preload.cjs<br/>window.konai]
    A[app.js<br/>状態・ツール・UI]
    R[render.js<br/>描画]
    C[core/*<br/>純粋ロジック]
    RJ[rough.js]
    A --> R
    A --> C
    R --> C
    R --> RJ
    A --> P
  end
  P <-- IPC --> M
```

### 3.2 ファイル構成と責務

| 層 | ファイル | 形式 | 責務 |
|---|---|---|---|
| Main | `main.cjs` | CommonJS | ウィンドウ生成、メニュー、ファイルダイアログ、ファイルの読み書き、閉じる前の保存 |
| Preload | `preload.cjs` | CommonJS | `contextBridge` で `window.konai` API を公開する |
| UI | `src/app.js` | ES Modules | アプリの状態、ツール、ポインタ・キーボード操作、スタイルパネル、自動保存のタイミング |
| 描画 | `src/render.js` | ES Modules | シーン、選択枠、ハンドルの描画。アプリの状態は持たない |
| コア | `src/core/elements.js` | ES Modules | 要素モデル（生成、ドラッグでのサイズ決定、外接矩形、文字の配置） |
| コア | `src/core/hit.js` | ES Modules | 当たり判定、範囲選択、ハンドル、移動、リサイズ |
| コア | `src/core/history.js` | ES Modules | 元に戻す・やり直し（スナップショット方式） |
| コア | `src/core/scene.js` | ES Modules | ファイル形式の書き出し（serialize）と読み込み・検証（parse） |
| コア | `src/core/view.js` | ES Modules | 表示変換（ズーム、スクロール、座標変換） |
| 画面 | `src/index.html`、`src/style.css` | — | ツールバー、スタイルパネル、キャンバス |

### 3.3 モジュールの依存関係

```mermaid
flowchart TD
  app[app.js] --> render[render.js]
  app --> elements[core/elements.js]
  app --> hit[core/hit.js]
  app --> history[core/history.js]
  app --> scene[core/scene.js]
  app --> view[core/view.js]
  app --> rough[rough.js]
  render --> elements
  render --> hit
  hit --> elements
  scene --> elements
  scene --> view
```

依存の向きのルールは次のとおりです。

- `core/` は DOM、Electron、rough.js のどれにも依存しない。
- `render.js` は Canvas のコンテキストを受け取って描くだけで、アプリの状態を持たない。
- アプリの状態を書き換えるのは `app.js` だけ。

## 4. データモデル

### 4.1 要素

要素の型は `rectangle`、`diamond`、`ellipse`、`line`、`arrow`、`freedraw`、`text` の7種類です。

| 区分 | 主なフィールド |
|---|---|
| 共通 | `id`、`type`、`x`、`y`、`width`、`height`、`angle`、`seed` |
| スタイル | `strokeColor`、`backgroundColor`、`fillStyle`（hachure / cross-hatch / solid）、`strokeWidth`、`strokeStyle`（solid / dashed / dotted）、`roughness`、`rounded`、`opacity` |
| 線・矢印・ペン | `points`（要素の原点からの相対座標）。矢印は `endArrowhead` も持つ |
| 文字 | `text`、`fontSize`、`textAlign` |

- `seed` は rough.js の揺れを決める乱数の種です。同じ値なら何度描いても同じ線になります。
- 要素は**書き換えず、新しいオブジェクトに置き換えます**。描画キャッシュ（`WeakMap`）はこの前提で動きます。

### 4.2 アプリの状態（`app.js`）

| フィールド | 内容 |
|---|---|
| `elements` | 要素の配列（後ろにあるものほど手前に描く） |
| `selectedIds` | 選択中の要素の ID（Set） |
| `tool` | 選択中のツール |
| `view` | `zoom`、`scrollX`、`scrollY` |
| `background` | キャンバスの背景色 |
| `currentStyle` | 次に描く図形のスタイル |
| `filePath` | 開いているファイルのパス |
| `dirty` | 保存していない変更があるか |

### 4.3 ファイル形式（`.konai`）

```json
{
  "type": "konai-draw",
  "version": 1,
  "elements": [ … ],
  "appState": { "viewBackgroundColor": "#ffffff", "zoom": 1, "scrollX": 0, "scrollY": 0 }
}
```

`parse` は次のように壊れた入力に強く作ってあります。

- JSON でないもの、`type` が違うもの、`elements` が配列でないものは、例外を投げずに `{ ok: false, error }` を返す。
- 不正な要素は捨て、足りないスタイルは既定値で埋める。
- `zoom` は `clampZoom` で 0.1〜30 に収める。

### 4.4 保存場所

| 対象 | 場所 | 書き込み方 |
|---|---|---|
| 作品ファイル | ユーザーが選んだパス | ダイアログで選んだパスにだけ書く |
| 自動保存 | `userData/autosave.konai` | 一時ファイルに書いてから rename する（途中で落ちても壊れない） |
| 設定 | `userData/prefs.json` | うまくいかなくても無視する |

## 5. 主な処理の流れ

### 5.1 描画

1. 状態が変わると `requestDraw()` を呼ぶ。
2. `requestAnimationFrame` で 1 フレームに 1 回にまとめ、`drawScene()` を呼ぶ。
3. `drawScene()` は `devicePixelRatio` と `view` から変換行列を作り、要素、選択枠、ハンドル、範囲選択の枠の順に描く。
4. rough.js の描画データは要素オブジェクトごとに `WeakMap` にキャッシュし、要素が置き換わったときだけ作り直す。

### 5.2 座標変換

```
screen = (scene + scroll) * zoom
scene  = screen / zoom - scroll
```

`zoomAt` はカーソル位置が動かないようにスクロール量を直します。

### 5.3 編集と履歴

```mermaid
sequenceDiagram
  participant U as 利用者
  participant A as app.js
  participant H as history
  participant M as main.cjs
  U->>A: ポインタ操作 / キー操作
  A->>A: state.elements を新しい配列に置き換え
  A->>A: requestDraw()
  U->>A: 操作を終える（pointerup など）
  A->>H: commit(elements)
  A->>A: dirty = true、タイトル更新
  A->>A: 1 秒のデバウンス
  A->>M: autosave(text)
  M->>M: tmp に書いて rename
```

- 履歴は要素配列を JSON にしたスナップショットで持ち、最大 200 件です。内容が同じなら記録しません。
- 矢印キーでの移動は、キーを離したときにまとめて 1 件として記録します。

### 5.4 ファイル操作（IPC）

| チャネル | 方向 | 種類 | 内容 |
|---|---|---|---|
| `open-file` | Renderer → Main | invoke | 開くダイアログを出し、`{ path, text }` を返す |
| `save-file` | Renderer → Main | invoke | 許可済みのパスなら上書きし、それ以外なら保存ダイアログを出す |
| `export-png` | Renderer → Main | invoke | PNG の data URL を受け取り、デコードして保存する |
| `autosave` / `load-autosave` | Renderer → Main | invoke | 自動保存の書き込み・読み込み |
| `load-prefs` / `save-prefs` | Renderer → Main | invoke | 設定の読み書き |
| `confirm-discard` | Renderer → Main | invoke | 未保存の確認。`save` / `discard` / `cancel` を返す |
| `set-title` | Renderer → Main | send | ウィンドウタイトルを変える（200 文字まで） |
| `menu` | Main → Renderer | send | メニューで選んだ操作を伝える |
| `flush` / `flushed` | Main ⇄ Renderer | send | 閉じる前の保存の依頼と完了通知 |

### 5.5 起動と終了

```mermaid
sequenceDiagram
  participant M as main.cjs
  participant A as app.js
  M->>M: メニュー設定、ウィンドウ生成
  M->>A: index.html を読み込む
  A->>M: loadPrefs()
  A->>A: 設定のスタイルを parse で検証してから使う
  A->>M: loadAutosave()
  A->>A: 前回の内容を戻す（中身があれば dirty = true）
  Note over M,A: --- 終了時 ---
  M->>M: close を一度止める
  M->>A: flush
  A->>A: 操作の途中なら終わらせ、文字入力を確定
  A->>M: autosave(text)
  A->>M: flushed
  M->>M: ウィンドウを閉じる（2 秒で打ち切り）
```

## 6. セキュリティ

| 対策 | 内容 |
|---|---|
| プロセスの分離 | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true` |
| 公開する API | preload で決めた関数だけを `window.konai` として公開する |
| CSP | `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:` |
| 画面遷移 | `will-navigate` を止め、`setWindowOpenHandler` は常に deny |
| 書き込み先の制限 | 上書きできるのは、ユーザーがダイアログで選んだパス（`approvedPaths`）だけ |
| 入力の確認 | IPC の引数は型を確認する。PNG は `data:image/png;base64,` で始まるものだけ受け付ける |
| 読み込むデータ | ファイル、自動保存、設定はどれも `parse` を通し、不正な値を捨てる |

## 7. テスト

| 種類 | 対象 | 方法 |
|---|---|---|
| ユニットテスト | `core/` の5つのモジュール | `tests/*.test.js` を `node --test` で実行する。DOM は使わない |
| スモークテスト | 実際のアプリ | `scripts/run-smoke.mjs` が使い捨てのプロファイルを作り、`scripts/smoke.cjs` を「draw」「restore」の2段階でヘッドレス実行する。描いた内容が自動保存から戻るかを確かめる |

スモークテストは `window.__konaiDebug`（`state` と `history`）から状態を読みます。

## 8. 拡張の予定

| 機能 | 状態 | 資料 |
|---|---|---|
| 画像の読み込み（`image` 要素型、`fileId`、PNG / JPEG / SVG / GIF / WebP） | 設計と計画ができていて、まだ実装していない | `docs/superpowers/specs/2026-11-27-image-import-design.md`、`docs/superpowers/plans/2026-11-27-image-import.md` |

## 9. 課題と制約

- 履歴は配列全体のスナップショットなので、要素が増えるほどメモリと JSON 化の時間が増える。
- `app.js`（約 750 行）に UI の責務が集まっている。機能が増えたら、ツールごとやパネルごとに分けることを考える。
- Lint、フォーマッタ、CI がない。
- フォントは OS に入っているものに頼るので、環境によって見た目が変わる。
- 配布用のパッケージ化（electron-builder など）はまだ用意していない。

## 10. 規模（2026-11-27 時点）

| ファイル | 行数 |
|---|---|
| `src/app.js` | 750 |
| `src/render.js` | 201 |
| `src/core/*.js` | 447 |
| `main.cjs` ＋ `preload.cjs` | 222 |
| `scripts/*` | 183 |
| 合計 | 約 1,800 |
