# 開発ガイド

[konai-draw](../README.md) · [起動とパッケージ作成](getting-started.md) · [アーキテクチャ](architecture.md)

## ビルドとテスト

リポジトリのルートで `npm ci` を実行して依存関係をインストールします。`npm run build` でビルド、`npm start` でビルドと起動を行います。

テストは `npm test` で実行します。型の検査（`npm run typecheck`）が通ってからユニットテストを動かします。型の検査だけをするときは `npm run typecheck` です。

### リポジトリの MCP サーバーを登録する

`npm ci` と `npm run build` の後で、`claude mcp add konai-draw -- node /path/to/konai-draw/out/mcp.cjs` を実行します（使う人の手順は [MCP 連携](mcp.md)）。

### AI チャットの動作確認

- 確かめ：`npm run chat-check`（にせの Claude Code で、アプリの中のチャットを通しで確かめます）。`npm run chat-check -- --real` は、このパソコンの Claude Code に 1 回だけ頼みます。

## 変更の取り込み方

- 1 つの作業は 1 つのブランチ、1 つのプルリクエスト（PR）にします。ブランチは最新の `main` から切ります。
- `main` へは直接 push しません。変更はすべて `main` 向けの PR で取り込みます。
- PR を作る（または PR に push する）と、CI が動きます：`ci`（ユニットテスト、MCP サーバー、チャット、Windows のパッケージ。Windows・Linux・macOS）と `smoke`（実際のアプリを操作する確認テスト。Windows・Linux、約 4 分）。同じ PR に続けて push すると、前の実行は取り消されます。
- CI がすべて緑で、レビューが済んでいればマージします。マージすると、`main` の上でも同じ CI がもう一度動きます。
- PR が `main` と衝突していると、CI は動きません（チェックが付かないままになります）。`main` を取り込んで衝突を直すと動きます。
- 手元では、push の前に `npm test` を通します。

## 構成

ソースは TypeScript です。`npm run build` で esbuild がまとめ、`out/` に出力します（Git には入れません）。型の検査は `tsc` で行います（`npm run typecheck`）。

