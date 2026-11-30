# konai-draw

手書き風の見た目で図やメモを描けるデスクトップアプリです。アカウントもサーバーも使いません。

## 起動

```
npm install
npm start
```

Node.js 22.18 以上が必要です。`npm start` は先にビルド（`npm run build`、`out/` に出力）してから起動します。

テストは `npm test` で実行します。型の検査（`npm run typecheck`）が通ってからユニットテストを動かします。型の検査だけをするときは `npm run typecheck` です。

## パッケージを作る

**使う OS の上でビルドします。** Windows 用は Windows で、Linux 用は Linux で作ります（ほかの OS 用は作りません）。`node_modules` の中身は OS ごとに違うので、別の OS で作ったフォルダを使い回さず、OS ごとに clone してください。

```
git clone https://github.com/ichiokondo007/konai-draw.git
cd konai-draw
npm ci
npm run dist
```

できたものは `dist/` に入ります。

### Windows

- **Windows 側の** PowerShell で、Windows のフォルダ（例 `C:\dev`）に clone してください。WSL の中で `npm run dist` すると、Linux 用ができます。
- Windows 用の Node.js 22.18 以上と、Git for Windows が必要です。
- PowerShell で `npm` が「このシステムではスクリプトの実行が無効になっている」と止まるときは、`npm.cmd ci` / `npm.cmd run dist` のように `npm.cmd` で実行するか、一度だけ `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` を実行してください。
- ビルドの途中で「Cannot create symbolic link」と出て止まるときは、Windows の設定で「開発者モード」をオンにするか、PowerShell を管理者として開いてやり直してください。
- できるもの：
  - `dist\konai-draw Setup 0.2.0.exe` … インストーラー（インストール先を選べます）
  - `dist\konai-draw 0.2.0.exe` … ポータブル版（インストール不要、そのまま起動）
- 署名していないので、初回の起動で「Windows によって PC が保護されました」と出ます。「詳細情報」→「実行」で起動できます。

### Linux

- できるもの：`dist/konai-draw-0.2.0.AppImage`
- 実行権限を付けて起動します。

  ```
  chmod +x dist/konai-draw-0.2.0.AppImage
  ./dist/konai-draw-0.2.0.AppImage
  ```

- 起動しないときは fuse 2 を入れてください（Fedora：`sudo dnf install fuse fuse-libs`、Ubuntu：`sudo apt install libfuse2`）。
- 開発者向け：`npm run check-package` で、できたパッケージの中身と、画面を出さずに起動してフォントが読めることを確かめられます。

## 使い方

| ツール | キー |
|---|---|
| ツールの固定（鍵） | Q |
| 手のひら（画面を動かす） | H |
| 選択 | V または 1 |
| 四角 | R または 2 |
| ひし形 | D または 3 |
| 楕円 | O または 4 |
| 矢印 | A または 5 |
| 直線 | L または 6 |
| ペン | P または 7 |
| 文字 | T または 8 |
| 付箋 | N |
| 消しゴム | E または 0 |

| 操作 | キー |
|---|---|
| 元に戻す / やり直し | Ctrl+Z / Ctrl+Shift+Z |
| 切り取り / コピー / 貼り付け | Ctrl+X / Ctrl+C / Ctrl+V |
| 削除 | Delete |
| 複製 | Ctrl+D |
| すべて選択 | Ctrl+A |
| ひとつ前へ / ひとつ後ろへ | Ctrl+↑ / Ctrl+↓ |
| 最前面へ / 最背面へ | Ctrl+Shift+↑ / Ctrl+Shift+↓ |
| スタイルのコピー / 貼り付け | Ctrl+Alt+C / Ctrl+Alt+V |
| 1px / 10px 動かす | 矢印キー / Shift+矢印キー |
| 画面を動かす | ホイール、Space+ドラッグ、中ボタンドラッグ、手のひらツールでドラッグ |
| 拡大・縮小 | Ctrl+ホイール |
| 新規 / 開く / 保存 | Ctrl+N / Ctrl+O / Ctrl+S |
| 名前を付けて保存 | Ctrl+Shift+S |
| PNG で書き出し | Ctrl+Shift+E |
| 画像を挿入 | Ctrl+I（ツールバー右端の「…」メニュー、貼り付け Ctrl+V、ドラッグ＆ドロップでも可） |

