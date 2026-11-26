# konai-draw

手書き風の見た目で図やメモを描けるデスクトップアプリです。アカウントもサーバーも使いません。

## 起動

```
npm install
npm start
```

Node.js 20 以上が必要です。テストは `npm test` で実行します。

## 使い方

| ツール | キー |
|---|---|
| 選択 | V または 1 |
| 四角 | R または 2 |
| ひし形 | D または 3 |
| 楕円 | O または 4 |
| 矢印 | A または 5 |
| 直線 | L または 6 |
| ペン | P または 7 |
| 文字 | T または 8 |
| 消しゴム | E または 0 |

| 操作 | キー |
|---|---|
| 元に戻す / やり直し | Ctrl+Z / Ctrl+Shift+Z |
| 削除 | Delete |
| 複製 | Ctrl+D |
| すべて選択 | Ctrl+A |
| 1px / 10px 動かす | 矢印キー / Shift+矢印キー |
| 画面を動かす | ホイール、Space+ドラッグ、中ボタンドラッグ |
| 拡大・縮小 | Ctrl+ホイール |
| 新規 / 開く / 保存 | Ctrl+N / Ctrl+O / Ctrl+S |
| 名前を付けて保存 | Ctrl+Shift+S |
| PNG で書き出し | Ctrl+Shift+E |

- 図形を描くと選択ツールに戻ります。ペンと消しゴムはそのまま使い続けられます。
- 図形や図形ツールを選ぶと、左にスタイルパネルが出ます。選んだスタイルは次に描く図形にも使われます。
- 文字はダブルクリックで編集し直せます。
- 描いた内容は自動で保存され、次に起動したときに戻ります。

## ファイル形式

拡張子 `.konai` の JSON です。

```json
{
  "type": "konai-draw",
  "version": 1,
  "elements": [{ "id": "…", "type": "rectangle", "x": 0, "y": 0, "width": 100, "height": 60, "seed": 12345, "roughness": 1 }],
  "appState": { "viewBackgroundColor": "#ffffff", "zoom": 1, "scrollX": 0, "scrollY": 0 }
}
```

`seed` は手書きの揺れを決める乱数の種で、同じ値なら何度描いても同じ線になります。

## 構成

- `src/core/` 画面に依存しないロジック（要素、当たり判定、履歴、ファイル形式、表示変換）。`tests/` で検証します。
- `src/render.js` rough.js を使った描画。
- `src/app.js` ツールと画面の配線。
- `main.cjs`, `preload.cjs` Electron のウィンドウ、メニュー、ファイル操作。
- `scripts/smoke.cjs` 実際のアプリを起動して描画を確かめる確認用スクリプト（`npx electron scripts/smoke.cjs 出力.png`）。

## ライセンス

MIT。手書き風の描画に [rough.js](https://roughjs.com/)（MIT）を使っています。
