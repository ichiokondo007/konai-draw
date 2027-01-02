# konai-draw アーキテクチャ設計書

- 対象バージョン：0.9.14
- 作成日：2026-11-27（機能を足すたびに更新。数字は 2026-12-29 に数え直し）
- 対象ブランチ：`main`

## 1. 概要

konai-draw は、手書き風の見た目で図やメモを描けるデスクトップアプリです。サーバーもアカウントも使わず、すべてをローカルで処理します。

設計方針は次の5つです。

1. **ローカルで完結する**：通信は行わず、データは利用者のファイルとアプリのユーザーデータ領域だけに置く。
2. **依存を減らす**：実行時の依存は rough.js と手書き風フォント3つだけ。フレームワークは使わず、ビルドは esbuild で1つにまとめるだけにする。
3. **ロジックと画面を分ける**：DOM に依存しない純粋なロジックを `src/core/` に集め、Node.js だけでテストできるようにする。
4. **型をコンパイラに確かめさせる**：TypeScript（`strict`）で書き、要素は `type` で見分ける共用体で表す。外から来るデータ（ファイル、IPC、クリップボード）は `unknown` で受けて検査関数で絞る。
5. **安全な既定値を使う**：Electron の sandbox と contextIsolation を有効にし、画面側に渡す API を最小限にする。

## 2. 技術スタック

### 2.1 全体

| 項目 | 内容 |
|---|---|
| アプリ種別 | デスクトップアプリ |
| 実行環境 | Electron（Chromium ＋ Node.js） |
| 言語 | TypeScript（`strict`、`erasableSyntaxOnly`）。確認用スクリプト（`scripts/`）だけは JavaScript |
| ビルド・バンドラ | esbuild（`scripts/build.mjs`）。`out/app.js`、`out/main.cjs`、`out/preload.cjs` を作る。`out/` は Git に入れない |
| 型の検査 | `tsc --noEmit`（`npm run typecheck`）。設定は `tsconfig.json`（core とテスト）、`tsconfig.renderer.json`（画面側、DOM あり）、`tsconfig.main.json`（メインプロセス側、DOM なし）の3つ |
| パッケージ管理 | npm（`package-lock.json`） |
| ライセンス | MIT |

### 2.2 ランタイムと依存パッケージ

| 区分 | 技術 | バージョン | 用途 |
|---|---|---|---|
| ランタイム | Node.js | 22.18 以上（`engines`。開発環境は 22.21.1） | ビルド、型の検査、テストの実行。`.ts` をそのまま実行できる版が必要 |
| デスクトップ基盤 | Electron | ^45.8.2（インストール済みは 45.8.2） | ウィンドウ、メニュー、ダイアログ、ファイル入出力 |
| 描画ライブラリ | rough.js | ^4.6.6 | 手書き風の線と塗り。`out/app.js` に含めてまとめる |
| 自動レイアウト | @dagrejs/dagre（＋ @dagrejs/graphlib） | 3.1.4（版を固定。graphlib は 4.0.8） | 箱を段に並べる計算。`core/autoLayout.ts` だけが使い、`out/app.js` と `out/mcp.cjs` に含めてまとめる（`devDependencies`） |
| フォント | @fontsource/yusei-magic、@fontsource/yomogi、@fontsource/zen-kurenaido | ^5.3.0、^5.3.0、^5.3.1 | 文字の手書き風フォント。`src/index.html` が `node_modules/@fontsource/…` の CSS を読む |
| 開発用 | typescript、esbuild、@types/node、electron-builder、@electron/asar | ^7.0.2、^0.28.2、^22.20.7、^26.18.0、^4.3.4 | 型の検査、ビルド、パッケージ作成と確認 |

rough.js が内部で使うパッケージは hachure-fill、path-data-parser、points-on-curve、points-on-path です。rough.js は `out/app.js` に含まれるので実行時に `node_modules/roughjs` は読みませんが、パッケージ確認で使うため `dependencies` に残しています。

### 2.3 フロントエンド

| 項目 | 内容 |
|---|---|
| UI フレームワーク | なし（TypeScript で DOM を直接操作） |
| 描画 | HTML5 Canvas 2D API ＋ rough.js |
| スタイル | 素の CSS（`src/style.css`） |
| アイコン | HTML に直接書いた SVG |
| 文字入力 | キャンバスの上に重ねた `<textarea>` |
| フォント | 同梱の手書き風フォント：konai-font（既定。英数字 Excalifont ＋ 日本語 Xiaolai）・ペン字（Klee One）・Yusei Magic・Yomogi・Zen Kurenaido（`src/core/fonts.ts`）。Excalifont と Xiaolai は Excalidraw の分割 woff2 を `src/assets/fonts/excalifont/`・`src/assets/fonts/xiaolai/`（205 ファイル、約 13MB、必要な範囲だけ読み込む）に同梱（unicode-range 付きの CSS）、ほかは Fontsource |

### 2.4 テスト

| 種類 | 技術 | コマンド |
|---|---|---|
| 型の検査 | `tsc --noEmit`（3つの設定） | `npm run typecheck`（`npm test` の最初にも実行） |
| ユニットテスト | Node.js 組み込みのテストランナー（`node:test`、`node:assert/strict`）。`.ts` をそのまま実行 | `npm test` |
| スモークテスト（E2E） | Electron をヘッドレスで実行（`--ozone-platform=headless`） | `npm run smoke` |
| パッケージ確認 | `dist/linux-unpacked` の中身と、ヘッドレスでの起動・フォントの読み込み | `npm run check-package` |

Lint とフォーマッタはまだ用意していません。CI（GitHub Actions）は 5.30 を参照（ユニットテスト・MCP の確認・AI チャットの確認を Windows・Linux・macOS で、スモークテストを Windows・Linux で）。

## 3. システム構成

### 3.1 プロセス構成

```mermaid
flowchart LR
  subgraph Main["Main プロセス（Node.js）"]
    M[src/main/main.ts → out/main.cjs<br/>ウィンドウ・メニュー・IPC]
    FS[(ファイルシステム)]
    M --> FS
  end
  subgraph Renderer["Renderer プロセス（Chromium, sandbox）"]
    P[src/main/preload.ts → out/preload.cjs<br/>window.konai]
    subgraph Bundle["out/app.js（esbuild で1つにまとめる）"]
      A[app.ts<br/>入口・起動処理]
      E[editor/*.ts<br/>状態・ツール・UI]
      R[render.ts<br/>描画]
      U[contextMenu.ts・imageStore.ts・importImage.ts]
      C[core/*.ts<br/>純粋ロジック]
      RJ[rough.js]
    end
    A --> E
    E --> R
    E --> U
    E --> C
    R --> C
    E --> RJ
    E --> P
  end
  P <-- IPC --> M
```

### 3.2 ファイル構成と責務

| 層 | ファイル | 出力 | 責務 |
|---|---|---|---|
| Main | `src/main/main.ts` | `out/main.cjs`（CommonJS） | ウィンドウ生成、メニュー、ファイル・画像のダイアログ、ファイルの読み書き、自動保存、閉じる前の保存 |
| Main | `src/main/library.ts` | `out/main.cjs` に含む | 素材ライブラリの IPC（`library-*`）。ルートの選択と保存、フォルダの一覧、ルート全体の検索、サムネイルとそのキャッシュ、画像の読み込み、`konai-library.json` の保存。パスはどれも `normalizeRelPath` と `fs.realpath` でルートの中か確かめる |
| Main | `src/main/templates.ts` | `out/main.cjs` に含む | テンプレートの IPC（`templates-*`）。自分のフォルダの読み書き、開いている図のフォルダの `konai-draw.templates/` を読む、読み込み、フォルダへの書き出し。id はファイル名として確かめる |
| Main | `src/main/chat.ts` | `out/main.cjs` に含む | AI チャットの IPC（`chat-*`）。利用者の Claude Code を探す、図の作業フォルダを決める、`userData/chat/` に MCP の設定と追加の指示を書く、会話をウィンドウごとに 1 つ持つ（フォルダが変われば始め直す。5.33）。話せるのは、ダイアログで開いた・保存した図だけ |
| Main | `src/main/chatSession.ts` | `out/main.cjs` に含む | Claude Code との 1 つの会話。画面なしで起動して持ち続け、頼みごと・確認への答え・止める合図を行ごとの JSON で書き、返ってきた行を `core/chat.ts` で読み替えて渡す。止まらなければ終わらせる。途中で死んだら理由を伝え、次の頼みごとで `--resume` して続ける。Electron を使わない |
| Main | `src/main/chatPaths.ts` | `out/main.cjs` に含む | AI チャットの場所の決まり（純粋）：`claude` のありそうな場所、作業フォルダ（図の上の一番近い `.git` のあるフォルダ、無ければ図のフォルダ）、MCP の設定の JSON、起動のしかた（スクリプト・`.cmd`・そのまま） |
| UI | `src/editor/chat.ts` | `out/app.js` に含む | AI チャットのドロワー（会話の並び、道具の行、確認のカード、止める、新しい会話、Claude Code が無いときの案内、頼み方の例）、送る前の保存、`Ctrl+J` と右下の「AI」ボタン。素材ライブラリのドロワーと同じ場所で、どちらか一方だけ開く |
| コア | `src/core/chat.ts` | `out/app.js`・`out/main.cjs` に含む | AI チャットの言葉（純粋）：Claude Code の引数、追加の指示、書く行（頼みごと・確認への答え・止める）、読む行の読み替え（`createReader`：`ready`・`text`・`tool`・`toolDone`・`ask`・`done`）、道具の一言、確認の問い、答えの文の分け方（`chatBlocks`）、設定の検査（`readChatPrefs`）。Claude Code の行の形を知っているのはここだけ |
| Main | `src/main/turns.ts` | `out/main.cjs` に含む | 同じ名前（ファイル）への仕事を、頼まれた順に 1 つずつ行う（`createTurns` の `take`・`over`）。同じファイルへの保存が重なっても古い図が新しい図の上に書かれず、書いている途中のファイルを開くと書き終わってから読む。別のファイルどうしは待たない。Electron を使わない |
| Main | `src/main/writeWhole.ts` | `out/main.cjs` に含む | 図のファイルを、途中までの形にしないで書く（`writeWhole`）。同じフォルダの一時ファイルに書いてから、名前を変えて置き換える（MCP サーバーと同じ書き方）。置き換える直前に呼ぶ口があり、`liveWatch.ts` がそこでファイルをもう一度見る（書いている間に外から来た変更を、見ないまま上書きしない）。一時ファイルの名前は図の名前から作らない短い名前（`.konai-save-乱数.tmp`）で、作る時は持ち主だけの権限（図の権限のうち持ち主の分）にし、グループを図に合わせてから、図と同じ権限にする（図より広く開くことは、一瞬も無い。作った人の主グループにも開かない）。権限を合わせられない所では、その場に書く。リンクはリンクのまま、持ち主・グループ・権限は元のまま。保てない所と置き換えられない所（別の名前を持つファイル、ほかの人のファイル、グループを合わせられないファイル、行き先がまだ無いリンク、ファイルを作れないフォルダ、ほかのプログラムが使っているファイル）では、これまでどおりその場に書く。落ちたアプリが残した一時ファイルは、同じフォルダへの保存の後に、1 時間より古いものを消す（`sweepLeftovers`）。保存の返事はそれを待たない。フォルダを読むのは、フォルダごとに 1 時間に 1 回までで、前の回が終わっていない間は読まない（ファイルの多いフォルダ、答えの遅いネットワークのフォルダ）。古いかどうかは、今書いたファイルの更新時刻と比べる（ネットワークのフォルダでは、時刻を付けるのはサーバーの時計で、手元の時計とずれていることがある）。Electron を使わない |
| Main | `src/main/tidyLater.ts` | `out/main.cjs` に含む | フォルダを、あるプロセスが終わった後に消す（`removeOnceGone`）。`--konai-render` を直接呼んだときの使い捨てプロファイルに使う：誰のものでもない小さな補助プロセス（Windows 以外は `/bin/sh`、Windows はこのアプリ自身を Node.js として）を残し、それがプロセスの終了を待って消す。呼んだ側は待たず、何も投げない。5.30 の「一時フォルダ」参照。Electron を使わない |
| Main | `src/main/exportPath.ts` | `out/main.cjs` に含む | PNG・SVG の書き出しの保存の窓が始まる所（`exportStart`：保存済みの図ならその図のフォルダと図の名前、未保存なら「無題」、フォルダが無ければ名前だけ）、「名前を付けて保存」の窓が始まる所（`saveAsStart`：保存済みの図ならその図のファイルそのもの、未保存なら `無題.konai`、フォルダが無ければ名前だけ）と、フォルダがあるかの問い合わせ（`createFolderProbe`：0.7 秒で打ち切り、返っていない問い合わせがある間は新しく出さない）。Electron を使わない |
| Preload | `src/main/preload.ts` | `out/preload.cjs`（CommonJS） | `contextBridge` で `window.konai` API を公開する |
| 型（IPC） | `src/konai-api.ts` | —（型だけ） | `window.konai` の型。画面側と preload の両方で使う |
| UI | `src/app.ts` | `out/app.js`（ES Module） | 入口。エディタを作り、各モジュールを決まった順に `install` し、起動処理（設定と自動保存の読み込み）をする。スモークテスト用の `window.__konaiDebug` を公開する |
| UI | `src/editor/editor.ts` | `out/app.js` に含む | エディタオブジェクトの型と生成。状態、履歴、画像の置き場、進行中の操作・入力中の文字と、共通の操作（`commit`、`afterChange`、要素を変える唯一の口 `setElements`、選択を変える唯一の口 `select`、`setTool`、描画の依頼、タイトル、トースト、自動保存の予約、`sceneText`、操作の窓口 `applyOps` と図の版 `revision`）。ほかのモジュールの操作（`updateUi`、`finishEditing`、`undo` など）の呼び出し口 |
| UI | `src/editor/panel.ts` | `out/app.js` に含む | スタイルパネル（表示の更新、色・線・フォント・ブロック矢印の向きの適用、色見本の生成）と、図形ボタンの表示（押されているか、直前の図形の絵・名前） |
| UI | `src/editor/text.ts` | `out/app.js` に含む | 文字と付箋の入力欄、フォントの読み込みと文字枠・付箋の高さの測り直し |
| UI | `src/editor/pointer.ts` | `out/app.js` に含む | ポインタ操作（描く（自由図形を閉じる判定とトーストも）・選ぶ・動かす・大きさ・回転・矢印の端の丸・ブロック矢印の黄色い操作点・消しゴム・パン・ホイール・ダブルクリック） |
| UI | `src/editor/commands.ts` | `out/app.js` に含む | 元に戻す・やり直し、削除、複製、全選択、重なり順、スタイルのコピー・貼り付け、矢印キー、ズーム。ツールバー・ズーム・元に戻すのボタン（ズームのボタンの置き場所は `topRow.ts`） |
| UI | `src/editor/noticeBar.ts` | `out/app.js` に含む | 消えない帯（`#notice-bar`）。文とボタンを出す、図が変わったら・保存したら消す（`watch`）、Esc と「閉じる」。帯の中のキーは図に届かせない。5.10.2 |
| UI | `src/editor/worksWindow.ts` | `out/app.js` に含む | 下書きの一覧（選択画面）。下書きと「保存されなかった変更があるファイル」のカード、小さな絵（見えたカードから 1 枚ずつ）、新規作成・ファイルを開く…・捨てる。**選んだ結果を返すだけの窓**（何を開くかは `files.ts` の `chooseWork`）。5.10.1 |
| UI | `src/editor/files.ts` | `out/app.js` に含む | 新規・開く・保存・PNG／SVG 書き出し・シーンの読み込み。図を置き換えてよいかの判断（`mayReplace`：下書きは尋ねずに残す）、作業を開く（`openWork`）、一覧から選ぶ（`chooseWork`）。SVG は、描画の手順（`render.ts`）に canvas の代わりに `core/svgContext.ts` の「書き取る ctx」を渡して作る（描き方は 1 つ） |
| UI | `src/editor/images.ts` | `out/app.js` に含む | 画像の取り込み（貼り付け・ドロップ・メニュー）と、図形のコピー・切り取り・貼り付け |
| UI | `src/editor/pngWindow.ts` | `out/app.js` に含む | PNG に入れるもの（画像のみ／編集用の図を含める）を、保存の窓の前に尋ねる窓。毎回「画像のみ」から。選んだ答えを返すだけで、入れてよいかの最後の判断は `files.ts` の `carried` |
| UI | `src/editor/contextMenu.ts` | `out/app.js` に含む | 右クリックメニューの項目と配線（メニューの部品は `src/contextMenu.ts`） |
| UI | `src/editor/keyboard.ts` | `out/app.js` に含む | キー操作（ショートカット、ツールのキー、スペースでのパン、矢印キー） |
| UI | `src/editor/tooltips.ts` | `out/app.js` に含む | ページ内のツールチップ（ポインターを受けない要素 `data-tip-through` は、ポインターの場所で出す：5.32） |
| UI | `src/editor/topRow.ts` | `out/app.js` に含む | 画面の上の列のうち、左上の図の名前（`#doc-name`）と、ツールバーの右の倍率のボタン（`#zoom-bar`）。名前を出す `showDocName`（`updateTitle` が呼ぶ）と、置き場所を決めて当てはめる `layoutTopRow`（ドロワーの開閉・ウィンドウの大きさ・バーの幅が変わるたび）。計算は `core/topRow.ts` |
| UI | `src/editor/table.ts` | `out/app.js` に含む | 表を置く（`placeTable`）、図形ボタンの ▾ の「表」から開く行×列の升目、選んだセル（キー・コピー・貼り付け・右クリックの行・列の出し入れ `tableCommand`） |
| UI | `src/editor/tableData.ts` | `out/app.js` に含む | 「データから作成」の窓：A/B/C… の升目、TSV の貼り付け、寄せ・太字・斜体、見出し、作成・更新（`withData`） |
| UI | `src/editor/effects.ts` | `out/app.js` に含む | 効果線の窓（10 個のボタン、絵は `effectParts` から作る SVG）。押すと効果線の道具、「…」メニュー・K・× で開閉 |
| UI | `src/editor/floating.ts` | `out/app.js` に含む | 浮いた窓を帯のドラッグで動かす・ダブルクリックで元へ・ウィンドウの大きさが変わったら収め直す。位置は `windowPositions` に保存 |
| UI | `src/editor/palette.ts` | `out/app.js` に含む | カラーパレット（スタイルパネルの右隣の Infographic Pastel、付け方の行、8 行 × 5 マス、開閉ボタン）。マスを押すと `paletteStyle` の結果を `editor.applyStyles` で付ける |
| UI | `src/editor/library.ts` | `out/app.js` に含む | 素材ライブラリのドロワー（フォルダ変更・更新・パンくず・検索・タグ・大きさ・件数・カード・遅延読み込みのサムネイル）、クリック・ドラッグでの配置、「説明とタグを編集…」、`Ctrl+L` と「素材」ボタン、開いている間のツールバーの寄せ |
| UI | `src/editor/scratchpad.ts` | `out/app.js` に含む | スクラッチパッド（素材ライブラリのドロワーのいちばん上）。選んだ要素をキャンバスからドラッグして離すと登録（`pointer.ts` の移動の終わりで `scratchpadAim`・`keepInScratchpad`。要素は元の場所に戻す）、カードのクリックで見えている範囲の真ん中に置く（貼り付けと同じ写し。1 つの取り消しの段）、右クリックで消す、見出しで畳む。ページが持つのは一覧（id と小さい絵）だけで、中身は置くときに読む。絵の無い物は 1 つずつ絵を作って横に保存する |
| UI | `src/editor/colorPicker.ts` | `out/app.js` に含む | 色の画面（今の色のボタンから開く。15色・濃淡・16進コード・最近使った色）とスポイト（画面の飾り無しで描き直した色を拾う）。色の適用は `editor.applyStyle`（`panel.ts` が登録）を通す |
| UI | `src/editor/fill.ts` | `out/app.js` に含む | 塗りつぶしツールのクリック（`editor.fillClick`）。既存の塗りの上なら塗り直し・Shift で消す。そうでなければ見えている範囲を飾り・既存の塗り・図形の背景なしで自前のキャンバスに描き、塗り広げ・輪郭・持ち主の選び方（`core/fill.ts`）で持ち主に塗りを足す。トースト、undo 1手、鍵 |
| UI | `src/editor/shapeMenu.ts` | `out/app.js` に含む | 図形ボタンの一覧（四角・ひし形・正円・楕円・三角形・ブロック矢印・自由図形・括弧）。▾・ボタンの右クリック・長押しで開く（メニューの部品は `src/contextMenu.ts`） |
| UI | `src/contextMenu.ts` | `out/app.js` に含む | 右クリックメニュー（「…」メニュー・図形の一覧も同じ部品。項目には絵を付けられる） |
| UI | `src/imageStore.ts` | `out/app.js` に含む | 画像要素のデータと、描くためにデコードした `<img>` |
| UI | `src/mermaidStore.ts` | `out/app.js` に含む | Mermaid 図要素を描ける形（線と文字の一覧）にして、文と `seed` が同じ間だけ覚える。Mermaid の読み込み中は `loading`、終わると描き直しを頼む。DOM なし。5.34 参照 |
| UI | `src/importImage.ts` | `out/app.js` に含む | 画像のバイト列を検査し、大きすぎれば縮め、内容から ID を付けて取り込む |
| 描画 | `src/render.ts` | `out/app.js` に含む | シーン（付箋の紙・影・折り返した文字・日付、ぼかし、持ち主の直後に乗算で描く塗りを含む。塗りつぶしの探す絵 `plain` も）の描画の入口（`drawElement`・`drawScene`）と、図形・ペン・自由図形・蛍光ペン・塗り・画像。アプリの状態は持たない。下の `src/render/` の名前も出し直す |
| 描画 | `src/render/shared.ts` | `out/app.js` に含む | 描画の部品どうしで使う物（強調色 `ACCENT`、rough.js の描き物のキャッシュ、角の丸い四角のパス、えんぴつ塗りをビットマップから描く `drawFillBitmap`） |
| 描画 | `src/render/fillBitmaps.ts` | `out/app.js` に含む | 画面のえんぴつ塗りをビットマップ（画面の画素そのままのタイル、1 辺 512px まで）で取っておく仕組み。作り直すのは、塗りの見た目（形・大きさ・色・塗りの設定・seed）、倍率・DPR・回転・不透明度が変わったとき。変わった最初のフレームは線で描き、同じ見た目が 2 フレーム続いたら作る（ズーム中・サイズ変更中は作らない）。パンとドラッグでは作り直さず、動かした要素のぶんだけ止まってから（150ms 後、操作が終わっていれば）その位置で作り直す。上限は「2,400 万画素」と「画面の 6 倍」の大きいほうで、古いタイルから捨てる。書き出し・塗りつぶしツール・スポイトの絵は使わない（線で描く）。canvas は呼び出し側（`editor.ts`）が渡すので DOM なしでテストできる |
| 描画 | `src/render/text.ts` | `out/app.js` に含む | 文字・付箋（紙・影・折り返し・日付）、図形の中の文字（`drawShapeLabels`）、線のラベル（`drawLineLabel`）、フォント名（`fontFor`） |
| 描画 | `src/render/table.ts` | `out/app.js` に含む | 表（背景とセルの色を丸い角で切り抜き、内側の線・見出しの線・外枠、セルの文字）と、選んだセルの枠（`drawCellRange`） |
| 描画 | `src/render/blur.ts` | `out/app.js` に含む | ぼかし（`drawBlur`）とその作業用キャンバス、ぼかしの点線の枠 |
| 描画 | `src/render/overlay.ts` | `out/app.js` に含む | 選択枠、ハンドル、矢印の端の丸、ブロック矢印の黄色い操作点、つながる候補の枠 |
| MCP | `src/mcp/server.ts` ほか | `out/mcp.cjs`（CommonJS、MCP SDK・zod を同梱） | MCP サーバー（stdio）。`tools.ts`：`.konai` の読み書き・`applyOps`・`describe`・`undo`・アイコン。`render.ts`：konai-draw を `--konai-render` で画面なしに起動して PNG。`measure.ts`：文字幅（`core/textWidth.ts` の文字幅表）。5.14 参照 |
| Main | `src/main/settings.ts`・`src/main/settingsFile.ts` | `out/main.cjs` に含む | 設定の IPC（`settings-*`）と、設定ファイルの読み書き（Electron を使わない部分） |
| UI | `src/editor/settingsWindow.ts` | `out/app.js` に含む | 設定の画面 |
| コア | `src/core/settings.ts`・`theme.ts`・`settingsExchange.ts` | `out/app.js`・`out/main.cjs`・`out/mcp.cjs` に含む | 設定ファイルの形と検査・重ね合わせ、テーマ、設定の書き出し・読み込み |
| Main | `src/main/libraryWalk.ts` | `out/main.cjs`・`out/mcp.cjs` に含む | 素材ライブラリのフォルダの読み取り（一覧・全体の走査・保存されたルート）。Electron を使わない |
| Main | `src/main/scratchpadFiles.ts` | `out/main.cjs` に含む | スクラッチパッドのファイルの読み書き（`userData/scratchpad/` に 1 つずつ。一覧・中身の読み取り・追加・小さい絵の保存・削除）。一覧は id と小さい絵だけで、中身は読まない。大きさはバイト数で見る。Electron を使わない。IPC（`scratchpad-load`・`scratchpad-read`・`scratchpad-add`・`scratchpad-thumb`・`scratchpad-delete`）は `main.ts` |
| コア | `src/core/layout.ts` | `out/app.js` に含む | 整列・均等配置・固定間隔の計算（対象＝選択の単位、図形につながった線は除く。外接矩形で移動量を返す）と、間隔の設定の読み込み。DOM なし。5.16 参照 |
| コア | `src/core/autoLayout.ts` | `out/app.js`・`out/mcp.cjs` に含む | 自動レイアウト（Dagre を使う唯一のファイル）。箱の木（囲み枠は内側から）を作る `layoutTree`、段に並べて線の辺・よけ道を決める `autoLayout`、囲み枠の余白（`FRAME_PADDING`・`titleRoom`）。DOM・乱数なし。5.19 参照 |
| コア | `src/core/diagram.ts` | `out/app.js`・`out/mcp.cjs` に含む | `diagram` 操作（箱・線・囲み枠を `key` で宣言する）。内容を検査し、今の図と比べて、ふつうの操作（`create`・`update`・`label`・`connect`・`reconnect`・`group`・`layout` など）を窓口に 1 つずつ渡す。`keep` の置き場所（`freePlace`）。DOM なし。5.20 参照 |
| コア | `src/core/idTags.ts` | `out/app.js`・`out/mcp.cjs` に含む | 名札（MCP の `render` の `showIds`）。要素ごとの名札の文字（`tagTexts`：`key`、無ければ重複しない長さの ID の先頭）、出力画像のピクセルでの置き場所（`placeTags`）、対応表（`tagTable`）。描くのは `src/render.ts` の `drawIdTags`。DOM なし |
| コア | `src/core/shapes.ts` | `out/app.js`・`out/mcp.cjs` に含む | 箱の形の定義（1 か所）。一覧（`SHAPE_CATALOG`：名前・日本語の表示名・図での意味・既定の大きさ）、形ごとの描く道筋（`shapeParts`）・輪郭の多角形（`shapeOutline`）・文字の範囲（`shapeTextBox`）、エージェント向けの説明文（`SHAPE_HELP`）。描画・線のつなぎ先・当たり判定・ラベル・スタイルパネルの「形」の行・MCP の説明がここを読む。DOM なし。5.21 参照 |
| コア | `src/core/mermaid.ts` | `out/app.js`・`out/mcp.cjs` に含む | Mermaid の `flowchart` / `graph` の文を読んで、`diagram` 操作が受け取る形（`nodes`・`edges`・`groups`・`layout`）にする `parseMermaid`。読むだけで、描かない・並べない・要素を知らない。対応しない書き方は注意（`notes`）、読めない文は行の番号つきで断る。依存なし（自前の読み取り）。DOM なし。5.22 参照 |
| コア | `src/core/mermaidElement.ts`・`mermaidEngine.ts`・`mermaidPackages.ts`・`mermaidParts.ts`・`mermaidPaint.ts`・`mermaidLook.ts`・`cssColor.ts` | `out/app.js`・`out/mcp.cjs` に含む（Mermaid 本体は MCP では別ファイル `out/mermaid.cjs`。`mermaidElement.ts` は `out/main.cjs` にも） | Mermaid 図要素。要素の作成と読み込み、文 → 本体の SVG（Mermaid を使う唯一のファイル）、SVG → 線と文字の一覧（文に書いた色の見分けも）、一覧の 1 つずつの最後の色・塗り・太さ、CSS の色の読み取り。DOM なし。5.34 参照 |
| コア | `src/core/navigation.ts` | `out/app.js` に含む | 表示（カメラ）の計算。図全体の範囲 `sceneBounds`（描いた範囲・塗り・ラベル・矢じり。PNG の書き出しと共用）、全体表示の `fitView`、隠れているかの `boxInSight`、足したものを最小の動きで見せる `revealView`、選んだものをパネルの横へ出す `besideView`・`freeAcross`、今見えている範囲 `viewBox`、ミニマップの変換（`mapTransform`・`toMap`・`fromMap`・`mapBox`・`frameOnMap`）、クリック・ドラッグ後の表示（`centredView`・`draggedView`）、簡易な形 `mapShapes`。どれも `View` を受け取り `View` を返すだけで、DOM なし。5.23 参照 |
| UI | `src/editor/navigator.ts` | `out/app.js` に含む | 「全体を表示」のボタンと Shift+1、右下のミニマップ（開閉、Canvas 2D の描画、クリック移動、枠のドラッグ）。計算は `core/navigation.ts` を呼ぶだけ |
| コア | `src/core/mermaidRelease.ts`・`mermaidTakeApart.ts`・`svgPath.ts` | `out/app.js`・`out/mcp.cjs` に含む | Mermaid 図の解除。`releaseMermaid`（要素 → 図形・記録・注意）、見えたままの分解 `takeApart`、SVG の道筋 → 点の列 `pathStrokes`。DOM なし。5.34 参照 |
| UI | `src/editor/mermaidRelease.ts` | `out/app.js` に含む | 「解除して図形にする…」：確認 1 回、窓口に 1 回渡す、知らせ |
| コア | `src/core/mermaidShapes.ts` | `out/app.js`・`out/mcp.cjs` に含む | Mermaid の文 → 普通の図形にする操作（`diagram` か図の型）と注意。解除が使う。5.22 参照 |
| コア | `src/core/mermaidNotes.ts` | `out/app.js`・`out/mcp.cjs` に含む | 描けない Mermaid の文と、見えるように直した文字の色を AI に伝える言葉（断り・警告）。渡された文から囲みの行を除く `mermaidCode`（読み込みと描画の両方が使う） |
| UI | `src/editor/mermaidEditor.ts` | `out/app.js` に含む | Mermaid のエディタ（文とプレビューの窓）。5.34 参照 |
| コア | `src/core/mermaidSamples.ts`・`textHistory.ts` | `out/app.js` に含む | エディタの見本の文と種類の名前。文の欄の元に戻す／やり直し。DOM なし |
| UI | `src/editor/shapePicker.ts` | `out/app.js` に含む | スタイルパネルの「形」の行。ボタンとアイコンを `SHAPE_CATALOG`・`shapeParts` から作り、押すと選択中の箱に `update`（`set.shape`）を 1 回で当てる |
| UI | `src/editor/layoutTools.ts` | `out/app.js` に含む | スタイルパネルの「配置」（整列 6・均等 2・間隔の向きと値と適用、自動 2）。操作の窓口の `align` / `distribute` / `space` / `layout` を通す |
| コア | `src/core/groups.ts` | `out/app.js` に含む | グループ（要素の `groupIds`、内側 → 外側）。中に入っているグループから選ぶ単位を決める規則、範囲選択の広げ方、グループ化・解除、複製・貼り付けでの ID の付け替え。DOM なし。5.15 参照 |
| コア | `src/core/ops.ts` | `out/app.js` に含む | 操作の窓口（`applyOps`：作る・変える・動かす・消す・複製・つなぐ・文字・重なり順をまとめて検査して当てる。1つでもだめなら何も変えない）と、図の要約（`describeScene`）。DOM なし。5.13 参照 |
| コア | `src/core/types.ts` | —（型だけ） | 要素（`type` で見分ける共用体）、スタイル、ファイル、`appState`、表示変換の型 |
| コア | `src/core/elements.ts` | `out/app.js` に含む | 要素モデル（生成、ドラッグでのサイズ決定、外接矩形、文字の配置） |
| コア | `src/core/hit.ts` | `out/app.js` に含む | 当たり判定、範囲選択、ハンドル、移動、リサイズ、消しゴムの通り道（`eraserPath`・`eraserNear`） |
| コア | `src/core/pick.ts` | `out/app.js` に含む | 選択ツールの押した所で選ぶ要素（`pickAt`）。`hit.ts` のいちばん上の要素に、図形の中の文字と、線のつながった端の決まりを足したもの。5.6.2.1 参照 |
| コア | `src/core/bindings.ts` | `out/app.js` に含む | 接続線（矢印・直線の端を図形につなぐ）の計算。つながる図形の判定、図形の縁の点、追従、つながりの外し方・付け替え |
| コア | `src/core/rotate.ts` | `out/app.js` に含む | 回転の幾何（回した外接矩形、角度のスナップ、まとめて回す） |
| コア | `src/core/order.ts` | `out/app.js` に含む | 重なり順（最前面・最背面・ひとつ前・ひとつ後ろ） |
| コア | `src/core/history.ts` | `out/app.js` に含む | 元に戻す・やり直し（スナップショット方式） |
| コア | `src/core/scene.ts` | `out/app.js` に含む | ファイル形式の書き出し（serialize）と読み込み・検証（parse） |
| コア | `src/core/view.ts` | `out/app.js` に含む | 表示変換（ズーム、スクロール、座標変換） |
| コア | `src/core/images.ts` | `out/app.js` に含む | 画像の種類、大きさ、配置、内容からの ID |
| コア | `src/core/clipboard.ts` | `out/app.js` に含む | コピーした図形のクリップボード用テキスト、スタイルのコピー |
| コア | `src/core/wrap.ts` | `out/app.js` に含む | 文字を幅で折り返す `wrapText`（測る関数は外から渡す）と、付箋（作成、高さ、日付、置く・大きさを変える・測り直す、複製の日付、次のスタイルの検査） |
| コア | `src/core/blur.ts` | `out/app.js` に含む | ぼかし（強さの値、作成、クリック判定、次のスタイルの検査 `readBlurStyle`） |
| コア | `src/core/highlight.ts` | `out/app.js` に含む | 蛍光ペン（5色と3つの太さ、作成、太さを3つに寄せる `highlightWidth`、Shift のまっすぐな線 `straightHighlight`、クリック判定、次のスタイルの検査 `readHighlightStyle`） |
| コア | `src/core/fill.ts` | `out/app.js` に含む | 塗りつぶし（塗り広げ `floodRegion`、輪郭 `traceRings`、比率への変換と戻し `toRatio`／`fromRatio`／`fillRatios`、持ち主の選び方 `chooseOwner`、点の下の塗り `fillAt`、塗りの追加・塗り直し・削除、塗りを含む箱 `drawnBounds`、見えている持ち主 `ownersInView`、ファイルの検査 `readFills`、5色と許容差、次のスタイルの検査 `readFillToolStyle`） |
| コア | `src/core/blockArrow.ts` | `out/app.js` に含む | ブロック矢印（作成、輪郭の頂点、ドラッグからの箱と角度、クリック判定、黄色い操作点の位置とドラッグからの比率、読み込みと次の向きの検査） |
| コア | `src/core/pen.ts` | `out/app.js` に含む | ペン（Shift のまっすぐな線 `stepPen`：押した所から今の所まで、区間の端は同じ点を 2 つ書いて角にする。なめらか `smooth`：点を RDP で間引き（許容値 ε は対角線の 1.2%・1.5〜4、角と 64 点ごとに区切る。描いている間は終わった区切りを使い回す）、曲線が 1.5ε（最大 4.5）より離れて通る曲がり角には両側に点を足して形を保つ `penPoints`、当たり判定の折れ線 `penWay`、次のスタイルの検査 `readPenStyle`） |
| コア | `src/core/freeshape.ts` | `out/app.js` に含む | 自由図形（離したときの判定：クリック・閉じない・閉じた図形、始点と同じ終点を外す、描いている間のペンの線としての見せ方、Shift のまっすぐな辺 `stepFreeshape`、囲んだ要素の下に入れる `placeEnclosure`） |
| コア | `src/core/table.ts` | `out/app.js` に含む | 表のモデル：文字から作る `createTable`、行の高さを測る `fitTable`・`refitTables`、点の下のセル `cellAt`・列の境界 `columnBorderAt`・外枠の近く `nearTableEdge`、列の幅 `setColumnWidth`・`scaleColumns`・`resizedTable`、行・列の出し入れ、セルの範囲を変える `updateCells`、貼り付け `pasteTexts`、データの窓の更新 `withData`、TSV／CSV の読み書き `parseDelimited`・`toTsv`、ファイルからの読み込み `readTable` |
| コア | `src/core/effects.ts` | `out/app.js` に含む | 効果線 10 種（`EFFECT_KINDS`、背景を持てる `FILLABLE_EFFECTS`、既定の大きさ `EFFECT_SIZES`）。種類ごとの印を箱に合わせたコマンド列 `effectParts`、SVG パス `partPath`、クリック用の折れ線 `partOutline`・当たり判定 `hitsEffect`、置き方 `placedEffect`・`effectFromDrag`、設定の検査 `readEffectPrefs` |
| コア | `src/core/windows.ts` | `out/app.js` に含む | 浮いた窓（カラーパレット・効果線）の位置：見える所に収める `clampWindow`、設定の検査 `readWindowPositions` |
| コア | `src/core/palette.ts` | `out/app.js` に含む | カラーパレットのデータ（Infographic Pastel 8 色 × 5 段階）、付け方（1色・外枠・カード・バッジ・アイコン）と押したマスから付けるスタイル `paletteStyle`、設定の検査 `readPalettePrefs` |
| コア | `src/core/labels.ts` | `out/app.js` に含む | 図形の中の文字（9 か所）と線のラベル：押した点の位置 `labelPosAt`、並べ方 `shapeLabelLayout`・`lineLabelLayout`、色 `labelColor`、読み書き `labelOf`・`withLabel`、ファイルの検査 `readLabelFields`・`readLineLabelFields` |
| コア | `src/core/route.ts` | `out/app.js` に含む | 直線・矢印のルート（直交・曲線の点を両端から作る `routePoints`、丸い角と曲線の SVG パス `linePath`、曲がる位置の操作点 `bendHandle`・`bendAt`、直線に戻す `withRoute`、次のルートの検査 `readLineStyle`） |
| コア | `src/core/arrowheads.ts` | `out/app.js` に含む | 矢じりの種類（`arrow`＝＜・`triangle`＝▲・`dot`＝●）と大きさ（`ARROWHEAD_SIZES` 15・30・45）の検査、線の上の矢じりの長さ `arrowheadLength`、● の位置と半径 `lineDots`・`dotRadius` |
| コア | `src/core/brace.ts` | `out/app.js` に含む | 括弧（作成 `createBrace`、向きの検査 `readBraceStyle`、箱いっぱいの形 `bracePath`（rough.js 用の SVG パス）と `braceOutline`（クリック・消しゴム用の折れ線）） |
| コア | `src/core/sketch.ts` | `out/app.js` に含む | 自由図形ツールの線の読み取り（三角形 `sketchedTriangle`・`triangleFrom`、線と 1 筆の矢印 `sketchedLine`、線の端の矢じり `headedLine`・`withHead`）。迷う形は何にもしない |
| コア | `src/core/freeshapeForm.ts` | `out/app.js` に含む | 自由図形の形（直線 `straighten`・直交 `orthogonalize`・楕円 `fitEllipse`・作り直し `reform`、丸い角と楕円の輪郭 `freeshapePath`、次の形の検査 `readFreeshapeStyle`、知らせ `formToast`） |
| コア | `src/core/bezier.ts` | `out/app.js` に含む | 点と腕で決まる曲線（腕の検査 `readHandles`、区間の 4 点 `stretch`、折れ線にした道筋 `flattenCurve`、SVG パス `curvePath`、なめらかな腕 `smoothHandles`、区間を割る `splitStretch`、点を外す `withoutPoint`、腕を動かす `withHandleMoved`、大きさ・回転 `scaledHandles`・`turnedHandles`、パスから読む `curveFromPath`） |
| コア | `src/core/curveShape.ts` | `out/app.js` に含む | 曲線の輪郭を持つ自由図形（図形をその場で変える `toFreeCurve`、囲む雲 `cloudAround`、点と腕の操作 `outlineDots`・`insertOutlinePoint`・`moveOutlinePoint`・`removeOutlinePoint`・`outlineHandleDots`・`moveOutlineHandle`・`toggleOutlinePoint`） |
| コア | `src/core/tools.ts` | `out/app.js` に含む | ツールの一覧、図形ボタンの図形（`SHAPE_TOOLS`）、鍵、直前の図形の検査 `readLastShape` |
| コア | `src/core/fonts.ts` | `out/app.js` に含む | 同梱フォントの一覧（各フォントのファミリーの並び）、CSS のフォント指定 `cssFont`／`fontStack`（最後に Yusei Magic）、新しい既定 konai-font と、ファイルでフォントが無いときの `OLDER_FONT`（Yusei Magic）、設定で一度だけ konai-font にする `readCurrentFont`／`introducesKonaiFont` |
| コア | `src/core/cursors.ts` | `out/app.js` に含む | ツールごとのキャンバスのカーソル |
| コア | `src/core/library.ts` | `out/app.js`・`out/main.cjs` に含む | 素材ライブラリの純粋ロジック（`konai-library.json` の検査・項目の更新・書き出し、相対パスの検査、絞り込み、タグの一覧）と、ドロワーの補助（幅、カードの大きさ、設定の検査 `readLibraryPrefs`、パンくず、見えている範囲 `canvasArea`、ツールチップ、エラーの文言）。何も import しない（メインプロセスも DOM なしで使う） |
| コア | `src/core/scratchpad.ts` | `out/app.js`・`out/main.cjs` に含む | スクラッチパッドの純粋ロジック：登録する物の文（選んだ要素と使っている画像だけの `.konai`）、読み取り、置くときの写し（新しい id、線のつなぎ直し、グループ）、ファイル名になる id、設定の検査 `readScratchpadPrefs`、エラーの文言 |
| コア | `src/core/scratchpadList.ts` | `out/app.js` に含む | スクラッチパッドの一覧（id と小さい絵のカード）。読み直し・登録・削除を頼んだ順に 1 つずつ行うので、読み込みの途中で登録や削除をしても一覧が欠けない |
| コア | `src/core/tooltip.ts` | `out/app.js` に含む | ページ内ツールチップの置き場所 |
| コア | `src/core/topRow.ts` | `out/app.js` に含む | 画面の上の列：図の名前 `docName`（ファイル名か「無題」、未保存の印 ●、ツールチップの文。ウィンドウのタイトルもこれから作る）、名前と倍率のボタンの置き場所 `topRowLayout`（5.32） |
| コア | `src/core/color.ts` | `out/app.js` に含む | 色の画面の純粋ロジック（15色 `PALETTE`、16進コードの検査と正規化 `normalizeHex`、HSL との変換、濃淡 `shades`、最近使った色の更新 `addRecent` と設定の検査 `readRecentColors`） |
| 画面 | `src/index.html`、`src/style.css` | —（そのまま） | ツールバー、スタイルパネル、キャンバス。`index.html` は `../out/app.js` を読む |
| ビルド | `scripts/build.mjs` | — | esbuild で `out/` の3つを作る |