- 図形を描くと選択ツールに戻ります。ペンと消しゴムはそのまま使い続けられます。
- ツールバー左端の鍵（Q）をオンにすると、四角・ひし形・楕円・矢印・直線・文字・付箋を描いた後も同じツールのまま続けて描けます。オン／オフは次に起動したときも残ります。
- 手のひらツール（H）では、左ドラッグで画面を動かします。図形は選ばれず、動きません。
- ツールバー右端の「…」から画像を挿入できます。「手描きを図形に変換」と「塗りつぶし」は次のフェーズで追加します（今は押せません）。
- 図形や図形ツールを選ぶと、左にスタイルパネルが出ます。選んだスタイルは次に描く図形にも使われます。
- 文字はダブルクリックで編集し直せます。
- **付箋**（N）：クリックで 200×200 の付箋を置き、そのまま文字を打てます。ドラッグで大きさを決めて置くこともできます。文字は付箋の幅で折り返し（日本語は1文字ずつ、英字は単語ごと、長い単語は途中で切ります）、入りきらないと付箋が下に伸びます。ダブルクリックで書き直せます。文字が空の付箋も残ります（消しゴムや Delete で消します）。
  - 右下に作った日付（`11/30` の形）が出ます。複製・貼り付けした付箋は、その日の日付になります。
  - スタイルパネルで文字の色・背景（黄・ピンク・緑・水色・オレンジ）・フォント・手書きの粗さ・角・透明度を変えられます。付箋の次のスタイルは図形とは別に覚えます（付箋を黄色にしても次の四角は黄色になりません）。付箋と図形を一緒に選んだときは、図形の色見本で両方に効きます。
  - 大きさを変えると文字は折り返し直します（文字の大きさは変わりません）。上下に引いた高さは、文字を消しても残ります。文字より低くはできません。