- `src/core/*.ts` 画面に依存しないロジック（要素、当たり判定、回転、接続線、重なり順、履歴、ファイル形式、表示変換、画像、クリップボード、フォント、文字の折り返しと付箋、ぼかし、ブロック矢印、自由図形、蛍光ペン、塗りつぶし、操作の窓口（`ops.ts`）、素材ライブラリのメタデータ・パス・絞り込み・並び順、設定（`settings.ts`）、テーマ（`theme.ts`）、設定の受け渡し（`settingsExchange.ts`）、図の型（`kinds.ts`・`kindBase.ts`・`kindFishbone.ts`・`kindJson.ts`・`kindScreens.ts`・`kindText.ts`・`mermaidKinds.ts`。今の図から中身を読む `kindHeld.ts`、作り直す `kindRemake.ts`、写しを別の図にする `kindCopies.ts`、名前の `kindNames.ts`）、テンプレート（`templates.ts`・`builtinTemplates.ts`））と型（`src/core/types.ts`）。`tests/` で検証します。
- `src/render.ts`、`src/render/*.ts` rough.js を使った描画（文字・ぼかし・選択枠などを `src/render/` に分けています）。
- `src/app.ts` 入口。エディタを作り、各モジュールを組み込み、起動処理をします。
- `src/editor/*.ts` エディタ本体。`src/editor/editor.ts` が状態と共通の操作を持ち、ほかのモジュール（`panel.ts`、`text.ts`、`pointer.ts`、`commands.ts`、`files.ts`、`images.ts`、`contextMenu.ts`、`keyboard.ts`、`tooltips.ts`、`library.ts`、`chat.ts` など）がスタイルパネル、文字と付箋の入力、ポインタ、コマンド、ファイル、画像とクリップボード、右クリックメニュー、キー操作、ツールチップ、素材ライブラリのドロワー、AI チャットのドロワーを受け持ちます。`scratchpad.ts` はスクラッチパッド（素材のドロワーのいちばん上。ファイルの読み書きは `src/main/scratchpadFiles.ts`、純粋な部分は `src/core/scratchpad.ts` と `src/core/scratchpadList.ts`）。
- `src/contextMenu.ts`, `src/imageStore.ts`, `src/importImage.ts` 右クリックメニュー、画像データの保持、画像の取り込み。
- `src/konai-api.ts` 画面に渡す `window.konai` の型。
- `src/main/main.ts`, `src/main/preload.ts` Electron のウィンドウ、メニュー、ファイル操作。`src/main/library.ts` 素材ライブラリのファイル操作（ライブラリの一覧と足し引き、フォルダの選択、一覧、検索、サムネイル、読み込み、メタデータの保存。どれもライブラリのフォルダの外には出ません）。`src/main/settings.ts`・`settingsFile.ts` 設定ファイルの読み書きと書き出し・読み込み。`src/main/templates.ts` テンプレートのフォルダの読み書き。`src/main/chat.ts`・`chatSession.ts`・`chatPaths.ts` AI チャット（利用者の Claude Code を起動して、行ごとの JSON でやりとりする。行の読み替えは `src/core/chat.ts`）。
- `src/index.html`, `src/style.css` 画面。
- `src/mcp/*.ts` MCP サーバー（`server.ts` が入口、`tools.ts` がファイルの読み書きと操作、`render.ts` が PNG（と書き出しの起動）、`measure.ts` が文字幅（`src/core/textWidth.ts` の文字幅表。同梱フォントの文字の幅を、アプリのキャンバスで測って `src/core/fontWidths.ts` に書いたもの。フォントを入れ替えたら `npm run font-widths` で作り直します）、`guide.ts` が説明文（3,800 字以内）と `guide` の返事、`manual.ts` が操作の説明の全文）。`out/mcp.cjs` にまとめます。`src/main/libraryWalk.ts` は素材ライブラリの読み取り（アプリと MCP サーバーで共有）。
- `scripts/build.mjs` ビルド。`out/app.js`、`out/main.cjs`、`out/preload.cjs`、`out/mcp.cjs`、`out/mermaid.cjs`（MCP サーバーが使うときに読む Mermaid）を作ります。版（`package.json`）・コミットの短い ID・ビルドの時刻を各ファイルに書き込みます（`scripts/buildInfo.ts` が集め、`src/core/buildInfo.ts` が読みます。同じ内容を `out/build-info.json` にも書きます）。コミットは CI では `GITHUB_SHA`（PR ではブランチの最後のコミット）、手元では git から取り、git が無いときは空のままビルドします。
- `scripts/mcp-check.mjs` MCP サーバーを stdio で動かして確かめる（`npm run mcp-check`）。
- `scripts/check-installer.mjs` Windows のインストーラーを実際に動かして、`.konai` の紐づけ（レジストリ）と、登録を通して開いた図がアプリに届くことを確かめる（`npm run check-installer`。konai-draw をインストールしてアンインストールするので、CI の Windows で。`release.yml` の `installer` ジョブ：配布物を作るジョブとは別で、失敗しても配布物と下書きは止めない。CI の Windows でだけ動く）。
- `scripts/reopen-check.mjs`・`scripts/reopen/` 実際のアプリを起動し直して、保存した図が保存先とともに戻ることを確かめる（`npm run reopen-check`）。
- `scripts/works-check.mjs`・`scripts/works/` 実際のアプリを起動し直して、自動保存の置き場所（図ごとの `works/<ID>/`）を確かめる：0.9.6 までの自動保存の取り込み、強制終了のあと、図と書き留めの食い違い、片付け、ID の確かめ、図を置き換えたときの作業と画像（`npm run works-check`）。`scripts/noted.cjs` は、検査の側から設定フォルダの作業を読む道具（ほかの検査も使う）。
- `scripts/open-check.mjs`・`scripts/open/` 実際のアプリを、図を指定して・指定しないで起動する（`konai-draw <図のファイル>`、`konai-draw`）：アプリが 1 つであること、図が動いているアプリに渡ること、未保存の変更を尋ねずに失わないことを確かめる（`npm run open-check`）。呼び出し方は [ほかのアプリから呼ぶ](command-line.md)。
- `tests/*.test.ts` ユニットテスト。Node.js が `.ts` をそのまま実行します。
- `scripts/smoke/` 実際のアプリを起動して操作を確かめる確認テスト（`npm run smoke`。入口は `main.cjs`、段階ごとに `draw.cjs`・`restore.cjs`・`curves.cjs`・`mermaid.cjs`・`mermaidElement.cjs`・`view.cjs`・`usability.cjs`・`saving.cjs`・`room.cjs`、状態を待つ道具は `wait.cjs`）。
  - 並べて走らせます：`scripts/run-smoke.mjs` の列（`LANES`）ごとに、別のアプリ・別の使い捨てデータフォルダ。`restore` は 4 つの部分に分けてあります。CI の Windows は列ごとに別のジョブです（窓が本物で、同じ画面に並べるとポインタ・フォーカス・クリップボードを取り合うため）。列を足したら `smoke.yml` の `lane` も足します。`KONAI_SMOKE_JOBS=1` で 1 列ずつ、`KONAI_SMOKE_LANE=2` でその列だけ、`KONAI_STEPS=draw,restore:2` でその段階だけ。
  - 待ち方：固定の時間ではなく状態を待ちます（`wait.cjs`）。
  - 不安定な検査の決まり：データを失わない守りの検査は、直して残す。それ以外は 1 度直し、再発したら削って、削ったことを PR に記録する。