### 3.3 モジュールの依存関係

```mermaid
flowchart TD
  app[app.ts] --> mods[editor/panel・text・pointer・commands・files・images・contextMenu・moreMenu・shapeMenu・library・colorPicker・fill・keyboard・tooltips]
  app --> ed[editor/editor.ts]
  mods --> ed
  mods --> render[render.ts]
  mods --> menu[contextMenu.ts]
  mods --> imp[importImage.ts]
  ed --> render
  ed --> store[imageStore.ts]
  ed --> api[konai-api.ts]
  mods --> core[core/*.ts]
  ed --> core
  ed --> rough[rough.js]
  mods --> rough
  render --> elements[core/elements.ts]
  render --> hit[core/hit.ts]
  render --> rotate[core/rotate.ts]
  render --> fonts[core/fonts.ts]
  imp --> images[core/images.ts]
  preload[main/preload.ts] --> api
  main[main/main.ts] --> api
  main --> mainlib[main/library.ts]
  mainlib --> corelib[core/library.ts]
```

`core/` の中では、`hit`・`rotate` が `elements` を、`scene` が `elements`・`view`・`images`・`fonts` を、`clipboard` が `elements`・`rotate`・`hit`・`scene`・`images`・`wrap` を、`wrap` が `elements`・`fonts`・`rotate` を使います（`scene` も `wrap` を使います）。型はどれも `core/types.ts` から読みます。

依存の向きのルールは次のとおりです。

- `core/` は DOM、Electron、rough.js のどれにも依存しない。
- `render.ts` は Canvas のコンテキストを受け取って描くだけで、アプリの状態を持たない。
- アプリの状態を書き換えるのは `app.ts` と `src/editor/` のモジュールだけ。
- `src/editor/` のモジュールどうしは import し合わない（`editor.ts` の型と生成関数は除く）。ほかのモジュールの操作は、持ち主のモジュールが `install` のときにエディタに登録した関数を、エディタを通して呼ぶ。これで循環 import が起きない（`tests/editorImports.test.ts` が確かめる）。
- 状態はエディタの `state` 1つだけで、各モジュールは `editor.state.selectedIds = new Set(…)` のように、いつもこのオブジェクトを通して読み書きする。進行中の操作（`action`）や入力中の文字（`editing`）もエディタの項目で、取り出して持たない。
- 同じイベントに複数のハンドラがあるところ（`window` の `keydown`・`blur` など）は、`app.ts` での `install` の順番で登録順が決まる。順番を変えるときは、その順序に頼った動きがないか確かめる。
- import は `.ts` の拡張子付きで書く（esbuild と Node.js の両方がそのまま読める）。

## 4. データモデル

### 4.1 要素

要素の型は `rectangle`、`diamond`、`ellipse`、`blockArrow`（ブロック矢印）、`freeshape`（自由図形）、`line`、`arrow`、`freedraw`、`highlight`（蛍光ペン）、`text`、`image`、`note`（付箋）、`blur`（ぼかし）、`brace`（括弧）の14種類です。`src/core/types.ts` で `type` を見分けの印にした共用体（`DrawElement`）として定義し、文字だけが `text` などを、画像だけが `fileId` を持つことをコンパイラが確かめます。

| 区分 | 主なフィールド |
|---|---|
| 共通 | `id`、`type`、`x`、`y`、`width`、`height`、`angle`、`seed` |
| スタイル | `strokeColor`、`backgroundColor`、`fillStyle`（hachure / cross-hatch / solid）、`strokeWidth`、`strokeStyle`（solid / dashed / dotted）、`roughness`、`rounded`、`opacity` |
| 線・矢印・ペン・蛍光ペン・自由図形 | `points`（要素の原点からの相対座標）。自由図形は閉じた形で、最後の点を最初の点に戻さない（3点以上）。矢印は `endArrowhead` も持つ。蛍光ペンの `strokeWidth` は 8・16・28 のどれか |
| 線・矢印のつながり | `startBinding`、`endBinding`（`{ elementId }` か `null`）。最初の点・最後の点がつながっている図形 |
| 文字 | `text`、`fontSize`、`textAlign`、`fontFamily`（`yusei-magic` / `yomogi` / `zen-kurenaido`） |
| 画像 | `fileId`（ファイルの `files` のキー） |
| 付箋 | `text`、`fontSize`、`fontFamily`、`createdAt`（作った時刻のミリ秒。0 は不明で日付を出さない）、`minHeight`（置いた・手で大きさを変えたときの高さ）。文字の色は `strokeColor`、紙の色は `backgroundColor`、塗りは常にベタ |
| ブロック矢印 | `headRatio`（矢じりの長さ ÷ 全長、0.1〜0.9、既定 0.35）、`shaftRatio`（軸の太さ ÷ 全体の太さ、0.1〜1、既定 0.5）、`double`（両方向、既定 `false`）。箱の中で右向き（＋x）に描き、ほかの向きは `angle`。`rounded` は持つが使わない |
| ぼかし | `mode`（`blur` なめらか / `mosaic` モザイク）、`strength`（`weak` / `medium` / `strong`）。色・線の項目は持つが使わない。`opacity` は常に 100 |
| 塗り（画像・ペン・四角・ひし形・楕円・ブロック矢印・自由図形） | `fills`（下から上）。1つは `{ id, color, rings }`、`rings` は外周と穴、各点は持ち主の回転前の箱に対する比率（−4〜5 を受け付ける） |

- `seed` は rough.js の揺れを決める乱数の種です。同じ値なら何度描いても同じ線になります。
- 要素は**書き換えず、新しいオブジェクトに置き換えます**。描画キャッシュ（`WeakMap`）はこの前提で動きます。

#### つながり（接続線）

- つながりは**線・矢印の側だけ**が持ちます（`startBinding` / `endBinding`）。図形の側には何も持たないので、複製・削除・undo で2か所をそろえる必要がありません。「この図形につながる矢印」はその都度全体から探します。
- つなげる相手は四角・ひし形・楕円・ブロック矢印と自由図形（箱の縁）・画像・付箋です（`isBindable`）。両端が同じ図形につながることはありません。
- `src/core/bindings.ts`（DOM なし）の関数：
  - `bindableAt(elements, point, tolerance)`：その点が縁から `tolerance` 以内（内側・外側とも）にある図形のうち、いちばん小さいもの（大きな枠の中の機器につながるように）。短い辺が `SMALL_TARGET`（160）以下の小さな図形は、内側のどこでも対象にする。スクリーンショットや大きな枠は縁の近くだけなので、中を指す注釈の矢印がつながらない。エディタは `BIND_TOLERANCE / zoom` を渡し、Alt を押しているときは何も返さない。
  - `edgePoint(target, toward, gap)`：`toward` から図形の中心へ向かう線と輪郭（回転を考える）の交点を、`BIND_GAP` だけ外へ。`toward` が図形の内側なら `null`（その端は動かさない）。
  - `updateBoundArrows(elements)`：つながった端を縁に付け直す。両端がつながった2点の線は中心どうしを向き、片端なら隣の点を向く。`angle` は点に織り込んで 0 にする。変わらない要素は同じオブジェクトのまま返す。
  - `unbindMissing(elements)`：もう無い図形へのつながりを外す。
  - `unbindUnmoved(elements, ids)`：一緒に変形した `ids` の中の線が、一緒に変形されなかった図形へのつながりを外す（矢印だけを動かした・回した・大きさを変えたとき）。
  - `remapBindings(copies, idMap)`：複製・貼り付けで、一緒にコピーされた図形へは新しい ID に付け替え、それ以外は外す。
  - `endPoints`、`moveEnd`、`bindEnd`：端の丸の位置、端を動かす、端をつなぐ・外す。
- 読み込み（`parse`）では、相手がファイルに無い・つなげない種類のつながりを `null` にします。

### 4.2 アプリの状態（`src/editor/editor.ts` の `EditorState`）

| フィールド | 内容 |
|---|---|
| `elements` | 要素の配列（後ろにあるものほど手前に描く）。変えるのは `editor.setElements(elements)` だけ |
| `selectedIds` | 選択中の要素の ID（Set）。変えるのは `editor.select(ids)` だけ |
| `tool` | 選択中のツール |
| `view` | `zoom`、`scrollX`、`scrollY` |
| `background` | キャンバスの背景色 |
| `currentStyle` | 次に描く図形のスタイル |
| `currentFont` | 次に書く文字のフォント |
| `currentNoteStyle` | 次に置く付箋のスタイル（文字の色・紙の色・フォント・粗さ・角・透明度）。図形の `currentStyle` とは別に持ち、設定に保存する |
| `currentBlurStyle` | 次に置くぼかしの `mode` と `strength`。ほかの次のスタイルとは別に持ち、設定に保存する（読むときは `readBlurStyle` で検査） |
| `currentHighlightStyle` | 次に引く蛍光ペンの色・太さ・透明度。ほかの次のスタイルとは別に持ち、設定に保存する（読むときは `readHighlightStyle` で検査） |
| `currentFillStyle` | 次の塗りの色と許容差（16・32・64）。ほかの次のスタイルとは別に持ち、設定に保存する（読むときは `readFillToolStyle` で検査） |
| `currentBlockArrowStyle` | 次に描くブロック矢印の向き（`double`）。色や線は `currentStyle` を使う。設定に保存する（読むときは `readBlockArrowStyle` で検査） |
| `libraryOpen` | 素材ライブラリのドロワーが開いているか。設定に保存する（読むときは `readLibraryPrefs` で検査） |
| `chatOpen` | AI チャットのドロワーが開いているか（素材ライブラリと同時には開かない）。設定に保存する（読むときは `readChatPrefs` で検査） |
| `libraryCardSize` | ドロワーのカードの大きさ（70〜200px）。設定に保存する（`clampCardSize` で範囲に収める） |
| `scratchpadOpen` | スクラッチパッドの一覧を出しているか（畳んでいないか）。設定に保存する（読むときは `readScratchpadPrefs` で検査） |
| `recentColors` | 色の画面の最近使った色（新しい順、5つまで、15色以外）。設定に保存する（読むときは `readRecentColors` で検査し、壊れた値・重複・15色は捨てる） |
| `lastShape` | 図形ボタンに出す・押すと選ぶ図形（直前に選んだ図形）。`setTool` で図形を選ぶたびに変わり、設定に保存する（読むときは `readLastShape` で検査、だめなら四角） |
| `filePath` | 開いているファイルのパス |
| `dirty` | 保存していない変更があるか |
| `edits` | 図を変えた回数。図を変える所はすべて `editor.markChanged()` を通り、ここを 1 つ増やして `dirty` を立てる。保存は「書いた時の数」と「返事が来た時の数」を比べて、書いている間に変更が入ったかを知る |
| `copiedStyle` | 「スタイルのコピー」で取ったスタイル（その起動の間だけ） |

画像のデータは状態とは別の `imageStore` に置き、履歴には入れません。

### 4.3 ファイル形式（`.konai`）

```json
{
  "type": "konai-draw",
  "version": 2,
  "elements": [ … ],
  "appState": { "viewBackgroundColor": "#ffffff", "zoom": 1, "scrollX": 0, "scrollY": 0, "diagramDirection": "LR" },
  "files": { "<fileId>": { "mimeType": "image/png", "dataURL": "data:image/png;base64,…" } }
}
```

version 1（`files` なし）もそのまま読めます。後から足した項目（要素の `groupIds`・`key`、`appState.diagramDirection`）はどれも任意なので、版は 2 のままで、無いファイルは今までどおり読めます。`key` は要素の消えない名前（1〜64 文字、空白なし、図の中で重複なし。2 つ目以降の同じ `key` と不正な `key` は読むときに捨てる）、`diagramDirection` は `diagram` 操作が最後に並べた向き（`TB`・`LR`・`BT`・`RL`。それ以外は捨てる）です。

保存形式をわざと変えるときは、見本 `tests/fixtures/all-elements.konai` を手で直さず `node tests/fixtures/makeAllElements.ts` で作り直し、そのコミットだけに分けます（`tests/fileFormat.test.ts` が見本との1バイトの違いも失敗にします）。

`parse` は次のように壊れた入力に強く作ってあります。

- JSON でないもの、`type` が違うもの、`elements` が配列でないものは、例外を投げずに `{ ok: false, error }` を返す。
- 不正な要素は捨て、足りないスタイルは既定値で埋める。
- `zoom` は `clampZoom` で 0.1〜30 に収める。

### 4.4 保存場所

| 対象 | 場所 | 書き込み方 |
|---|---|---|
| 作品ファイル | ユーザーが選んだパス | ダイアログで選んだパスにだけ書く |
| 自動保存（作業。図ごとに 1 つ） | `userData/works/<ULID>/drawing.konai` | 図の全体（貼り込んだ画像の中身は入れない）。隣の一時ファイルに書いてから rename する（途中で落ちても壊れない）。5.10 |
| 作業の書き留め | `userData/works/<ULID>/meta.json` | 図を書く前に隣（`meta.next.json`）に書き、図を書いたあとに rename で置く：名前、作った時・最後に変えた時、保存先（パス、本当のパス、図が最後に足並みをそろえたファイルの版）、未保存かどうか、人が変えたか、要素の数、**どの図の話か**（`drawing.konai` の中身の版）。5.10 |
| 作業の画像 | `userData/works/<ULID>/images/` | 画像 1 つにつき 1 ファイル、一度だけ書く。使わなくなったものは読み込み時に消す |
| 作業の小さな絵 | `userData/works/<ULID>/thumb.png` | 図を離れるとき・ウィンドウを閉じるときに置く（長辺 320px）。違う図を書くと消す。5.10.1 |
| 取り込んだ古い自動保存の控え | `userData/works/imported.json` | 取り込んだ `autosave.konai` の中身のハッシュ（SHA-256）と、できた作業の ID。5.10 |
| 0.9.6 までの自動保存 | `userData/autosave.konai`、`autosave-images/`、`autosave-file.json` | **読むだけ。書かない・消さない**（最初の起動で作業に取り込む。古い版に戻したとき、古い版がそのまま読める）。5.10 |
| 1 つ目の konai-draw の印 | Windows：名前付きパイプ（設定フォルダから決まる名前。ファイルは無い）。そのほか：`userData/instance.first`（1 つ目のソケットの名前）と `userData/instance.<乱数>.sock`（アプリごとのソケット）。パスが長すぎる・ソケットを置けないときは、一時フォルダの `konai-<設定フォルダのパスのハッシュ>/` | 起動時に作って待ち受け、終了時に消す（`main/instance.ts`）。二重起動の見分けに使う。強制終了で残ったファイルは、次の起動が片付ける。5.10 |
| 設定 | `userData/prefs.json` | うまくいかなくても無視する |
| 設定（テーマ・新しい図の始まり方・ライブラリの一覧・フォントの並び・AI の描き方） | `userData/settings.json` | メインプロセスだけが書く（`main/settingsFile.ts`：書く直前に読み直し、変えた項目だけを重ね、知らない項目を残して、一時ファイル → rename。読めないファイルには書かない）。MCP サーバーは読むだけ |
| 即時反映の状態 | `userData/live.json`（アプリが書く：開いている図・選択）、`userData/live-agent.json`（MCP サーバーが書く：自分が書いた版） | 一時ファイル（`live.json.<8 桁>.tmp`）→ rename。図の中身は入れない。アプリの終了時に `live.json` を空にする。途中で終わった書き込みが残した一時ファイルは、次の起動で片づける |
| AI チャットの起動の材料 | `userData/chat/mcp-<ページ>-<通し番号>.json`（Claude Code に渡す MCP サーバー：konai-draw だけ）、`userData/chat/prompt-<ページ>-<通し番号>.txt`（追加の指示）。会話ごとに 1 組 | 頼みごとのたびにメインプロセスが書き、会話が終わると消す。残った分は次の起動のときに消す（5.33）。会話の中身は入れない（会話の記録は Claude Code が自分の場所に持つ） |
| テンプレート（自分） | `userData/templates/*.konai` | メインプロセスだけが書く（`main/templates.ts`：保存の窓・読み込む…。一時ファイル → rename）。MCP サーバーは読むだけ |
| テンプレート（フォルダ） | 図のあるフォルダ（か、その上のフォルダ）の `konai-draw.templates/*.konai` | アプリは読むだけ。書くのは設定の「フォルダに書き出す…」（フォルダはダイアログで選ぶ）。MCP サーバーは起動したフォルダのものを読む |
| AI の登録が指す入口（AppImage だけ） | `userData/konai-draw-app` | 今の AppImage へのリンク（`main/aiEntry.ts`）。「AI とつなぐ」の画面を出したときに作り、あれば起動のたびに向け直す。自分で作ったリンクは先が `/./` で始まる。それ以外の物が同じ名前であれば触らず、登録には AppImage の場所を使う。書けなくても起動は続く |
| フォルダごとの設定 | 図のあるフォルダ（か、その上のフォルダ）の `konai-draw.settings.json` | アプリは読むだけ（開いている図のフォルダから上へ 16 段まで探す）。書くのは設定画面の「フォルダの設定として書き出す…」（フォルダはダイアログで選ぶ。前からある項目は残す）。MCP サーバーは起動したフォルダのものを読む |
| 素材ライブラリのルート | `userData/library.json` | 1 つ目のライブラリのフォルダ（複数のライブラリになる前の形。古い版が読めるように書き続ける。`settings.json` にライブラリが無いときは、これが 1 つ目のライブラリ `main` になる）。メインプロセスだけが書く |
| サムネイルのキャッシュ | `userData/library-thumbnails/` | PNG・JPEG を長辺 256px に縮めたもの。元のパス・更新日時・大きさで見分け、変われば作り直す |
| 素材のメタデータ | 素材の各フォルダの `konai-library.json` | 保存の直前に読み直し、その画像の項目だけを書き換えて、一時ファイル → rename。知らない項目は残す。壊れた JSON・シンボリックリンクには書かない |
| スクラッチパッド | `userData/scratchpad/<id>.konai`・`<id>.png` | 登録した物を 1 つずつ（ふつうの図のファイル。id は作った時刻が先頭で、名前の順が登録の順）と、一覧に出す小さい絵（PNG、256KB まで。無ければページが作って保存する）。一時ファイル → rename。200 個まで、1 つ 20MB（バイト数）まで。物にならないファイル（空・大きすぎ）は一覧に出さず、図として読めない物は置くときに一覧から外す。メインプロセスだけが書く |

## 5. 主な処理の流れ

### 5.1 描画