- 選択枠の上の丸をドラッグすると回せます。Shift を押しながらだと 15° ずつ回ります。複数選んだときはまとめて回ります。
- 矢印・直線は四角・ひし形・楕円・画像・付箋に**つなげます**。描くときに、始点を押した所・終点を離した所が図形の縁の近く（内側・外側とも）ならつながります。短い辺が 160 以下の小さな図形（アイコンやフローチャートの箱）は、内側のどこでもつながります。スクリーンショットや大きな枠は縁の近くだけなので、中のものを指す矢印はつながらずにその場所を指したままです。ドラッグ中は、つながる図形に色の付いた枠が出ます。図形が重なっているときは、いちばん小さい図形につながります。
- **Alt** を押しながら描く・離すと、どこにもつながりません。
- つながった図形を動かす・大きさを変える・回すと、矢印の端は図形の縁についてきます。
- 矢印・直線を1本だけ選ぶと、両端に丸が出ます（つながっている端は塗りつぶし）。丸をドラッグすると長さや向きを変えられ、図形の上で離すとつなぎ直し、何もない所で離すとつながりが外れます。
- 矢印だけを動かすとつながりは外れます。つながった図形と一緒に選んで動かせば、つながったままです。図形を消すと矢印は残ります。図形と矢印を一緒に複製・コピーすると、コピーどうしがつながります。
- 図形の上で右クリックすると、切り取り・コピー・貼り付け・複製・削除・重なり順・スタイルのコピーのメニューが出ます。選択枠の内側なら、図形の上でなくても選択はそのままで同じメニューが出ます（範囲選択した後、枠の中の空いた所で右クリックできます）。枠の外の何もない所では貼り付けとすべて選択が出ます。
- 右クリックメニューの「**PNG としてコピー**」で、選んだものだけを PNG 画像にしてクリップボードに入れます（Word・Notion・Slack などにそのまま貼れます）。「**PNG として保存…**」なら `選択範囲.png` を既定の名前にして保存します。画像は「PNG で書き出し」と同じ作り方（選んだものを囲む範囲に余白 10px、2倍の解像度、背景はキャンバスの色）で、選んでいないものは重なっていても写りません。
- コピーした図形は OS のクリップボードに入るので、再起動した後や別のファイルにも貼れます。貼り付けはマウスのある所（右クリックメニューからなら右クリックした所）に置かれます。
- 描いた内容は自動で保存され、次に起動したときに戻ります。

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
    { "id": "…", "type": "note", "x": 340, "y": 0, "width": 200, "height": 200, "text": "アイデア", "fontSize": 20, "fontFamily": "yusei-magic", "backgroundColor": "#ffd43b", "createdAt": 1796020200000, "minHeight": 200 }
  ],
  "appState": { "viewBackgroundColor": "#ffffff", "zoom": 1, "scrollX": 0, "scrollY": 0 },
  "files": { "3f2a…": { "mimeType": "image/png", "dataURL": "data:image/png;base64,…" } }
}
```

画像のデータは `files` に1回分だけ入り、画像要素は `fileId` で参照します。付箋の `createdAt` は作った時刻（ミリ秒、0 なら日付を出さない）、`minHeight` は置いた（または大きさを変えた）ときの高さで、高さは `minHeight` と文字に要る高さの大きいほうです。付箋の文字の色は `strokeColor`、紙の色は `backgroundColor` です。文字と付箋の `fontFamily` は `yusei-magic`・`yomogi`・`zen-kurenaido` のどれかです。version 1 のファイルもそのまま開けます。

`seed` は手書きの揺れを決める乱数の種で、同じ値なら何度描いても同じ線になります。

`angle` は回した角度（ラジアン、時計回り）です。すべての種類に付き、無ければ 0 です。

矢印・直線の `startBinding` / `endBinding` は、始点・終点がつながっている図形です（`{ "elementId": "…" }`、つながっていなければ `null`）。

## 構成

ソースは TypeScript です。`npm run build` で esbuild がまとめ、`out/` に出力します（Git には入れません）。型の検査は `tsc` で行います（`npm run typecheck`）。

- `src/core/*.ts` 画面に依存しないロジック（要素、当たり判定、回転、接続線、重なり順、履歴、ファイル形式、表示変換、画像、クリップボード、フォント、文字の折り返しと付箋）と型（`src/core/types.ts`）。`tests/` で検証します。
- `src/render.ts` rough.js を使った描画。
- `src/app.ts` 入口。エディタを作り、各モジュールを組み込み、起動処理をします。
- `src/editor/*.ts` エディタ本体。`src/editor/editor.ts` が状態と共通の操作を持ち、ほかのモジュール（`panel.ts`、`text.ts`、`pointer.ts`、`commands.ts`、`files.ts`、`images.ts`、`contextMenu.ts`、`keyboard.ts`、`tooltips.ts`）がスタイルパネル、文字と付箋の入力、ポインタ、コマンド、ファイル、画像とクリップボード、右クリックメニュー、キー操作、ツールチップを受け持ちます。
- `src/contextMenu.ts`, `src/imageStore.ts`, `src/importImage.ts` 右クリックメニュー、画像データの保持、画像の取り込み。
- `src/konai-api.ts` 画面に渡す `window.konai` の型。
- `src/main/main.ts`, `src/main/preload.ts` Electron のウィンドウ、メニュー、ファイル操作。
- `src/index.html`, `src/style.css` 画面。
- `scripts/build.mjs` ビルド。`out/app.js`、`out/main.cjs`、`out/preload.cjs` を作ります。
- `tests/*.test.ts` ユニットテスト。Node.js が `.ts` をそのまま実行します。
- `scripts/smoke.cjs` 実際のアプリを起動して操作を確かめる確認テスト（`npm run smoke`）。
- `scripts/check-package.mjs` できたパッケージの確認（`npm run check-package`）。

## ライセンス

MIT。手書き風の描画に [rough.js](https://roughjs.com/)（MIT）を、文字に手書き風の日本語フォント Yusei Magic・Yomogi・Zen Kurenaido（OFL-1.1）を使っています。同梱しているライブラリとフォントのライセンスは [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) を参照してください。