- `scripts/check-package.mjs` できたパッケージの確認（`npm run check-package`。Linux では `npm run check-package -- --appimage` で AppImage のファイルそのものを確かめます）。
- `.github/workflows/release.yml` 配布物を作るワークフロー。手順は [リリースの手順](release.md)、公開前に人が確かめる項目は [受け入れ確認の手順](acceptance.md)。

## 図の質を測る（評価セット）

機能や MCP の説明文を変えたときに、AI の描く図がよくなったかを同じ物差しで測るための、開発用の道具です（`eval/`。アプリには入りません）。51 個の日本語の依頼（構成図、フローチャート、シーケンス図、ER 図、スイムレーン、マインドマップ、石川図、JSON の構造、ER の概要、手順書、画面設計、テンプレート、画像への書き出し、配線図、Mermaid の図を置く・直す・解除する、ステート図、クラス図、図の修正、テーマの指定、日本語の言い回しでのアイコン探しなど）と、それぞれの「お手本」の操作列があります。

- **AI なし**（毎回同じ結果、無料）：`npm test` の中で、お手本を流して数えた値が前と同じかを確かめます。値が変わったら `npm run eval:expected` で見て、意図した変化なら `npm run eval:expected -- --write` で書き直してコミットします。
- **AI あり**（結果は毎回少し違う、費用がかかる）：Claude Code の CLI を使います。
  ```
  npm run eval:run -- --name 2026-12-19-light-sonnet        # 51 題材 × 1 回（--runs 3 で 3 回、--cases a,b で一部だけ）
  npm run eval:score -- 2026-12-19-light-sonnet             # 数えて、絵を作る
  npm run eval:report -- 2026-12-19-light-sonnet --base <前回の名前>
  ```
  1 題材ごとに使い捨てのフォルダで動き、手元の図・設定・素材ライブラリには触りません。`--budget`（1 回の上限、USD）、`--total`（全体の上限）、`--timeout`（秒）、`--model` があります。
- 結果：`eval/results/<名前>.md` に 3 つの数字（合格の数、注意の数、手数）と題材ごとの表。絵を並べたページは `.superpowers/eval-runs/<名前>/summary.html`（Git には入りません）。
- 手で描いた図も数えられます：`.superpowers/eval-runs/<名前>/<題材>/1/drawing.konai` に置いて `npm run eval:score -- <名前>`。

## ファイル形式

拡張子 `.konai` の JSON です。

```json
{
  "type": "konai-draw",
  "version": 2,
  "elements": [
    { "id": "…", "type": "rectangle", "x": 0, "y": 0, "width": 100, "height": 60, "seed": 12345, "roughness": 1 },
    { "id": "…", "type": "text", "x": 0, "y": 80, "text": "メモ", "fontSize": 20, "fontFamily": "yusei-magic" },
    { "id": "…", "type": "image", "x": 120, "y": 0, "width": 200, "height": 100, "fileId": "3f2a…" },
    { "id": "…", "type": "note", "x": 340, "y": 0, "width": 200, "height": 200, "text": "アイデア", "fontSize": 20, "fontFamily": "yusei-magic", "backgroundColor": "#ffd43b", "createdAt": 1796020200000, "minHeight": 200 },
    { "id": "…", "type": "blur", "x": 140, "y": 20, "width": 120, "height": 30, "mode": "mosaic", "strength": "medium", "opacity": 100 },
    { "id": "…", "type": "blockArrow", "x": 0, "y": 240, "width": 160, "height": 60, "angle": 0, "headRatio": 0.35, "shaftRatio": 0.5, "double": false },
    { "id": "…", "type": "freeshape", "x": 360, "y": 240, "points": [[0, 0], [120, 10], [100, 90], [10, 80]], "backgroundColor": "#a5d8ff", "fillStyle": "hachure" },
    { "id": "…", "type": "freeshape", "x": 520, "y": 240, "form": "curve", "points": [[0, 0], [100, -20], [200, 0], [100, 80]], "handles": [[-10, 30, 20, -30], [-30, 0, 30, 0], [-20, -30, 10, 30], null] },
    { "id": "…", "type": "arrow", "x": 0, "y": 360, "route": "curve", "points": [[0, 0], [90, -60], [200, 0]], "handles": [null, [-40, 0, 40, 0], [-30, -40, 0, 0]] },
    { "id": "…", "type": "highlight", "x": 0, "y": 92, "points": [[0, 0], [60, 1], [120, 0]], "strokeColor": "#ffd43b", "strokeWidth": 28, "opacity": 100 },
    { "id": "…", "type": "ellipse", "x": 200, "y": 240, "width": 100, "height": 60, "fills": [{ "id": "…", "color": "#4dabf7", "rings": [[[0.1, 0.5], [0.5, 0.05], [0.9, 0.5], [0.5, 0.95]]] }] }
  ],
  "appState": { "viewBackgroundColor": "#ffffff", "zoom": 1, "scrollX": 0, "scrollY": 0 },
  "files": { "3f2a…": { "mimeType": "image/png", "dataURL": "data:image/png;base64,…" } }
}
```