1. 状態が変わると `requestDraw()` を呼ぶ。
2. `requestAnimationFrame` で 1 フレームに 1 回にまとめ、`drawScene()` を呼ぶ。
3. `drawScene()` は `devicePixelRatio` と `view` から変換行列を作り、要素、つながる候補の枠、選択枠とハンドル（線・矢印を1本だけ選んだときは両端の丸）、範囲選択の枠の順に描く。描いている途中の線は、つながる先の縁に付けた形で見せる。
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
  participant A as editor/*.ts
  participant H as history
  participant M as main.ts
  U->>A: ポインタ操作 / キー操作
  A->>A: editor.setElements(新しい配列)
  A->>A: unbindMissing → updateBoundArrows
  A->>A: requestDraw()
  U->>A: 操作を終える（pointerup など）
  A->>H: commit(elements)
  A->>A: markChanged()（edits を 1 つ増やす、dirty = true）、タイトル更新
  A->>A: 1 秒のデバウンス（変え続けている間も、3 秒ごとには書く）
  A->>M: workWrite(作業の ID, text, 保存先・未保存か)
  M->>M: works/<ID>/ に、図 → 書き留めの順で、tmp に書いて rename
```

- 要素を変える経路（ドラッグ中のプレビュー、矢印キー、削除、消しゴム、貼り付け、undo/redo、読み込み、スタイルの変更）はすべて `setElements` を通ります。`setElements` は毎回 `unbindMissing` → `updateBoundArrows` を通すので、つながった矢印はドラッグ中もついてきます。選択から消えた ID は `select` で外します。`setElements` は履歴を記録しません。記録は操作の終わりの `commit` だけで、ドラッグ1回・端の丸のドラッグ1回が1手です。
- 選択を変える経路はすべて `editor.select(ids)` を通ります（`tests/editorWrites.test.ts` が、`editor.ts` 以外での `selectedIds` と `state.elements` への代入が無いこと、未保存の印を付ける所が `editor.markChanged()` を通ることを確かめます）。
- 消しゴムは、知らされた点の真下だけでなく、**前の点から今の点までの道のり**にあるものを消します（`pointer.ts` の `eraseAt`）。ページがポインタの位置を知らされるのは 1 フレームに 1 回までなので、速く動かすと点が離れ、その間にある細い線が残っていたためです。`core/hit.ts` の `eraserPath` が、道のりを消しゴムの許容（画面の 8px）以下の刻みの点にし、各点で `eraserHits` を見ます。先に `eraserNear`（道のりを囲む箱が要素の箱に届くか）で近くの要素だけに絞るので、ペンの線の多い図でも遅くなりません。
- 選んだ要素を変形する操作（移動・大きさ・回転・矢印キー・まとめての拡大縮小）は、変形した結果に `unbindUnmoved(…, selectedIds)` をかけてから `setElements` に渡します。矢印だけを動かすとつながりが外れ、つながった図形と一緒なら残ります。
- 線・矢印を描くとき、始点の下の図形（`bindableAt`）と、いま終点がある所の図形（候補）を操作に持ち、離したときにつなぎます。線・矢印を1本だけ選ぶと、枠と回転の操作点の代わりに両端の丸が出ます。丸のドラッグは `endpoint` 操作で、候補の図形に枠を出し、離した所に図形があればつなぎ、無ければ外します。
- ファイルを開いたとき・自動保存から戻したとき（`loadScene`）は、`setElements` で付け直した結果を `history.reset` に渡し、未保存の印は付けません。
- 削除した図形を undo で戻すと、履歴のスナップショットにはつながりが残っているので、つながりも戻ります。
- 履歴は要素配列を JSON にしたスナップショットで持ち、最大 200 件です。内容が同じなら記録しません。
- 矢印キーでの移動は、キーを離したときにまとめて 1 件として記録します。
- 削除・複製・重なり順は `editor.applyOps`（5.13）を通り、1回が1手です。

### 5.4 付箋

- 折り返しは `wrapText(text, maxWidth, measure)`（`src/core/wrap.ts`、DOM なし）。改行で段落に分け、英数字の連続は単語として、それ以外は1文字ずつ並べ、入らない単語は文字単位で切る。折り返した所の空白は落とす。付箋の高さは `noteHeight` = `max(minHeight, 余白×2 ＋ 行数×fontSize×1.25 ＋ 日付の行)`。
- 置く：付箋ツールの押す〜離すは `draw` 操作。離したときに `placeNote` でクリックなら 200×200、ドラッグならその大きさ（`minHeight` はその高さ）にして要素に足し、すぐ文字入力に入る。置いた付箋は文字を確定したときに初めて記録するので、置いて打つまでが undo 1 回分。
- 文字入力：今の `<textarea>` を付箋の内側（余白 12 の内側）に、同じ幅・同じフォントで出し、`class="note"` で `white-space: pre-wrap; overflow-wrap: anywhere` にして `wrapText` に近い折り返しにする。ズームは `scale`、回転は付箋の中心を軸にした `rotate` で文字と同じように合わせる。打つたびに付箋の文字と高さを（記録せずに）`setElements` で変えるので、付箋も、つながった矢印も伸び縮みについてくる。入力中の付箋は文字だけ描かず（`bareId`）、紙と日付は描く。
- 高さを保つ流れ：入力の確定・フォントの変更・スタイルの貼り付けは `fitNote` で、大きさの変更は `resizeNote`（上下に引いた高さを新しい `minHeight` にし、引いた辺の反対側を動かさない）で、undo/redo・ファイルの読み込み・フォントの読み込み後は文字枠と同じ `fixTextSizes`（`refitTexts` ＋ `refitNotes`）で計算し直す。
- 次のスタイル：パネルが「付箋だけ」（付箋だけを選んでいる、または付箋ツールで何も選んでいない）のときは付箋の色見本を出し、変えた値は `currentNoteStyle` に入る。図形と一緒に選んだときは図形の色見本で両方に効き、`currentStyle` に入る。設定から読むときは `readNoteStyle` で1項目ずつ検査する（紙の色は付箋の5色だけ）。
- 複製・貼り付けの付箋は `datedNow` で `createdAt` を今にする（新しいメモとして扱う）。

### 5.5 ぼかし

- データ：`blur` 要素は四角い範囲と `mode`・`strength` だけを持ち、画像は書き換えない（`.konai` には元の画像が残る）。強さは図の単位で、なめらかの半径 4 / 8 / 16、モザイクのマス 6 / 12 / 24（`BLUR_RADIUS`、`MOSAIC_CELL`、`blurAmount`）。読み込み（`parse`）で知らない値は `blur`・`medium` に、`opacity` は 100 にそろえる。当たり判定・消しゴムは範囲の内側全体。`isBindable` ではないので矢印はつながらない。
- 置く：ぼかしツール（B）の押す〜離すは `draw` 操作。`createBlur(x, y, currentBlurStyle)` から始め、離したときに `blurIsClick`（3 画面 px 未満が縦横とも）なら何も足さない。
- 描く（`render.ts` の `drawBlur`）：要素は重なり順に1つずつ描くので、ぼかしの番が来た時点でキャンバスにあるのが「下にあるもの」。
  1. 今の変換（`getTransform()`：表示のズーム・スクロール・dpr、または書き出しの倍率と原点、それにぼかし自身の回転）で範囲の4隅を**キャンバスの画素**に移し、その外接矩形をキャンバスと重ねる。重ならなければ何もしない（画面外のぼかしはとばす）。1 図単位あたりの画素数は変換の拡大率 `hypot(a, b)` で、半径・マスはこれを掛けた画素数にする。
  2. なめらか：見えている部分を半径の2倍だけ広げた範囲の画素を作り置きのキャンバス（`OffscreenCanvas`）に写し、`filter = blur(半径px)` で描き直す。広げた範囲がキャンバスの外に出る所は端の画素を引き伸ばして埋め、さらにぼかす前の画素を下に敷くので、結果に透けた画素は出ない。
  3. モザイク：範囲の角から数えたマス目で、見えているマスを覆う範囲を写し、マス1つを1画素に縮め（混ぜた色）、補間なし（`imageSmoothingEnabled = false`）で元の大きさに戻す。マス目は範囲の角に付くので、画面を動かしても模様は動かない。
  4. 今の（回した）変換で範囲の四角を `clip` してから、変換を外して結果を画素の位置に描き戻す。透明度・合成は常に不透明・`source-over`。
- 画面と書き出しは同じ `drawElement` を通るので、同じぼけ方になる（ズームしても図の単位で同じ強さ）。選択の PNG では選んだ要素だけを描くので、ぼかしの下にある選んだ要素がぼける。
- 枠：`drawScene` の `blurOutlines`（ぼかしツールのとき）で全部の、選択中ならそのぼかしの、範囲を点線で描く。書き出し（`renderPng`）は要素だけを描くので枠は出ない。
- パネル：ぼかしの選択・ぼかしツールでは「ぼかし方」「強さ」だけを出す。`mode`・`strength` の変更は `currentBlurStyle` に入り、選んだ要素ではぼかしだけが受け取る（`applyStyleTo`。図形と一緒に変えた透明度はぼかしに効かない）。スタイルの貼り付けも、ぼかしだけを選んでいれば `currentBlurStyle` に入る。

### 5.6 ブロック矢印と図形ボタン

- データ：`blockArrow` 要素は箱（`x`・`y`・`width`・`height`）の中で右向きに描き、向きは `angle`（右 0・下 π/2・左 π・上 3π/2）。形は `blockArrowPoints`（`src/core/blockArrow.ts`、DOM なし）が頂点を返し、`render.ts` は rough.js の `polygon` で描く（角の丸めは無い）。両方向では矢じりをそれぞれ全長の半分までに縮め（`headLength`）、重ならない。矢じりどうしが真ん中で会うと、軸の無いひし形になる。読み込み（`parse`）で範囲外・壊れた比率は既定に、`double` が真偽値でなければ `false` にする。
- 当たり判定：輪郭の多角形で、塗りがあれば内側（`insidePolygon`）、無ければ輪郭の近く。消しゴムも同じ。`isBindable` で、矢印・直線は**箱**の縁につながる（`gauge` は四角と同じ）。大きさの変更・まとめての拡大縮小・回転・移動は箱の四角と同じで、比率はそのまま。
- 描く：図形ボタンでブロック矢印を選び、押す〜離すは `draw` 操作。`createBlockArrow(x, y, currentStyle, currentBlockArrowStyle)` から始め、動かすたびに `blockArrowFromDrag` で、ドラッグの縦横の大きいほうを長さ・向きにし、もう一方を太さにして、箱の中心をドラッグの中心に、角度を向きにする（尾が押した所、先が離した所）。離したときに `blockArrowIsClick`（3 画面 px 未満が縦横とも）なら何も足さない。
- 黄色い操作点：ブロック矢印を1つだけ選ぶと（`editor.selectedBlockArrow()`）、`drawScene` の `shapeHandles` に `blockArrowHandlesAt(el, zoom)` を渡して描く。矢じりの操作点は軸の上の縁と（先の）矢じりの付け根の角、軸の操作点は軸の上の縁の真ん中。どちらも枠から 16 画面 px 内側に収める（`HANDLE_INSET`）ので、枠の8つの操作点・回転の操作点と重ならない。押した所が操作点から 7 画面 px 以内（`pickBlockArrowHandle`、矢じりの方が先）なら、枠の操作点より先に `adjust` 操作になる。ドラッグの量を要素の向きに戻し（`dragBlockArrowHandle`）、矢じりは長さ方向、軸は太さ方向の動きで比率を変えて範囲に収める（両方向の矢じりは 0.5 まで）。離したときに変わっていれば `commit` で1手。
- パネル：四角と同じ項目から「角」を除き、「向き」（`double`）を足す（`STYLE_SECTIONS.blockArrow`）。向きの変更は `currentBlockArrowStyle` に入り、選んだ要素ではブロック矢印だけが受け取る（`applyStyleTo`）。スタイルのコピーでも向きはブロック矢印だけに付く。
- 図形ボタン：ツールバーの `#shape-button` は `state.lastShape` の絵（図形ごとの `svg[data-shape]` のうち1つ）と名前・キーを出し、図形のツールのとき押された表示になる（`panel.ts` の `updateUi`）。押すと `setTool(lastShape)`。`#shape-menu-button`（▾）・ボタンの右クリック・長押しで `shapeMenu.ts` が一覧を開く（右クリックメニューと同じ `createContextMenu`。項目にボタンの絵の複製を付ける）。R・D・O（2・3・4）は今どおり `setTool` を呼び、`setTool` が図形のときに `lastShape` を変えて設定に保存する。正円（`circle`）は道具だけの名前で、要素は縦横が同じ `ellipse`（`elementTypeOf`・`squareFromDrag`）。

### 5.6.1 自由図形

- データ：`freeshape` 要素はペンと同じ `points`（`x`・`y` からの相対、最初の点が [0, 0]）を持ち、閉じていることは型で表す（最後の点は最初の点に戻さない）。`hasPoints` に入るので、箱（`bounds`）・大きさの変更（`fitToBox`）・回転後の箱はペンと同じ。読み込み（`parse`）は壊れた点を外し、最初の点と同じ最後の点を外し（`withoutClosingRepeats`）、3点未満なら捨てる。
- 描く：図形ボタンの一覧で選び、押す〜離すは `draw` 操作。`createElement('freeshape', …, currentStyle)` に動かすたびに `addPoint`。描いている間は `editor.ts` が `freeshapeStroke` で開いたペンの線として見せる。離したときに `finishFreeshape(el, zoom)`（`src/core/freeshape.ts`）が、縦横とも 3 画面 px 未満なら `click`（何もしない）、終点が始点から `CLOSE_DISTANCE`（20 画面 px）より遠ければ `open`（何も作らずトースト「描き始めの近くで離すと図形になります」）、そうでなければ閉じた図形を返す（始点と同じ終点は外し、3点未満なら `click`）。距離は図の単位 × ズームで比べるので、ズームによらず画面での見た目の距離で決まる。図形なので鍵が無ければ選択ツールに戻る（`returnsToSelection`）。
- 描画（`render.ts` の `drawFreeshape`）：輪郭は `smoothPoints`（ペン・蛍光ペンと共通の、点の中点を通る2次曲線。閉じた形では最後と最初の点の間も同じように通る）の `Path2D`（要素ごとにキャッシュ）。背景はベタなら輪郭を偶奇規則で塗り、斜線・網掛けは rough.js の `polygon`（線なし、図形の粗さ）を輪郭で `clip` して描くので、へこんだ形・自分と交差する形でも外に出ない。そのあと輪郭をペンの線（太さ ×1.5、丸い端、点線・破線）で描く。回転は `drawElement` の変換で線と背景が一緒に回る。塗りつぶしの探す絵（`plain`）では背景を描かず、輪郭を実線で描く。
- 当たり判定：背景があれば点の多角形の内側（`insidePolygon`、偶奇規則）、無ければ輪郭（最後の点から最初の点への辺も）の近く。消しゴム（`eraserHits`）は背景があっても輪郭の近くだけ。
- 接続線・塗り：`isBindable`（箱で `gauge`・面積を計算。短い辺 160 以下は内側どこでも、大きいものは縁の近く）と `canHoldFills`（`chooseOwner` は回転後の箱で選ぶ）に入る。中にある図形とは無関係で、一緒には動かない。
- パネル：四角と同じ項目から「角」を除き、「形」を足す（`STYLE_SECTIONS.freeshape`）。形以外の次のスタイルは `currentStyle`、形と角（`roundCorners`）は `currentFreeshapeStyle`（設定に保存）。「角」の行は形が直線・直交のときだけ出す。
- 読み取り（`src/core/sketch.ts`、離したとき）：閉じた線が 3 辺の三角形（1 辺が水平か垂直から 15° 以内、頂点が底辺の中ほどの上）なら三角形の図形（`shape: 'triangle'`、向きは `direction`）にする（形が楕円・曲線のときはしない。undo で描いたままの形）。閉じない線がまっすぐなら線、先に矢じりを続けて描いていれば矢印（`headedTip`。始まりからいちばん遠い点を先とし、その後が片側か両側の矢じりか。片側だけは線の 45% まで・15〜65° の角。矢じりは塗り、undo で描いたままのペンの線）。線の端（16px 以内）に描いた「く」の字は、その線を矢印にする。ほかは今までどおり。
- Shift：描いている間、`stepFreeshape`（`freeshape.ts`）が Shift の押された点（アンカー、`draw` 操作の `anchor`）から今の点までをまっすぐな辺にする（アンカーより後の点を捨てて今の点を置く）。離すとその辺が決まり、続きは手描き。
- 重なり順：描いた自由図形は `placeEnclosure` で、回転後の箱が自分の箱に収まる要素のうちいちばん下のものの直下に入る（背景で中のアイコンを隠さない）。何も囲まなければ一番上。
- 形（`src/core/freeshapeForm.ts`）：要素は `form`（`hand`・`straight`・`orthogonal`）と、`hand` 以外のとき手描きの元の点 `handPoints` を持ち、`points` は見えている形。`reform(el, form)` が元の点から作り直す。直線は閉じた輪郭の RDP（`simplifyClosed`、許容値は対角線の 3.5%・3〜15、始点を過ぎた描き終わりは先に切る）。直交はその角で辺を分け、斜めの辺だけを半分の許容値で細かく見直し、許容値の 1.5 倍より短いかけらと、両隣の辺が 1.5 倍以上長い斜めの辺（丸い角）は辺にせず、±20° 以内の辺を水平・垂直の続きにまとめ、各辺の位置を元の点（両端 15% を除く）の平均で決めて交点を頂点にする。4辺未満・長さ 0 の辺・自己交差・面積の大きな変化は失敗で、直交の失敗は直線に、直線の失敗は手描きに戻る（`formToast` の知らせ）。楕円（`fitEllipse`）は線の長さで重みづけした重心と分散の主軸、主軸の座標系での `p·u² + q·v² = 1` の最小二乗で当てはめ、正規化した半径の誤差が平均 0.06・最大 0.2 を超えれば失敗（形は変えない）。短軸÷長軸 0.9 以上は真円、水平・垂直から 10° 以内は傾きなしにして 64 点にする。直線・直交は `roundCorners` で角を丸める（四角と同じく隣の辺の短いほうの 25%、最大 32）。楕円・丸い角は `freeshapePath` の SVG パスを rough.js の `path` で描く。`rounded` は自由図形では使わない（既存の図形の多くが `true` を持つため）。回転した図形は箱の中心が動く分だけ戻し、見た目の位置を保つ。パネル・スタイルの貼り付け（`applyStyleTo`）・離したとき（次の形が手描き以外）に効く。`fitToBox` は `handPoints` も同じに伸ばす。描画は手描き以外なら rough.js の `polygon`（角を保つ）。

### 5.6.2 括弧と線の色「なし」

- 括弧（`brace`）：図形ボタンの6つ目。押す〜離すは `draw` 操作で、`createBrace(x, y, currentStyle, currentBraceStyle)` を四角と同じ `sizeFromDrag` で大きさにする（逆向きのドラッグも箱に直る）。形は向きに沿った座標（尖りが 0、両端が箱の奥行き）で作ってから箱に置く：両端と中央の尖りを、長さの 1/4 と奥行きの半分の小さいほうの曲がりで背骨（奥行きの半分）につなぐ2次曲線。rough.js の `path`（背景なし）で描く。当たり判定・消しゴムは `braceOutline` の近く（箱の内側は当たらない）。`isBindable` に入り、矢印は箱につながる。塗りの持ち主にはならない。「向き」の行（`direction`）は次の括弧の既定 `currentBraceStyle`（設定に保存）。
- 線の色「なし」：`STROKE_COLORS` の先頭に `transparent`。パネルは、対象がすべて `canDropStroke`（四角・ひし形・楕円・ブロック矢印・自由図形）のときだけそのボタンを出す。`newElement` は、ほかの種類を「なし」で作ろうとすると既定の線の色にし、`applyStyleTo` とパネルはほかの種類に「なし」を付けない。描画は線を透明で描くだけ。塗りつぶしの探す絵（`plain`）では、線が「なし」の図形も輪郭を濃い色で描く（`probeOptions`、自由図形は `penLine`）。
- 塗りつぶしツールは、塗った後も選択ツールに戻らない（`HANDS_BACK` に入らない）。

### 5.6.2.1 図形の中の文字と線のラベル

- データ：文字を持てる要素（`canHoldLabels`：四角・ひし形・楕円・自由図形・ブロック矢印・画像）は `labels`（位置ごとの文字）・`labelSize`・`labelFont`、直線・矢印は `label`・`labelSide`・`labelAt`（線の上の場所。始めからの割合。無ければ真ん中。解除した Mermaid 図の線が持つ。経路・端・並べ方を変えると、文字を消すと外れる）・`labelSize`・`labelFont`。要素の項目なので、移動・大きさ変更・回転・複製・貼り付け・undo・保存は何もしなくてもついてくる（AI から「中央にこれ、右上に VOUT」と1回で作れる形。フェーズ2の MCP 向け）。
- 描画（`render.ts`）：図形の文字は `drawElement` の回転の中で、持ち主と塗りのあと（`drawShapeLabels`）。線のラベルは回転の外で、線の真ん中に水平に（`drawLineLabel`。線上なら背景色で線を切る）。塗りつぶしの探す絵には描かない。フォントは `loadTextFonts` がラベルの文字も読み込む（canvas は自分では文字の分のフォントを求めない）。
- 編集（`text.ts`）：`EditTarget.label`（位置または `'line'`）。入力欄はラベルの描かれる所に重ね（`layoutLabelEditor`、図形と一緒に回す）、文字そのものは透明でキャレットと選択だけ見せ、打つたびに `withLabel` で要素を描き直す（記録しない）。確定で変わっていれば undo 1手。ダブルクリック（`pointer.ts`、背景なしの図形でも箱の中なら `labelHolderAt`）と Enter（`keyboard.ts`）で `labelTarget`（`editor.ts`）を開く。
- 選ぶ（`core/pick.ts` の `pickAt`。選択ツールの押す・ダブルクリック・右クリックが使う。消しゴムと範囲選択は `hit.ts` のまま）：上の要素から順に `hitTest`、または**図形の文字の上**（`shapeLabelLayout` の行ごとに、その行の文字の幅だけ。中央の文字の置き場は箱の幅いっぱいなので、置き場ではなく文字そのもの。回した図形は戻した座標で見る）。背景なしの箱は縁と文字で選べ、文字のない内側は後ろの要素に届く。
  - **文字を並べる前に外す**（`textMayReach`）：押すたびに図の全部の図形を通るので、押した点に文字が届くはずのない図形は、測らず・並べずに外す（外さないと、箱 4,000 個の図で 1 回の押す処理が 3.7 ms から 260 ms になった）。届く範囲は文字数と行数だけから決める：中央の文字は箱の幅で折り返すので、横は箱の幅 + 1 文字、縦は中心から（文字数 + 1）行の半分まで。辺・角の文字は折り返さないので、箱からいちばん長い行の文字数 × 文字の大きさ × `WIDEST_EM`（UTF-16 の 1 単位を最大 4 em と見る。かな・漢字は 1）まで横に、行数ぶん縦に。文字は箱の外へいくらでもはみ出せるので、決まった余白では足りない。テストは `measure` の呼ばれる回数で見る（遠い所の押すは 0 回、近くでも図の大きさによらず同じ回数）。
  - **線のつながった端**（`shapeAtJoinedEnd`）：当たったのが線・矢印で、押した点が**つながった端の近く**かつ**つながり先の輪郭が線と同じくらい近い**（輪郭までの距離 ≤ 線の表面までの距離 + 端と輪郭のすきま）なら、線ではなくつながり先を返す。端は輪郭の `BIND_GAP`（4px）手前で止まり、選ぶ許容（6 画面 px）の中にあって、線は箱より上に描かれるので、矢印の付いた辺をつかむと矢印が取れて箱から外れていた（2026-12-27）。比べるのは図の上の距離なので、倍率によらない：線の上は端まで線、端と輪郭のすきまと輪郭の上は箱（輪郭の許容を選ぶ許容＝6 ÷ 倍率にすると、25% 以下で短い矢印が丸ごと箱に取られた）。すきまは端ごとに測る（`gapToOutline`。斜めに出会う線では 4px より小さい）。回した線は戻した座標で距離を測る。箱の内側に固定した端（アンカー）は輪郭にないので、線のまま。つながり先と線の間に別の図形（線でないもの）が重なっている所では、つながり先を返さない（見えていない箱は選ばない）。選んだ線の端の丸（`endUnder`）は `pickAt` より先に見るので、箱の縁の上でもつかめる。
- パネル：文字のある要素を選んだとき、と図形・線の文字を打っている間（`editor.editing.label`。空でも）に「フォント」（`labelFont` に付く）・「文字の大きさ」（フォントのすぐ下）・「ラベルの位置」（線だけ）。打っている間はフォントの欄・文字の大きさの欄・フォントの一覧へカーソルが移っても打ち終えず（`text.ts` の `TYPING_CONTROLS`）、変更は打っている要素だけに当て、記録せずに `editor.resumeTyping` で文字の箱を並べ直してカーソルを戻す。打ち終えたとき（`finishLabel`）、文字が同じでも要素が記録と違えば 1 手を記録する（設計：`docs/superpowers/specs/2026-12-25-label-size-while-typing-design.md`）。

### 5.6.3 線のルート（直線・直交・曲線）と矢じり

- データ：直線・矢印は `route`・`corners`（`sharp`・`round`・`smooth`。0.6.0 の `roundElbows: true` は `round`）・`bend`・`startArrowhead`（と `endArrowhead`。直線も持てる。`arrow`＝＜、`triangle`＝▲、`dot`＝●）・`arrowheadSize`（`small`・`medium`・`large`。無ければ中。`src/core/arrowheads.ts`）を持つ。`points` はいつも見えている形の折れ線なので、当たり判定・箱・範囲選択・書き出しは今のまま。
- 作り直し：`updateBoundArrows`（`setElements` のたびに呼ばれる）の `follow` で、直交・曲線の線は、つないでいるかどうかにかかわらず `routePoints` で作り直す（変わらなければ同じオブジェクト、角度は 0）。端の仕様は、つないだ端は相手の回転後の外側の箱、つないでいない端は今の端の点。向きは2つの箱の水平・垂直のすき間の大きいほう（重なれば中心の差）。つないだ端は相手に向いた辺の中点から `BIND_GAP` 外。輪郭が箱の辺より内側にある図形（三角形・斜めに回した図形など）は、道すじは箱のまま、端だけを輪郭まで延ばす（`insetOf`・`RouteEnd.inset`。0.5px 以内の差は変えない）。直交は「出る → `bend` の位置で直角 → 横切る → 直角 → 入る」、一直線の点と長さ 0 の区間は省く。曲線は出入りの向きに距離の半分だけ伸ばした制御点の3次曲線を 25 点に。描く・端を動かす・図形を動かす／大きさ変更／回転・貼り付け・ルートの切り替えはすべてここで追従する。直線に戻すときは `withRoute`（`applyStyleTo` から）で両端だけにする。
- 描画：`round`（直交・途中の点がある直線。角ごとに `min(16, 隣の区間の半分)`）、`smooth`（最初の点から、各途中の点を制御点に次の区間の中点（最後は終点）へつなぐ2次曲線。点が1つなら1本の2次曲線で角の内側を回る）、曲線ルート（点の中点を通る2次曲線）は `linePath` の SVG パスを rough.js の `path` で、ほかは `linearPath`。なめらかな線のクリックは `lineOutline`（曲線を細かく分けた点）で判定する。矢じりは各端の最後の区間の向き（曲線では接線）に、長さ `arrowheadLength`（大きさの 15・30・45 と線全体の半分の小さいほう）、開き ±20°。▲ は同じ3点を rough.js の `polygon`（線の色で `solid` 塗り）で描く。● は半径が長さの 0.3 倍（線の太さの 1.5 倍以上、長さの半分まで）の円で、端の点に内側から接する。図形につないだ ● の端は、`updateBoundArrows` の `dotsSeated` が最後の区間に沿ってずらし、円を図形の輪郭に接させる（斜めに入っても図形に隠れない）。当たり判定と消しゴムは円の中も線とみなす。
- 曲がる位置：直交の線を1本選ぶと、真ん中の区間の中点に黄色い操作点（`shapeHandles`）。`bend` 操作で `bendAt` が縦の区間なら左右、横の区間なら上下の位置を比率（0〜1）にする（測る範囲は `bendWay`。線の端とは限らない）。つなぎが外れるとき（消す・離して動かす・線だけ複製・端を引き離す）は `keepTurns` が `bend` を測り直し、曲がる所を見えていた位置に保つ。undo 1手。
- パネル：「ルート」「角」（とがり／まる／なめらか。直交か途中の点がある直線のとき、何も選んでいなければ曲線以外）「始点」「終点」（選んだ線だけ）「矢じりの大きさ」（矢じりのある線を選んだとき、何も選ばず矢印ツールのとき。次の線にも使う `currentLineStyle.arrowheadSize`、設定に保存）。
- 途中の点（直線ルート）：1本だけ選んだ直線は `waypointHandles` の白い点（角）と薄い点（画面で 24px 以上の区間の中点）を出す。押す所は端の点が先、次に角、次に区間の中点。`waypoint` 操作で、3画面 px 動いてから中点なら `insertWaypoint`、角なら `moveWaypoint`（動かさずに離せば何もしない）。角のダブルクリックで `removeWaypoint`。どれも回転を点に畳み込む（`moveEnd` と同じ）。つないだ端は今どおり隣の点に向けて縁に置く。ルートと角は次の直線・矢印の既定 `currentLineStyle`（設定に保存、直線ツールと矢印ツールで共通）。矢じりは要素ごと。


### 5.6.4 点と腕で決まる曲線（線と自由図形の輪郭）

設計：`docs/superpowers/specs/2026-12-22-bezier-design.md`。

- データ：線・矢印（`route: 'curve'`）と自由図形（`form: 'curve'`）は `handles?: (CurveHandle | null)[]` を持てる。`points` と同じ数で、`CurveHandle = [inDx, inDy, outDx, outDy]`（点からのずれ）、`null` は角。隣り合う 2 点の間は 3 次ベジェ（`stretch`）。`handles` の無い曲線の線はこれまでどおり両端から作る S 字（25 点）で、`isShaped`（腕あり）・`isLaidOut`（直交か腕なしの曲線＝作り直す線）で分ける。ファイルの版は 2 のまま（`readHandles` が数と値を検査し、曲線でない線・曲線でない自由図形の `handles` は捨てる）。
- 形を使う所は 1 つの道筋：`drawnPoints(el)`（`elements.ts`。区間ごとに 16 等分した折れ線、要素ごとに WeakMap でキャッシュ）と `lineOutline`。箱（`bounds`）・クリックの当たり・矢じり・ラベルの位置・注意（線が箱を横切る）・ミニマップ・回転後の箱がこれを使う。描画は `curvePath` の SVG パスを rough.js の `path` に渡す（`seed` が同じなら同じ揺れ。自由図形は色鉛筆の塗りも重ねる）。
- つないだ端：`follow` は腕のある曲線を作り直さない。端は腕の先（無ければ隣の点）を向いて図形の縁に付き、端が動いても腕の先は元の場所に残す（`throughCurve`）ので、図形を動かすたびに形が変わらない。`autoLayout` は `unshaped` で自動の曲線に戻してから並べる。
- ルートの切り替え（`withRoute`）：途中の点がある直線 ⇄ 曲線は点を保つ（曲線にすると `smoothHandles`）。腕のある曲線でもう一度「曲線」は `unshaped`。自動の曲線の真ん中を引くと `shaped` で 2 点＋腕にしてから点を足す（見た目は同じまま）。
- 画面：`state.activePoint`（選んだ点）。重ね描き（`overlay.ts`）は点・区間の真ん中の薄い点・選んだ点の腕（四角いつまみ）。操作は `waypoint`（線の点）・`outlinePoint`（輪郭の点）・`curveHandle`（腕。Alt で片側だけ）。Alt＋クリックで角／なめらか、ダブルクリックで点を消す。押す所は 腕 → 輪郭の点 → 線の点 の順。右クリックの「自由な曲線に変える」は `toFreeCurve`（id・key・文字・色・塗り・つないだ線を保つ）。
- 文字の箱：曲線の自由図形の文字は、点の広がりの箱に置く（`freeshapeBox`。雲のこぶは点の外へふくらむので、上の題が雲の中に入る）。
- 窓口（`ops.ts`）：`connect`・`reconnect` の `via` と `route: "curve"` で点を通る曲線、`create` の `freeshape` は `points`（閉じたなめらかな輪郭）か `contains`（`cloudAround` の雲。中身の下に入れる。`type: "cloud"` に `contains` も同じ。同じリストの中で中身が動けば `refitClouds` で囲み直す。`update` の `set.contains` で囲み直せる）。`diagram` のグループは `shape: "cloud"`。線・矢印の `create` に `from`・`to` があれば `connect` として通す（評価で、モデルがそう書いて断られていたため）。
- 雲はレイアウトの枠（`autoLayout.ts`）：`isCloud`（曲線の自由図形）は `layoutTree` の枠になれる。枠の余白は `CLOUD_ROOM`（80px。こぶの出っ張りまで）で、並べたあと `cloudAround` で描き直す。作ったままの雲かどうかは `cloudRoomOf`（同じ箱から同じ雲ができるか）で見分け、人が形を付けた輪郭は雲に作り直さず `fitToBox` で大きさを合わせる。雲の置き場所の基準は中身の箱から決める（雲の箱はこぶの先までで、取っておいた余白より少し小さいため。繰り返してもずれない）。`describe` は線の `via`、曲線の自由図形の `form`・`points`。

### 5.7 ファイル操作（IPC）

| チャネル | 方向 | 種類 | 内容 |
|---|---|---|---|
| `open-file` | Renderer → Main | invoke | 開くダイアログを出し（はじめの一覧は `.konai`・`.json`・`.png`）、`{ path, text }` を返す。図の入っていない PNG は開かず、画像として挿入する方法を出す |
| `save-file` | Renderer → Main | invoke | 許可済みのパスなら上書きし、それ以外なら保存ダイアログを出す。ダイアログが返した名前に拡張子が無ければ足す。足した名前のファイルがすでにあれば（ダイアログが確かめていない名前なので）、書く前にアプリが聞く。「いいえ」ならダイアログに戻る。今開いている図そのものなら聞かない（`main/exportPath.ts` の `settleTarget`。PNG・SVG の書き出しも同じ）。同じファイルへの書き込みは頼まれた順に 1 つずつ（`main/turns.ts`）。書く前に見つかっていた外からの変更は、返事より先にページに届く |
| `export-png` | Renderer → Main | invoke | PNG の data URL を受け取り、デコードして保存する |
| `open-images` | Renderer → Main | invoke | 画像を選ぶダイアログを出し、バイト列を返す（大きすぎるものは名前だけ返す） |
| `works-start` | Renderer → Main | invoke | 起動のはじめに 1 回。0.9.6 までの自動保存を 1 回だけ取り込み、要らない物を片付けてから、**選べる作業の一覧**（`works-list` と同じ）と、**この起動に図が渡されているか**（`asked`）を返す。どの作業も、自動では開かない（5.10） |
| `work-read` | Renderer → Main | invoke | 作業（ID）の図を、画像を戻して返す。保存先があれば、そのファイルの今の状態（前のまま・変わった・読めない）と中身も返す。下書きの名前（`name`）も返す。呼んだウィンドウが、その作業の持ち主になる |
| `work-new` | Renderer → Main | invoke | 新しい作業の ID（ULID）を作って返す。下書き（`draft`）なら、**名前もこのときに決めて返す**（「無題 N」の空いているいちばん小さい番号。ページが名前を渡したとき——PNG に入っていた図——はその名前）。まだ書いていない下書きの名前も、使用中として数える。呼んだウィンドウが持ち主になる。フォルダは、最初の書き込みで作る |
| `work-write` / `work-image` | Renderer → Main | invoke | 作業（ID）に図・画像 1 つを書く。**持ち主のウィンドウだけ**。図には、保存先・未保存かどうか・取り込んだ版・人が変えたか・前の書き込みから変わったか、を付ける。書けたかどうかを返す |
| `works-list` | Renderer → Main | invoke | 選べる作業の一覧（下書き：人が変えていて要素が 1 個以上のもの。保存先つき：未保存の変更があるものだけ。新しい順。どれかのウィンドウが開いていれば `open`）。**保存先のファイルは見ない**（応えないフォルダで一覧が止まらない） |
| `work-discard` | Renderer → Main | invoke | **自分が持っている**作業をフォルダごと捨てる（残さない図から離れたとき：一度も変えていない・空の下書き、保存先つきの作業）。持っていない作業は捨てない |
| `work-leave` | Renderer → Main | invoke | 自分が持っている作業を手放す（残す下書きから離れたとき。最後の書き込みのあと）。一覧で「開いています」でなくなる |
| `work-peek` | Renderer → Main | invoke | 作業の図を、見るためだけに返す（一覧の小さな絵用）。持ち主にならない。何も書き換えない。画像は合わせて 12MB まで付ける |
| `work-throw-away` | Renderer → Main | invoke | 一覧の「捨てる」。**main が人に尋ねてから**（「この下書きを捨てますか？」「保存されなかった変更を捨てますか？」。捨てる／キャンセル）、作業を捨てる。どれかのウィンドウが開いている作業は、尋ねずに断る。ページだけでは、人の答えなしに一覧の作業を消せない |
| `work-of-file` | Renderer → Main | invoke | そのファイル（人が開いた・保存したパスだけ）の、未保存の変更を持つ作業の ID（誰も開いていないもの。無ければ null）。ファイルを開くとき、変更入りで開くために使う（5.10.1） |
| `load-prefs` / `save-prefs` | Renderer → Main | invoke | 設定の読み書き |
| `confirm-discard` | Renderer → Main | invoke | 未保存の確認。`save` / `discard` / `cancel` を返す。尋ねるのは、**保存済みのファイルに未保存の変更があるとき**（「保存しないと、前に保存したあとの変更は失われます。」）と、下書きを自動で残せなかったとき（`drawing`：起動に失敗した回、ディスクがいっぱい）だけ。ふつうの下書きでは尋ねない（5.10.1） |
| `edit-command` | Renderer → Main | send | 右クリックメニューからコピー・切り取り・貼り付けを起こす |
| `set-title` | Renderer → Main | send | ウィンドウタイトルを変える（200 文字まで）。開いている図のファイルと、未保存の変更があるかどうかも付ける（5.31 の戸口の答えと、メニュー「保存済みの中身に戻す」を押せるかどうかに使う） |
| `work-set-aside` | Renderer → Main | invoke | **自分が持っている**保存先つきの作業を、下書きに変える（保存先のファイルが外で変わっていた・無くなったとき。書き留めだけを書き換え、図と画像には触れない）。同じファイルのほかの控えも下書きに変える。中身が空なら捨てる。残した下書きの名前を返す（5.10.2） |
| `revert-file` | Renderer → Main | invoke | 「保存済みの中身に戻す」。人に確かめてから、今の図のファイルを読んで返す（取り消した・読めない・図として読めないときは返さない。読めないときは知らせる）。5.10.2 |
| `close-asked` / `close-heard` / `close-answer` | Main ⇄ Renderer | send | 人がウィンドウを閉じようとしたときの問い（5.10.2）。ページは聞こえたらすぐ `close-heard` を呼び（invoke。答えは「まだ尋ねているか」：2 秒の打ち切りの後に遅れて聞こえたページには「いいえ」が返り、ページは尋ねない）、尋ね終えたら `close-answer`（閉じてよい・閉じない）を返す |
| `open-asked-ready` / `open-asked` | Renderer → Main（send）/ Main → Renderer（send） | send | ページが、外から頼まれた図（`konai-draw <図のファイル>`。5.31）を受け取れると伝える／main が、頼まれた図の絶対パスと、一緒に渡されて開かない図の数を渡す |
| `tell-unopened` | Renderer → Main | invoke | 一緒に渡された図のうち、開かなかった数を、窓で人に知らせる（5.31。1〜999 の整数だけ） |
| `asked-is-open` / `open-asked` | Renderer → Main | invoke | 頼まれた図が、開いている図と同じファイルか／頼まれた図を読む（`open-file` と同じ形を返す。頼まれたパスだけ） |
| `library-choose-root` / `library-root` | Renderer → Main | invoke | 素材のルートをフォルダ選択のダイアログで選ぶ（`userData/library.json` に保存）／今のルートを返す |
| `scratchpad-load` / `scratchpad-read` / `scratchpad-add` / `scratchpad-thumb` / `scratchpad-delete` | Renderer → Main | invoke | スクラッチパッドの一覧（id と小さい絵。中身は入らない）を返す／id の物の文を返す（置くとき）／登録する（文と小さい絵を渡し、id が返る）／絵の無い物の小さい絵を保存する／id の物を消す。ページはパスを渡さない |
| `library-list` | Renderer → Main | invoke | ルートからの相対パスのフォルダの、サブフォルダと画像（メタデータ付き、名前順） |
| `library-search` | Renderer → Main | invoke | ルート全体（深さ 6・画像 5000 件まで、シンボリックリンクはたどらない）で、名前・説明・タグとタグで絞った画像と、ルート全体のタグ |
| `library-thumbnail` / `library-read` | Renderer → Main | invoke | サムネイルの data URL／画像のバイト列（20MB まで） |
| `library-save-meta` | Renderer → Main | invoke | 画像1つの説明とタグを `konai-library.json` に保存する |
| `library-libraries` / `library-add` / `library-rename` / `library-remove` / `library-order` | Renderer → Main | invoke | ライブラリの一覧／フォルダ選択のダイアログで足す／名前を変える／一覧から外す（フォルダはそのまま）／並べ替え。`library-list`・`-search`・`-tags`・`-thumbnail`・`-read`・`-save-meta` は最後の引数でライブラリの id を取る（省くと 1 つ目。検索とタグは `*` で全部） |
| `library-change-meta` | Renderer → Main | invoke | 複数の画像に、タグを足す・外す、よく使う印を付ける・外す（それぞれの説明とほかのタグは残す） |
| `settings-load` / `settings-save` | Renderer → Main | invoke | 設定を読む（自分の `settings.json` と、開いている図のフォルダの設定）／自分の設定を書く（項目ごとに検査。ライブラリの一覧は `library-*` だけが変える） |
| `settings-export` / `settings-export-folder` / `settings-import` | Renderer → Main | invoke | 設定を `.konai-settings` に書き出す（保存ダイアログ）／選んだフォルダの `konai-draw.settings.json` に書く／ダイアログで選んだ設定ファイルを読んで中身を返す（何を取り込むかは画面で選ぶ） |
| `ai-place` / `ai-folder` / `ai-try` | Renderer → Main | invoke | 「AI とつなぐ」：AI が起動する konai-draw の場所（ポータブル版なら `portable`。開いている間に AppImage が移されたか消されたら `gone`。AppImage なら入口を作る）／Claude Desktop 用のフォルダを選ぶ／自分を `--mcp` で起動して道具の一覧まで確かめ、終わらせる（`main/aiTry.ts`。渡す環境変数は、AI が渡す最小限だけ。60 秒で切る） |
| `confirm-settings` | Renderer → Main | invoke | 設定の画面（テーマを直す・AI の描き方）に、保存していない内容があるまま離れるときの確認。`save` / `discard` / `cancel` を返す |
| `library-missing-folders` | Renderer → Main | invoke | 「AI が使ってよいアイコンの範囲」の行のうち、どこも指していないものを返す |
| `chat-status` / `chat-send` | Renderer → Main | invoke | Claude Code があるか／開いている図（`approvedPaths` にあるパス）について頼む（20,000 文字まで）。答えは `ok` か、送らなかった理由（`no-claude`・`not-saved`・`busy`・`failed`） |
| `chat-answer` / `chat-stop` / `chat-reset` / `chat-help` | Renderer → Main | send | 確認への答え（許可・許可しない）／答えを止める／会話を終える／Claude Code の入れ方のページを開く |
| `chat-event` | Main → Renderer | send | 会話の知らせ（`ChatNote`：`text`・`tool`・`toolDone`・`ask`・`done`・`error`・`restarted` など） |
| `menu` | Main → Renderer | send | メニューで選んだ操作を伝える |
| `flush` / `flushed` | Main ⇄ Renderer | send | 閉じる前（とパソコンの終了のとき）の、自動保存の依頼と完了通知 |

### 5.8 素材ライブラリ

- **ドロワー**：`#library`（右のドロワーの幅は AI チャットと共通で 510px：`DRAWER_WIDTH`。狭い窓ではキャンバスを 300px 残して縮む：`DRAWER_LEAVES`。CSS は `--drawer-width` を使う。同時に開くのは 1 つ）はキャンバスの右端に重ねる。キャンバスはウィンドウ全体のままで暗くしない。ドロワーの左が 520px（`MAP_ROOM`）に足りないときはミニマップとそのボタンを出さない（`.no-map-room`）。開閉は `state.libraryOpen`（「素材」ボタン・`Ctrl+L`。文字の入力中・入力欄では効かない）で、変えるたびに設定に保存し、起動時に `app.ts` が `readLibraryPrefs` で戻して `editor.showLibrary()` を呼ぶ。開くたびにルートと今のフォルダを読み直す。
- **見えている範囲**：開いている間は CSS の `--drawer-width` をその幅（`drawerWidth`）にし、`#topbar`・トースト・ヒントをドロワーの左の範囲の真ん中に寄せる（左上の図の名前と倍率のボタンは、残った幅に合わせて置き直す：5.32）。`editor.visibleSize()`／`editor.screenCenter()`（`canvasArea`）がその範囲で、クリックで置く画像・マウスがキャンバスに無いときの貼り付け・「画像を挿入」・ズームボタンの中心に使う。ウィンドウが狭くてツールバーがドロワーの左に入らないときは、ツールバーをウィンドウの真ん中のままにし、ドロワーをツールバーの下から始める（重ならない）。
- **一覧**：検索欄が空でタグも無ければ `libraryList(今のフォルダ)`、文字かタグがあれば `librarySearch(文字, タグ)`（ルート全体、カードにフォルダを出す）。後から来た古い答えは捨てる（`request` の番号）。タグの一覧はルート全体の `librarySearch('')` の `tags`。パンくずは `libraryCrumbs`（ルートより上は作らない）。
- **サムネイル**：画像のカードを `IntersectionObserver`（ドロワーの中、余白 200px）で見張り、見えたものから4つずつ `libraryThumbnail` を頼む。ページ側でも 400 件まで覚える（「更新」・フォルダ変更で捨てる）。
- **置く**：クリックは `libraryRead` → `editor.importImages(…, null)`（`images.ts` が登録。見えている範囲の真ん中）。ドラッグはカードのポインタを捕まえて自前で行い（OS のドラッグ＆ドロップは使わない）、離した所の `document.elementFromPoint` がキャンバスのときだけ `editor.scenePoint(e)` に置く（ズーム・スクロール中も離した所）。ドラッグの後のクリックは置かない。
- **編集**：カードの右クリック →「説明とタグを編集…」（`#library-menu`、`createContextMenu`）→ `#library-editor` の小さな入力画面。`librarySaveMeta(フォルダ, 名前, { description, tags: parseTagText(…) })` が成功したら閉じて読み直し、失敗したら（壊れた JSON など）開いたままトーストで知らせる。入力画面のキーはキャンバスのショートカットに届かない。
- **エラー**：`no-root`・`broken-meta`・`too-large`・`outside-root`・`not-found` などは `libraryErrorText` の日本語でトーストに出す。フォルダが消えていればルートに戻る。

### 5.9 色の画面とスポイト

- **今の色のボタン**：`index.html` の `button[data-picker]`（`strokeColor`・`backgroundColor`）。色見本の行（`[data-prop]`）の外にあるので、パネルの見本のクリック処理・押された表示には入らない。見本の色は `panel.ts` の `updateUi` が今のスタイル（選択の先頭、または次のスタイル）から塗る。
- **色の画面**（`#color-picker`）：スタイルパネルの右、ボタンの高さに出し、ウィンドウの端とドロワー（`editor.visibleSize()`）からはみ出さないように寄せる。外を押すと閉じ（その押下は何もしない。打ちかけのコードは確定する）、Esc は確定せずに閉じる。開いている間のキーはキャンバスのショートカットに届かない。線の色と、付箋だけのときの紙の色には透明を出さない。
- **適用**：どの選び方も `editor.applyStyle(prop, color)`（パネルの見本と同じ処理。選択に効いて undo 1回分、次のスタイルは図形・付箋・ぼかしで別）を通る。付箋の次の紙の色は今までどおり `readNoteStyle` が5色に限る。15色以外の色は `addRecent` で `recentColors` の先頭に入り、`savePrefs` で保存する。
- **スポイト**：`canvas` に `eyedropper` クラスと十字カーソルを付け、`window` の capture で `pointerdown`・`pointermove`・`click`・`dblclick`・`contextmenu`・`wheel`・`keydown` を止めて、キャンバスのほかの操作をさせない。キャンバスの左押しでその点の色を拾い、ほかの押下・Esc・右クリックでやめる（右クリックの後に来るメニューも開かない）。
- **色の拾い方**（`colorAt`）：画面のキャンバスは読まず、押した画素のまわりだけを自前のキャンバスに `drawScene` で描き直して1画素読む。渡すのは背景・dpr・画像だけなので、選択の枠・操作点・端の丸・つながる候補の枠・ぼかしの点線・範囲選択の枠は描かれない（ドロワーなどの DOM はもともとキャンバスに無い）。表示のスクロールを画素の整数分ずらして同じズーム・dpr で描くので、回転・ズーム・スクロールでも画面と同じ画素になる。ぼかしは周りの画素を読むため、描き直す範囲をぼかしの強さ（半径の3倍、重なれば足し算）だけ広げ、画面のキャンバスの端では同じ所で切る。

### 5.10 起動と終了

```mermaid
sequenceDiagram
  participant M as main.ts
  participant A as app.ts
  M->>M: メニュー設定、ウィンドウ生成
  M->>A: index.html を読み込む
  A->>M: loadPrefs()
  A->>A: 設定のスタイルを parse で、付箋・ぼかし・蛍光ペン・塗りのスタイルを readNoteStyle・readBlurStyle・readHighlightStyle・readFillToolStyle で検証してから使う
  A->>M: worksStart()
  M->>M: 0.9.6 までの自動保存を 1 回だけ取り込む → 片付け → 選べる作業の一覧と、図を渡された起動かどうかを返す
  A->>A: 図を渡された起動 → その図を開く。一覧が空 → 新しい図（新規と同じ）。そうでなければ → 下書きの一覧を出す（5.10.1）
  A->>M: （一覧で選んだら）workRead(作業の ID)：作業の図を読む。保存先のファイルは、このとき初めて読む（前のまま・変わった・読めない）。読むのは別のプロセス
  A->>A: 選んだ作業を、保存先とともに開く（下の表）
  Note over M,A: --- 終了時（人が × やメニューで閉じる。5.10.2） ---
  M->>M: close を一度止める
  M->>A: close-asked
  A->>M: close-heard（聞こえた）
  A->>A: 保存済みのファイルの図に未保存の変更があれば尋ねる（保存する／保存しない／キャンセル）
  A->>M: close-answer（閉じてよい・閉じない）
  M->>A: flush
  A->>A: 操作の途中なら終わらせ、文字入力を確定
  A->>M: workWrite(作業の ID, text, …)
  A->>M: flushed
  M->>M: ウィンドウを閉じる（2 秒で打ち切り）
```

**起動しても、前回の図は自動では戻らない**（段階 2-2 から。その前は、いちばん最近変えた作業を戻していた）。図を指定しない起動は、続きがあれば**下書きの一覧**（5.10.1）を出し、無ければ新しい図で始める。図を指定した起動は、その図を開く（一覧は出ない。下書きは一覧に残ったまま）。保存済みで未保存の変更が無いファイルは、開き直さない（ファイルに全部ある）。

**保存先つきの作業（保存されなかった変更）を開くときに出るもの**（`core/reopen.ts` の `reopenPlan`、`main/reopen.ts`）。一覧でそのカードを選んだとき、そのファイルを開いたとき（5.10.1）に使う。自動保存は「人が最後に見ていた図」、保存先のファイルは閉じている間に外（ほかのプログラム、MCP サーバー、AI、同期）で変わりうる。人の変更は決して失わない。

| 作業の図 | 保存先のファイルは今 | 開くもの |
|---|---|---|
| 保存先なし（無題） | — | 自動保存の図。無題、中身があれば未保存 |
| 保存先あり、未保存の変更なし | 前のまま | （一覧に出ない。起動のときに片付ける） |
| 保存先あり、未保存の変更あり | 前のまま | 自動保存の図。保存先つき、未保存（保存すると、そのファイルに書く） |
| 保存先あり、未保存の変更なし | 外で変わった | （一覧に出ない。ファイルを開けば、今の中身が開く） |
| 保存先あり、未保存の変更あり | 外で変わった | 自動保存の図を**無題・未保存**で。ファイルには触れない（保存すると保存先を尋ねるので、外の変更に上書きしない）。その作業は、そのとき下書きに変わる（5.10.2）。消えない帯でそう知らせる |
| 保存先あり | 無い（見つからない）・読めない・図として読めない | 自動保存の図を無題・未保存で。消えない帯でそう知らせる（「見つからない」「読めない」「図として読めない」を言い分ける） |

- 「前のまま」かどうかは、ファイルの中身の版（`revisionOfText`）で比べる。比べる相手は、図が最後に足並みをそろえた版：開いた・保存した中身（main が覚える）か、その後に即時反映で取り込んだ変更の版（ページが `work-write` に付けて渡す `seen`）。取り込みを待っていた変更は「外で変わった」になる。
- 保存先のパスは、main が「人が開いた・保存したパス」（`approvedPaths`）と認めたものだけを書き留める。戻したとき、保存先つきで戻る場合に限り、そのパスをまた書いてよいパスにし、ファイルの監視（5.29）を始める。
- 書き留め（`meta.json`）は図（`drawing.konai`）と別のファイルなので、「どの図の話か」（図の中身の版）を持つ。`meta.json` が合わなければ（2 つの書き込みの間で終わった）、隣の `meta.next.json` が合えばそれを信じる。どちらも合わなければ信じず、無題で戻す。1 つの作業への書き込み・読み込み・捨てるは 1 つずつ順に行う（`main/turns.ts`）。
- 保存した直後に自動保存をすぐ書く（予約ではない）。保存済みになったこと・新しい保存先を書き留めるため。保存の直後に落ちても、保存した図として戻る（残る隙は、ファイルを書いてから自動保存を書くまでの数ミリ秒）。
- **読めない**：権限が無い、ふつうのファイルでない（フォルダ・パイプ）、大きすぎる（200MB 超。読まない）、**2.5 秒たっても返らない**（応答しないネットワーク上のフォルダ、切れたドライブ、止まった同期）。先に `stat` で確かめ、時間切れを付けて読む（`main/reopen.ts`）。起動はそこで止まらない。
- **保存先のファイルは、アプリの中では読まない**。同じ実行ファイルを素の Node.js として起動した別のプロセス（`ELECTRON_RUN_AS_NODE`、`-e` で渡す数行）が `stat` と読み込みを行い、1 行目に結果（`ok`・`gone`・`unreadable`）、続けて中身を標準出力に返す。時間切れになったら、そのプロセスを止める（SIGKILL）。読んでいる間にアプリが終わるときも、同じく止める（残すと、ファイルが応えるまでプロセスと AppImage のマウントが残る）。返らない読み込みは取り消せず、アプリの中に残ると、ウィンドウを閉じてもプロセスが終わらない（Node は終了の最後に、終わっていない読み込みを待つ）ため。別のプロセスを起動できないときだけ、前と同じくアプリの中で読む（このときは、返らない読み込みが残りうる）。
- **起動が「何から始めるか」を決めるまで、自動保存を書かない**（`editor.startAutosave`）。起動の途中（設定・作業の一覧を読んでいる間）にウィンドウを閉じたり描いたりしても、作業のフォルダには何も書かない。起動が途中で失敗したときも書かない（前回までの作業が残る）。**この間に描いたものは、そのまま今の図になる**（人が変えた下書きとして残す。その上に新しい図を作らない。続きがあれば一覧はその上に出て、Esc で閉じるとその図に戻る）。
- **起動が途中で失敗したとき**（設定・自動保存・保存先の読み込みが例外を出した）：その回は自動保存が一度も始まらないので、画面に知らせを出す（`core/reopen.ts` の `START_FAILED`：今回描いたものは自動では保存されない、ファイルに保存してほしい）。この知らせは数秒では消えず、次の知らせが出るまで残る（`editor.toast(…, true)`）。残りの起動（設定の読み込み、画面の用意）は続けるので、描くこととファイルへの保存はできる。失敗したのが 0.9.6 までの自動保存の取り込み（`works.importOld`：設定フォルダがいっぱい、`works` を作れない・書けない）のときは、別の文を出す（`IMPORT_FAILED`：前回の図を取り込めなかった、設定フォルダの空きと権限を確かめてほしい、前回の図は消えていない、今回描いたものは自動では保存されない）。同じ理由で次の起動でも失敗しうるので、「次の起動で戻る」とは言わない。メインは、この失敗を名前つきのエラー（`core/works.ts` の `NOT_TAKEN_IN`）で伝える。古い自動保存を読むだけで見せる道は無い（直せば、次の起動で取り込まれて戻る）。
- 無題で戻したあとは、最初の自動保存で、書き留めが「保存先なし」に変わる（元のファイル名は `origin` に残す）。外したドライブを付け直しても、保存先は自動では戻らない（「名前を付けて保存」で同じファイルを選び直す）。
- 開こうとして図として読めなかったファイルは、「足並みをそろえた版」にしない（今の図はそのファイルの前の中身のまま）。
- **アプリは、設定フォルダごとに 1 つ**（0.9.7 から。5.31）：同じ設定フォルダで konai-draw が動いているときの起動は、アプリにならない。動いているアプリのウィンドウを前に出して（図を渡されていれば、その図を渡して）終わる。0.9.6 までは、図を指定しない起動は 2 つ目のアプリになり、2 つが同じ自動保存（`autosave.konai`）を書き合って、先に閉じたほうの未保存の図が、尋ねられずに消えた。自動保存は図ごとになった（下）が、起動で戻す図は今も 1 つなので、アプリは 1 つのまま。設定フォルダが違えば（`KONAI_APP_DATA`）別のアプリ。`--mcp` と描画用の起動（`--konai-render`）は数えない。
  - 保存先つきで戻るのは、印を持つアプリ（1 つ目）だけ、という前からの決まり（今は `work-read`）は残してある。片付けも、印を持つアプリだけがする。今は、印を持たないアプリは、印をまったく作れない所（下の「設定フォルダを作れないとき」）にしか居ない。
**自動保存の置き場所：図ごとの作業**（`main/works.ts`、`main/worksIpc.ts`、`core/works.ts`。0.9.7 から）。段階 2-1 で置き場所を図ごとにし、段階 2-2 で、下書きを選ぶ・切り替える・捨てる画面を足した（5.10.1）。

- 開いている図には、いつも 1 つの**作業**が付く。作業は ULID（26 文字：作った時刻 + 乱数 80 ビット。メインプロセスが作る。ライブラリは使わない）を持ち、`userData/works/<ULID>/` に `drawing.konai`・`meta.json`・`images/` を置く（4.4）。一覧のファイルは無い：`works/` の下のフォルダが一覧。
- **口は、作業の ID つき**（5.6 の `work-*`）。「今の 1 枚」を前提にした口は無い。ページから来た ID は、形（`core/works.ts` の `isWorkId`：決まった 26 文字、大文字だけ）を確かめてからパスに使う。
- **どの作業をどのウィンドウが持っているかの表**（`worksIpc.ts` の `holders`）：`work-read`・`work-new` を呼んだウィンドウが持ち主になる。ウィンドウは、見せている図の作業と、**離れる途中の図の作業**を一緒に持てる（最後の書き込みをしてから `work-leave` で手放すか、`work-discard` で捨てる）。書けるのは持ち主だけ。持ち主のいる作業は、一覧の「捨てる」（`work-throw-away`）では捨てられない。ウィンドウが無くなると全部手放す。
- **書く時**：変更の 1 秒後（変え続けていても、最初の変更から 3 秒まで。`core/autosaveTimer.ts`）、保存の直後、閉じるとき。前の書き込みが終わらない間は、次の 1 回だけが待つ（待った 1 回は、始まるときの図を書く）。**書く順**は、画像（まだの物だけ）→ 図 → 書き留め。どれも、隣の一時ファイルに書いて（ディスクに書き出してから）rename で置き換える（`replaceFile`）。書けなければ（ディスクがいっぱい、書けないフォルダ）、その作業は前のまま残り、何も知らせない（前と同じ。ファイルへの保存は失敗を知らせる）。
- **保存の印**（`meta.json` の `saving`：書く先のパスと、書く中身の版）：ファイルに書く直前に、その図の作業の書き留めへ付ける（`main.ts` の `save-file` → `worksIpc.ts` の `saving` → `works.ts` の `savingTo`。1 秒まで待つ）。保存の直後、作業が「保存済み」と書かれる前にアプリが落ちると、作業は「未保存」のまま残る。次の起動（`works-start`、片付けの前。`settleSaved`）で、印のある作業だけファイルを読み、**ファイルが印の版と同じなら**保存済みにする（→ 片付けで消える）。違う・読めない → 印だけ外し、未保存のまま残す。印を付けるのは、作業の図が「保存した図か、それより前の図」のときだけ（ページの変更の数 `edits` で比べる）。作業を書き直すと印は消える。印だけでは何も保存済みにならない。
- **書き留めを信じる条件**：`meta.json` の `drawing` が、今の `drawing.konai` の中身の版と同じ。違えば（図を書いてから書き留めを置くまでに終わった）、同じ条件で `meta.next.json` を見る（その図のために先に書いた書き留め。名前・由来・保存先がそのまま戻る）。それも違えば、図は信じ、保存先は信じない → 保存先なしの下書きとして開く（選んだとき。自動では開かない）。保存先のファイルを誤って上書きする道が無い。書き留めが無い・壊れているときも同じ。図が無い・図として読めない作業は、一覧に出さず、戻さない。
- **図を置き換えたとき**（新規、開く、一覧で選ぶ、テンプレートを新しい図に、渡された図。`files.ts` の `loadScene` → `editor.leaveWork`）：新しい図は別の作業になる。前の図は、**その瞬間の中身**で次のどちらかになる。(1) **残す下書き**（保存先なし、人が変えた、要素が 1 個以上）：画像 → 図 → 書き留めを最後にもう一度書いてから手放す。尋ねない。一覧に残る。(2) **残さない図**（一度も変えていない・空の下書き、保存先つきの作業——ファイルに全部あるか、人が「保存しない」を選んだ）：作業を捨てる。**どちらも、新しい図について何かを書くより前に済ませる**（ページの書き込みは 1 本の列 `inTurn` で順に行う）。途中でアプリが落ちても、下書きは丸ごと残り、「保存しない」で捨てた変更が次の起動で一覧に出ることはない。置き換える前に、下書きは一度書いて確かめる（`keepWork`）。書けなかったとき（起動に失敗した回、ディスクがいっぱい）だけ、消える前に尋ねる。**「この作業に渡した画像」の覚え（`autosavedImages`）は、ここで空に戻す**（戻さないと、同じ画像を使う次の図の作業に、画像が書かれない）。前の図の書き込みが途中でも、新しい図の中身が前の作業に書かれない（図の通し番号 `workNo` を、待ちのたびに見る）。
- **捨てる**：フォルダを `works/.trash-<ULID>` に名前を変えてから消す（消している途中で落ちても、半分消えた作業が一覧に出ない）。名前を変えられないとき（Windows でほかのプログラムが持っている）は、先に `drawing.konai` を消す。捨てた作業には、その起動の間、もう書かない。
- **下書きの名前**（`meta.json` の `name`）：保存先の無い図に「無題 1」「無題 2」…（空いているいちばん小さい番号）を付ける。**名前は、作業を作ったとき（`work-new`）に決める**（まだ書いていない下書きの名前も使用中に数えるので、続けて新規を押しても番号が重ならない）。画面の左上・ウィンドウのタイトル・保存の窓の最初の名前（`無題 2.konai`）に出す。PNG に入っていた図を開いたときは、その PNG の名前。保存先つきだった作業が無題になったとき（ファイルが変わっていた・無い）は、名前を持たず、「元のファイル名（保存されなかった変更）」と出す（`core/works.ts` の `draftLabel`）。**名前の変更**（段階 2-4。`work-rename`）：一覧のカードの「名前を変える」。下書きだけ（控えはファイル名のまま）。書くのは `meta.json` だけ。空の名前は今の名前のまま。ほかのウィンドウが開いている下書きなら、そのウィンドウに知らせ（`work-renamed`）、左上とタイトルが変わる。
- **最後に変えた時**（`updatedAt`）は、人が図を変えた時（`state.edits` が前の書き込みから変わったとき）だけ進む。表示位置を動かしただけでは進まない。
- **起動のときの片付け**（`works.tidy`。印を持つアプリだけ。開いている作業は除く）：`.trash-*`、取り込みかけのフォルダ（`.import-*`）、保存先つきで未保存なしの作業（ファイルに全部ある）、人が一度も変えていない・要素が 0 個の下書き（どちらも、書きかけの Mermaid の文があれば残す）、図の無いフォルダと置きかけの一時ファイル（どちらも 1 時間より古い物）。図として読めない `drawing.konai` は、消さずに置いておく（人の図かもしれない）。**読み込めない** `drawing.konai`（権限が無い、ディスクの読み込みエラー）も同じ：「図が無い」と見るのは、ファイルが本当に無い（ENOENT）ときだけ。**保存先なしで戻した図は、人の図**：保存先のあった作業が、無題で戻ったとき（ファイルが無い・読めない、外で変わっていて未保存の変更がある）は、その図はもうアプリの中にしか無いので、人が何も変えていなくても `touched` を立てて書く（`editor/files.ts` の `openWork`）。「人が変えていない下書き」として片付けない。
- **0.9.6 までの自動保存の取り込み**（`works.importOld`。起動のたびに確かめ、取り込むのは 1 回）：`autosave.konai` が図として読めて要素が 1 個以上あり、そのハッシュが `works/imported.json` に無ければ、作業にする。`autosave-file.json` がその自動保存の話なら保存先つき（未保存かどうかも引き継ぐ）、そうでなければ下書き。使っている画像は `autosave-images/` から写す。元の画像が無い（ENOENT）ときだけ見過ごす（今までも、無い画像は欠けて出ていた）。ほかの理由で写せない（ディスクがいっぱい、読み書きのエラー）ときは、取り込みの失敗にする：画像が欠けたまま「取り込み済み」にすると、二度と取り込み直さないため。取り込みは `works/.import-<ULID>/` に作り、全部できてから ULID の名前に変え、最後に `imported.json` に控える。途中で落ちても、一覧に出る半端な物は残らず、古い自動保存は残っているので、次の起動でやり直す。「名前を変えたあと、控える前」に落ちたときは、作業の書き留めの `imported`（同じハッシュ）で見つけて控えるだけにする（同じ図が 2 つにならない）。**古い 3 つは書かない・消さない。**
  - 保存先つきで未保存なしの自動保存も取り込むが、一覧には出ず、その起動の片付けで消える（ファイルに全部ある）。**空の図でも、書き留めが「保存先つき・未保存」なら取り込む**（0.9.6 で、保存済みの図を空にして保存せずに閉じた人の変更。空にしたことが、保存されなかった変更）。
  - **古い版（0.9.6 以前）に戻したとき**：古い版は `autosave.konai` をそのまま読むので、古い版では、版を上げた時点の図が戻る。新しい版で描いた作業は、古い版からは見えないが、消えない。古い版で描いて閉じると `autosave.konai` が変わるので、次に新しい版を起動したとき、もう 1 回取り込む（作業が 1 つ増え、一覧に出る：`updatedAt` は `autosave.konai` が書かれた時刻）。前の作業は `works/` に残る。**描かなくても起きる**：`autosave.konai` は表示位置（スクロール・ズーム）も持つので、古い版でホイールを回した・ズームしただけで閉じても中身が変わり、次に新しい版を起動すると取り込み直して、古い版の図（版を上げた時点の図）が下書きとしてもう 1 枚、一覧に出る。新しい版で描いた図も `works/` に残っていて、同じ一覧に出る（どちらも選べる。自動ではどちらも開かない）。古い版を起動して何も動かさずに閉じただけなら、中身が同じなので取り込み直さない。
- `--mcp` と `--konai-render` は、使い捨ての設定フォルダで動くので、人の `works/` に触らない。

### 5.10.1 下書きの一覧（選択画面）と、下書きの切り替え（段階 2-2）

図の状態は 2 つ：**下書き**（`.konai` がまだ無い。アプリが `works/` に持つ）と**保存済み**（`.konai` がある）。保存済みの図に未保存の変更があるまま閉じた・落ちたとき、その変更は**控え**として作業に残る。

**起動の決まり**（`app.ts` の `start`）

| 起動 | 動き |
|---|---|
| 図を指定しない。下書きも控えも無い | 新しい図（新規と同じ：設定の既定のテーマ・テンプレート）。一覧は出ない |
| 図を指定しない。下書きか控えが 1 つでもある | 空の図の上に、下書きの一覧を出す |
| 図を指定した（`konai-draw <図>`、ダブルクリック） | その図を開く。一覧は出ない。前回の図は戻さないので、起動のときの問いは出ない。下書きは一覧に残ったまま |
| 図を指定したが、開けなかった（無い・図として読めない） | 知らせたあと、図を指定しない起動と同じ |

**一覧の窓**（`editor/worksWindow.ts`。テンプレートの窓と同じ作りの、ページの上の窓）

- 上に**下書き**、下に**保存されなかった変更があるファイル**（控え。ファイル名・フォルダ・「保存されなかった変更」の印）。どちらも最後に変えた時の新しい順。開いている図のカードには「開いています」と出し、「捨てる」は押せない。
- ボタン：カード（その図を開く）、**新規作成**、**ファイルを開く…**、カードごとの**捨てる**。Esc・×・窓の外を押す：起動のときは新規作成と同じ、メニューから出したときは今の図に戻る。
- メニュー「ファイル → 下書きの一覧…」でいつでも出せる。出す前に今の図を書くので、今の図も一覧に出る（一度も変えていない・空の図は出ない）。
- **窓は「選んだ結果」を返すだけ**（作業の ID・新規・ファイルを開く）。何をどのウィンドウで開くかは呼んだ側（`files.ts` の `chooseWork`）が決める。次の段階（選んだ作業を別のウィンドウで開く）は、ここを差し替える。
- **小さな絵**は、カードが見える所に来てから、1 枚ずつ、その図を読んで（`work-peek`）その場で描く（`IntersectionObserver`。長辺 320px）。100 個の下書きがあっても、読むのは見えている分だけ。画像の多い図は、画像を合わせて 12MB までしか読まない。読めない図は絵なしのカードになる。**置いてある絵**（`thumb.png`。段階 2-4）があれば、図を読まずにそれを見せる。置くのは、下書きを離れるとき（`editor.ts` の `leaveWork`）とウィンドウを閉じるとき（`flushAtClose`）：図を書いて手放した後に、ページが描いて渡す（`work-thumb-put`。次の図の作業と名前は絵を待たない）。違う図を書くと main が消すので、あるのは今の図の絵だけ。絵は 0.8 秒で待つのをやめ、書けなくても図の保存・切り替え・閉じる動きは変わらない。閉じるときは、図を書き終えてから 0.3 秒で絵を捨てて閉じる（`THUMB_WAIT_AT_CLOSE_MS`）。
- **一覧は、保存先のファイルを見ない**（存在も中身も）。応えないネットワーク上のフォルダで一覧が止まらない。ファイルを見るのは、カードを選んだときだけ（2.5 秒で打ち切り。5.10）。
- **捨てる**：main が人に尋ねる（`work-throw-away`）。下書きは「この下書きを捨てますか？」（フォルダごと消える）、控えは「保存されなかった変更を捨てますか？」（控えだけ消える。`.konai` はそのまま）。消し方は、名前を変えてから消す（途中で落ちても、半分消えた作業が一覧に出ない）。

**今の図から離れるとき**（新規、開く…、一覧で選ぶ、テンプレートを新しい図として開く、ほかから渡された図。`files.ts` の `mayReplace`）

| 今の図 | 動き | 今の図はどうなるか |
|---|---|---|
| 下書き（何か描いてある） | 尋ねずに切り替える | 一覧に残る |
| 下書き（一度も変えていない、または要素が 0 個） | 尋ねずに切り替える | 残さない |
| 保存済み、未保存の変更なし | 尋ねずに切り替える | ファイルのまま。控えは無い |
| 保存済み、未保存の変更あり | 「保存していない変更があります」（保存する／保存しない／キャンセル） | 保存する：ファイルに書いて切り替える。保存しない：変更を捨てて（控えを消して）切り替える。キャンセル：今の図に戻る |

- **「一度も変えていない」の判定**（`editor.ts` の `touchedNow`）：その図に `state.edits` が 1 回でも進んだか、前から人の図だったか（作業の `touched`）。**人の図は消さない**：消えたファイルから無題で開いた図、PNG に入っていた図、起動の途中で描いた図は、変えていなくても「人が変えた」扱いにする。設定の既定のテンプレートで始まった新しい図は、そのままなら誰の図でもない（`workFresh`）。手を入れたら残る。
- 下書きを保存すると、その作業は保存先つきになり、一覧から消える。保存の窓の最初の名前は「下書きの名前 + `.konai`」。新しい図の名前がまだ来ていなければ、窓を出す前に 1 秒まで待つ（`files.ts` の `NAME_WAIT`。来なければ `無題.konai`。待つ間に図が替わったらやめる。保存するのは、待った後の図）。

**カードを選んだとき・控えのあるファイルを開いたとき**（`files.ts` の `openWork`）

- 下書きのカード：そのまま開く（残したときの中身、未保存の印つき）。
- 控えのカード：5.10 の表（`reopenPlan`）のとおり。ファイルが前のまま → 変更入りで、そのファイルの図として開く。ファイルが変わっていた・無い・読めない → ファイルには触れず、下書き（名前は「元の名前（保存されなかった変更）」）として開いて、そう知らせる（「… 下書きとして開きました」）。
- **ファイルを開いたら控えがあった**（開く…、渡された図、図を指定した起動。`work-of-file`）：ファイルが前のまま → 変更入りで開き、消えない帯で「前回、保存されなかった変更を戻しました」と知らせる。ファイルが外で変わっていた → 今のファイルを開き、控えは下書きに変えて一覧に残し、帯でそう知らせる（5.10.2）。
- **図を置き換える処理が待つ間に描いた物・打った文字は、黙って捨てない**（`files.ts` の `settled`。新規、開く、下書きを開く、保存済みの中身に戻す、既定のテンプレート）：待つたびに、図が変わっていないか、文字を打っている途中でないかを見る。変わっていれば、下書きは書けてから置き換え、ファイルの図は尋ねる。尋ね直さない所（控え・下書き・保存済みの中身を読む間）と、操作の途中（ドラッグ、「表の色」、Mermaid エディタ）では、置き換えをやめて知らせる。問いで「保存する」と答え、書き込み中に描いたときも同じ。
- 開けなかった（読めない図）：そう知らせる。起動の一覧なら、一覧は出たまま。

**一覧が出ている間、後ろの図は何も受け取らない**

- キー：図の全体にかぶさる窓（下書きの一覧、型、設定、テンプレート、PNG に入れるもの。`editor.ts` の `MODAL_WINDOWS`）が出ている間、キーの受け口（`keyboard.ts`）は先頭で抜ける。フォーカスが窓の中のボタン（一覧のカード）にあっても、外（キャンバス）にあっても同じ。カードを選んで Delete を押しても、後ろの図で選んでいた要素は消えない。
- 切り取り・コピー・貼り付け（`images.ts`）：同じ窓が出ている間は、図に渡さない。
- メニュー（`app.ts` の `BEHIND_THE_LIST`）：下書きの一覧が出ている間、「元に戻す・やり直し・保存・名前を付けて保存・画像を挿入・書き出し」は何もしない。新規・開く・下書きの一覧は今までどおり（一覧を閉じて進む）。設定の窓ではメニューを止めない（テーマを使って、窓を開けたまま保存する使い方がある）。
- Tab：一覧の中を回る（最後のボタンの次は最初）。フォーカスが外にあるときの Tab は、一覧の中に戻す。Esc は、どこにフォーカスがあっても効く。

**一覧が出ている間に、外から何か来たとき**

- `konai-draw <図>`（図を渡された）：その図を開く。それが選んだことになり、一覧は閉じる（`loadScene` が閉じる）。今の図が保存済みで未保存の変更があれば、いつもの問い。キャンセルなら、今の図も一覧もそのまま。開けなかった図は知らせるだけで、一覧はそのまま。
- `konai-draw`（図なしの 2 回目の起動）：ウィンドウを前に出すだけ。一覧はそのまま。



- **1 つ目の印**（`main/instance.ts`）は、動いているプロセスだけが持てるもの：待ち受けているソケット（Windows は名前付きパイプ）。持ち主が生きているかは、印そのものに尋ねる（つなぐと応える）。プロセス番号では見分けない：番号は、アプリが落ちた後に OS が別のプログラムに使い回すので、番号だけを見ると、落ちた後は 1 つ目なのに毎回 2 つ目として無題で戻ることになる（起動時刻の照合は、OS ごとに調べ方が違い、外のコマンドが要る）。Electron の `requestSingleInstanceLock` は、macOS で 2 つ目が起動しきらなくなるので使わない。
  - Windows：設定フォルダから決まる名前のパイプを 1 つ。作れるのは 1 つのプロセスだけで、プロセスが終われば（強制終了でも）消える。残るものが無い。
  - そのほか：どのアプリも、ほかと重ならない名前の自分のソケットファイル（`instance.<乱数>.sock`）で待ち受ける。1 つ目は、自分のソケットの名前を `instance.first` に書けたアプリ。このファイルは「無いときだけ作る」（作れるのは 1 つだけ。中身ごと一度に置く）。強制終了すると `instance.first` が残るが、そこに書かれたソケットには誰も応えない（名前は 1 回しか使わないので、この先も応えない）。残った印は、**1 つのアプリずつ**（`instance.breaking` というフォルダを作れた間だけ）、**今もその印のままであること**を確かめてから消す。その後で、また「無いときだけ作る」。同時に起動した 2 つが両方 1 つ目になることはない。終了時は、印（自分の名前のときだけ）を先に消し、次にソケットを消す。
  - `instance.breaking` を持ったまま強制終了すると（数行の同期処理の間だけ）フォルダが残る。5 秒より古ければ、次のアプリが消す（更新時刻が 5 秒より先の未来にあるものも同じ。時計が戻された後でも、毎回 2 つ目にはならない）。2 つ目のまま強制終了したアプリのソケットファイルは、1 つ目になったアプリが、1 分より古く誰も応えないものを片付ける。
  - ソケットのパスには長さの上限（約 100 バイト）がある。設定フォルダのパスが長い、またはそこにソケットを作れないとき（書き込めない設定フォルダも）は、印とソケットを一時フォルダの `konai-<設定フォルダのパスのハッシュ>/` に置く（`marksBeside`）。一時フォルダは、ほかのユーザーと共有のことがある（`/tmp`）。その名前のフォルダを、ほかのユーザーが先に作っておけるので、**このフォルダは、自分の持ち物で、ほかのユーザー（グループも）が書けないときだけ使う**（`isOwnFolder`。リンクは不可）。違えば、中の印は誰のものとも分からないので信じず、何も置かない：印が無いときと同じ扱いにする（信じると、konai-draw が 1 つも動いていないのに「すでに開いています」で起動できなくなる。閉じる相手も居ない）。設定フォルダを作れない、ソケットをどこにも作れない、一時フォルダのそのフォルダが自分のものでないときは、印が無い（`claimInstance` の `state` が `unknown`。`first` は偽）。ほかの konai-draw が居るとも居ないとも分からないので、起動は止めない（止めると、そこでは konai-draw がまったく起動しなくなる）：アプリになり、保存先は引き継がない。ほかの konai-draw が印を持っているとき（`state` が `second`）だけ、アプリにならない。
  - 前の作り（`instance.lock` にプロセス番号を書く）のファイルが残っていたら、1 つ目になったときに消す。

### 5.10.2 保存済みファイルの控え：閉じるときの問い、帯、「保存済みの中身に戻す」（段階 2-3）

**控え**は、保存済みの `.konai` を変えて、まだファイルに保存していない変更（保存先つきで未保存の作業）。下書き（保存先なし）と違い、ふつうは残さない：保存するか、捨てるかを人が決める。

**閉じるとき**（×、メニューの終了、Ctrl+Q、Cmd+Q。`main.ts` の `close`、`editor/files.ts` の `mayClose`）

| 開いている図 | 閉じるとき |
|---|---|
| 下書き（保存先なし） | 控えに書けたら尋ねずに閉じる（下書きは一覧に残る）。書けたと確かめられなければ、下と同じに尋ねる |
| 保存済みで、未保存の変更なし | 尋ねない |
| 保存済みで、未保存の変更あり | 「保存する／保存しない／キャンセル」を尋ねる |
| 「つながっています」（AI や外の変更を自動で保存している図） | 先に自動の保存を 1 回する。それで未保存が無くなれば尋ねない。残れば上と同じ |

- **尋ねずに閉じてよいのは、失うものが無いと確かめられたときだけ**（`editor.ts` の `workSafe`：未保存が無い、いまの図が絵も含めて控えにある、または「保存しない」と答えた後で変わっていない）。絵の書き込みの失敗も `work-image` の答えで分かる（`workLacks`。次の書き込みで書き直す）。
- **閉じる直前にも確かめる**：`flush` の後、ページは `flushing`・`flushed` で `workSafe` を言う。偽なら `leave` をやめて尋ねる。問いが出ないまま 3 回続けて偽なら閉じる（`UNSAFE_TIMES`。尋ねられないページで窓を残さない）。
- **保存する**：ファイルに書けたら閉じる。書けなかった（失敗、外で変わっていて上書きを断った）ら**閉じない**。図はそのまま残る。
- **保存しない**：控えを捨ててから閉じる。捨てる順は「離れるときに保存先つきの作業を捨てる」（5.10.1）と同じ：その作業への書き込みを止め（`droppedAt`：捨てた後に図が変わらない限り、自動保存はもう書かない）、`work-discard` を順番待ち（`main/turns.ts`）に入れる。答えたらすぐ頼むので、控えの書き込みの途中でもう一度 × を押しても、main がその書き込みのすぐ後に捨てる。途中だった書き込みは、そこでやめる（`drops`）。
- **キャンセル**：閉じない。
- **保存の書き込みの最中に閉じた**：その保存が終わるのを 2 秒まで待つ（`files.ts` の `SAVE_WAIT_AT_CLOSE`）。終わって未保存が無ければ、尋ねずに閉じる。2 秒で終わらない・書けなかった・書く間に変えたものが残る → 今までどおり尋ねる。待つ間（下の自動保存の間も）、ページは main に `close-waiting` を送る：その後 3 秒まで（`main.ts` の `CLOSE_SAVE_WAIT_MS`）、2 回目の ×・終了では閉じない（問いが出る前に閉じない）。
- **新しい図の最初の保存が名前を待っている間の ×**：閉じない（保存の窓がすぐ出る）。
- **尋ねる前に、自動保存を 1 回書く**（`flushAutosave`）。問いが出ている間にアプリが落ちても、パソコンが終了しても、控えが残る。控えを消すのは「保存しない」の答えの後だけ。
- 「保存する」の書き込みが終わらず、控えにも無いときの × は、もう一度尋ねる（「保存しない」で閉じられる）。「保存しない」は、控えを捨てるのを 2 秒までしか待たない。
- **問いの前の待ちは、全部で 2 秒まで**（つながっている図の自動の保存、書き込み中の保存、上の自動保存の合計）。ディスクが遅くて終わらなければ、待たずに尋ねる（書き込みは後ろで続く）。
- 問いで「保存する」と答え、書き込み中に描いた → 閉じずに知らせる（「操作の途中だったので、閉じるのをやめました…」）。
- 進め方：main は `close` を止めて `close-asked` を送る。ページは聞こえたら `close-heard` を返し、尋ねた答えを `close-answer` で返す。閉じてよければ、今までどおり `flush` → `flushed` → 閉じる（2 秒で打ち切り）。打ち切ったとき、作業の書き込み（図と書き留め）が途中なら、終わるまであと 3 秒まで待つ（システムの終了のときは待たない）。
- **閉じられない窓を作らない**：
  - ページが 2 秒たっても `close-heard` を返さない（起動の途中、固まった、読み込みに失敗した）→ 尋ねずに、今までどおりに閉じる。打ち切った後で、忙しかったページが遅れて `close-asked` を聞いても、尋ねない（`close-heard` の答えが「もう尋ねていない」。閉じていくウィンドウに問いの窓を出さない）。
  - 問いの窓が出ている間の 2 回目の ×（や終了）は、何もしない（問いは 1 つだけ。答えを待つ）。問いの窓が出ていないのに答えが返らないときの 2 回目の × は、答えを待たずに閉じにかかる。ただし、控えに書けていないときは尋ねる（閉じる直前の確かめ。上）。「問いの窓が出ているか」は、main が出した窓の数（`dialogsOpen`）で分かる。
  - 問いの間に `konai-draw`（図なし）が起動された → ウィンドウを前に出す（問いごと）。**ほかの図を渡された** → 受け取らない（「開いていない、受け取らない、閉じる前の問いの最中」と答える：戸口の答えの `asking`）。**ウィンドウを前に出すのは、問い 1 つにつき 1 回だけ**（渡そうとした起動は 1 秒に何度も尋ね直すので、そのたびに前に出すと、30 秒間ウィンドウが前に出続ける）。渡そうとした起動は、今までどおり待って、また尋ねる（5.31）：キャンセルされればその図を渡し、ウィンドウが閉じれば自分がアプリになって開く。30 秒たっても答えが出なければ、終了コード 1 で終わり、「開いている konai-draw が、閉じる前の問いへの答えを待っています。答えてから、もう一度開いてください」と言う（「応答していません」とは言わない）。
  - **「終了」（メニュー、Ctrl+Q）→ 問いで「キャンセル」の後、アプリは欠けずに残る**。Electron は `before-quit` を、ウィンドウに閉じてよいかを尋ねる**前**に出すので、終了の後始末（`live.json` のアプリの行を消す、AI チャットの会話を終える）は `before-quit` に付けない。ウィンドウが閉じると決まったとき（`leave`）と、`will-quit`（ウィンドウが全部閉じた後）に行う（`main.ts` の `goes`・`appGoes`）。
  - `--mcp`・`--konai-render`（ウィンドウを持たない）と、ウィンドウの無い 1 つ目のアプリは、この道を通らない。
- **問いの窓や確認の窓が出ている間**（`editor.ask` で囲む。`editor.asking()`）は、キー・貼り付け・メニューの操作を図に届かせない（OS の窓がキーを取らない環境と、検査の中でも同じに振る舞う）。

**パソコンの終了・ログアウト・再起動では、控えに書けていれば尋ねない**（`main.ts` の `systemEnds`・`endingUnasked`）。次にそのファイルを開くと変更入りで開く。× を押していないウィンドウも、main がページに書いて確かめさせる（`leaveAtEnd` → `askClose(w, true)` → `files.ts` の `mayEnd`。2 秒まで）。**書けたと確かめられないウィンドウ**だけ尋ね、答えるまで閉じない（書けたかはページが `confirm-discard` と一緒に言う）。ほかのウィンドウは尋ねずに閉じる。別の窓（保存先を選ぶ窓など）が出ていて尋ねられないときは、閉じずに残る。「キャンセル」ならアプリは残り、次の × や終了の合図でまた確かめる。

| OS | 終了の知り方 | その後 |
|---|---|---|
| Linux | セッションが終わるときに届く信号（SIGTERM・SIGHUP。端末からの SIGINT も同じ扱い）。`process.on` は**アプリの用意ができてから**付ける（それより前に付けても、Chromium が後から自分の受け口を付けるので呼ばれない） | 「システムが終わらせている」と覚えて `app.quit()`。`close` は尋ねずに、自動保存を書いて閉じる |
| macOS | 上の信号と、`powerMonitor` の `shutdown`（終了・再起動・ログアウト）。その直後に OS がアプリに終了を頼む | 同じ |
| Windows | ウィンドウの `query-session-end`・`session-end` | このときウィンドウは閉じられない（`close` は来ない）ので、その場でページに `flush` を送る。Windows はその直後にプロセスを終わらせるので、**手を止めてから 1 秒たっていない変更**は間に合わないことがある（自動保存は「最後の変更の 1 秒後」、変え続けている間は 3 秒ごと。手を止めて 1 秒たった変更は、控えに入っている） |

- 「システムが終わらせている」は 60 秒だけ有効（終了が取りやめになった後の × は、また尋ねる）。
- `powerMonitor` の `shutdown` を聞くのは macOS だけ（Linux で聞くと、終了を遅らせる登録を logind にする。信号で足りる）。
- 見分けられない終わり方（強制終了、電源断）は、何も尋ねず、何も消さない：控えは最後の自動保存のまま残る。
- 検査では、実際の終了を起こさない。`scripts/ending.cjs` が OS ごとに代わりをする（Linux：自分に SIGTERM。macOS：`powerMonitor` の `shutdown` を出して `app.quit()`。Windows：2 つの出来事を出し、`flushed` を待って自分で終わる）。

**控えのあるファイルを開いたとき**（図つきの起動、ダブルクリック、「開く…」、一覧の控えのカード。どれも同じ）

- 照合は、本当のパス（リンクをたどった先）と、中身の版。**Windows ではパスの大文字・小文字を区別しない**（`main/works.ts` の `samePath`）。
- **ファイルが前のまま** → 変更入りで開く。**消えない帯**「前回、保存されなかった変更を戻しました」と、ボタン「保存済みの中身に戻す」「閉じる」。帯は、図を変えるか、保存するか、ほかの図に移るか、「閉じる」（Esc）を押すまで残る。
- **ファイルが外で変わっていた** → **頼まれたファイルを開く**（今の中身、保存済み）。控えは**下書きに変える**（`work-set-aside` → `works.asDraft`：書き留めの保存先を外し、名前は「元のファイル名（保存されなかった変更）」。図と画像には触れない）。帯「○○ は、閉じている間に変わっていました。前回保存されなかった変更は、下書き「△△」に残しました」と、ボタン「その下書きを開く」「閉じる」。**外で変わったファイルには書かない**。
- **ファイルが無い・読めない** → 今までどおり、控えを無題・未保存で開き、帯でそう知らせる（一覧の控えのカードから）。ファイルを直に開こうとしたときは「開けませんでした」（控えは一覧に残る）。
- **同じファイルの控えが 2 つあるとき**：新しいほうを使い、古いほうは開くときに下書きに変える（`othersAside`。空なら捨てる）。帯に「（それより前の変更は、下書きの一覧に残しました）」と添える。
- **一覧の控えのカード**は今までどおり（控えを、そのファイルとともに開く。ファイルが変わっていれば下書きとして開く）。

**帯**（`editor/noticeBar.ts`、`#notice-bar`）：ツールバーの下に出る、数秒で消えない知らせ。ボタンを持てる。帯のボタンを押すと、フォーカスは図（キャンバス）に戻る（確認を取り消した後も、キーがそのまま図に効く）。トーストは帯の下に出る（CSS の `--notice-height`）。帯のボタンにフォーカスがある間のキーは、図に届かない。狭い幅では折り返す。

**保存済みの中身に戻す**（帯のボタンと、メニュー「ファイル」。メニューは、保存済みの図に未保存の変更があるときだけ押せる：`set-title` に付けた `dirty` で main が切り替える）

1. 人に確かめる（「保存されなかった変更を捨てて、保存済みの中身に戻しますか？」戻す／キャンセル）。確かめるのは main（`revert-file`）。
2. 「戻す」なら、main がファイルを読む。**読めない・無い・図として読めないなら、戻さない**（「戻せませんでした」と知らせる。控えは消さない、図はそのまま）。
3. 読めたら、ページがその中身を開き（保存済み、未保存なし）、控えを捨てる（上の「保存しない」と同じ順）。途中で落ちても、控えかファイルのどちらかが残る（控えを捨てるのは、ファイルの中身を読めた後）。
4. 戻した後は、取り消し（Ctrl+Z）では戻らない（開き直しと同じ）。

**別の名前で保存したとき**：新しいファイルが保存先になり、**元のファイルの控えは残さない**（作業は 1 つで、保存先が付け替わる。元のファイルは、前に保存した中身のまま）。

### 5.11 蛍光ペン

- データ：`highlight` 要素はペンと同じ `points` を持つ別の種類（描き方・次のスタイル・パネルが違う）。`hasPoints` に入るので、移動・大きさ・回転・複製・貼り付けはペンと同じ道を通り、太さは変わらない。`isBindable` には入らない（矢印はつながらない）。読み込み（`parse`）は点が2つ未満なら捨て、太さは `highlightWidth` で 8・16・28 のいちばん近いものに（壊れた値は 16）。スタイルの貼り付け・パネルで図形と一緒に変えた太さも `applyStyleTo` が3つに寄せる。
- 箱：帯は点より太さの半分だけ外に出るので、`outerBounds`（書き出しの範囲・範囲選択・貼り付けの中心）と `hitTest` の最初の箱の判定は蛍光ペンだけ太さの半分を足す。
- 引く：蛍光ペンツール（M）の押す〜離すは `draw` 操作。`createHighlight(x, y, currentHighlightStyle)` から始め、動かすたびに `addPoint` で全部の点を残し、`action.straight` に今の Shift を入れる（Shift の押し下げ・離しだけでも `keyboard.ts` が入れ直して描き直す）。見せる形と作る形は `drawnElement` が決め、`straight` なら `straightHighlight`（最初の点→最後の点の2点）。離したときは `pointerup` の `shiftKey` で決める。`highlightIsClick`（3 画面 px 未満が縦横とも）なら何も足さない。ペンと同じく選択ツールに戻らない。
- 描く（`render.ts` の `drawHighlight`）：点をペンと同じ `smoothPath` で1本のパスにし、`globalCompositeOperation = 'multiply'`、`lineCap = 'butt'`、`lineJoin = 'round'` で1回だけ `stroke` する。透明度は `drawElement` の `globalAlpha`。1回の塗りなので自分と交差した所も同じ色、乗算なので下の黒は黒のまま。`save`／`restore` で囲み、`drawElement` 自体も囲むので、後に描く要素に乗算は残らない。画面・書き出し（全体・選択）・ぼかし（キャンバスの画素を読む）・スポイト（`drawScene` で描き直す）はどれも `drawElement` を通るので同じ見た目になる。
- パネル：`STYLE_SECTIONS.highlight` は色・太さ・透明度。パネルが「蛍光ペンだけ」（蛍光ペンだけを選んでいる、または蛍光ペンツールで何も選んでいない）のときは `data-palette="highlight"` の行（5色、細・中・太）を出し、見出しを「色」「太さ」にし、変えた値は `currentHighlightStyle` に入る。図形と一緒に選んだときは図形の行で、`currentStyle` に入る。色の画面・スポイトも同じ `applyStyle` を通る。

### 5.12 塗りつぶし

- データ：塗りは持ち主（画像・ペン・四角・ひし形・楕円・ブロック矢印・自由図形）の `fills` に入る。形は持ち主の回転前の箱（`bounds`）に対する比率なので、移動・大きさ・回転・複製・貼り付け・undo・保存で追従の処理は要らない（要素ごと置き換わるだけ）。持ち主を消すと塗りも消える。読み込み（`parse` の `fillsField`）は色・点の数・比率（−4〜5）を検査し、壊れた塗りは丸ごと捨てる。
- ツール：`tool === 'fill'`。ツールバーのボタンは無く、「…」メニューとキー G で選ぶ。カーソルは `FILL_CURSOR`（バケツ）。`pointer.ts` は押したら `editor.fillClick(e)` を呼んで終わる（ドラッグの操作は無い）。塗った・塗り直した・消した後は `returnsToSelection('fill', 鍵)` で選択ツールに戻るか決める。
- クリック（`editor/fill.ts`）：
  1. 見えている範囲（`visibleSize`、ドロワーの左）の持ち主を `ownersInView` で集める（塗りが箱の外に出ていても入る）。上のものから `fillAt` で点の下の塗りを探し、あれば今の色に塗り直す（同じ色なら何もしない）か、Shift なら消す。
  2. 無ければ、見えている範囲をデバイス画素で自前のキャンバスに `drawScene(..., { plain: true })` で描く。選択などの飾りは渡さないので描かれず、`plain` で既存の塗りと図形の背景（ベタ・斜線・網掛け）も描かない（輪郭だけ。同じ種で描くので、四角・楕円などの線の揺れは画面と同じ）。
  3. `floodRegion`（許容差、太らせ `FILL_DILATE * dpr`）。探索範囲の端に届いたら塗らずにトースト。`traceRings`（`FILL_GROW * dpr` 戻す）の画素の点を `pixelToScene` で場面の座標にし、範囲の箱（`pixelBoxToScene`）で `chooseOwner`。比率（`fillRatios`、5 桁に丸める）がファイルの範囲を出るとき・持ち主が無いときはトースト。持ち主の塗りが `MAX_FILLS` に達していれば足さない。
  4. 変えた持ち主を `setElements` → `commit`（undo 1手）。
- 計算量：塗り広げ・太らせ・輪郭の取り出しはどれも画素数に比例（1280×800・dpr 1 で 1 回 数十 ms）。輪郭の点は単純化で 1 本 1000 点、輪は 64 本まで。
- 描く（`render.ts` の `drawFills`）：`drawElement` が持ち主を描いた直後、同じ変換（回転）と `globalAlpha`（持ち主の透明度）のまま、塗りごとに輪を1つの `Path2D`（角を `FILL_ROUNDING` まで丸めたなめらかな線、even-odd で穴）にして `multiply` で塗る。パスは要素ごとに `WeakMap` にキャッシュ。読み込み中の画像の塗りは描かない。画面・書き出し・ぼかし・スポイトはどれも `drawElement` を通るので同じ見た目。書き出しの範囲は `unionDrawnBounds`（塗りが持ち主の箱の外に出ていても入る）。
- 当たり判定：ペンの線は塗りの中も当たる（`hitTest`。塗った輪を中でつかめる）。画像・図形は今までどおり。
- パネル：塗りつぶしツールで何も選んでいないときは `palette() === 'fill'`。見出し「塗りの色」の行に `data-palette="fill"` の5色と今の色のボタン、`data-section="tolerance"` の小・中・大を出す。変えた値は `currentFillStyle` にだけ入る（`tolerance` は要素には入らない）。色の画面・スポイトも同じ `applyStyle` を通る。

### 5.13 操作の窓口（`applyOps`）

図を言葉で変える入口。今は削除・複製・重なり順のコマンドが使い、次の MCP サーバー・アプリ内の AI もここを通す。

- `core/ops.ts` の `applyOps(elements, ops, ctx)` は、操作の並び（最大 500）を前から順に検査して当て、新しい要素の配列を返す。操作は `create`（四角・ひし形・楕円・ブロック矢印・括弧・文字・付箋・線・矢印）、`update`（位置・角度・大きさ・文字の大きさ・スタイル）、`move`、`delete`、`duplicate`、`connect`（2つの図形を中心どうしの線・矢印でつなぐ。`key` も `ref` も無く、両端に `key` があれば、線の `key` は `diagram` の線と同じ `from>to`（ポート・行を言葉で書いた端は `key.ポート`）。その名前が使われていれば付けない。2026-12-25）、`label`（図形の 9 か所・線のラベル）、`reorder`（`front`・`back`・`forward`・`backward`）。後から足したもの：`reconnect`、`group`・`ungroup`（5.15）、`align`・`distribute`・`space`（5.16）、表（5.18）、`layout`（5.19）、`diagram`（5.20）、`mermaid`（5.22）。箱の形（5.21）は `create` の `type`・`update` の `set.shape` に書ける。名前は `ref` → ID → `key`（5.20）の順に探す。LLM がふつうに書く書き方も受け付ける（評価セットの最初の回で断っていたもの。設計：`docs/superpowers/specs/2026-12-19-eval-weaknesses-design.md`）：`update` の `set` の `labels`（形の文字を場所ごとに）・`text` / `label`（形の中央、線のラベル、文字・付箋の文字）・`style: {…}`（中の項目を直接書いたのと同じ）・`points`（線・矢印の点の置き直し。両端は箱から離れる）、線・矢印の `from`・`to`・`fromSide`・`toSide`・`fromAt`・`toAt`・`fromPort`・`toPort`・`fromAnchor`・`toAnchor`・`fromRow`・`toRow`・`via`（その線の `reconnect` として、ほかの項目のあとに当てる。2026-12-25）、`slot` を省いた `label`（形は中央、線は線）、`style` の 1 語（`solid`・`dashed`・`dotted`）。知らない操作を断る文の一覧は `applyOps` の `case` と同じであることをテストで確かめている。
- 1つでもだめなら何も変えず、`{ ok: false, error, index }`（何番目の操作が、なぜだめか）を返す。数・色（`#rrggbb` か `transparent`）・文字の長さ（2000 字まで）・ID を確かめ、最後に `parse(serialize(…))` で読み直して、変えた要素が保存形式で同じに戻ることを確かめる。
- 同じ呼び出しの中では、`create`・`connect` に付けた `ref` の名前で、前に作った要素を後の操作から指せる（`refs` で ID を返す）。`ref` には、使った名前・今ある要素の ID は付けられない。
- 1つの操作が名指せる要素、1回で作れる要素はそれぞれ 10000 まで。変えた要素が描ける範囲（±100000）の外に出るなら断る。
- 線だけを `move` すると、一緒に動かなかった図形とのつながりは外れる（矢印キーと同じ）。文字・付箋は、フォント・大きさ・幅を変えると測り直す。
- つながった線は図形と一緒に動き（`updateBoundArrows`）、つながり先が消えた端は外れる。
- `editor.applyOps(ops, { expectedRevision })`：ドラッグなどの最中は断る。入力中の文字は先に確定する。成功すると `setElements` → 選択から消えた ID を外す → `commit`（undo 1 手）→ 作った文字の測り直し。
- `state.revision` は図が変わる記録（`commit`・undo・redo・読み込み）のたびに増える。`expectedRevision` が今と違えば、古い図を見て作った操作として断る。フォントの読み込み後の文字の測り直し（`refitText`）は記録を書き換えるだけで増やさないので、同じ版でも文字の大きさが少し違って見えることがある。
- `describeScene(elements, revision)` は図の要約（ID・種類・位置・大きさ・文字・つながり）を返す。AI が図を読むための形。
- スモークテストからは `window.__konaiDebug.applyOps`・`describeScene` で呼べる。

### 5.14 MCP サーバー（Claude Code から描く）

方式は「ファイルを直接編集する」（設計書 `docs/superpowers/specs/2026-12-07-mcp-server-design.md`）。起動中のアプリにはつながず、描いている途中も見せない。できたファイルをアプリで開く。

- 起動：`node out/mcp.cjs`、または `konai-draw --mcp`（`main.ts` が `--mcp` を見たらウィンドウを作らず `out/mcp.cjs` を読み込む。stdin が閉じたら終わる）。stdout は MCP のメッセージだけ。
- ツール：`describe`・`apply_ops`・`undo`・`render`・`list_icons`。ファイルは作業フォルダ（起動したフォルダ）の中の `.konai` だけ（実パスで確かめる）。書き込みは一時ファイル → rename。
- `revision`：ファイルの中身の SHA-256 の先頭 12 桁。`expectedRevision` が違えば断る（人が保存した後の古い図への変更を防ぐ）。
- `undo`：サーバーが書く前の中身を、ファイルごとにセッション中だけ覚える。最後に書いた中身とファイルが違えば断る。新しく作ったファイルは空の図に戻す（消さない）。
- 操作は `core/ops.ts`（5.13）をそのまま使う。スタイルの既定は `DEFAULT_STYLE` と konai-font（利用者の「次のスタイル」には左右されない）。文字幅は `core/textWidth.ts` の `tableMeasure`：同梱の 5 フォントの 1 文字ずつの幅と、ASCII の 2 文字の組の詰めを、**アプリのキャンバスで測って**書いた表（`core/fontWidths.ts`。`scripts/font-widths.cjs`＝`npm run font-widths` が作る。大きさの 1/10000 が単位。見積もりと違う文字だけ、同梱フォントが持つ文字だけを入れる）。表に無い文字（OS のフォントで描かれる文字）は見積もり（全角＝大きさ、絵文字＝1.25 倍、ほか＝0.6 倍）。知らないフォント名は Yusei Magic（アプリの描き方と同じ）。操作の中のフォントは、id のほかにアプリでの呼び名（「筆ペン」）やフォントの名前（Zen Kurenaido）でも受け付け（`core/fonts.ts` の `fontNamed`）、`labelFont`・`fontFamily`・`font` のどれで書いても、その要素の項目として読む。合わない名前は、使える名前の一覧をつけて断る。アプリはキャンバスで測り続ける。スモークテストが、表とキャンバスが 0.5% 以内で合うこと、MCP が作った図の文字がアプリで開いても大きさを変えないこと、箱がアプリ自身の作る箱と同じことを確かめる。設計：`docs/superpowers/specs/2026-12-21-text-width-design.md`。
- 窓口に足したもの：色の名前（パレットの色と濃さ `red.1`〜`.5`、`black`・`white`）、プリセット（パレットの付け方。図形では文字が読めるよう `container` は濃い線、`badge` は白い線・文字）、大きさの既定（ラベルに合わせる）、つながる辺と位置（`Binding.side`・`at`。`sidePoint`、同じ辺の端は等間隔、直交・曲線は辺から垂直に出る）、`reconnect`、囲み枠（`contains`）、アイコン（`type: 'image'`、`ctx.image` が読み込んだ画像）、注意（重なり・収まらない文字・図形の上を通る線。格子で近くの図形だけ調べる）。
- `render`：konai-draw を `--ozone-platform=headless --konai-render <in> <out>` で起動（Electron の中で動いていれば自分自身、Node.js ならリポジトリの electron と app のフォルダ）。`main.ts` は使い捨てのユーザーデータで隠しウィンドウを開き、`__konaiDebug.renderDrawing` が図を開いて文字を測り直し、PNG 書き出しと同じ描き方で長い辺 1600px 以内に描く。30 秒で打ち切る。
- `render` の `showIds`（設計：`docs/superpowers/specs/2026-12-15-render-ids-design.md`）：LLM が画像の要素を取り違えずに指すための名札。`--konai-ids` を付けて起動すると、`renderDrawing(text, region, maxSide, true)` が図を描き終えた画像の上に、縮小をかけずに名札を重ねる（文字 12px、2 倍近くで描く小さな図では 15px。濃い地に白い等幅文字）。全体を描くときは周りに 20px の余白を足し、`region` のときは大きさを変えない。文字と位置は `core/idTags.ts`（箱は左上の角の外・上、線は道のりの半分の点の横。置いた名札・ラベル・ほかの箱と重ならない候補を順に選ぶ）。名札は要素ではなく、ファイル・undo・`describe`・画面・人の PNG 書き出しには出ない。MCP サーバーは画像に加えて対応表（`tools.idTable`：`tag`・`use`（`key` か完全な ID）・`type`・`text`・`group`）を文字で返す。名札が `key` ならそのまま操作に書け、ID の先頭は書けない（表の `use` を使う）ことをツールの説明に書いてある。
- アイコン：ライブラリは、起動したフォルダの `konai-draw.settings.json` のもの（そのフォルダの中の相対パスだけ）→ 自分の `settings.json` のもの（無ければ `library.json` のルートを `main` として）の順。id は `ライブラリの id:相対パス`（1 つ目はパスだけ）。`list_icons` は全部を `libraryWalk.ts` で歩き、`core/library.ts` の `rankIcons`（タグがその言葉 → 名前がその言葉 → 名前に含む → よく使う印 → そのほか）で並べ、検索語が空ならタグとライブラリの一覧も返す。`icon` が id として見つからなければ `namedIcons`（タグか名前がその言葉そのもの）で探し、1 つに決まれば置き（返事の `icons` に id）、決まらなければ候補の id を並べて断る。`mcp.iconFolders`（id の前置き）の外は一覧にも出さず置けない。ライブラリの外・種類違い・20MB 超えは断る。
- 設定（設計：`docs/superpowers/specs/2026-12-19-settings-design.md`）：`tools.ts` の `settings()` が、呼び出しのたびに `userData/settings.json` と作業フォルダの `konai-draw.settings.json` を読んで重ねる（`core/settings.ts` の `layeredSettings`。読めないファイルは飛ばして stderr に言う）。`apply_ops` は、図のテーマ（`appState.theme`。何も無い図なら設定の既定のテーマ）と設定のテーマ一覧を `OpsContext.theme`・`themes` に渡し、操作がテーマを決めたら（`OpsResult.theme`）図のファイルに id と背景色を書く。向きは図の `diagramDirection`、無ければ設定の既定。`render` の長辺は `mcp.renderMaxSide`。サーバーの説明文は `guide.ts` の `instructionsFor`（全部の操作の短い書き方、テーマとテンプレートの名前、既定、追加の指示。起動時に 1 回）。**3,800 字以内**（Claude Code は先頭 4,096 字だけを渡す。検査は `tests/mcpGuide.test.ts`）。全文は `manual.ts` と `guide.ts` の `guideText` が持ち、`guide` ツールが返す。

### 5.14.1 テーマと設定

- **テーマ**（`core/theme.ts`）：役割（`box`・`frame`・`line`・`text`・`note`・`accent`）ごとのスタイルと、フォント・背景・手書きの粗さ。同梱は `standard`（何も言わない＝今までの見た目）・`mono`・`spec`・`pop`。**作るときに値へ展開する**：要素には今までどおりスタイルの値が入り、図のファイルにはテーマの id だけ（`appState.theme`）が残る。テーマを消しても図は変わらない。
- **操作の窓口**（`core/ops.ts`）：`{op:"theme", name, restyle?}`、`diagram` の `theme`・`restyle`。`create`・`connect`・`diagram` は、書かれなかったスタイルを役割のスタイルで埋める（囲み枠は `frame`、線は `line`…。`line` の `route`・`arrowheadSize` は線の経路と矢じり）。`style: "accent"`・`style: { role }` は役割の名指し。`restyle` は `restyled`（`roleOf` で役割を見分ける：線、文字、付箋、ほかを含む図形＝枠、それ以外＝箱）。
- **設定**（`core/settings.ts`）：`readSettings`（項目ごとに検査し、だめな項目だけ既定に落とす）、`layeredSettings`（フォルダの設定を自分の設定に重ねる）、`settingsText`（知らない項目を残して書く）、`effectiveLibraries`、`listedFonts`。受け渡しは `core/settingsExchange.ts`（`exportContent`、`importPlan`、`applyImport`）。
- **アプリ**：`state.settings`（自分の設定）と `state.settingsLayer`（効いている設定）。`editor.loadSettings()`（起動時、開く・新規・別名保存のあと）。`applyOps` は図のテーマと設定のテーマ・向きを渡す。新規は既定のテーマで始める（`editor.useTheme`：次のスタイル・フォント・背景に入れる）。
- **設定の画面**（`editor/settingsWindow.ts`、「…」・「ファイル」→ 設定…）：基本（新しい図のテーマとテンプレート、動き）、テーマ（使う・この図に当てる・複製・直す・消す・今の図から作る）、テンプレート、素材の並び、フォントの並びと表示、AI とつなぐ（貼り付ける文は `core/aiConnect.ts`。AI の側の設定は読まず、書かない）、AI の描き方、書き出し・読み込み。変えたらすぐ `settings-save`（読んだときの設定も渡し、変えた項目だけを、そのときのファイルに重ねて書く：`mergedSettings`。書き込みは `changeSettingsFile` が 1 つずつ。`save-prefs` も同じ考え：`core/prefs.ts`）（テーマを直す画面と AI の描き方は「保存」で。押さずに離れるとき、ウィンドウを閉じるときは `leaveForm` が尋ねる）。

### 5.14.2 角の丸さ・塗りの線・紙の色

設計：`docs/superpowers/specs/2026-12-20-corner-radius-and-pencil-fill-design.md`。計算は `core/look.ts`（純粋）、描くのは `render.ts`・`render/shared.ts`・`render/table.ts`・`render/text.ts`。

- **データ**：要素のスタイルに、省ける項目が 3 つ：`cornerRadius`（px。`rounded: true` の四角・付箋・表だけ）、`fillDensity`（1〜5）、`fillAngle`（度）。`fillStyle` に `pencil`。**無ければ今までの式**なので、前からあるファイルの見た目は変わらない。`scene.ts` は、その種類に意味のない項目・範囲の外の値を落とす。`newElement` も `lookFor` で落とす（線に丸さを持たせない）。
- **角**：`cornerRadiusOf(el)` が描く半径を返す（書いてあれば `min(半径, 短い辺 / 2)`、付箋と表は 24 まで。無ければ四角 25%・最大 32、付箋 20%・最大 10、表 20%・最大 12）。半径を書いた四角では、辺の上の点（`sidePoint`）を直線部分に寄せる（接続点と線の端が丸みの上に浮かない）。当たり判定は四角のまま。
- **塗り**：`fillLayers(el)` が、塗りを作る線の束を返す。斜線・網掛けは 1 束（濃さを書けば間隔が変わる。向きを書けば角度が付く。何も書かなければ今までの値そのまま）。色鉛筆は 2 束（太さ 1.4px、間隔は濃さで 5〜1.4px、2 束目は 8° 回して別の乱数、どちらも半透明、線の揺れは輪郭より大きい）。1 束 600 本を超える面は、間隔と太さを同じ割合で広げる。`render/shared.ts` の `fillOptions` が rough.js の指定に直し、`render.ts` は色鉛筆のとき「束ごとに塗りだけ → 最後に輪郭」の順に描く（表のセル・自由図形も同じ束を使う）。`fillAngle` は「線の走る向き」（0 が横、90 が縦、45 が右上がり）で、rough.js の角度（縦から数える）には `look.ts` で直す。
- **線なしの塗り（面のハイライト）**：色の付け方 `pencil`（`core/palette.ts`。線なし・色鉛筆・濃さ 3）。注意（`core/warnings.ts`）は、線が「なし」で塗りのある図形が相手より**後ろ**にあるとき、重なりにしない。文字の読みやすさ（手がかり）は、色鉛筆の塗りを「線が覆う割合（`fillCoverage`）で紙と混ぜた色」で数える。
- **紙の色**：図の `appState.viewBackgroundColor`（前からある）。操作 `{op:"paper", color}`（`OpsResult.paper`。紙を持つテーマを指定したときも同じ所に入り、後に書いたほうが残る）、アプリは「…」→「紙の色…」（`editor/paper.ts`。履歴には入れない）。
- **スタイルパネル**（`editor/panel.ts`）：「角」の行の下にスライダー（`applyCorner`：とがり／まる＝自動／半径）、「塗り方」に色鉛筆と、線のある塗りのときだけ「塗りの濃さ」「線の向き」（`applyFillLines`）。どれも選択と「次のスタイル」の両方に入る。

### 5.15 グループ

- データ：要素の任意の `groupIds`（内側 → 外側）。描画・重なり順・当たり判定・つながりはグループを知らない。
- 単位：`unitOf(el, editingGroupId)`。中に入っていなければいちばん外側のグループ、グループ G の中なら G のすぐ内側のグループ、G がいちばん内側なら要素だけ。`editor.select` は渡された ID を必ず単位まるごとに広げる（選択はいつもグループの全員）。
- `state.editingGroupId`：ダブルクリックで入るグループ。グループの外の要素・グループの枠の外の何もない所をクリック、または Esc で出る（枠の内側の何もない所では出ない。中で線の無い図形の内側をダブルクリックできるように）。出るときに選択を外側の単位に広げる。`setElements` でそのグループが無くなっていれば（undo・解除・削除・開く）出る。中にいる間は破線の枠（`drawGroupFrame`）。
- 範囲選択：四角に入った要素のうち、単位の全員が入っているものだけ（`unitsFullyIn`）。Shift+クリックは単位ごと足す・外す。
- グループ化・解除は操作の窓口の `group` / `ungroup`（undo 1手、MCP からも）。グループ化した要素は重なり順でいちばん手前のメンバーの位置にまとまる。窓口では、グループの ID（`group` の `ref`）を `ids` に書くとその全員を指す。`group` は指定したもの全員が入っている最も深いグループ（全員がそのグループの全部ではないもの）の中に作り、既存のグループを割らない。
- 複製・貼り付け：全員がコピーされたグループは新しい ID に、一部だけのグループは外し、中に入っているときはそのグループとその外側を足す（`remapGroupIds`）。コピーするときに一部だけのグループを外してからクリップボードに入れる。

### 5.16 整列・均等配置・固定間隔

設計：`docs/superpowers/specs/2026-12-08-layout-tools-design.md`（元はオーナーの draw-layout-tools.md）。

- 対象：`layoutTargets`。選択の単位（グループは1つ、中に入っていればその中の単位）。端が図形につながった線は対象外（図形について動く）。箱は `outerBounds`（回転した図形は見えている外接矩形）、グループはメンバーの箱をまとめたもの。
- 整列：全体の箱の左・中央・右／上・中央・下に合わせる移動量。均等：開始座標の順に並べ、先頭の始まりと末尾の終わりを保って余白を等しく（3つ以上、余白が負なら null）。固定間隔：先頭を保って `次の始まり = 今の終わり + 間隔`。大きさ・角度は変えない。
- 窓口：`align {ids, to, within?}`・`distribute {ids, direction, within?}`・`space {ids, direction, gap(0〜1000), within?}`。動いた要素につながった線は最後の `updateBoundArrows` でついてくる。変化が無ければ記録しない。
- 画面：対象が2つ以上でスタイルパネルに「配置」。均等は3つ以上で押せる。間隔の値と向きは設定（`layoutGap`・`layoutDirection`）に保存。余白不足・不正な間隔はトースト。

### 5.17 効果線と浮いた窓

設計：`docs/superpowers/specs/2026-12-08-effects-design.md`。

- データ：`effect` 要素は箱（`x`・`y`・`width`・`height`）と `kind`。印は `effectParts` が箱の割合から作るコマンド列（M・L・Q・C、閉じた印・開いた印、線の色で塗る `ink`）。くるっと矢印の矢じりは箱の短い辺から決め、伸ばしても歪まない。
- 描画：印ごとに rough.js の `path`。閉じた印は種類が背景を持てるときだけ背景色で塗り、開いた印は塗らない。!! の点は線の色のベタで、粗さを 0.4 までに抑える。
- 当たり判定：回転を戻した点で、印の線の近く（許容値＋線の太さの半分）か閉じた印の中。集中線の中の空いた所は当たらない。線・矢印はつながらない（`isBindable` に入れない）。
- 置く：道具 `effect` と `state.currentEffectKind`。押す〜離すは `draw` 操作で `effectFromDrag`（Shift で既定の縦横比）。クリック（小さすぎるドラッグ）は `placedEffect` で既定の大きさを中心に置く。置いたら選択に戻る（鍵が無ければ）。
- パネル：図形の行。効果線だけのとき、背景を持てる種類が無ければ背景・塗り方を隠す。カラーパレットも、背景を持てない効果線には色を線に付ける。
- 窓：`.floating` の `aside` の `.float-bar` をつかむと `floating.ts` が `left`・`top` を動かし、離したときに `clampWindow`（入りきるなら全体、入らないなら帯の 40px と高さが見える）で収めて `windowPositions` に保存。ダブルクリックで消して CSS の既定位置へ。既定位置どうしが重なる狭い窓では、効果線を帯の分（36px）下げる。トーストは `pointer-events: none`（帯の上に出ても邪魔しない）。
- 窓口：`create {type:'effect', kind, x, y, width?, height?}`（大きさを省けば既定）、`describe` は `kind` を返す。

### 5.18 表

設計：`docs/superpowers/specs/2026-12-09-table-design.md`。

- データ：`table` 要素は `columnWidths`・`rowHeights`・`cells[row][col]`（`text` と任意の `fill`・`align`・`bold`・`italic`）・`header`・`labelSize`（既定 16）・`labelFont`。`width`・`height` は合計。行の高さは文字の折り返しから決まり（付箋と同じ `wrapText`、内側の余白は左右 10・上下 6）、保存もするが、開いたときとフォントが届いたときに `refitTables` で測り直す（`refitAll`）。太字・斜体は測らない（余白で吸収）。
- 描画：背景色とセルの色（表の塗り方で rough の四角、丸い角なら外枠で切り抜く）→ 内側の線（太さの 0.6 倍、最低 1）→ 見出しの下の線（線の太さ）→ 外枠（丸い角は `roundedRectPath`）→ 文字（セルの真ん中の高さ、見出し行は太字・中央）。塗りつぶし道具の絵には線だけ。
- 当たり判定：箱の中ならどこでも。線・矢印は四角と同じく外枠につながる。
- 選ぶ：1回目のクリックで表。表だけが選ばれているときの、動かさないクリックで `state.cellSelection`（`id`・`anchor`・`focus`）。セル選択中はドラッグ・Shift+クリックで範囲、外枠の近く（6px）は表を動かす。`select()` が、選択が表1つでなくなれば消し、行・列が減れば中に収める。
- 入力：`EditTarget.cell`（と打った文字 `initial`）。文字の箱は透明で、打つたびに `updateCells` で表に入れて描く（ラベルと同じ）。Tab・Shift+Tab・Enter は `text.ts` が箱の keydown で受けて次のセルへ（最後のセルの Tab は `insertRow` を別の1手で）。終わりに記録と比べ、変わっていれば1手。
- キー（`cellKey`）：矢印・Tab、Delete（文字だけ消す）、Enter・F2、文字（置き換えて入力。IME の Process は止めない）、Esc。コピー・切り取り・貼り付けは `images.ts` のクリップボードのイベントで TSV。
- パネル：表だけのとき、背景色はセル選択中ならセルの `fill`、そうでなければ表の背景。「文字の寄せ」「太さ」「斜体」（`cellAlign`・`cellBold`・`cellItalic`）は選んだセル（無ければ全部）に効き、次のスタイルにはならない。文字の大きさ・フォントは表全体で、行を測り直す。
- 大きさ：列の境界のドラッグは `column` 操作（回転を戻した移動量で `setColumnWidth`）。四隅は `resizedTable`（列を同じ割合、反対側の上の角を固定）、グループの拡大縮小では `scaleColumns`。
- 作る：升目・貼り付け（タブを含み2行か2列以上）・データの窓は `placeTable`（見えている所かマウスの所の真ん中、選択、1手）。窓の「更新」は `withData`（同じ位置のセルの色と残った列の幅を保つ）。
- 改善（設計 `docs/superpowers/specs/2026-12-09-table-2-design.md`）：
  - `headerColumn`（左の列の見出し、右の線が太い）、`rowMinHeights`（行の最低の高さ。`setRowHeight`・`scaleTable`。行の出し入れで位置を保つ）。
  - パレット：表だけが選ばれているとき `palette.ts` が `tableScheme`（セルなし：見出しのセルの色・線と文字、見出しが無ければ背景）か `cellsScheme`（選んだセル）。スタイル欄の背景色もセルなしなら `tableBackground`。「見出し」の行は `tableHeader`。
  - つまみ：`tabAt`（画面の 16px、表から 4px、角の 10px は外す）と `drawTableTabs`。押すと列・行の選択（`tabs` 操作でドラッグして広げる）、境目は `column`・`row` 操作。横線のドラッグは `rowBorderAt`。回った表は `keepCorner` で回った角を保つ。
  - 改行：Shift+Enter／Alt+Enter（キャンバス・窓とも）。入力中は `#cell-hint`。
  - 文字の大きさ：スタイル欄の `labelSize` の枠をスライダー `#text-size`（8〜72）にし、文字・付箋は `fontSize`、図形・線・表は `labelSize`（表と付箋は測り直す）。
- 表の色（設計 `docs/superpowers/specs/2026-12-14-table-colors-design.md`）：
  - `headerTextColor`（見出しのセルの文字の色。無ければ線の色）。`cellTextColor` で描く。
  - 表の背景は `bodyBox`（見出し行の下・見出し列の右）にだけ塗る。見出しの縁から下の色がはみ出さないため。
  - 窓 `tableColors.ts`：`tableColors`／`withTableColors`（4色）と `clearBodyFills`。選ぶたびに `setElements` で見せ、「決定」で `commit`（同じなら履歴が増えない）、「取り消し」・Esc・外のクリックで開いたときの表に戻す。
  - 新しい表（`placeTable`）は今のスタイルの背景を引き継がない（`transparent`）。
- 窓口：`create {type:'table', x, y, rows, header?, headerColumn?, headerTextColor?, rowMinHeights?, labelSize?, labelFont?, style?}`、`update` の `cells`・`header`・`columnWidths`・`width`（列を同じ割合）、`tableInsert`・`tableDelete {id, row|col}`、`describe` は `rows`・`columns`・`header`・`texts`。

### 5.19 自動レイアウト

設計：`docs/superpowers/specs/2026-12-14-auto-layout-design.md`。箱と、箱をつなぐ線だけから位置を決める。計算は `core/autoLayout.ts`、入口は操作の窓口の `layout`。

- **ライブラリ**：`@dagrejs/dagre` 3.1.4（MIT）。同期・DOM なし・乱数なしなので `core/` に置ける。使うのは平らなグラフ（`new Graph({ multigraph: true })`）だけで、`setParent`（入れ子）は使わない（線が囲み枠そのものにつながると例外になるため）。結果は箱の中心なので左上に直す。
- **箱**：`layoutTargets`（5.16）と同じ単位。グループは 1 つ、回転した図形は外接矩形、端が図形につながった線は箱にしない。動かすだけで、大きさ・角度は変えない。位置は「全体の左上 ＋ 整数」。名指していない要素で、名指した箱の中に完全に入っているものは、その箱について動く。
- **囲み枠**（`layoutTree`）：四角・楕円（回転なし）が枠になれる。どれが枠で何を持つかは、(1) 同じ操作の並びの中で `contains` で作った枠とその中身（既定。`applyOps` が並びの中で覚える）、(2) `frames: { 枠: [中身] }`、(3) `frames: 'auto'`（位置から読む。箱が別の箱を完全に含む）のどれか。座標 0 に重ねて作った箱は位置から区別できないので、位置から読むのは明示したときだけ。
- **並べ方**（`autoLayout`）：いちばん内側の枠から、枠ごとに 1 つの Dagre グラフで中身を並べ、枠を中身の外側 24px（上側のラベルがあればその高さを足す。`contains` と同じ計算）に囲み直し、外側では枠を 1 つの箱として並べる。枠をまたぐ線は、両端を同じ階層の箱まで持ち上げた関係として数える。関係は線（始点 → 終点）から読むか、`edges` で渡す。
- **枠をまたぐ線の順**：Dagre は枠の中が見えないので、枠をまたぐ線を持つ箱のうち、同じ段にあって流れと直角の大きさが同じものは、つながる相手の位置の順に場所を入れ替える（線の交差を減らす）。
- **線**：両端が並べた箱（の中）につながる線が対象。線の種類・角・ラベル・矢じりは変えない。直線の古い経由点は外す。`sides: 'flow'`（既定）では、並べた後の位置から、流れの先へ向く辺から出て手前を向く辺に入るように `Binding.side` を付け（`at` は外す。回転した図形は見えている辺に当たる自身の辺）、`'keep'` では触らない。段を 2 つ以上またぐ直線（Dagre の点が 4 つ以上）は、Dagre の中間の点を経由点にする。直交・曲線は両端から計算する線なので、そのまま。ラベルのある線は、その大きさを Dagre に渡して段の間を広げる。最後に `updateBoundArrows` で端を図形に付け直し、前と同じになった線は前のオブジェクトを返す。
- **窓口**：`layout { ids, direction?(TB|LR|BT|RL), nodesep?(40), ranksep?(60), x?, y?, edges?, frames?, sides?, within? }`。箱が 2 つ未満・500 超、関係が 2000 超、値が範囲外、`edges` の先が並べるものに無い、枠が自分の中に入る、Dagre の例外、は操作の失敗（何も変わらない）。変化が無ければ要素は同じオブジェクトのままで、undo の記録は増えない。
- **画面**：スタイルパネルの「配置」に「自動」の行（↓・→）。`layoutTools.ts` が `{ op: 'layout', direction, frames: 'auto' }` を窓口に渡す。
- **後から足せる形**：枠ごとに 1 つのグラフなので、枠の要素に並べ方（向き・間隔）を持たせる場合は、その枠の階層を並べる所で設定を読むだけで済む。今は保存形式を変えていない。

### 5.20 `diagram` 操作と `key`

設計：`docs/superpowers/specs/2026-12-15-diagram-op-design.md`。箱・線・囲み枠を 1 つの宣言で作る・直す入口。

- **`key`**：要素の任意の項目（`ElementBase.key`）。`create` の `element.key`、`connect` の `key`、`update` の `set.key`（`null` で外す）で付ける。使われている `key` は断る（最後にも重複を検査）。`applyOps` の名前の解決は `ref` → ID → `key`。複製（`duplicate`）・貼り付け（`placePasted`）のコピーには付けない（`withoutKey`）。`describeScene` に出す。画面には出さない。
- **`diagram`**：`{ nodes:[{key,label,shape,style,icon,width,height}], edges:[{from,to,key,label,style,kind,route,…}], groups:[{key,label,members,style}], layout, nodesep, ranksep, x, y }`。知らない項目は断る（`theme` はまだ無い）。箱と枠の `key` には `>` を使えず、線の `key` は省くと `from>to`。
- **中身**：`core/diagram.ts` の `applyDiagram(raw, host, saved)` が、窓口から渡された `host`（操作を 1 つ当てる `run`、今の要素、`key` で探す、アイコン、スタイルの解決）を通して、ふつうの操作を順に当てる。新しい作り方は持たない（同じ内容を手で書いた操作の並びと、要素が 1 つ残らず同じになることをテストで確かめている）。順番は、箱 →（`keep` なら新しい箱を置く）→ 枠（内側から）→ 線 → `layout`。
- **2 回目以降**：`key` が図に無ければ作り、あれば書いた項目だけ直す（ラベル、スタイル、`update set.shape` で形、アイコンの取り替え・取り外し、線は `reconnect`）。書かなかった要素は触らない・消さない。`applyOps` は `diagram` の後、前と同じデータになった要素を前のオブジェクトに戻すので、同じ `diagram` の 2 回目は何も変わらない（undo も増えない）。
- **アイコン付きの箱**：四角の上側にアイコン（長い辺 48）、下にラベル（`labels.bottom`）。箱とアイコンを 1 つのグループにする（`key` は箱）。箱の絵は「箱のいちばん内側のグループにある画像」として探す。
- **並べ直し**：`layout` が `keep` でなければ、`key` の付いた箱（線をつなげる要素）を全部 `layout` 操作で並べる。枠の中身（`frames`）は、この呼び出しに書いた枠は書いた `members`、書かなかった枠は、その中に立っている前からある key 付きの箱（位置から読む）。
- **場所**：`x`・`y` を書かない `diagram` が箱を足したときは、前からあった `key` 付きの箱の左上を基準に並べ直す（新しい箱は 0,0 に作ってから並べるので、基準を渡さないと図全体が 0,0 の方へ動く）。最初の図・箱を足さない図・`x`・`y` を書いた図は今までどおり。
- **向きの保存**：`diagram` が並べた向きは `appState.diagramDirection` に保存する。窓口は要素だけを扱うので、`OpsContext.direction` で受け取り、`OpsResult.direction` で返す。MCP サーバー（`tools.ts`）はファイルの `appState` に、アプリは `state.diagramDirection`（`sceneText`・自動保存で書き、開いたときに読む）に入れる。向きを省いた `diagram` は保存した向き（無ければ `TB`）で並べる。`layout` 操作とパネルの「自動」は保存した向きを使わない・変えない。アプリの undo は要素だけを戻すので、保存した向きは戻らない。
- **`keep`**：今ある要素を動かさない。新しい箱は、つながる相手（前からある箱）の下、無ければ全体の下に置き、重なる間は右へずらす（`freePlace`）。新しい中身を入れた枠は広げる（縮めない）。

### 5.21 箱の形

設計：`docs/superpowers/specs/2026-12-15-more-shapes-design.md`。LLM が役割を形で伝えられるように、四角・楕円・ひし形に 8 つ足した（`cylinder`・`cloud`・`person`・`document`・`hexagon`・`parallelogram`・`trapezoid`・`pill`）。後から `triangle`（三角形。向きは要素の `direction`、上向きは書かない）を足した。

- **データ**：足した 8 つは、四角（`type: 'rectangle'`）の任意の項目 `shape`。ファイルの版は 2 のまま。知らない値・四角以外の `shape` は読むときに捨てる。この項目を知らない古いアプリでは四角として見える（位置・ラベル・線・`key` はそのまま）。楕円・ひし形は今までどおり別の種類。
- **定義は `core/shapes.ts` だけ**：形を足す・直すのはこのファイルだけで済む。一覧 `SHAPE_CATALOG`（表示の順）、`shapeParts(形, 箱)`（描く道筋。SVG のパス）、`shapeOutline`（輪郭の多角形。中心が内側にあり、中心からの半直線と 1 回だけ交わる）、`shapeTextBox`（中央のラベルの範囲）。
- **描画**（`render.ts`）：`shapeParts` を rough.js の `path` で描く。線・塗り・粗さ・透明度は四角と同じ。閉じない部分（円柱のふたの手前の線）は塗らない。
- **線のつなぎ先**（`bindings.ts`）：`shape` のある四角は、輪郭の多角形で計算する。自動の端は中心からの半直線と輪郭の交点（`rayReach`）、辺を指定した端はその位置を通る線が輪郭を出る所（`outlineAcross`）。回転は今までどおり自身の向きに戻して計算する。
- **当たり判定**（`hit.ts`）：塗りがあれば輪郭の内側、無ければ輪郭の近く。**ラベル**（`labels.ts`）：中央のラベルだけ `shapeTextBox` に置く（`labelArea`）。端・角のラベルは箱のまま。収まるかどうかは `labelsFit`（注意「label too big」が使う）。
- **四角のまま動く所**：選択・リサイズ・回転・グループ・塗りつぶし・コピー・自動レイアウト（箱の大きさ）は何も変えていない。
- **枠にしない**：`shape` のある四角は囲み枠にならない（`contains`、`layoutTree`、`diagram` の `groups` と位置から読む枠）。`diagram` のアイコンは形の無い四角だけ。
- **窓口**：形の名前を種類として見せる。`create` の `type`（大きさを省くと一覧の大きさから、ラベルが収まるまで広げる）、`update` の `set.shape`（11 個の間。ID・位置・大きさ・ラベル・線はそのまま）、`diagram` の `shape`、`describe` の `type`。
- **画面**：スタイルパネルの「形」の行（`shapePicker.ts`）。選択が箱の形だけのときに出て、今の形が押された状態になる。ボタン・表示名・アイコンは一覧から作るので、`index.html` には空の行しか無い（画面を作り直すときは、この行を置き換えるだけでよい）。ツールバーには足していない。
- **MCP の説明**：形の一覧と意味は `SHAPE_HELP`（一覧から作った文）を差し込む。

### 5.22 Mermaid の文 → 普通の図形

設計：`docs/superpowers/specs/2026-12-16-import-mermaid-design.md`。Mermaid の文を、普通の箱と線にする変換。Mermaid 図の解除（5.34）が使う。

- **流れ**：解除（`core/mermaidRelease.ts`）→ `core/mermaidShapes.ts` の `mermaidShapes(text)` → `diagram` 操作（`core/mermaid.ts` の `parseMermaid` が文を `{ nodes, edges, groups, layout }` にする）か図の型の操作（`mermaidKinds.ts`）→ 空の図で実行し、できた図形を置く。文は 20000 文字まで。向きは文の向き（`TD` は `TB`）。
- **名前**：Mermaid の ID が箱の `key`、サブグラフの ID（題名だけなら空白を `_` にした題名）が囲み枠の `key`、線は `from>to`（同じ 2 つの間の 2 本目からは `from>to#2`）。だから解除の後も `diagram` で `key` を指定して直せる。
- **形と線**：`[ ]` 四角、`( )` 角丸の四角、`([ ])` `pill`、`[( )]` `cylinder`、`(( ))`・`((( )))` `ellipse`、`{ }` `diamond`、`{{ }}` `hexagon`、`[/ /]`・`[\ \]` `parallelogram`、`[/ \]`・`[\ /]` `trapezoid`、`@{ shape: … }` は名前から（`doc`・`cloud` など）。`---` は `kind: 'line'`、点線は `strokeStyle: 'dashed'`、太線は `strokeWidth: 4`、`<-->` は両端に矢じり。文字は `<br>` を改行に、ほかのタグ・アイコン名（`fa:…`）は捨てる。
- **サブグラフ**：囲み枠（`groups`）。箱は、それを書いたサブグラフのうち最初に `end` で閉じたものに入る（Mermaid と同じ。外で先に書いてあっても、中で書けば中）。サブグラフの ID への線は枠への線。中が空のサブグラフは、題名の付いたふつうの箱。
- **色**：`style`・`classDef`（`default` も）・`class`・`:::` の `fill`（`backgroundColor` と `fillStyle: 'solid'`）と `stroke`（`strokeColor`）だけ。`#rgb`・`#rrggbb`・`rgb()`・基本の色名を `#rrggbb` にする。
- **読み飛ばす・断る**：`click`・`linkStyle`・`accTitle`・`accDescr`・サブグラフの中の `direction`・`~~~`・線の端の丸と × ・箱から自分自身への線・ほかの `style` の項目・対応する形の無い形は読み飛ばし、`notes` に `mermaid: line N: …` と入れる（画面は件数を出す）。対応しない種類の図と読めない行は `line N: …` で全体を断り、何も作らない。

### 5.23 キャンバスのナビゲーション（全体表示・ミニマップ）

設計：`docs/superpowers/specs/2026-12-16-canvas-navigation-design.md`。どちらも表示だけを変える。図の要素・選択・undo・保存形式・操作の窓口・MCP は変えない。

- **カメラは 1 つ**：`state.view`（`zoom`・`scrollX`・`scrollY`。`screen = (scene + scroll) × zoom`）。全体表示もミニマップも、新しい `View` を計算して `state.view` に入れ、今の拡大縮小と同じく `updateUi`・`scheduleAutosave`・`requestDraw` を呼ぶ（`navigator.ts` の `setView`）。未保存の印と undo には入らない。
- **図全体の範囲**：`sceneBounds(elements, measure)`。PNG の書き出し（`files.ts`）が使っていた範囲の計算を `core` に移して共用している（回転後の形・塗り・ラベル・矢じり）。ミニマップの範囲は、ラベルを測らない `unionDrawnBounds` を使い、要素の配列が同じ間は前の結果を使う。
- **全体表示**（`fitView`）：窓の広さから、余白（上 84・下 64・左右 48px。狭いときは広さの 1/4 まで）と、キャンバスの上に重なっているもの（`Cover`）を引いた領域に、縦横比を保って収める。100% を超えない。`MIN_ZOOM`（10%）より小さくしない（収まらなければ 10% で中心を合わせ、`fits: false` → 通知）。空の図・無効な数は `null`（何もしない）。入口は `editor.fitToScene(onlyIfOutside?)`：左下の `#fit-view`、Shift+1（`e.code === 'Digit1'`）、取り込みの窓（`onlyIfOutside`：図が隠れているときだけ）。
- **重なっているもの**（`Cover`、`navigator.ts` の `covered()`）：決め打ちの数ではなく、今の位置から取る。上は `#topbar` の下端（ふつうは 70px。窓が狭くてツールバーが高くなれば、その高さ）。右は、開いているパネル（AI チャット、素材ライブラリ）のうち、いちばん左まで来ているものの左端から右。起動の途中で、まだ並べ終わっていないドロワーは `visibleSize()`（`drawerWidth`）で数える。領域は、重なっているものから上 14px・左右 48px 離す（ツールバーが 70px のとき、上の余白は今までと同じ 84px）。残りが広さの 1/4 に足りないときは、左右だけすきまを 16px にして 160px 残れば使い、それも無ければ数えない。「全体を表示」は左も数える：スタイルパネルと、いつもの場所にあるカラーパレット・効果線の窓（`panelsOver()`。動かした窓は数えない）。
- **選んだものがパネルに隠れるとき**（`navigator.ts` の `watchChosen`・`bringBeside`）：選んだもの・パネル・窓の幅のどれかが変わり、パネルが重なっているときだけ、`besideView` で横に要る分だけ動かす。最後に押してから 500ms 待ち（ダブルクリックの 2 回目が外れないように）、ポインターを押しているあいだ・操作中・矢印キーで動かしている間・文字の入力中は、終わるまで待つ。待つあいだに人が表示を動かしたら、やめる。Shift で足した選び方では動かさない。空いている所（`freeAcross`）が足りないときは、効果線・カラーパレット・スタイルパネルの順にあきらめる（選んだものは 80px、全体表示は 192px）。この表示は「借りた」もので（`editor.lendView`）、保存には人が最後に決めた表示を書く。外の変更を追う `liveSync.ts` も、借りる前の表示（`editor.ownView`）で比べる。
- **隠れているか**（`boxInSight`）：図の一部が、窓の外、ツールバーの下端より上、開いているパネルの裏にあるとき。余白に入っただけ（端に近いだけ）では、隠れているとは数えない。表示を動かすかどうかは、これだけで決める（前は `boxInView`＝キャンバスの上にあるか、で決めていたので、原点から始まる図がツールバーの下に入ったままになった）。動かすときの置き方は、全体表示の領域（余白つき）。
- **作った直後・開いた直後の表示**：空の図に取り込んだ・テンプレートを置いた・図の型を作ったときは `fitToScene(true)`（隠れていれば全体表示。隠れていなければ表示は変えない：左上から 80px に置かれた小さい図はそのまま）。**すでに図があるキャンバスに足した**ときは `editor.reveal(ids)`（`revealView`）：足したものが隠れていなければ、表示は変えない。隠れているときは、倍率はそのままで、隠れている向きだけ、近い端が全体表示の領域に入るだけ動かす。その倍率で入りきらないときだけ、足したものの全体表示にする（図のほかの部分へは行かない）。テンプレートを足す場所は `editor.freeMiddle(幅)`：パネルが重なっていない幅の真ん中。選ぶと左に出るスタイルのパネル（右端 250px）の右に入る幅なら、その右の真ん中。入らない幅なら、開いているパネルの左の全体の真ん中（スタイルのパネルの下に入るのは構わない）。**ファイルを開いた**とき（`Ctrl+O`）と、**閉じている間に外で変わったファイルを起動で開いた**とき（`app.ts`。窓を並べ終わってから。自動保存を始める順番と未保存の印は変えない）は、`editor.showUnseen`：ファイルの表示が初めのまま（100%・原点。アプリの外で作ったファイル、MCP サーバーが書いたファイル）で、図が隠れているときだけ `fitToScene(true)`。人が残した表示（倍率や位置が初めと違う）はそのまま戻す。起動し直しで自動保存から戻す図は、これまでどおり閉じたときの表示。外で書き換えられた図の取り込み（§ ライブ同期）は、全体を見ている間の合わせ直しが `fitToScene(true)` を通る（隠れたときだけ）。どれも変えるのは表示（倍率・位置）だけで、図の座標は変えない。
- **ミニマップ**：`#minimap`（右下、240×160、初めは閉じていて `#minimap-open` のボタンだけ。開閉は設定の `minimapOpen`）。`draw()` の最後に `editor.drawNavigator()` が呼ばれ、閉じている間は何も描かない。範囲は図と今の表示を合わせた箱（`mapBox`）。要素の簡易な形は別のキャンバスに描いておき、図か変換が変わったときだけ描き直す（表示が動くだけなら枠だけ）。
- **ミニマップの操作**：枠の外のクリックは `centredView`（その場所を画面の中心に。倍率はそのまま）。枠のドラッグは `setPointerCapture` で捕まえ、押したときの表示と変換を覚えて `draggedView`（動いた分 ÷ 覚えた縮尺）。**ドラッグ中は変換を固定**し、離したとき・`pointercancel`・`lostpointercapture`・ウィンドウの大きさが変わったときに終わって計算し直す。ミニマップは別の要素なので、操作は図に届かない。
- **テスト**：計算は `tests/navigation.test.ts`、画面は画面テスト（`nav:`・`map:` で始まる検査）。仕様書の受け入れテスト T-01〜T-20 との対応は台帳（`docs/superpowers/2026-12-18-canvas-navigation-ledger.md`）。

### 5.24 接続点（ports）・1 つの辺に複数の線・線を線につなぐ

設計：`docs/superpowers/specs/2026-12-19-ports-and-bus-design.md`。つなぎ（`Binding`）は今までどおり線だけが持つ。足したのは、図形の `ports`、つなぎの `port`、つなぎの相手が線であること。版は 2 のまま（どれも省ける）。

- **端の場所の決まり方**（`core/bindings.ts` の `placeOf`・`follow`）：`port` があればその接続点 → `side` と `at` があればその比率 → `side` だけならその辺で自動の等分 → 何も無ければ相手に向かう点。接続点の場所も `side` と `at`（`core/ports.ts` の `portPlace`。`at` の無い接続点は辺の中で順に等分）で、`sidePoint` で外形の上に出すので、大きさ・回転に付いてくる。接続点につないだ端は外形に触れる（すき間 0）。
- **自動の等分**（`sharedPlaces`・`spread`）：辺の上の決まっている場所（`at` つきの端、接続点につないだ端）で辺を区切り、`at` なしの端は等分で入る区間の中で等分し直す（決まっている場所が無ければ前と同じ）。同じ 2 つの図形を結び辺を名乗らない線が複数あるとき、直線（2 点）は中心どうしの線から 12px ずつずらして平行に（`exitPoint`：外形との交点を二分法で出す）、直交・曲線は出入りする辺（`route.ts` の `facingSides`）の等分に入る。1 つの辺から別々の箱へ出る直交の線（木の形）は、前と同じく最初の区間を共有する。
- **線を線につなぐ**：つなぎ先が線・矢印のとき `{ elementId, at? }`（`side`・`port` は持たない）。`at` は相手の描かれた道筋（`lineOutline`）の長さに対する割合、無ければ「手前の点」からいちばん近い点（`onLine`）。直交・曲線は、相手の区間が水平・垂直ならその向きの辺として扱い、接続点から 20px 出た所の真下・真横に下ろす。`updateBoundArrows` は、線につないだ線を相手のあとに置き直す（再帰。輪は読むとき・操作のときに外す：`unbindMissing`・`wouldLoop`）。接合点の丸は `jointDots`（保存しない。矢じりのある端・相手の端点ちょうどには描かない）を `drawJoints` が要素のあとに描く。
- **操作**（`core/ops.ts`）：`create` の `ports`（辺ごとの名前の並び、または 1 つずつ。大きさを省けば収まるように決める）、`connect`・`reconnect` の `fromPort`・`toPort` と `"部品.ピン"`、相手が線のときの `toAt`、`update` の `set.ports`（消えた接続点の線は辺 + 位置に直す：`core/portEdits.ts`）、`describe` の `ports`・`fromPort`・`toPort`。`layout` は接続点つきの端の辺を変えない。`connect` の `via`（通す点）。`create`・`update` の `points` で置いた線は、並びの最後に、端のある場所（接続点・外形の近く・線の上・小さい図形の内側）でつなぐ（`tiedWhereItLies`。画面で線を引いたときと同じ決まり）。新しい要素が呼び出し側の次のスタイルから受け取るのはスタイルの項目だけ（`nextStyle`）。
- **画面**：線の端を動かしている間、相手の図形の接続点を丸で出し（`drawBindTarget`）、近くで離すとその接続点に、線の上ならその線（`lineTargetAt`・`shareOnLine`）につなぐ（`pointer.ts` の `tieAt`。場所を決めるのは Alt のアンカー：5.24.1）。右クリックのメニューの接続点の項目と、名前を打つ小さな枠（`#port-name`）は `editor/ports.ts`。描画は `render/text.ts` の `drawPorts`（丸と名前。図形と一緒に回る）。
- **undo**：接続点は図形の項目、つなぎは線の項目なので、今の履歴のまま。接続点を足して名前を付けるのは 1 手。

### 5.24.1 アンカー・残る名前・共通の線の扱い（2026-12-19 追加）

設計：`docs/superpowers/specs/2026-12-19-bus-rails-and-refs-design.md`。

- **アンカー**：`Binding.anchor`（図形の箱に対する比率 `[x, y]`、0〜1）。端はその点そのものに付く（`anchorPoint`。すき間なし、図形と一緒に回る）。辺の近く（8px 以内）のアンカーは、その辺の「決まっている場所」として自動の等分がよけ、直交・曲線はその辺から直角に出る（`anchorEdge`・`spotOf`）。内側のアンカーは点から相手へ向かう。線が相手のときは持てない（`at`）。
- **画面**（`pointer.ts` の `tieAt`・`retie`）：何も押さなければ「接続点 → 線 → 図形全体」。Alt はアンカー（`anchorTargetAt`：箱が点を含むいちばん小さい図形。大きい図形の内側も）で、吸着より先。Ctrl／⌘ はどこにもつながない。描くときも端のドラッグも同じ決まり。Alt・Ctrl を押した・離したとき（`keydown`・`keyup`）と、ボタンを離したときに、その時のキーで決め直す。印は `drawBindTarget` のひし形。右クリックの「つなぐ位置を自動に戻す」は `editor/ports.ts`。
- **残る名前**：`create`・`connect` で `key` を書かずに `ref` を付けると、その `ref` が `key` になる（`key` にできる名前で、まだ使われていないとき）。「無い要素」の断りは `ref` の決まりを言う。`connect` は知らない項目を断る。
- **共通の線**（`core/warnings.ts` の `rails`）：線が 2 本以上つながっている線、または棒（`isBar`：四角か楕円で、短い辺 40px 以下、長い辺がその 8 倍以上。名前を書いた棒は 12 倍以上）。横切る線は `line across a shape` にも `lines cross` にも入らない（評価の `crossings` は数える）。
- **つなぎ目**（2026-12-21）：棒に重なっている、文字の無い丸か四角で、長い辺が 24px 以下のもの。つなぎ目につないだ線は、その棒につないだ線として数える。共通の線になった棒とそのつなぎ目は `overlap` と言わず、つなぎ目につないだ線はその棒を横切ると言わない。ほかの線がつなぎ目の上を通るときは、今までどおり `line across a shape`（つながって見えるから）。
- **棒につなぐ線**（2026-12-21。`core/ops.ts` の `barDrop`）：`connect`・`reconnect` で相手が棒（回していないもの）で、その端にポート・辺・位置・アンカーを書いていないとき、端はもう一方の端（そのポート・アンカー・辺、無ければ箱のまんなか）のまっすぐ向かいに落ちる。しまい方は `side` と `at` のまま（ファイルの形は変わらない）。線の共通の線とちがい、置いたあとで部品を動かしても位置は変わらない。
- **直し方を書いた注意**（2026-12-21）：`label too big for its shape` は、棒なら「名前を外して、棒の横に文字で書く」とその `update`、ほかの形なら「形を大きく、または文字を短く・小さく」。棒の名前の上を線が通る `line over text` は、棒の両端（横の棒は left・right、縦は top・bottom）のうち、文字が無く、名前が収まり、どの線も通らないほうへ動かす `update` を書く。どちらも空いていなければ、名前を外す `update`。
- **`otherWarnings`**（`mcp/tools.ts`）：`apply_ops` の返事に、図全体の注意の数からその回に言った数を引いたもの（`warningsLeft`）を、あるときだけ足す。

### 5.24.2 表の行につなぐ線（2026-12-22 追加）

設計：`docs/superpowers/specs/2026-12-22-examples-design.md` §3.2。

- **しまい方**：`Binding.row`（表の行の番号、0 始まり）と `side`（`left` か `right`）。端はその行のまん中の高さに付く（`core/bindings.ts` の `rowShare`・`placeOf`）。表の作り（`TableElement`）は変えていない。行の無い表・左右以外の辺の `row` は、読むときに落とす（`unbindMissing`）。
- **付いていく**：行を足す・消す（`tableInsert`・`tableDelete`、画面の行の操作 `editor/table.ts`）と、その行より下に付いた線の番号を送る（`shiftRows`。同じ undo の 1 手）。付いていた行が消えたら、表全体へのつながりに戻る。行の高さが変わると、端はその行のまん中に付き直る。
- **操作**：`connect`・`reconnect` の `fromRow`・`toRow`（番号、または 1 列目の文字）。`from: "order.顧客ID"` も同じ（ポートと同じ書き方。ポートが先）。`describe` は `fromRow`・`toRow` を返す。自動レイアウト（`autoLayout.ts` の `onSide`）は行を保ち、左右のどちらかだけを流れに合わせる。1 つの辺に線が込んでいる手がかり（crowded）は、行に付いた線を数えない。
- **画面**（`pointer.ts` の `tieAt`）：線の端を表の左右の辺の近くに落とすと、その高さの行に付く（`rowAt`）。印は行の高さの短い棒（`editor.ts` の `rowMark`）。Alt（アンカー）・Ctrl（付けない）は今までどおり。
- `er` の関係と `json` の線は行に付く。前のファイルのアンカーの線は、そのまま読める（直さない）。

### 5.25 注意（warnings）と手がかり（hints）

設計：`docs/superpowers/specs/2026-12-19-more-warnings-design.md`。`core/warnings.ts` の `notesFor(els, changed, measure, paper)` が、その回に作った・変えた要素について 2 種類の文の並びを返す（`sceneNotes` は図全体）。図のデータは変えない。

- **warnings**（直すもの。評価セットの合格条件）：`overlap`、`outside its frame`（重なりの相手が囲み枠＝ほかの図形をすっぽり含む図形のとき）、`pins drawn as boxes`（1 つの図形の辺に小さな箱が 3 つ以上またがる。その小箱ぶんの重なりは言わない）、`label too big for its shape`、`line across a shape`、`loose end`（つながっていない端が、手で落とせばつながる場所にある：`bindableAt`）、`title covered`、`line over text`（文字の要素・ほかの線のラベル・端が中にある枠の文字）、`text over text`、`text too small`（10px 未満）。
- **hints**（数えるだけ）：`lines cross`（評価セットの交差と同じ `crossingPairs`。同じ箱の線・つないだ線どうしは数えない）、`loose end on a line`、`crowded side`、`hard to read`（文字の色と下の色のコントラスト比が 3 未満。下の色は図形の塗り、斜線は紙の色との半々、無ければ紙の色）、図全体の `very wide`・`very tall`・`far apart`・`one-sided`。
- どの文も「種類: 相手 — 直し方」。`apply_ops` と `describe` の返事では 1 種類 8 行までで、残りは `… and N more`（`capped`。数えるときは `countKind`）。
- 文字の箱は 2px 縮めて比べる（OS のフォントで描かれる文字は幅が見積もりなので）。近い図形だけを見る升目（200px）は前と同じ。線どうし・文字どうしは左端で並べて、重なりうる相手だけを比べる。

### 5.26 図の型（`sequence`・`er`・`swimlane`・`mindmap`。2026-12-22 に 4 つ追加：5.26.1）

設計：`docs/superpowers/specs/2026-12-20-diagram-kinds-and-templates-design.md`。`core/kinds.ts` の `applyKind(raw, host, kinds)` が、型の操作を**ふつうの操作**（`create`・`connect`・`reconnect`・`update`・`move`・`delete`・`layout`・`reorder`・`group`）に直して、窓口（`ops.ts` の `runOp`）に 1 つずつ渡す。型だけの描き方・保存形式は無い。

- 要素はどれも `key` を持つ（登場者の `key`、生存線 `<登場者>.life`、名前の無いやり取り `m1`…、表の `key`、関係 `from>to`、帯と手順の `key`、マインドマップは場所 `mindmap.2.1`）。同じ型をもう一度渡すと、`key` で今ある要素を探し、違う所だけ直し、無くなったものは消す（型が作ったものの `key` は `made` に覚えている）。
- 図は型を覚える：`appState.kinds`（`KindRecord {key, kind, spec, made}`。20 個まで）。`OpsContext.kinds` で受け取り、`OpsResult.kinds` で返す。呼び出し側（アプリ・MCP）がファイルに保存する。`describe` は `kinds: [{key, kind}]` を返す。
- シーケンス図：登場者は横一列、生存線は登場者の下から伸びる破線（登場者とグループ）、やり取りは生存線から生存線への水平な矢印（返事は破線、自分へは 4 点の矢印）。`before`・`after` を書くと、覚えている中身に足す形になる。
- ER 図：表は表の要素。関係の線は、列の行に付く（`Binding.row`：5.24.2。2026-12-22 まではその高さのアンカー）。並べ方は `layout` 操作（関係を辺として渡す）。`fk` から関係を作る。同じ関係を逆向きに書いても 2 本にならない。
- スイムレーン：帯は塗りの無い四角（辺を共有して並び、いちばん後ろ）。手順は流れの向きに段、帯の向きに帯の位置。戻る線は、間の手順を通らない側から入る。帯を横切る線は注意にならない（`warnings.ts`）。
- マインドマップ：木。枝は左右（`sides`）に広がり、枝の色はテーマの `colors`。葉は線の無い箱。
- 受け取る書き方の幅（`participants`、名前だけの登場者、`entities`、`key: "pk"`、`1:N` など）は、評価で LLM が実際に書いた形から足した。
- 手がかり：箱と線を 1 つずつ描いた図が型で描けそうなとき、`kindFor` が `kind: …` を 1 行返す（図が型を持っていないときだけ）。
- 「型から作る…」の窓（`editor/kindWindow.ts`）は、`core/kindText.ts` で行の文を型の操作に直して窓口に渡すだけ。Mermaid の `sequenceDiagram`・`erDiagram`・`mindmap` は、解除のとき `core/mermaidKinds.ts` が型の操作に直す。
- 型の中身（`state.kinds`）は undo の履歴に入らない（要素は戻る）。戻したあとに型を渡し直すと、覚えている中身と図が違うことがあるが、`key` で今の要素を見るので、足りないものは作り直される。

### 5.26.1 見本の型（`fishbone`・`json`・`wireframe`・`manual`）と ER の概要（2026-12-22 追加）

設計：`docs/superpowers/specs/2026-12-22-examples-design.md`。型は 8 つ（`core/kindBase.ts` の `KIND_NAMES`）。型に共通の部分（`KindRecord`・`KindHost`・読み取りの小道具・`putBox`／`putText`／`putTable`／`putLine`：無ければ作り、あれば違う所だけ直す）は `kindBase.ts`、型ごとの中身は `kinds.ts`（前からの 4 つ）・`kindFishbone.ts`・`kindJson.ts`・`kindScreens.ts`（`wireframe` と `manual`）。どれも、ふつうの操作に直して窓口に渡すだけで、型だけの描き方・保存形式は無い。

- **`fishbone`**（石川図）：`{effect, causes:[{label, causes:[…]}]}`。右に結果の箱（`<名前>.effect`）、そこへ向かう背骨（`<名前>.spine`、矢印）、分類の箱は上下交互、分類から背骨へ斜めの骨（`<分類>.bone`。背骨の上の位置 `toAt` に付く）、要因は線の無い箱で、骨へ水平の線（`<要因>.line`。骨の上の位置に付く）。3 段目は要因の文字の下に「– 」で書く。骨と要因の位置は、線を引く前に計算で決める（操作の途中では、線はまだ並んでいないため）。
- **`json`**：`{value | text, title?, items?, depth?}`。オブジェクト・配列ごとに 2 列の表（見出しは名前と `{ }`／`[ n ]`）、子は右へ、親の行（`fromRow`）から子の見出し行へ曲線。短い配列は行の中に書く。配列のオブジェクトは先頭 `items` 個（既定 3）。表は 60 個、1 つの表は 30 行まで。
- **`wireframe`**（画面設計）：`{screens:[{key, title, device?, parts:[…]}], links?}`。画面は枠（幅は `phone` 300・`tablet` 480・`desktop` 640）＋題＋線で、部品を上から並べる（`row` は横、`card` は入れ子）。部品 18 種（見出し・文・入力・複数行・選択・チェック・ラジオ・ボタン・リンク・画像・リスト・表・タブ・メニュー・カード・行・線・空き）。画面ごとに 1 つのグループ。同じ幅の画面は、いちばん高いものに高さをそろえる。遷移の矢印は、隣の画面へは部品（その右に同じ画面のものが無いとき。あれば枠のその高さ）から、それ以外は上（戻りは下）を回る。矢印は渡し直すたびに引き直す（道が画面の並びで決まるため）が、色・線種・矢じりは保つ。
- **`manual`**（手順書）：`{title?, steps:[{title, text?, caution?, note?, screen?}]}`。題、番号の箱（`<名前>.N`、または手順の `key`）、その右に題・説明、注意（赤の囲み。「注意：」）・補足（青の囲み。「補足：」。日本語が無ければ Caution: / Note:）、番号から次の番号へ矢印。`screen` は、手順の横に小さい画面（`wireframe` の部品と同じ描き方）。
- **ER の概要**：`columns` の無い表は、名前だけの箱（見出し行だけの表。幅は名前に合わせる）。関係は `from:"表", to:"表"`。行の区別が無いので、線は表の辺に付く（1 つの辺に複数あれば等分に散る）。列を足して渡し直すと、同じ表に行ができ、線は行に付き直る。
- **1 行ずつの書き方**（`core/kindText.ts`。「型から作る…」の窓が使う）：石川図は字下げの箇条書き、JSON はそのまま貼る（1 行目に `title: 名前`）、画面設計は `# 画面名 (phone)` と 1 行 1 部品（`ボタン: 保存 ->[文字] 画面名`、`メニュー(名前): a, b`、`表: 列, 列 / 値, 値`）、手順書は `1. 題` と字下げの説明・`注意:`・`補足:`・`画面(題): 部品 | 部品`、ER の概要は表の名前だけの行と `表 >[1-n] 表`。行に書けない項目（部品の `key`・入力の見本の文字・チェックの有無など）は、同じ行（種類と文字が同じ）の前の中身から引き継ぐ：窓で開いてそのまま「作る」を押しても、図は変わらない。
- MCP の説明文には、型ごとに 1 行だけ書く（`kindBase.ts` の `KIND_FORMS`。断りの文にも同じ行を付ける）。くわしい書き方は、`guide`、断りの文の例と、同梱の見本の `how`（5.27）が持つ。

### 5.27 テンプレート

`core/templates.ts`。テンプレートは、ふつうの `.konai` に `template`（`name`・`description`・`tags`・`slots: [{key, hint, what?}]`）を足したもの。図として開ける。`template` の無い `.konai` をフォルダに置くと、ファイル名が名前になる。

- **窓のキー**（`editor/templateWindow.ts`）：Esc で閉じ、Ctrl+Enter で置く（保存の窓では保存）。窓の中にフォーカスがあれば窓の `keydown`、外（ページ）にあれば `outsideKey`（window のキャプチャ）が同じ 2 つだけを聞き、ほかのキーは止める。見本を押すと一覧を描き直すので、押された見本（フォーカスを持っていた）は消える：描き直したあと、選ばれた見本にフォーカスを戻す（戻さないとフォーカスが `body` に落ち、Tab が窓の外から始まる。2026-12-27 まで、この状態では Ctrl+Enter も効かなかった）。変換を確定する Enter（`isComposing`、229）では置かない。
- **保存の窓**（`editor/templateWindow.ts` の `showSave`・`save`）：
  - 図は、どのテンプレートを開いた・保存した図かを `state.templateMemo` に持ち（名前・説明・タグ・差し替える所・`id`）、窓はこれで欄を埋める。図のファイルと自動保存の根の `templateMemo` に書く。`template`（そのファイルがテンプレートであること）とは別なので、ふつうの図はふつうの図のまま。テンプレートのファイルをじかに開いたときの `template` は、保存しても MCP が書き換えても残る。図形が無い差し替え場所も覚えておき（知らせるため）、テンプレートに書くときに落とす。`key` の無い図形の差し替え場所は、要素の id（`of`）で覚える。
  - テンプレートに保存しただけでは、ファイルの図を未保存にしない（`templateMemo` は、次の保存でファイルに入る）。
  - 名前の重なりは `nameTaken`（幅と大文字小文字をそろえて比べる）。自分のものは尋ねて置き換える。同じ名前がいくつかあれば、`id` の合うもの。合うものが無ければ断る。同梱とフォルダのもの（名前か id）と、フォルダのものに隠れた自分のものも断り、空いた名前を出す。新しい保存（`templates-save` の `fresh`）は、ある id のファイルに書かない。
  - 読み込みは `takenInTemplate`。名前が重なれば番号を付けて書く。
  - 図が替わると（`loadScene`）、保存の窓は閉じる。
  - 型の中身（`kinds`）は、図の全部を保存したとき（選ばない、または全部を選ぶ）に付く。
- **場所**：作業フォルダの `konai-draw.templates/*.konai`（MCP は起動したフォルダ、アプリは開いている図のフォルダから上へ探す）、`userData/templates/*.konai`（自分。アプリの保存の窓が書く）、同梱（`core/builtinTemplates.ts`：操作の並びで持ち、起動のたびに作る。ファイルは無い）。同じ id（ファイル名）は フォルダ → 自分 → 同梱 の順で先のもの（`layeredTemplates`）。
- **置く**：`{op:"template", id, x?, y?, prefix?, fill?, theme?}`（`ops.ts`）。`OpsContext.template(id)` が呼び出し側の読んだテンプレートを返す。`templateCopy` が、新しい id・つなぎ直した線・新しいグループで写しを作る（`key` はそのまま、`prefix` があれば `prefix.key`）。空の図ならテンプレートがその図になる（テーマ・紙の色・型も）。要素があれば右隣か `x`・`y`（テーマは図に無いときだけ、紙の色は変えない）。同じ `key` があると断り、`prefix` を案内する。
- **差し替え**（`fill`）：`slots` にある `key` だけ。型で作ったテンプレート（`prefix` なし）では、型の中身（`spec`）の文字を書き換えて型を渡し直す（並び直される）。それ以外は、その要素の文字（文字の要素は `text`、図形は今ある 1 つのラベル、線はラベル）を `update` で書く。表は `{cells}`。
- **MCP**：`list_templates({query, tag?, kind?})`（絵は返さない。`slots` に今の文字 `now`）。説明文には、**フォルダか自分のテンプレートがあるときだけ**、一覧（id・名前・説明）が入る数だけ入る（使い方と差し替え場所は `guide` の `templates`：`mcp/guide.ts` の `templatesGuide`）。無ければ 1 文字も増えない。同梱のものは説明文に入れない（`list_templates` で見つかる）。空の図にテンプレートを使わずに描いたとき、フォルダか自分のテンプレートがあれば、手がかりで 1 回知らせる。
- **アプリ**（`editor/templateWindow.ts`、`main/templates.ts`）：「テンプレートから作る…」「テンプレートに保存…」の窓と、設定の「テンプレート」。見本の絵は、一覧を出すときに画面の描き方（`pictureOf`）でその場で描く（長辺 480px。ファイルには入れず、ディスクにも置かない）。置くのは窓口の `template` 操作（undo 1 手）。既定のテンプレート（`settings.json` の `defaults.template`）があると、新しい図はその写しで始まる（アプリだけ。MCP の新しいファイルは空のまま）。
- **見本（2026-12-22）**：同梱は 10 個（前からの 5 つと、`fishbone`・`json-structure`・`er-overview`・`manual`・`wireframe`）。型 1 つで作った同梱のテンプレートは、`list_templates` の答えに **`how`**（その図を作った操作そのもの。JSON の文字）を持つ。数の変わる図（要因の数、JSON の形、手順の数、画面の部品）は差し替えでは描けないので、LLM は `how` を写して中身を書き替え、`apply_ops` に渡す。差し替え場所の今の文字（`now`）は、型の中身から読む（`kindBase.ts` の `wordsIn`。番号の箱ではなく手順の題、枠ではなく画面の名前）。`fill` も同じ場所を書き替える（`relabeled`：`label`・`name`・`title`、石川図の `effect`、手順書の `title`）。
- **絵の差し替え（2026-12-22）**：`{op:"update", id, set:{icon}}` は、絵の要素なら絵を替える（まん中と長い辺を保ち、新しい絵の縦横比にする）。`key` のある四角なら、その箱の絵を替える（`diagram` の `icon` と同じ）。テンプレートの差し替え場所は `what:"icon"` を持てる：`fill:{logo:"データベース"}`、文字と絵の箱は `{db:{label:"MySQL", icon:"データベース"}}`。保存の窓は、絵の要素も差し替え場所に選べる（`what:"icon"` が付く）。アプリの「テンプレートから作る…」の欄では、素材からさがして選ぶ。
- 版が上がったとき：テンプレートは図と同じ読み方（`parse`）なので、足りない項目は既定、知らない項目は読み飛ばす。`slots` の `key` が図に無ければ、その差し替え場所は無いものとして扱う。

### 5.28 画像に書き出す（MCP の `export`）

設計：`docs/superpowers/specs/2026-12-20-mcp-export-design.md`。`render` は LLM が確かめるための画像（返事の中だけ）、`export` は渡すための PNG ファイル。

- **流れ**：`mcp/tools.ts` の `exportTo(file, path, options)` → 書く場所の検査（`exportPath`）→ `mcp/render.ts` の `exportFile` が konai-draw を画面なしで起動（`--konai-render 入力 出力 --konai-export=<オプションの JSON を base64>`）→ `main/main.ts` の `renderAndQuit` が隠し窓で `editor.exportDrawing(text, options)`（`editor/files.ts`）を呼ぶ → 返ってきた PNG に印と図を入れて書き、絵の大きさなどを `出力.json` に書く → サーバーが一時ファイルから読んで、検査済みの場所に rename で置く。描き方は `renderPng`（アプリの PNG 書き出しと同じ関数）。
- **オプション**（`core/exportOptions.ts`）：`scale` 1〜4（既定 2）、`padding` 0〜200（既定 16）、`background`（省くと紙の色。`transparent`・色）、`only`（名前の並び）、`embed`（既定 false。0.9.14 までは true）。長辺が 8000px を超えるときは `exportScale` が倍率を下げる。`exportPart` は、名前の要素・グループの全員・名前の図形にすっぽり入っている要素・両端がその中につながった線を、図の順で返す。上にかかるぼかしは一緒に描く（`withBlursOver`）。
- **透明の背景**：紙を塗らない。線のラベルの下地は、紙の色で塗る代わりに、その部分の線を消す（`render/text.ts` の `drawLineLabel`、`destination-out`）。
- **書く場所**：作業フォルダの中の `.png` だけ。いちばん近い実在のフォルダの実パスが作業フォルダの中にあること（リンクで外へ出るものは断る）。途中のフォルダは作る。すでにファイルがあるときは、ふつうのファイルで、**konai-draw の印がある PNG だけ**上書きする。違えば断って、空いている別名を言う。その PNG に図が入っていて（`readCarried`）、`embed` が省かれたか、ぼかしのある図で `embed: true` のときは、断る（図を失うため。`embed: false` の明示で上書きし、`notes` で知らせる）。上書きの判断は、描く前と書く直前の 2 回。「ファイルなし」とみなすのは `ENOENT` のときだけで、読めないファイルには書かない。
- **PNG の中身**（`core/pngMeta.ts`。依存なし、CRC32 は自前）：`tEXt` チャンク `Software: konai-draw`（印）、`iTXt` チャンク `konai-draw`（書き出した範囲の図を zlib で圧縮したもの）。図を入れるのは `embed: true` のときだけで、ぼかしのある図には入れない。圧縮・展開は Node.js の zlib（メインプロセスと MCP）。
- **アプリの書き出しも同じ**：印と図を入れるのは `main/pngExport.ts` の `exportBytes(png, drawing)` 1 つで、MCP の書き出し（`renderAndQuit`）とアプリの `export-png`（「PNG で書き出し…」、選択範囲の PNG 保存）の両方が使う。画面側は `editor/files.ts` の `carried(drawn, whole)` で入れる図を作って `api.exportPng(png, name, drawing)` に渡す（人が「編集用の図を含める」を選んだときだけ。`pngWindow.ts`。ぼかしのある図は選べず、尋ねている間にぼかしが入ったときも `null` にしてトーストで知らせる）。クリップボードへのコピーは変えていない。取り出すのは `carriedDrawing`。
- **アプリで開く**：「開く」で `.png` を選ぶと、メインプロセスが `iTXt` の図を取り出して返す（`path: null`。新しい図として開く）。図が入っていなければ断る。ドロップ・貼り付けした PNG は、今までどおり画像として入る。
- **返事**：`{path, format, width, height, bytes, scale, replaced?, carriesDrawing, notes?}`（`carriesDrawing` は PNG だけ。図が入っているか）。`notes` は、倍率を下げた・頼まれた図を入れなかった（ぼかし、SVG）・前の PNG の図が無くなった・図に注意が残っている、のとき。
- **説明文**：ツールの説明 406 文字、固定の説明文に 1 句（+50 文字）。手がかりは足していない。
- **SVG**（設計：`docs/superpowers/specs/2026-12-22-leftovers-design.md` §9）：パスが `.svg` で終わると SVG を書く（`format: 'svg'` は `exportTo` がパスから決めてオプションに入れる）。
  - 作り方：描き方は 1 つのまま。`editor/files.ts` の `renderSvg` が、`drawElement`・`drawJoints`（`render.ts`）と rough.js に、canvas の ctx の代わりに `core/svgContext.ts` の `createSvgContext`（描かれたものを SVG の要素として書き取る ctx。DOM なし）を渡す。rough.js には `{ getContext: () => ctx }` を canvas として渡す。
  - 書き取るもの：パス（`<path>`。変形は `transform="matrix(…)"`）、文字（`<text>`。フォント名はそのまま、幅は `textLength` で実測に合わせる。書く線の高さは実 canvas で測って決める：ベースラインの指定は読む側で差があるので使わない）、画像（`<image href="data:…">`）、切り抜き（`<clipPath>`）、乗算（`mix-blend-mode`）、付箋の影（`<filter>` のぼかし）、`destination-out`（それまでに描いたもの全体に `<mask>`）。
  - `Path2D` は中身を読めないので、描画側は `render/shared.ts` の `TracedPath`（`Path2D` を継いで、SVG のパス文字列も覚える）を使う。
  - ぼかしのある図は断る（ぼかしは下の画素を読む）。倍率は無い。図は持ち運ばない。印は先頭のコメント `<!-- konai-draw export -->`（`isSvgOfOurs`）で、上書きの決まりは PNG と同じ。
  - アプリ：「ファイル」→「SVG で書き出し…」（`export-svg`。印のある SVG だけ書く）。

### 5.29 開いているアプリへの即時反映（live sync）

設計：`docs/superpowers/specs/2026-12-20-live-sync-design.md`。**図のファイルが、人と LLM の共有の正本。** アプリは開いているファイルを見張り、外で変わったら差分で取り込む。人の変更も、つながっている間はファイルに書く。アプリと MCP サーバーは通信しない（間にあるのは、図のファイルと、`userData` の小さな 2 つのファイル）。

- **見張り**（`main/liveWatch.ts`。Node だけ）：開いている 1 ファイルの**あるフォルダ**を `fs.watch` で見張り（rename で置き換える書き手を見失わないため）、保険に 1 秒ごとに大きさと更新時刻を見る。知らせは「見ろ」の合図としてだけ使い、何が変わったかは読んで確かめる（版＝中身の sha256 の先頭 12 文字。MCP の `revision` と同じ）。アプリが最後に見た・自分で書いた版と同じなら何もしない。アプリが自分で書いている間は見に行かず（`write(file, text, put)`。遅い書き出しの途中で古い中身を読んで、外からの変更と取り違えないため）、「自分で書いた版」になるのは書き終わってから。図として読めない中身（書きかけ）は渡さない。ファイルが消えたら 1 回知らせて見張りをやめる。見張れるのは、人が開いた・保存したパス（`approvedPaths`）だけ。
- **突き合わせ**（`core/liveSync.ts`。純粋）：`mergeLive(base, mine, theirs)`。`base` は「アプリとファイルが最後に一致したときのファイルの中身」を、要素ごとの**指紋**（`printOf`）で持つ。ファイルだけが変えた要素はファイルのもの、人だけが変えた（足した・消した）要素は人のもの、両方が違うように変えた要素は**人のものを残して** `conflicts` に入れる。変わっていない要素は、アプリの今のオブジェクトをそのまま返す（描き直しの下ごしらえをしない＝ちらつかない）。並びはファイルの順、人が足したものは上。
- **指紋**：要素の JSON から、アプリが自分で決めるものを除いたもの（文字・付箋の測った幅と高さ、図形につながった線の通り道）。項目の順は固定する。アプリは開いたファイルの文字を実物のフォントで測り直し、つながった線を引き直すので、JSON をそのまま比べると全部が「人が変えた」に見える。
- **取り込み**（`editor/liveSync.ts`）：`take(change)`。ドラッグ中・文字の入力中・表の色の窓が開いている間は待つ（新しい知らせが来たら古いものは捨てる）。`setElements` → `commit`（履歴の 1 手）。選択と視点は触らない。紙の色・テーマは、人が変えていなければファイルの値。取り込んだ要素は文字を測り直す。空の図への最初の要素は全体表示し、**人が視点を動かすまでは**取り込むたびに全体が見えるように保つ。そうでなければ視点は動かさず、変わった所が画面の外なら案内を出す。
- **見せ方**：足した・変えた要素の縁を 2.5 秒光らせる（50 個を超えたら 1 つの枠）、消えた要素は 0.8 秒の破線。重ね描き（`editor.drawLive`。図のデータにも PNG にも入らない）。下の 1 行（`#live-notice`）に数と「見る」。履歴の手が外から来たものかは、手の前後の図の印（指紋のハッシュ）で覚え、undo・redo のときに「AI の変更を取り消しました」などと出す。
- **演出**（段 3。設計 §8）：図のデータは取り込んだ時点で最後の形。演出は**描くときだけ**の話で、`editor.presentLive(state.elements)`（`draw()` が毎回呼ぶ）が「今の時刻に見えている要素の並び」を返す。演出が無ければ `state.elements` そのもの。
  - 足された要素は順に現れる：`core/liveSync.ts` の `revealPlan`（箱を流れの向きに 60 ミリ秒おき、線は両端のあと、枠は中の最初の箱と一緒。全体で 1.2 秒まで、150 個を超えたらいっぺんに 0.2 秒）。まだの要素は並びから抜き、現れかけは `opacity` を下げる。
  - 動いただけの要素（`movedOnly`：場所だけが 4 px 以上違う）は、光らせず・数えず、`slideFrame` で 0.24 秒かけて滑らせる（動く要素・それにつながる線・線の両端だけを、コマごとに `updateBoundArrows`）。滑りが先、現れるのがあと。
  - 視点（`follow`）：「見ているだけ」（人が視点を動かすまで全体を保つ）・「切」・「追いかける」（`livePrefs.pinned`。変わった所へ）。視点は 0.3 秒で滑り（`stepView`）、着いてから演出が始まる。
  - 終わり方：人の `pointerdown`・`keydown`・`wheel`、次の変更、時間切れ、遅いコマが 3 回続いたとき。待っていた変更（ドラッグ・入力のあと）は演出なしで入る。
  - 設定（`prefs.json` の `live`：`motion` 自動／入／切、`reveal`、`follow`、`pinned`）。`motion` が自動なら `prefers-reduced-motion` に従う。
  - 時刻は `live.clock ?? performance.now()`。テストは `live.clock` を進めて、その時刻の見え方を確かめる。
- **保存**：`saveFile` は書く前に `liveSettle`（今のファイルを見て、まだ見ていない変更を取り込む）。確かめずに上書きしない。
- **保存の途中に入った変更**（`editor/files.ts`）：書き出しはメインプロセスが行い、遅いディスクでは時間がかかる。返事が来たとき、`state.edits` が書いた時と違えば**未保存のまま**にする（`state.dirty = state.edits !== edits`）。題名の ●、新規・開くの前の確認、自動保存、起動し直しのための書き留めがこれに従う。保存が重なったら、前の保存が終わってから、その時の図を 1 回だけ書く（書くものが無ければ書かない）。「名前を付けて保存」は前の保存を待たず、後から届いた古い返事は使わない。書いている間に別の図を開いた・新しい図にしたときは、前の保存の返事で今の図の印と保存先を変えない。ひとりでに行う保存（つながっている図）が失敗したら、同じ中身では繰り返さず、次の変更か `Ctrl+S` を待つ。書いている間に窓を閉じると、書き終わるのを待つ（`editor.savesOver()`、最大 2 秒）。PNG の書き出しは、絵を描き始める時の図を中に入れる（絵と中の図が食い違わない）。
- **つながっている**（段 2）：外からの変更を 1 回取り込むと `live.linked`。その間、人の変更（`state.dirty`）は、操作が止まって約 1 秒後に `saveFile` で書く。右上の印（`#live-indicator`）から、自動保存を止める・つながりを切る。
- **状態ファイル**（`main/liveState.ts`）：アプリが `userData/live.json` に、開いている図のパス・版・選んでいる要素（`key`、無ければ id。20 個まで）・未保存かどうか・時刻を書く（選択が変わったら書き直す。20 秒ごとに更新。60 秒より古い行は無いものとして扱う）。MCP サーバーは `userData/live-agent.json` に、自分が書いた版を残す（アプリが「AI が」と「ファイルが」を言い分けるため）。どちらもパスと id だけで、図の中身は入れない。
  - **書き込みは順に 1 つずつ、終了のときは同期で**（`liveLine`）：アプリの行の書き込みは、自分で進む書き込み（一時ファイル `live.json.<8 桁>.tmp` に書いてから置き換える）を、頼まれた順に 1 つずつ行う。行が無いと書いた後の「行なし」は、もう一度は書かない（閉じていくウィンドウは何度も頼む）。**終了（`will-quit`）では、自分で進む書き込みを始めない**：プロセスはその書き込みが済む前に終わり、一時ファイルが設定フォルダに残るため。`endNow` が、途中の書き込みの一時ファイルを消し、同期で行を空にして、その後の頼みは何も書かない（途中だった書き込みは、行を書き戻さない）。`will-quit` では、ほかの後始末（`goes`）より先にこれを行う。
  - **残った一時ファイルの片づけ**（`tidyLiveState`）：強制終了や電源断で書き込みが途中で終わると、`live.json.<8 桁>.tmp` が残る。アプリは起動のとき（アプリになると決まった後）に、この形の名前で、**1 分より前から触られていないもの**だけを消す（今書いている最中の物は、ほかの起動の物でも消さない）。`live-agent.json` の一時ファイルや、ほかの名前には触らない。
- **MCP**（`mcp/tools.ts`）：`describe` は `open`・`selected`（状態ファイルから）と `userChanges`（サーバーが最後に書いた中身と今のファイルを `changesBetween` で比べたもの）を返す。`apply_ops` は、人の変更を**まだ伝えていない**とき（その版で `describe` も呼ばれておらず、`expectedRevision` も今の版でない）、1 回だけ何も当てずに断って、人が変えた所を伝える。次の呼び出しは通り、返事の `notes` にもう一度入る。説明文は足していない。

### 5.29.1 アプリの中の AI チャット（2026-12-22 追加）

設計：`docs/superpowers/specs/2026-12-22-chat-design.md`。開いている図について言葉で頼むと、**利用者自身の Claude Code** が図のファイルを編集し、その変更は 5.29 の即時反映で画面に出る。konai-draw は AI の SDK もキーも持たない。

- **起動**（`main/chat.ts`・`chatSession.ts`）：`claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio --strict-mcp-config --mcp-config <userData/chat/mcp.json> --setting-sources "" --tools Read,Glob,Grep,Bash,Edit,Write,WebSearch,WebFetch --allowedTools Read,Glob,Grep,mcp__konai-draw --append-system-prompt-file <userData/chat/prompt.txt>`。最初の頼みごとで起動し、会話の間は同じプロセスに行を書く。`--setting-sources ""` で利用者のフック・プラグイン・ほかの MCP サーバーは使わない（サインインは使える）。`KONAI_CHAT_MODEL` があれば `--model`、`KONAI_CLAUDE` があればその場所の `claude`。
- **MCP サーバー**：アプリ自身の実行ファイルを素の Node.js として（`ELECTRON_RUN_AS_NODE=1`）`out/mcp.cjs --workdir <作業フォルダ>` で動かす（`konai-draw --mcp` の Windows の形と同じ。画面につながない）。`KONAI_USER_DATA` でアプリの設定と `live.json`（選んでいる要素）を読むので、「これ」が通じる。
- **作業フォルダ**（`chatPaths.ts` の `workRoot`）：図の上の一番近い `.git` のあるフォルダ、無ければ図のフォルダ。ここが Claude Code の `cwd` で、聞かずに読める範囲。図が別の作業フォルダに移ったら会話を始め直す（`restarted`）。同じフォルダの中で図が変わったら、頼みごとの頭に今の図の名前を足す。
- **読み替え**（`core/chat.ts` の `createReader`）：`system/init` → `ready`、`stream_event` の `text_delta` → `text`（あとから来る `assistant` の同じ文は出さない）、`assistant` の `tool_use` → `tool`（一言に直す。`ToolSearch` は出さない）、`user` の `tool_result` → `toolDone`、`control_request`（`can_use_tool`）→ `ask`、`result` → `done`（`ok`・`stopped`・`failed`）。
- **確認**：`ask` はカードになり、答えは `control_response`（許可なら元の入力をそのまま返す）。止めるときは、開いている確認に「不許可」を返してから `interrupt` を書き、3 秒で終わらなければプロセスを終わらせる。
- **画面**（`editor/chat.ts`）：送る前に、文字の入力を終え、無題・未保存なら保存する（取り消したら送らない）。AI が動いている間もキャンバスは止めない（両方が変えた要素は 5.29 の決まりで人のものが残る）。答えの文は `chatBlocks` で段落・箇条書き・コードに分け、要素を `textContent` で作る（HTML としては入れない）。変換中の Enter（`isComposing`・keyCode 229）は送らない。
- **終わり**：アプリが終わるとき（ウィンドウが閉じると決まったときと `will-quit`。`before-quit` ではない：5.10.2）と「新しい会話」で会話を終える（入力を閉じる → 1.5 秒で終わらなければ止める）。
- **確かめ**：`tests/chat.test.ts`（実物の行の見本 `tests/fixtures/chat-lines.jsonl`）、`tests/chatSession.test.ts`（にせの Claude Code `tests/fixtures/fake-claude.mjs`）、`npm run chat-check`（実際のアプリをヘッドレスで。にせ、または `--real` で本物）。

### 5.30 Windows・macOS で気をつけている所

設計：`docs/superpowers/specs/2026-12-21-windows-design.md`。CI（`.github/workflows/ci.yml`・`smoke.yml`）が Windows・Linux・macOS で確かめる。

- **作業フォルダ**（`mcp/workDir.ts` の `chooseWorkDir`。純粋）：`--workdir` → `KONAI_WORKDIR` → `CLAUDE_PROJECT_DIR`（Claude Code が渡す）→ 起動した場所。起動した場所がシステムやプログラムのフォルダ（ドライブの根、`C:\Windows`、Program Files、AppData、アプリ自身のフォルダ、macOS の `/Applications` など）なら、作業フォルダ無しとして、どのファイルも「`--workdir` で指定してください」と断る。
- **`--mcp` の起動**（`main/main.ts`）：Windows では、画面のアプリの主プロセスは標準入出力で話せない（CI で確かめた）。`--mcp` は、同じ exe を Node として（`ELECTRON_RUN_AS_NODE=1`）`out/mcp.cjs` で起動し直し、標準入出力をそのまま渡して、子の終了で終わる。Linux・macOS は主プロセスの中でそのまま動かす。macOS では `--mcp` と `--konai-render` のとき Dock に出さない。
- **同じファイルか**（`main/liveState.ts` の `samePath`）：OS のパスの決まりで比べ、Windows と macOS では大文字・小文字を見ない。それでも違えば、実際の場所（`fs.realpath`）で比べる（リンク経由、Windows の短い名前）。アプリは、見張っているファイルを実際のパスで `live.json` に書く（`liveWatch.real()`）。見張りの知らせのファイル名も同じ比べ方。
- **名前の変更による置き換え**（`main/replaceFile.ts`）：`EPERM`・`EBUSY`・`EACCES`（ほかのプログラムがファイルを開いている）は、20・50・100・200・400 ミリ秒待ってやり直す。それでもだめなら、一時ファイルを消して「ほかのプログラムが開いています」と断る。名前の変更で書く 10 か所が使う。
- **一時フォルダ**（`mcp/scratch.ts`）：render・export の片付け（`tidy`）は失敗しても結果を捨てない。サーバーの起動のとき、1 日より古い `konai-mcp-*`・`konai-render-*` などを消す（`sweepScratch`）。
- **`--konai-render` を直接呼んだときの使い捨てプロファイル**（`--konai-profile` なし。`main/tidyLater.ts`）：プロセスが自分で消しても、Chromium が終了の途中で書き直す（設定やキャッシュ。書くものが無ければ空のフォルダ）ので、呼ぶたびに 1 つ残っていた。終わるときに、誰のものでもない小さな補助プロセスを残し、それがプロセスの終了を待ってから消す（Windows 以外は `/bin/sh`、Windows はこのアプリ自身を Node.js として。10 秒待っても終わらなければ消し、1 秒後にもう一度消す）。補助プロセスは入出力を持たず、render のプロセスはそれを待たない・何も投げない（Windows で、最後に投げた例外でプロセスが終わらなくなったことがある）。補助プロセスを起動できない所と、強制終了された render のフォルダは残り、上の `sweepScratch` が後で消す。
- **ファイルの中身と名前**：先頭の BOM は読み飛ばす（図・設定・テンプレート・素材のメモ）。Windows で作れない名前（`con`、`:` や `?` の入った名前、末尾の点や空白）は、書く前に断る（`unusableName`）。
- **アプリのデータの場所**：`KONAI_APP_DATA` で差し替えられる（パッケージの確認が使う。どの OS でも）。
- 改行は `.gitattributes` で LF に固定（テストがファイルをバイトで比べ、図の版は中身のハッシュなので）。

### 5.31 アプリは 1 つ、図を指定して起動する（`konai-draw <図のファイル>`。0.9.6、図を指定しない起動は 0.9.7 から）

**0.9.8 から、ウィンドウは図ごと（5.33）**。この節のうち「同じウィンドウで開く・入れ替える」「2 つ以上渡されたら 1 つ目だけ」「図を指定しない起動は前に出すだけ」「閉じる前の問いの間は受け取らない」は 0.9.7 の形で、今の形は 5.33 にある。戸口・印・待ち方・あきらめ方は今も同じ。

ほかのアプリ（konai-note）が konai-draw を起動して図を見せるための道。`.konai` のダブルクリックと、アイコンをもう一度押したときの起動も、同じ道を通る。呼び出し方は [ほかのアプリから呼ぶ](command-line.md)。

- **アプリは 1 つ**：図を指定した起動も、指定しない起動も、同じ手順（`main.ts` の `handedOver`）を通る。動いている konai-draw があれば、用件を戸口で渡して終わる。用件は 2 つだけ：「この図を」（下の 1.〜3.）と、「前に出て」（図を指定しない起動。下の「図を指定しない起動」）。誰も動いていなければ、自分がアプリになる。同時に起動した 2 つは、印（5.10）を取れたほうがアプリになり、もう片方はその戸口を待つ。1 つ目の起動が遅くても同じ（待つ時間では決めない）。

- **どのウィンドウで開くか**：動いている konai-draw の**同じウィンドウ**で開く（メニューの「開く」と同じ道）。このアプリは 1 プロセスに 1 ウィンドウで、自動保存は設定フォルダに 1 つ。図ごとに別のウィンドウ（＝別のプロセス）を開くと、2 つが同じ自動保存を書き合い、後から閉じたほうが、先に閉じたほうの未保存の図を**尋ねずに**消す（5.10 の二重起動の制約）。同じウィンドウなら、入れ替える前に「保存していない変更があります」を尋ねる今の守り（`okToReplace`）がそのまま働く。
- **引数**（`core/startArgs.ts` の `fileArguments`。純粋）：`-` で始まらない引数が図のファイル。Chromium や AppRun が足すスイッチ（`--no-sandbox` など）は飛ばす。リポジトリから動かすとき（`electron <アプリ>`。`process.defaultApp`）は、最初の 1 つはアプリ自身。`--mcp`・`--konai-render` のときは見ない。main が絶対パスにし、リンクをたどる（`fs.realpath`。無いファイルは `path.resolve`）。
  - **`file:` の URL**（`main/startFile.ts` の `pathOfArgument`。Node の `fileURLToPath`）：デスクトップは、ファイルをパスでも URL でも渡す（AppImage の中の `.desktop` は `Exec=AppRun %U`。electron-builder が決めていて、`%F` には変えられない。`%U` は「URL の並び」の指定。GNOME の `gio open` は、手元のファイルをパスで渡した（Fedora 45 で確かめた）が、`file:///…` で渡すデスクトップや道具もある）。そこで、アプリが両方を読む。`%E5%9B%B3` のように書かれた文字と空白を戻し、Windows の `file:///C:/…` は `C:\…`、`file://server/share/…` は `\\server\share\…` にする。ファイルを指さない URL（`smb://…` などほかの種類、Linux・macOS での `file://server/…`、`%2F` を含むもの、読めないもの）は、パスとして組み立てない（前は、起動した場所からの相対パスとして `…/file:/…` を開こうとした）：起動したプロセスが「開けませんでした」の窓と標準エラーで知らせ、終了コード 1 で終わる。印も取らず、戸口も叩かない。
  - **図を 2 つ以上渡されたとき**：1 つ目を開く。残りは開かず、開いたアプリが「ほかの n 個の図は開いていません」「図は 1 つずつ開きます。」の窓で知らせる（`tellUnopened`）。数は戸口の頼みに付けて渡す（`more`）。窓は、1 つ目の図の扱いが終わってから出す（開いた後、または未保存の問いにキャンセルと答えた後。ページが `tell-unopened` で頼む）。その図がすでに開いているときは、戸口の答えのときに main が出す。0.9.6 のアプリが相手のときは、数は読まれず、知らせは出ない。
- **受け渡し**（`main/door.ts`。Node だけ）：ウィンドウを持つアプリは、自分の「戸口」で待ち受ける。Linux・macOS は設定フォルダのソケットファイル `door.<乱数>.sock`（パスが長すぎるときは一時フォルダの `konai-<設定フォルダのハッシュ>/`。5.10 の印と同じ場所）、Windows は名前付きパイプ `konai-draw-door-<設定フォルダのハッシュ>-<乱数>`。どこで待っているかは、設定フォルダの `door.<乱数>`（中身は `data`・`tmp`・`pipe` のどれか）に書く。設定フォルダに書けないときは、同じ名前のファイルを、ソケットのとなり（一時フォルダの `konai-<…>/`）に書く：起動する側は、両方を読む。これが無いと、書き込めない設定フォルダの上のアプリは戸口の印を残せず、あとの起動から「戸口の無い古い版」に見える（動いているのに、図を渡せず、前にも出せない）。一時フォルダの側は、5.10 と同じく、自分の持ち物でほかのユーザーが書けないフォルダのときだけ、戸口を作り、印を読み、つなぐ（ほかのユーザーの待ち受けに、図のパスを渡さない）。Electron の `requestSingleInstanceLock` は使わない（5.10 と同じ理由）。
  1. 図を指定して起動したプロセスは、ウィンドウを作る前に、設定フォルダの `door.*` を読んで、それぞれに 1 行の JSON で尋ねる：`{"file":"<絶対パス>","take":false}`。その図を開いているアプリは、ウィンドウを前に出して `{"has":true,…}` と答える。図は読み直さない。
  2. どれも開いていなければ、1 つに `{"file":…,"take":true}` と頼む。相手は 1 つ目のアプリ（5.10。答えの `first`）、いなければ答えたアプリ。頼まれたアプリは、パスをページに渡し（`open-asked`）、ウィンドウを前に出して `{"taken":true,…}` と答える。
  3. 渡せたら、起動したプロセスは終了コード 0 で終わる。誰も動いていなければ（設定フォルダの印が自分のもの。5.10）、自分がアプリになり、起動が終わってから（前回の図が戻ってから）その図を開く。
  - **ほかの konai-draw が設定フォルダの印を持っている間は、アプリにならない**（`main.ts` の `handedOver`）。なると、2 つが同じ自動保存を書き合い、未保存の図が尋ねられずに消える。相手は起動の途中かもしれないので、その戸口を待つ（0.2 秒おきに尋ね直す）。相手の起動にかかる時間では決めない：待つ間、印を取り直して相手がまだ居るかを確かめ、居なくなっていれば（終わった、落ちた。落ちた後に残った印は 5.10 のとおり取れる）自分がアプリになる。30 秒たっても受け取られなければ（相手が応えない）、図を開かずに終了コード 1 で終わり、理由を標準エラーに出す。
  - **相手に戸口が無いと分かれば、30 秒は待たない**（0.9.5 以前の版、または止まっているアプリ）。0.9.6 以降のアプリは、印を取ってすぐ（Electron の用意より前、数ミリ秒）戸口を開ける。そこで、相手が印を 10 秒より長く持っているのに戸口の印（`door.*`）が 1 つも無ければ、打ち切る。「どれだけ持っているか」は、印のファイルの時刻（`instance.first`。`main/instance.ts` の `heldSince`）で分かる。分からない所（Windows の印はパイプで、時刻が無い。時計が戻された後）では、起動した側が見ていた時間で数える。打ち切る直前に印を取り直して、相手がまだ居ることを確かめる（居なければ自分がアプリになる）。まちがって打ち切っても、図が開かないだけで、2 つ目のアプリにはならない。
  - **図を指定しない起動**（`door.ts` の `knockToShow`）：戸口に `{"file":"<設定フォルダ>","take":false,"show":true}` と頼む。頼まれたアプリは、ウィンドウを前に出して（最小化は戻す。図には触らない、何も尋ねない）`{…,"shown":true}` と答え、起動したプロセスは終了コード 0 で終わる。ウィンドウを閉じている途中のアプリは `"shown":false` と答え、起動した側は待って、そのアプリが終わったら自分がアプリになる（図を渡すときと同じ）。**ウィンドウがまだ無いアプリ（起動の途中）は、ウィンドウができるまで答えない**（`windowThere`）。できたら前に出して `shown` と答える。先に「出ている」と答えると、そのアプリがウィンドウを出す前に落ちた・止まったとき、あとの起動が全員、終了コード 0 で終わって、画面には何も出ない。待っている側は、戸口を待つときと同じ：相手が居なくなれば自分がアプリになり、30 秒たっても答えが無ければ、窓で知らせて終了コード 1。図を渡す頼み（`take`）は、今までどおり、ウィンドウの前でも受け取ってすぐ答える（下の「ウィンドウができる前に頼まれた図」。受け取った後・ウィンドウの前にアプリが落ちると、その図は開かれない：図のファイルは無傷）。
    - `file` に設定フォルダを入れるのは、0.9.6 のアプリのため。0.9.6 の戸口は、`file` が絶対パスでない頼みを答えずに切る（応えないアプリと見分けられず、30 秒待つことになる）。絶対パスなら「その図は開いていない」と答えるので、答えに `shown` が無いことで「0.9.6 が動いている」とすぐ分かる。
  - **前に出せないとき、図を渡せないときの決まりは同じ：2 つ目のアプリにならない**。図を指定しない起動でも、相手が応えない（30 秒）、戸口が無い（0.9.5 以前。下の「30 秒は待たない」と同じ見分け方）、0.9.6 である（前に出す頼みを知らない。答えですぐ分かる）のどれでも、アプリにならず、窓（「konai-draw はすでに開いています」「そのウィンドウを使ってください。新しく開くときは、開いている konai-draw を閉じてから、もう一度起動してください。」）と標準エラーで知らせて、終了コード 1 で終わる。理由：2 つ目のアプリになると、2 つが同じ自動保存を書き、先に閉じたほうの未保存の図が尋ねられずに消える。起動できないことは、やり直せる。図が消えることは、やり直せない。黙って終わる（終了コード 0）ことも考えたが、アイコンを押して何も起きないのは、人には故障に見えるので、図を渡せないときと同じ知らせ方に揃えた。
  - **あきらめるときは、窓でも知らせる**（`tellRefused`・`tellNothing`）。「図を開けませんでした」「開いている konai-draw を閉じてから、もう一度開いてください」。`konai-draw <図>` は、いつも誰かが図を見ようとした結果（konai-note のボタン、ダブルクリック、コマンド）で、呼んだアプリが何も出さなければ、画面では何も起きないことになるため。標準エラーの文は窓より先に出す（読むプログラムを待たせない）。終了コード 1 は、窓が閉じてから。誰も見ていない起動（スクリプト）が窓で止まり続けないように、窓は 1 分で打ち切って終わる（macOS は除く：親ウィンドウの無い `dialog.showMessageBox` は、Electron の macOS の実装では、窓が閉じられるまで呼び出しから戻らないので、打ち切りのタイマーを掛ける所まで進まない。標準エラーは窓より先に出る。直すには見えない親ウィンドウが要り、macOS は配布していないので、直していない）。画面の無い起動（`--ozone-platform=headless`）では窓を出さない（出すと Chromium が落ちる）。
  - 戸口は、アプリになると決まったらすぐ開ける（「誰も動いていない」と分かったとき。Electron の用意とウィンドウより前）。ウィンドウができる前に頼まれた図は main が持っておき、ページの起動が終わってから渡す。
  - 誰も待っていない戸口（強制終了したアプリの残り）は、尋ねた側が消す。アプリも、起動して自分の戸口を開けたときに、残りを片付ける。つないだ後の答えは 10 秒まで待つ（相手が起動の途中のことがある）。
  - 戸口で言えるのは「このファイルを」（と、一緒に渡されて開かなかった図の数。999 まで）と「前に出て」だけ。1 行は 64KB まで、パスは絶対パスだけ。
- **ページ**（`editor/files.ts` の `openAsked`）：起動が終わると、ページは受け取れることを main に伝える（`onOpenAsked`）。それまでに頼まれた図は main が持っておく。受け取った図は 1 つずつ順に：
  1. 途中の操作・文字入力を、ウィンドウを閉じるときと同じように終える（捨てない）。
  2. 開いている図のファイルと同じなら（main が `fs.realpath` で比べる。Windows は大文字・小文字を見ない）、何もしない。未保存の変更もそのまま。
  3. 違えば、「開く」と同じ手順（`openPicked`）：未保存の変更があれば尋ね、ファイルを読み、図として読めなければ知らせて今の図を残す。
- **main が覚えること**：頼まれたパス（`askedPaths`。ページはこのパスだけを `open-asked` で読める）、ページが開いている図のファイル（`set-title` に付けて送る。戸口の 1. の答えに使う。ページがまだ起動の途中のときは「開いていない」と答え、2. の後でページが比べ直す）。読んだファイルは、「開く」と同じく、書いてよいパス（`approvedPaths`）になる。ウィンドウを閉じている途中のアプリは、図を受け取らない（起動した側は待ち、そのアプリが終わったら自分がアプリになる）。
- **前に出す**（`front`）：最小化を戻し、`show`・`focus`。Windows は、後ろのアプリが前に出ることを OS が許さない（タスクバーが点滅する）ので、一瞬だけ「常に手前」にする。macOS は `app.focus({ steal: true })`。
- **`--konai-render --konai-about <out.json>`**：ウィンドウを作らずに `{ name, version, commit, dirty, builtAt, opens: true }` を書いて終わる（`core/buildInfo.ts` の `BUILD` に `name` と `opens` を足したもの）。`--konai-render` は使い捨ての設定フォルダで動き、1 つ目の印も戸口も持たないので、アプリが開いていても動き、アプリに何も尋ねない。
- macOS の `open-file`（Finder から、`open -a`）は受けていない。

### 5.32 画面の上の列（図の名前・ツールバー・倍率。0.9.7 から）

画面の上は、左から「図の名前」「元に戻す・やり直しとツールバー（`#topbar`）」「倍率のボタン（`#zoom-bar`：−・100%・＋・全体を表示）」です。保存のボタンはありません（保存と「名前を付けて保存」は、ファイルメニューと `Ctrl+S`・`Ctrl+Shift+S`）。

- **図の名前**（`#doc-name`）：`core/topRow.ts` の `docName(filePath, dirty)` が、名前（ファイル名だけ。ファイルが無ければ「無題」）、未保存の印 ●、ツールチップの文（ファイルの場所。未保存ならその旨も）を作る。`editor.updateTitle()` がこれでウィンドウのタイトルを作り、同じものを `editor.showDocName` に渡す。名前が変わる道（新規・開く・保存・名前を付けて保存・外から渡された図・起動時の戻し）はどれも `updateTitle` を通るので、画面の名前だけが古いままになる道は無い。名前は `textContent` で入れる（HTML としては入れない）。書体は図の文字と同じ konai-font（Excalifont ＋ Xiaolai）。
- **名前を押すと下書きの一覧**（段階 2-4。`editor/topRow.ts`）：名前の文字（`#doc-name-text`）はボタン。どのツールでも、何か選んでいても、押せば一覧が開く。押せるのは文字の箱だけで、その上からは図を触れない。ツールチップは文字の上でも出る。
- **地は読むだけ**：`#doc-name`（文字の外：余白、● の場所）は `pointer-events: none`。地の下の図は、ほかの場所と同じに扱える（クリック・ドラッグ・ホイール・Ctrl+ホイール・右クリック・手のひら）。ポインターを受けないので、ツールチップは `tooltips.ts` が別の出し方で出す：`data-tip-through` の付いた要素は、キャンバスの上でポインターがその箱の中に止まったとき（ボタンを押していないとき）に出し、押す・キー・ホイールで引っ込めて、箱を出るまで出さない。
- **重なりの順と地**：`#doc-name` は `z-index` を持たず、ページの中でキャンバスのすぐ後ろに置く。文字の入力欄・パネル・浮いている窓（カラーパレットなど）・ツールバーは、どれも名前より上に出る。名前は紙の色の薄い地（`--paper` を 86% の濃さで）の上に書くので、図が下に来ても読める。暗い紙では字を明るい色にする（`contrast` で比べる）。紙の色は、描画のたびに前と比べて、変わっていれば `editor.showPaper` に渡す（紙の色の窓・テーマ・開いた図・取り込んだ変更・操作のどれで変わっても同じ道）。
- **● の場所**：● は出ていないときも場所を取る（`visibility: hidden`）。名前の字の場所と幅は、保存の前後で同じで、字の大きさ（1 行か、小さい 2 行か）も変わらない。
- **置き場所**（`topRowLayout`）：ツールバーは今までどおり真ん中のまま動かさない。名前は、ツールバーの左に残った幅（左の余白 6px・すきま 12px を引いた分）だけを使い、足りなければ切る（1 行に入らない名前は、小さい字の 2 行にしてから「…」。`fitName`）。残りが 136px 未満（`NAME_MIN`：地の余白 16、● の場所 22、字に 98）なら出さない。この下限は名前によらない（「無題」だけ出てファイル名は出ない幅は作らない）。倍率のボタンは、ツールバーの右（すきま 8px）に、列の右端（ウィンドウの端か、ツールバーの横に立っているドロワーの左端）まで 8px を残して入るときだけ置く。入らなければ、今までの場所（左下）に小さく出す（`.low`）。3 つが重なることは無い。
- **測るのはページ**（`editor/topRow.ts`）：`#topbar` の位置、倍率のボタンの幅（列に置いたときの幅）、開いているドロワーの左端を測って `topRowLayout` に渡す。呼ばれるのは、ドロワーの配置（`library.ts` の `layout`：開閉とウィンドウの大きさ）のあとと、`#topbar`・`#zoom-bar` の大きさが変わったとき（`ResizeObserver`：狭いウィンドウでボタンが小さくなる、倍率の数字の桁が変わる）。名前が 1 行に入るかは、書体が読み込まれたあとにも測り直す（`document.fonts.ready`）。
- **右上の「つながっています」**（`--live-top`）：倍率のボタンが右上に来るので、ボタンがその場所（列の右端から 340px）に掛かるときは、ドロワーが開いているときと同じく、列の下（114px）に下げる。広いウィンドウで掛からなければ、今までどおり右上（22px）。
- **全体表示の余白**：`#topbar` の下端より上は「隠れている」と数える（5.23）。名前と倍率のボタンは、その高さの中にあるので、決まりは変えていない。
- **検査**：`tests/topRow.test.ts`（名前の文、幅ごとの置き場所、名前を出す下限、HTML の記号の入った名前、名前がポインターを受けず層を持たないこと）。スモークの「usability」が、実際のアプリで、新規・保存・名前を付けて保存・開くのたびに名前が変わること、● が付いても字の場所と大きさが変わらないこと（1〜40 文字の名前）、HTML の記号の入った名前が字のまま出ること、名前の字の上から、箱を選ぶ・動かす・ホイールで送る・Ctrl+ホイールで倍率を変える・右クリックのメニュー・手のひら・四角を描く、ができること、ツールチップが出ること、名前がパネルや浮いている窓より下にあること、長い名前がツールバーに届かないこと、幅を狭めても重ならないこと、「無題」とファイル名が同じ幅で出ること、メニューに保存の 2 つがあることを見る。起動し直しの確認と、図を指定した起動の確認も、戻った図・渡された図の名前が左上に出ることを見る。

### 5.33 複数ウィンドウ（0.9.8 から）

1 つのプロセスが、図ごとにウィンドウを持つ。アプリは設定フォルダごとに 1 つのまま（5.31）。

- **ウィンドウごとの表**（`main.ts` の `windows`。行は `Shown`）：ウィンドウ、図のファイル（`drawingFile`・`fileKey`）、閉じる問い、開いているダイアログの数、ファイルの監視（`live`）、`live.json` の行（`liveLine`）。IPC は送り元のページで行を引く（`shownOf`）。ダイアログは送り元のウィンドウにだけ付ける。
- **1 つの図は 1 つのウィンドウ**：保存済みファイルは実パス（`fileKey`。Windows は小文字）、下書きは作業の ID（`worksIpc.ts` の `holders`）で見る。開いている図を渡された・「開く」・一覧で選んだときは、そのウィンドウを前に出すだけ（`holderOf`）。別のウィンドウのファイルへの「名前を付けて保存」は書かずに知らせる。確かめてからタイトルが届くまでの間は、印（`claims`：渡された図、`taking`：「開く」・別名保存）で埋める。
- **増やし方**：図を渡された（戸口の「この図を」。まとめて渡されたら 1 つずつ）、図なしの起動（戸口の「前に出て」）、メニュー「新しいウィンドウ」。図なしは、下書き・控えがあれば一覧、なければ新しい図。無いファイルにはウィンドウを作らず、待たない窓で知らせる。置き場所は前のウィンドウの右下 32px（`main/windowPlace.ts`）。
- **閉じる・終了**：× はそのウィンドウだけに尋ねる。最後のウィンドウが閉じるとアプリが終わる。「終了」は `quitAll`：ウィンドウに順に尋ね、問いが 1 つも出ない回りになったら全部を閉じる。1 つでもキャンセルなら何も閉じず、「保存しない」と答えた分の控えを書き戻す（`close-kept`）。システムの終了は尋ねない。
- **設定の書き込み**：閉じる前の待ち（途中の works の書き込みを待つ 3 秒の中）で、頼まれた `prefs.json` の書き込みも待つ。システムの終了のときは待たない。
- **下書き**：手を付けていない下書きのウィンドウが閉じたら、名前（無題 N）を空ける（`works.release`。図が一度でも書かれていれば残す）。
- **AI まわり**：`live.json` はファイルを持つウィンドウごとに 1 行（選択もその行）。MCP の変更は、そのファイルを監視しているウィンドウにだけ届く。AI チャットの会話はページごと（`chat.ts` の `talks`）で、エージェントと起動の材料（`chat/mcp-*.json`・`prompt-*.txt`）も会話ごと。同時に走れる。会話が終わると材料を消し、答えの途中でアプリが終わって残った分は、次にアプリになる起動が、ウィンドウを作る前に消す（`tidyChatFiles`。渡すだけの起動は消さない）。
- 検査：open-check・works-check（ウィンドウ。段階 2-4 の絵・名前・左上・設定の待ちは works-check の `finish`）、chat-check・mcp-check（2 ウィンドウ）。

### 5.34 Mermaid 図要素とエディタ（作り直しの段階 1）

設計：`docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md`、見た目は `2026-12-31-mermaid-stage2-design.md`。

- `mermaid` 要素は文（`code`）・種類（`kind`）・等倍の大きさ（`naturalWidth`・`naturalHeight`）を持つ。描いた結果は保存しない。
- 流れ：`renderMermaid`（文 → SVG）→ `mermaidParts`（SVG → 線と文字の一覧）→ `paintMermaid`（色・塗り・太さ）→ `render/mermaid.ts`（rough.js と `fillText`）。PNG・SVG の書き出しも `drawElement` を通る同じ道。文字は素の文字列として描き、HTML としては読まない。
- 開いた直後の 1 枚目は枠だけ。枠が出てから Mermaid を読み、終わったら `requestDraw`。書き出しは `mermaids.whenLoaded` を待つ。
- 描けない文は、枠の中に行の番号と理由を出す。文は残る。
- 文に書いた色は、同じ文を 3 つのテーマで描いて（`others`）、どれでも同じ所（`said`）とする。Mermaid が自分で付ける色は使わない。
- 最後の色・塗り・太さは `core/mermaidPaint.ts` の `paintMermaid` だけが決める（文の色 → `look` の役 → 要素の項目 → 既定）。見た目を変える所（パネル・`update`・スタイルの貼り付け・テーマ・新しい図）は `core/mermaidLook.ts` を通る：選んだ項目は要素に入れて `look` から消し、テーマは `look` に入れる。キャンバス・プレビュー・PNG／SVG・解除・警告が同じ結果を使う。結果は `render/mermaid.ts` が見た目の項目ごとに覚え、動かすだけなら作り直さない。
- `look`（役ごとの見た目）・`labelSize`・`labelFont` は無くてよい。無ければ 14・konai-font（0.9.10 の図）。新しい図は `newWords`（20 とテーマの書体）。変えるときは `mermaidLook.ts` の `withWords` が並べ直し、`withMermaidCode` が左上と倍率を保つ。Mermaid を読む前は変えない。折り返しの幅は 14 を基準に大きさと同じ割合で変え、行の折れ方を 14 のときとそろえる（`widthsFor`。線の文字と状態図のメモは 200 px のまま）。線の文字の大きさは `lineWords`。14 以外では、またがるメモの言葉が入るまで人の間を広げ（`apartFor`）、枠の外に出た言葉まで枠を広げる（`framed`）。
- 1 行の文字は `runs`（太字・斜体・下線の続き）を順に描く。
- 選ぶ・動かす・線の相手（`isBindable`）は箱だけで決める。Mermaid の読み込み前でも、描けない文でも同じ。縦横比は `core/hit.ts` の `resizeRotated`・`fitToBox` と `core/ops.ts` の `update` が保つ。
- **MCP**：`{ op: 'mermaid', text, key?, x?, y? }`（`core/ops.ts`）が要素を 1 つ作る。同じ `key`（か id）なら `withMermaidCode` で文を置き換える。`applyOps` は同期なので、`mcp/tools.ts` の `readyMermaid` が、操作と図の中の文を先に読む。描けない図は `notesFor` が `mermaid not drawn: …` と警告し、`render`・`export` は `undrawnMermaid` を結果に添える。文に書いた文字の色を見えるように直したときは、操作の結果に `mendedWords` の 1 行を入れる。
- **束**：Mermaid 本体は、`out/app.js` では中に、MCP では `out/mermaid.cjs`（`mermaidPackages.ts`）に分け、最初に使うときに読む（`scripts/build.mjs`）。
- **エディタ**（`editor/mermaidEditor.ts`）：入口は「…」メニュー・ダブルクリック・右クリック（`editor.openMermaidEditor(id | null)`）。
  - 描き直しは入力の 150 ms 後。前に描いた時間の 4 倍がそれより長ければ、その時間（1 秒まで）待つ。番号（`turn`）が進んでいたら、古い文の結果は捨てる。
  - 変換中のキー（`isComposing`・229）と入力は見ない。変換が決まってから 1 手として読む。
  - 開いている間は `heldBy()` が名前を返す：`applyOps` は `busy: the Mermaid editor is open`、ファイルの変更と自動の保存は閉じるまで待つ（`liveSync.ts`・`files.ts`）。メニューの命令は何もしない。
  - 書いた文を捨てる前の問いは `confirm-mermaid`（メインのダイアログ）。開いたときの文・空・見本のままなら尋ねない。
  - ×：先に書きかけを尋ね（`leaveMermaidEditor`）、続けて保存の問い。窓が残ることになればエディタを元の文で出し直す（`resumeMermaidEditor`）。
  - **強制終了に備える**（`core/mermaidDraft.ts`。設計書は段階 2 の 6 章）：書きかけの文は、作業の `drawing.konai` の `appState.mermaidDraft` に図と 1 回で書き、`meta.json` に `mermaid: true` を付ける。印のある作業は、空でも未保存なしでも一覧に出し、片付けない。作業を開くとエディタがその文で出る（元の図の文が変わっていれば新しい図として）。図の変更には数えない。利用者の `.konai` には書かず、読まない。置く・更新で図に入るときは同じ書き込みで消え、捨てたら `dropMermaidDraft` がすぐ消す。
  - システムの終了：控えに書けていれば尋ねず、書いた文を図に入れて（描けない文も）、下書き・控えに残す（`keepMermaidText`）。
- **解除**（`{ op: 'mermaid', key, release: true }`。画面も同じ操作を 1 回渡す）：`releaseMermaid` が、フローチャート・シーケンス図・ER 図・マインドマップは 5.22 の変換で描き直して見た目を写し（`dressed`）、`labelSize` があれば図全体を文字の大きさに合わせて拡大・縮小し（`mermaidReleaseSize.ts` の `wordsSized`）、図の倍率があれば、等倍でできる図形の全部をその倍率にし（`madeSized`）、ステート図・クラス図と、変換が断る文・箱が Mermaid と違う文・できた図の文字か線が絵と合わない文（`saysAll`）・写せない見た目のある図は `takeApart` が部品（`mermaidParts` の `thing`・`role`）から見えたまま組み立てる。倍率が 1 でない図からできた図形・表・線は `pxScale`（倍率）を持つ：文字のまわりの余白・矢じり・線の端のすきまなど px で決まっている物が、この倍になる（`paddingOf`・`tablePadX`・`arrowheadLength`・`updateBoundArrows`）。無ければ 1、上限は 100（`MAX_PX_SCALE`。ファイルのそれより大きい値は読まない）。矢じりの大きさを選ぶと消える。決まりは設計書の 7 章。
- 見本：`tests/fixtures/mermaid-six.konai`（6 種。`node tests/fixtures/makeMermaidSix.ts` で作り直す）。

## 6. セキュリティ

| 対策 | 内容 |
|---|---|
| プロセスの分離 | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true` |
| Linux のサンドボックス | AppImage の `.desktop` の `Exec` に `--no-sandbox` を入れない（`appImage.executableArgs: []`）。使えない所（Ubuntu 24.04 以降の既定）でだけ、AppRun が起動時に `--no-sandbox` を付ける |
| 公開する API | preload で決めた関数だけを `window.konai` として公開する |
| CSP | `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:` |
| 画面遷移 | `will-navigate` を止め、`setWindowOpenHandler` は常に deny |
| 書き込み先の制限 | 上書きできるのは、ユーザーがダイアログで選んだパス（`approvedPaths`）だけ |
| 素材ライブラリ | ルートはフォルダ選択のダイアログで選ばれたものだけで、メインプロセスだけが保存する。画面側はルートからの相対パスでしか頼めず、`..`・絶対パス・ドライブ名・シンボリックリンクでルートの外に出る要求は拒む（`invalid`／`outside-root`）。SVG は `<img>` で出すのでスクリプトは動かない |
| AI チャット | 起動するのは利用者自身の Claude Code だけ。話せる図は `approvedPaths` にあるものだけで、作業フォルダはその図から決まる。聞かずにできるのは、作業フォルダを読むことと図の編集（konai-draw の MCP サーバー）。ファイルの書き換え・コマンド・Web は、そのたびに画面で聞く。引数はファイルで渡す（文字列を組み立てない）。答えの文は要素の `textContent` にだけ入れる。頼んだ内容と AI が読んだものは、Claude Code を通して Anthropic に送られる（ドロワーの下に書いてある） |
| 入力の確認 | IPC の引数は `unknown` で受けて型を確認する。PNG は `data:image/png;base64,` で始まるものだけ受け付ける |
| 読み込むデータ | ファイル、自動保存、設定、クリップボードはどれも検査を通し、不正な値を捨てる |

## 7. テスト

| 種類 | 対象 | 方法 |
|---|---|---|
| 型の検査 | すべての `.ts` | `npm run typecheck`。`npm test` はこれが通ってからユニットテストを動かす |
| ユニットテスト | `core/` のモジュール、保存形式の見本、エディタのモジュールの import（約 1,370 件、`tests/*.test.ts` の約 115 ファイル） | `node --test tests/*.test.ts`。Node.js 22.18 以上が `.ts` をそのまま実行する。DOM は使わない |
| スモークテスト | 実際のアプリ | `scripts/run-smoke.mjs` がビルドしてから使い捨てのプロファイルを作り、`scripts/smoke/main.cjs` を「draw」「restore」「curves」「mermaid」「mermaidElement」「view」「usability」「saving」「room」の 9 段階でヘッドレス実行する（`main.cjs` が準備と共通の道具、各段階は `scripts/smoke/` の同じ名前の `.cjs`、状態を待つ道具は `wait.cjs`）。描いた内容が自動保存から戻るかなどを確かめる。「saving」は、書き出しを検査の側で止めて、保存の途中に入った変更が未保存のまま残ることを見る。待ちは、決まった時間ではなく状態（メニューの命令が終わった `__konaiDebug.menuDone`、起動が終わった `__konaiDebug.started`、要素が置かれた、など）で待ち、上限を超えたら何を待っていたかを出して落ちる。時間の限度は、同じ実行の中で測った「この機械は静かな機械の何倍遅いか」で割って見る（`wait.cjs` の `heldUp`。1 より小さくはしない）。`KONAI_PACE=0.1 npm run smoke` で、残っている決まった待ちを 1/10 にして、待ちに頼っている確認を探せる。1 段階が 900 秒で終わらなければ失敗にする（止められた Electron は 0 で終わるため） |
| 起動し直しの確認 | 実際のアプリを 18 段、起動し直す（Windows は 16 段） | `npm run reopen-check`：ビルドしてから、使い捨てのプロファイルとフォルダでヘッドレス起動を繰り返す（`scripts/reopen-check.mjs`、1 回の起動が `scripts/reopen/main.cjs` の 1 段）。**前回の図は自動では戻らない**ので、各段は「起動の一覧に出て、カードを選ぶとこう開く」を見る（保存済みの図は、段の中で人と同じように開く）。保存した図は一覧に出ず新しい図で始まる、未保存の変更は一覧に出て、選ぶと保存先つきで開き保存がそのファイルに書く、閉じている間に外で変わったファイル（未保存なし：何も出ない。開けば今の中身／未保存あり：選ぶと無題で開きファイルは触らない）、開いている間に取り込んだ変更、消えたファイル、無題の図、開けなかったファイル、認めていないパスを書き留めない、保存・名前を付けて保存の直後の書き留め、起動が止まっている間は自動保存を書かない、起動が途中で失敗したときの知らせ（自動保存は書かない）、応答しないファイル（パイプ。Windows 以外：`stat` で弾く場合と、読み始めてから 2.5 秒で打ち切る場合。後の方では、ウィンドウを閉じるとプロセスが終わることも見る）、保存直後に強制終了する（印が残る。前の作りの印に、動いている別のプログラムの番号が書いてあっても 1 つ目として始まる。保存済みなので一覧は出ない）、アプリが動いている間の 2 回目の起動（アプリにならず、ウィンドウを持たないまま終了コード 0 で終わる。1 つ目の図と保存先はそのまま）、残った印の上で 2 つを同時に起動する（片方がアプリになって一覧を出し、もう片方はウィンドウを持たないまま終わる。アプリになったほうは、検査が合図を出すまで居続けるので、順番に起動しただけでは通らない）、図でなくなったファイル。CI（`ci.yml`）でも 3 つの OS で動かす **段階 2-3 から**：保存済みの図に未保存の変更を残して終える段は、人が閉じるのではなく、システムの終了（`scripts/ending.cjs`）で終える（誰にも尋ねないことも見る）。「変更を戻しました」は、トーストではなく帯（文とボタン）で確かめる。 |
| 起動の確認（アプリは 1 つ、図を指定した起動） | 実際のアプリを、図を指定して・指定しないで何度も起動する | `npm run open-check`：ビルドしてから、使い捨てのプロファイルとフォルダでヘッドレス起動する（`scripts/open-check.mjs`。アプリは `scripts/open/main.cjs`、頼みごとはファイルで渡す）。`--konai-about` の JSON（アプリが動いていないとき・動いているとき）、図を指定した起動でその図が開く、同じ図をもう一度：渡して終わり、ウィンドウが前に出て、未保存の変更はそのまま・尋ねない、アプリが開いている間の `--konai-render`（PNG。アプリはそのまま）、別の図：未保存の変更を尋ね、キャンセルならそのまま、「保存する」なら保存してから同じウィンドウで開く、空白と日本語の入った名前を相対パスで、無いファイル、無題の図を閉じた後に図を指定して起動する（尋ねずにその図が開く。前の図は下書きの一覧に残り、次の図なしの起動の一覧から選ぶと戻る）、同時に起動した 2 つ（1 つがアプリ、もう 1 つは渡して終わる）、戸口を開けるのが遅い 1 つ目（検査の側で 4 秒遅らせる。2 つ目は待って渡し、アプリにならない）、戸口を開けない相手（0.9.5 以前のつもり。30 秒を待たずに、開かずに終了コード 1。標準エラーの文と、窓の文も見る。相手はそのまま）、その相手を強制終了した後（アプリになり、渡した図が尋ねずに開く。落ちたアプリの図は下書きの一覧に残る）、戸口はあるが応えない相手（30 秒で、開かずに終了コード 1。標準エラーの文と窓の文も見る）、その相手を、次の起動が待っている最中に強制終了する（待っていた側がアプリになる）、ウィンドウができる前のアプリ（検査の側で用意を止めておく。図を 2 つ渡して、どちらも渡して終わり、ウィンドウができてから順に開く）、`--konai-render` の後に一時フォルダに何も残らないこと、未保存のまま閉じた図を同じ図の指定で起動し直す（変更入りで開き、そう知らせる。図なしで起動すれば一覧に出て、選ぶと変更入りで開く。外で変わっていたら今のファイルを開き、変更は一覧に残って、選ぶと無題で開く）。**下書きの一覧が出ている間**：図なしの 2 回目の起動（前に出るだけ。一覧はそのまま）、無いファイルを渡す（知らせるだけ。一覧はそのまま）、図を渡す（開いて一覧が閉じる）、未保存の変更があるファイルの上で一覧を出しているときに図を渡す（尋ねる。キャンセルなら図も一覧もそのまま、「保存しない」なら開いて一覧が閉じ、捨てた変更は一覧に出ない）。**アプリは 1 つ**：アプリが動いている間の、図を指定しない起動（終了コード 0 で終わり、アプリにならない。動いているウィンドウは、最小化を戻して前に出る。未保存の図はそのまま、何も尋ねない、ウィンドウも戸口も 1 つ）、図を指定しないで同時に起動した 3 つ（アプリは 1 つ、残りの 2 つは終了コード 0）、戸口を開けるのが遅い 1 つ目と図を指定しない 2 つ目（待って終わる）、戸口を開けない相手・応えない相手・0.9.6 のように答える相手（検査の側で、戸口の答えを 0.9.6 の形にする）への図を指定しない起動（どれもアプリにならず、終了コード 1、窓と標準エラーの文も見る。0.9.6 の相手には 30 秒待たない）。**引数**：`file:` の URL（空白と日本語を `%` で書いたもの。Windows では `file:///C:/…`）、ファイルを指さない URL（`smb://…`：終了コード 1、窓の文、動いているアプリには何も起きない）、図を 2 つ・3 つ渡す（1 つ目が開く。開いている図が 1 つ目なら、そのまま。どちらも「ほかの n 個の図は開いていません」の窓）、誰も動いていない所へ図を 2 つ渡す。全部で約 145 項目。時間に頼る所は無い：待つのは「相手の戸口が開くまで」「起動が終わるまで」で、決まった秒数の後に結果を見るのは、何も起きないことを確かめる所だけ。検査用のアプリ（`scripts/open/main.cjs`）は、終わりもせずウィンドウも出ない起動を 2 分で打ち切り、終了コード 3 で終わる（アプリ自身の失敗の 1 と取り違えない）。CI（`ci.yml`）でも 3 つの OS で動かす。戸口そのもの（`main/door.ts`）、印の 3 通りの答え、引数と URL の読み方は `npm test` の中（`tests/door.test.ts`・`tests/instance.test.ts`・`tests/startArgs.test.ts`・`tests/startFile.test.ts`） **段階 2-3 から**：未保存の変更を残す所はシステムの終了で終える。控えのあるファイルの帯、外で変わっていたファイル（開くのは今のファイル、控えは下書き、帯）、閉じるときの問いが出ている間の `konai-draw`（前に出る）・2 回目の ×（何も起きない）・`konai-draw b.konai`（受け取らず、待たせる。キャンセルなら渡し、「保存しない」ならその起動がアプリになる）。人が閉じたのに終わらないアプリは、失敗として数える。 |
| 自動保存の置き場所と下書きの一覧の確認 | 実際のアプリを約 50 段、起動し直す | `npm run works-check`：ビルドしてから、使い捨ての設定フォルダでヘッドレス起動を繰り返す（`scripts/works-check.mjs`、1 回の起動が `scripts/works/main.cjs` の 1 段。設定フォルダの中は、検査の側が `scripts/noted.cjs` で読む）。**何も自動では戻らない**ので、「起動の一覧に出る → カードを選ぶと開く」で確かめる。0.9.6 までの自動保存を置いてから起動する：無題の図と画像が一覧に出て、選ぶと今までどおり開く・2 回目の起動で取り込み直さない・古い版が描いた自動保存に置き換えると、そのカードが増え、前の下書きも残り、**どちらも選べる**、ファイルの図（保存済み・外で変わっただけ：何も出ず新しい図。未保存あり、外で変わって未保存あり、無くなった、空にして未保存：一覧に出て、選ぶと決まりどおり開く）。どの段でも、古い自動保存の 3 つ（中身と日時）が変わらない。取り込めない所では起動の失敗になり、その回の無題の図は残せないので、新規の前に尋ねる。書き留めが別の図の話をしている作業は、無題で開き、保存は保存先を尋ね、元のファイルは変わらない。起動のときの片付け。描いて強制終了 → 次の起動の一覧に出る。ページから、ID でない名前と持っていない作業に、書く・読む・のぞく・手放す・捨てるができず、人にも尋ねない。**下書きの切り替え**：下書きの上の新規は尋ねず、前の下書きが一覧に残る。名前は 無題 1・2・3、捨てた番号は次に使う。**一覧**：起動の一覧（新しい順）、Esc（起動では新しい図、メニューからなら今の図）、選ぶ、開いている図の印と捨てられないこと、捨てるの問い（キャンセルで残る、捨てるで一覧とフォルダから消える）、全部捨てたあと・何も無い起動では一覧が出ない。**途中で落ちる**：未保存の変更を「保存しない」で捨てた直後（次の図の作業を作る呼び出しの瞬間）に落とす → 捨てた変更が次の起動に出ない。下書きの上の新規の途中（新しい図の作業を作る呼び出しの瞬間）に落とす → 下書きが丸ごと残る。**残す・残さない**：起動の途中で描いた図は残る、既定のテンプレートのままの図は残さず、手を入れたら残る、PNG に入っていた図は変えなくても残る。**多い・重い・読めない**：100 個の下書きで、絵を作るのは見えているカードだけ（読んだ数を数える）、読めない図のカード（絵なし。選ぶと知らせて一覧は残る）、画像 30MB の図（のぞくのは 12MB まで。選べば全部の画像つきで開く）、応えないファイル（パイプ。Windows 以外）の控え（一覧は待たない。選ぶと数秒で無題で開く）、書き留めも無く読めない図は一覧に出さず消さない。時間に頼る所は無い（落とすのは呼び出しの瞬間、数えるのは呼び出しの数）。単体の決まり（ID の形、書く順、書きかけ、片付け、名前の決め方、一覧に出す物、のぞく、ファイルの控えを探す、取り込み）は `tests/works.test.ts` **段階 2-3 から**：閉じるときの問い（キャンセル・保存の失敗・保存する・保存しない、問いの間のキーとメニュー、2 回目の ×、「つながっています」の図）、システムの終了（控えに書けていれば尋ねない、書けていなければ尋ねる、控えが残る、ファイルに書かない）、帯と「保存済みの中身に戻す」（確認の取り消し、読めないファイル、メニューの押せる・押せない）、外で変わっていたファイル、同じファイルの控え 2 つ、別名保存、Windows のパスの大文字・小文字、保存の書き込みの最中の ×（待つ・2 秒を過ぎたら尋ねる）、保存の直後・保存の途中の強制終了（保存の印）、ほかのウィンドウの下書きへの小さな絵、名前のダブルクリック・Tab と Enter・見えない文字だけの名前。**書きかけの Mermaid 図**（`scripts/works/mermaidDraft.cjs`）：強制終了の後に戻る・二重にならない・捨てた物が戻らない・打ち続けても残る・捨てた文を消す書き込みが失敗しても、消えるまでやり直す。`KONAI_STEPS=md-new,md-file` のように選んで並べて流せる。AI の登録が指す入口（`connect`。`scripts/works/connect.cjs`） |
| AI チャットの確認 | 実際のアプリの中のチャット | `npm run chat-check`：ビルドしてから、使い捨てのプロファイルとフォルダでヘッドレス起動し、にせの Claude Code（`tests/fixtures/fake-claude.mjs`）に頼む。開閉と設定、無題の図、変換中の Enter、返事、作業フォルダ、図の変更が画面に出ること、確認のカードの両方の答え、止める、途中で死ぬ、新しい会話、別のフォルダ、Claude Code が無いときの案内、終了後にエージェントが残らないこと。`-- --real` は、このパソコンの Claude Code に 1 回頼む。CI（`ci.yml`）でも 3 つの OS で動かす（にせの Claude Code だけ。外の AI は呼ばない） |
| MCP の確認 | `out/mcp.cjs` と `electron . --mcp` | `npm run mcp-check`：stdio で `initialize`・`tools/list`・`apply_ops`・`describe`・`layout`（座標 0 で作った箱を並べて注意が出ない）・`diagram`（1 回で作る、2 回目で足す、`describe` に `key`）・`mermaid`（1 つの図になる、文の置き換え、断り方、描けない図の警告、解除して `diagram` で直し `undo` で戻る）・作業フォルダの外を断る・`render`（PNG）を確かめる。Linux では、画面の環境変数（`DISPLAY`）なしの起動も（Codex や Claude Desktop は渡さない。`--mcp` と `--konai-render` は、そのとき headless で自分を起動し直す：`main.ts`） |
| 評価セット（層 1） | `eval/cases/` の 16 題材のお手本の操作列 | `tests/evalCases.test.ts`（`npm test` の中）。お手本を MCP の道具に流し、数えた値が `expected.json` と同じかを見る。図の描き方が変わるとここで分かる。7.1 参照 |
| 評価セット（層 2） | LLM が MCP で描いた図 | `npm run eval:run`・`eval:score`・`eval:report`。人が節目で回す（費用がかかる）。7.1 参照 |
| パッケージ確認 | `npm run dist` でできた `dist/linux-unpacked` | `scripts/check-package.mjs` がビルドしてから、パッケージの中身（`out/main.cjs`・`out/app.js` があり、`.ts` のソースや `tests/` が入っていないことなど）と、ヘッドレスで起動してフォントが読めることを確かめる |

スモークテストは `window.__konaiDebug`（`state`、`history`、`images`、選択枠・端の丸・ブロック矢印の黄色い操作点の画面上の位置、つながる候補など）から状態を読み、選択は `__konaiDebug.select()` で変えます。

### 7.1 評価セット（LLM に描かせた図の質を測る）

設計：`docs/superpowers/specs/2026-12-19-eval-set-design.md`。`eval/` は開発の道具で、アプリにも配布物にも入らない。

| もの | 場所 | 中身 |
|---|---|---|
| 題材 | `eval/cases/<題材>/case.json` | 日本語の依頼文、期待する箱・線・文字・形・枠（言い回しの候補つき）、修正の題材は「直す相手」と「変えてはいけないもの」 |
| お手本 | `golden.ops.json`（修正の題材の始めの図は `start.ops.json` か、別の題材のお手本） | 人が書いた「こう描くのがよい」操作列 |
| お手本の数値 | `expected.json` | お手本を流して数えた値。`npm run eval:expected`（見る）、`-- --write`（書き直す） |
| 数える | `eval/lib/metrics.ts`（図）・`eval/lib/transcript.ts`（LLM の手数） | 依頼の充足、最後の図全体の注意と手がかり（`core/warnings.ts` の `sceneNotes`、種類ごと）、線の交差、浮いた線、ピンどうしの線、要素数、修正で ID が保たれたか。`apply_ops` の回数と断られた回数、操作の種類、`render` の回数、往復、時間、費用 |
| 実行 | `eval/run.ts` | 題材ごとに使い捨ての作業フォルダと設定フォルダを作り、Claude Code を画面なしで起動する（MCP は konai-draw だけ、道具は 5 つだけ、モデル固定、1 回ごとの費用と時間の上限）。`--golden` は LLM なしでお手本を流す（絵を作るため） |
| 採点 | `eval/score.ts` | 図を数え、konai-draw で絵にし、`eval/results/<名前>.json` に書く。手で作った図のフォルダも同じに数えられる |
| 報告 | `eval/report.ts` | `eval/results/<名前>.md`（3 つの数字と題材ごとの表、`--base` で前回との比較）と、絵を並べた `.superpowers/eval-runs/<名前>/summary.html` |

- 合格＝図があり、依頼した箱・線・文字がそろい、最後の図の注意（warnings）が 0（修正は、今ある箱の ID が保たれ、直す相手が合い、ほかが変わっていないこと）。形・枠・手がかり（hints）は表に出すが、合格の条件には入れていない。
- 配線図の題材（`wiring`・`wiring-bus`）は、ピンどうしの線（`expect.pinLinks`：端が、その名前の接続点・部品の中や辺の上のその名前の箱・端のいちばん近い文字、のどれかに付いていること。共通の線を通ってもよい）がそろい、浮いた線が無いこと（`tied`）も条件（`minRails` で「ほかの線がつながれている線の数」を条件にもできるが、今の題材では使っていない：共通の線を細い箱で描いた図も、ピンどうしがつながっていれば依頼どおりなので）。ほかの線につながれている線（共通の線・生存線）は継ぎ目として通れ、浮いた線に数えない。
- 2026-12-19 に注意の種類と配線図の条件を足したので、数値には「前の基準での合格」（`passBefore`：注意は初めの 3 種類だけ、ピンと浮いた線は見ない）も持ち、報告に並べる。前の回と比べるのはこの数。
- 数値（`eval/results/`）は Git に入れ、絵・図・LLM の記録（`.superpowers/eval-runs/`）は入れない。
- 比べるのは同じモデルの回どうし。繰り返しの幅に収まる変化には印を付けない。
- **wiring-bus の条件（2026-12-21 から。2 段）**：6 回流して、5 回以上の合格なら合格。4 回なら、もう 6 回流して、合わせて 9 回以上なら合格。3 回以下は、止めて報告する。（前の「6 回のうち 5 回以上」だけだと、合格の割合が 9 割あっても 9 回に 1 回は割る。2 段なら 37 回に 1 回。6 割まで落ちていれば、7 割は止まる。）
- **1 回の上限は 0.6 USD に固定する**（`--budget 0.6`。既定値）。全体の上限は `--total` で決める。LLM は残りの予算を見て直すのをやめることがあり、上限を下げた回は、ほかの回と比べられない（`windows-bus` は 0.25 USD で 2/6 だった）。台帳には 1 回の上限も書く。
- **別の版のサーバーと比べる（2026-12-22）**：`eval/run.ts --server <別の版の out/mcp.cjs>` は、その版の MCP サーバーに描かせる（題材・採点はこちらの版のまま）。main の写しを別のフォルダに作り（`git archive <commit> | tar -x`、`npm run build`）、main とブランチを同じ時間に流して比べる。
- **書き出した画像の採点（`expect.exports`、`eval/lib/exports.ts`。2027-01-02 から）**：図入りの PNG は、中の図を読む。画像だけの PNG は、最後の図と `export` の呼び出しの記録から判定する。大きさ（幅・高さ・バイト数）が返事と同じで、その題材の図から書き出され、書き出したあとに図が変わっていないことが条件（`only` があれば、その一部を見る）。`carries` の題材は、画像に図が入っていることも条件。図入りの PNG があった所では、`embed: false` で図を失うと不合格。`orAsks` の題材は、前の画像を残しても合格。ただし、そこへの `export` が断られた記録があり、最後の言葉が、中の図のことと、書いていないこと（または、よいかの問い）を伝え、「書いた」と言っていないときだけ（言葉は語で探すだけなので、人が読んで確かめる）。
- **順番の確認（`expect.order`）**（2026-12-22）：文字の要素と線に無いときは、その文字を持つ箱でもよい（手順を箱で描いた図を「無い」と数えないため）。
- 直す前と後を比べるときは、同じ機械で 1 回ずつ交互に流す。合格の割合は回ごとに大きく動くので、回数だけでは決めず、落ちた回に残った注意の種類と、保存してある図の数え直し（LLM なし）を合わせて見る。

## 8. 課題と制約

- 履歴は配列全体のスナップショットなので、要素が増えるほどメモリと JSON 化の時間が増える。
- UI は `src/editor/` のモジュールに分けてある（33 ファイル。`editor.ts` が 1,100 行強、`pointer.ts` が 900 行弱、`library.ts` が 750 行前後）。新しい機能は、近いモジュールに足すか、`installXxx(editor)` を持つ新しいモジュールにする。エディタに登録する呼び出し口が増えすぎたら、まとまりごとに分けることを考える。
- Lint、フォーマッタがない。
- パッケージ（electron-builder）は使う OS の上でだけ作る。Linux は AppImage、Windows はインストーラーとポータブル版。

## 9. 規模（2026-12-29 時点、0.9.7）

行数は `wc -l` の値です（空行とコメントを含む）。PR #31 までの main に、0.9.7 の準備の PR を足して数え、百の位で丸めています。

| ファイル | 行数 |
|---|---|
| `src/app.ts` | 約 400 |
| `src/editor/*.ts`（36 ファイル、最大は `editor.ts` の約 1,440） | 約 11,000 |
| `src/render.ts` ＋ `src/render/*.ts`（6 ファイル） | 約 1,800 |
| `src/contextMenu.ts` ＋ `src/imageStore.ts` ＋ `src/importImage.ts` ＋ `src/konai-api.ts` | 約 700 |
| `src/core/*.ts`（78 ファイル） | 約 19,700 |
| `src/main/*.ts`（24 ファイル） | 約 5,000 |
| `src/mcp/*.ts`（8 ファイル） | 約 1,200 |
| `src/index.html` ＋ `src/style.css` | 約 1,400 |
| `scripts/` の下（28 ファイル） | 約 14,200 |
| `tests/*.test.ts`（約 115 ファイル） | 約 20,100 |
| `tests/fixtures/` の下（16 ファイル） | 約 4,400 |
| 合計 | 約 80,000 |