画像のデータは `files` に1回分だけ入り、画像要素は `fileId` で参照します。付箋の `createdAt` は作った時刻（ミリ秒、0 なら日付を出さない）、`minHeight` は置いた（または大きさを変えた）ときの高さで、高さは `minHeight` と文字に要る高さの大きいほうです。付箋の文字の色は `strokeColor`、紙の色は `backgroundColor` です。文字と付箋の `fontFamily` は `konai-font`・`klee-one`・`yusei-magic`・`yomogi`・`zen-kurenaido` のどれかで、無い・知らない値は `yusei-magic`（以前の既定）として読みます。ぼかしの `mode` は `blur`（なめらか）か `mosaic`（モザイク）、`strength` は `weak`・`medium`・`strong` で、知らない値は `blur`・`medium` として読みます（`opacity` は常に 100）。ブロック矢印は箱の中で右向き（＋x）に描き、ほかの向きは `angle` で表します。`headRatio` は矢じりの長さ ÷ 全長（0.1〜0.9）、`shaftRatio` は軸の太さ ÷ 全体の太さ（0.1〜1）、`double` は両方向かどうかで、範囲の外や壊れた値は既定（0.35・0.5・`false`）として読みます。直線・矢印は `route`（`straight`・`elbow`・`curve`。知らない値は `straight`。直交・曲線の `points` は見えている形の折れ線で、曲線は 25 点）、`corners`（直交と途中の点がある直線の角：`sharp`・`round`・`smooth`。0.6.0 の `roundElbows: true` は `round` として読みます）、`bend`（直交の曲がる位置。始点から終点までの比率 0〜1、既定 0.5）、`startArrowhead`・`endArrowhead`（`arrow`＝＜・`triangle`＝▲・`null`）、`arrowheadSize`（`small`・`medium`・`large`＝15・30・45px。無い・知らない値は `medium`）と、ラベル `label`・`labelSide`（`beside`・`on`）・`labelSize`（既定 14）・`labelFont` を持ちます。四角・ひし形・楕円・自由図形・ブロック矢印・画像は、図形の中の文字 `labels`（`center`・`top`・`bottom`・`left`・`right`・`topLeft`・`topRight`・`bottomLeft`・`bottomRight` ごとの文字列。空の文字・知らない位置は読み込みで捨てます）・`labelSize`（中央の文字の大きさ、既定 20。端の文字はその 0.7 倍）・`labelFont`（無ければ konai-font）を持てます。括弧（`brace`）は箱（`x`・`y`・`width`・`height`）いっぱいに描き、`direction`（尖った所の向き：`left`・`right`・`up`・`down`。知らない値は `left`）を持ちます。効果線（`effect`）は箱いっぱいに描き、`kind`（`exclaim`・`sparkle`・`burst`・`accent`・`bars`・`heart`・`check`・`swoosh`・`scribble`・`puff`）を持ちます。知らない `kind` の要素は読み込みで捨てます。表（`table`）は `columnWidths`（列の幅）・`rowHeights`（行の高さ。文字から計算した値で、開いたときに測り直します）・`cells`（行ごとのセルの配列。セルは `text` と、あれば `fill`（背景色）・`align`（`left`・`center`・`right`）・`bold`・`italic`）・`header`（1行目が見出しか）・`headerColumn`（1列目も見出しか。true のときだけ書きます）・`headerTextColor`（見出しのセルの文字の色。あるときだけ書きます。無ければ線の色）・`rowMinHeights`（行ごとの最低の高さ。0 は文字に合わせる。全部 0 なら書きません）・`labelFont`・`labelSize`（既定 16）を持ち、`width`・`height` は列の幅・行の高さの合計です。行の長さが揃わないときは空のセルで補い、行は 200、列は 30、1セルの文字は 2000 字までにします。`cells` の無い表は読み込みで捨てます。線の色 `strokeColor` は図形（四角・ひし形・楕円・ブロック矢印・自由図形）では `transparent`（なし）にできます。蛍光ペン（`highlight`）は `points`（2点以上。足りないものは読み込みで捨てます）・`strokeColor`・`strokeWidth`（8・16・28 のどれか。ほかの値はいちばん近いもの、壊れた値は 16 として読みます）・`opacity` を持ちます。ペン（`freedraw`）は `points`（同じ点が 2 つ続く所は角で、Shift で引いた直線の端）と、なめらかのときだけ `smooth: true` を持ちます（無ければ描いたまま。`true` 以外は読み込みで捨てます）。自由図形（`freeshape`）は `points`（見えている閉じた形。最後の点は最初の点に戻さず、最初の点と同じ最後の点は読み込みで外します。3点未満のものは捨てます）、`form`（`hand`・`straight`・`orthogonal`・`ellipse`。知らない値は `hand`。`ellipse` の `points` は楕円の上の 64 点）、`roundCorners`（直線・直交の角を丸めるか。無ければ `false`）、`form` が `hand` 以外のときは手描きの元の点 `handPoints`（無い・壊れているときは `points` を元の点として読みます）と、四角と同じスタイルを持ちます（`rounded` は持つが使いません）。画像・ペン・四角・ひし形・楕円・ブロック矢印・自由図形は塗り `fills` を持てます（下から上の順）。1つの塗りは `color`（`#rrggbb`）と `rings`（外周、続いて穴。各点は持ち主の回転前の箱に対する比率で、(0, 0) が左上、(1, 1) が右下）で、比率は −4〜5 を受け付けます。壊れた塗りは読み込みで捨てます。version 1 のファイルもそのまま開けます。

`seed` は手書きの揺れを決める乱数の種で、同じ値なら何度描いても同じ線になります。

`handles` は、点で形を決めた曲線（`route: "curve"` の線・矢印、`form: "curve"` の自由図形）の腕です。`points` と同じ数だけ並び、1 つは `[入る側の dx, dy, 出る側の dx, dy]`（その点からのずれ）、`null` は角です。`handles` の無い曲線の線は、これまでどおり両端から自動で作る S 字で、この版より前のファイルは同じ見た目で開きます（ファイルの `version` は 2 のまま）。`handles` のあるファイルをこの版より前の konai-draw で開くと、腕は読まれず、曲線の線は自動の S 字に、曲線の自由図形は手描きの形になります。

`angle` は回した角度（ラジアン、時計回り）です。すべての種類に付き、無ければ 0 です。

`groupIds` は属するグループの ID の配列で、内側のグループから外側の順です（グループに入っていなければ書きません。文字列以外・空・重複は読み込みで捨て、20 個まで）。

矢印・直線の `startBinding` / `endBinding` は、始点・終点がつながっている図形です（`{ "elementId": "…" }`、つながっていなければ `null`）。アンカーに固定した端は `{ "elementId": "…", "anchor": [0.3, 0.5] }`（図形の箱に対する割合。0〜1）。接続点につないだ端は `{ "elementId": "…", "port": "GPIO4" }`（`port` は相手の図形の `ports` の `id`）。相手が線・矢印のとき（共通の線）は `side` を持たず、`at` はその線の道のりの上の位置（0〜1。無ければいちばん近い点）です。図形の `ports` は `[{ "id": "GPIO4", "name"?: "…", "side": "right", "at"?: 0.5 }]`（`at` が無いものは、その辺で順に等分）。どれも省ける項目で、版は 2 のままです（これより前の版で開くと、接続点につないだ線は図形につながったまま場所が自動になり、線へのつなぎは外れ、保存すると `ports` は消えます）。`side`（`top`・`right`・`bottom`・`left`）があれば端はその辺に付き、`at`（辺の上の位置 0〜1。左から右、上から下）があればその位置に付きます。`at` が無い端は、同じ辺の端どうしで等間隔に並びます。範囲外・知らない値は読み込みで捨てます（自動に戻ります）。

## ライセンス

MIT。手書き風の描画に [rough.js](https://roughjs.com/)（MIT）を、文字に手書き風のフォント Excalifont・Xiaolai（konai-font）・Klee One・Yusei Magic・Yomogi・Zen Kurenaido（どれも OFL-1.1）を使っています。同梱しているライブラリとフォントのライセンスは [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md) を参照してください。
