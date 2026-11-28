# パッケージ化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run dist` で今の OS 用のパッケージ（Windows：NSIS・ポータブル、Linux：AppImage）を作り、Linux では `npm run check-package` でパッケージ版が正しく動くことを自動で確かめる。

**Architecture:** electron-builder の設定を `package.json` の `build` に置く。確認スクリプト `scripts/check-package.mjs` は (1) `app.asar` の中身を一覧して必要・不要なファイルを調べ、(2) `dist/linux-unpacked/konai-draw` を画面なし・使い捨てのユーザーデータで起動し、Chrome DevTools Protocol でページを調べる。

**Tech Stack:** electron-builder 26（`^26.18.0`）、`@electron/asar`（4 系）、Node 22 の組み込み `WebSocket` / `fetch`。

**Spec:** `docs/superpowers/specs/2026-11-28-packaging-design.md`

## Global Constraints

- `appId`：`dev.konai.draw`、`productName`：`konai-draw`、`author`：`KD`（メールアドレスなし）、`repository` / `homepage`：`https://github.com/ichiokondo007/konai-draw`。
- アイコン：`src/assets/kd-draw.png`。
- 対象：`win` → `nsis` と `portable`、`linux` → `AppImage`。出力先 `dist/`（`.gitignore` に追加）。
- パッケージに入れない：`tests/`、`scripts/`、`docs/`、`.superpowers/`。
- **オーナーのデスクトップで konai-draw を起動しない。** 確認の起動は必ず `--ozone-platform=headless` と一時フォルダの `XDG_CONFIG_HOME` で行い、`~/.config/konai-draw` に触れない。
- 画面の文言・README は日本語。

## Review Focus

1. 確認スクリプトがオーナーの `~/.config/konai-draw`（自動保存・設定）を書き換えない（Task 1 のチェック「owner's user data untouched」で押さえる）。
2. パッケージの中でフォントの CSS が指す woff2 が実際に読める（`../node_modules` の相対パスが asar の中でも通る）（Task 1 のチェック「fonts load from the package」）。
3. `dist/` が無い・古いときに確認スクリプトが分かりやすく失敗する（Task 1 のチェック前提で、メッセージ「先に npm run dist を実行してください」）。
4. 起動に失敗したり DevTools に繋がらないとき、確認スクリプトが固まらずに時間切れで失敗する（30 秒）。
5. README の手順どおり Windows 側で clone して `npm ci` → `npm run dist` できる（依頼者の手確認。README に明記）。

---

### Task 1: electron-builder の設定とパッケージ版の自動確認

**Files:**
- Create: `scripts/check-package.mjs`
- Modify: `package.json`（`author`、`repository`、`homepage`、`scripts.dist`、`scripts.check-package`、`devDependencies`、`build`）、`package-lock.json`
- Modify: `.gitignore`（`dist/`）

**Interfaces:**
- Produces: `npm run dist`（= `electron-builder`）、`npm run check-package`（= `node scripts/check-package.mjs`）。確認スクリプトは `ok` / `FAIL` の行を出し、1つでも FAIL なら終了コード 1。

- [ ] **Step 1: 確認スクリプトを書く（これが失敗するテスト）**

`scripts/check-package.mjs` のチェック（名前と内容）:
- 前提：`dist/linux-unpacked/resources/app.asar` が無ければ「先に npm run dist を実行してください」と出して終了コード 1。
- 中身（`@electron/asar` の `listPackage`）:
  - `package contains the app`：`/main.cjs`, `/preload.cjs`, `/src/index.html`, `/src/app.js`, `/src/assets/kd-draw.png`, `/LICENSE`, `/THIRD_PARTY_LICENSES.md`, `/node_modules/roughjs/bundled/rough.esm.js` がある。
  - `package contains the fonts and their licenses`：3フォントそれぞれ `/node_modules/@fontsource/<name>/400.css`、`/LICENSE`、`files/` 下の `.woff2` が1つ以上。
  - `package leaves out tests, scripts and docs`：`/tests/`, `/scripts/`, `/docs/`, `/.superpowers/` で始まる項目が無い。
- 起動（`dist/linux-unpacked/konai-draw`、引数 `--ozone-platform=headless --ozone-override-screen-size=1920,1200 --remote-debugging-port=0`、環境変数 `XDG_CONFIG_HOME=<mkdtemp>`）:
  - stderr の `DevTools listening on ws://…` から port を得て、`/json/list` の page に WebSocket で繋ぐ。`Runtime`・`Log` を有効にして `Page.reload`、`load` を待ってから調べる。全体の時間切れ 30 秒。
  - `app starts`：`window.__konaiDebug` がある（`app.js` とそれが import する rough.js が読めた）。
  - `fonts load from the package`：`Promise.all(['Yusei Magic','Yomogi','Zen Kurenaido'].map((f) => document.fonts.load(`20px "${f}"`, '手書きのテスト')))` の後、3つとも `status === 'loaded'` の FontFace がある。
  - `user data goes to the given folder`：終了後、`<tmp>/konai-draw/` が存在する（アプリが一時フォルダを使った）。
  - `owner's user data untouched`：起動前後で `~/.config/konai-draw` 以下のファイル名と更新時刻の一覧が同じ（無ければ無いまま）。
  - `no console errors`：`Runtime.consoleAPICalled` の error/warning、`Runtime.exceptionThrown`、`Log.entryAdded` の error/warning が0件。
- 後片付け：プロセスを止め、一時フォルダを消す。

- [ ] **Step 2: 失敗を確認** — `npm run check-package` → 「先に npm run dist を実行してください」、終了コード 1。

- [ ] **Step 3: 設定を入れる** — `npm install -D electron-builder@^26.18.0 @electron/asar@^4.3.4`。`package.json` に Global Constraints の値、`scripts.dist`、`scripts.check-package`、`build`：
```json
{
  "appId": "dev.konai.draw",
  "productName": "konai-draw",
  "icon": "src/assets/kd-draw.png",
  "directories": { "output": "dist" },
  "files": ["main.cjs", "preload.cjs", "src/**/*", "LICENSE", "THIRD_PARTY_LICENSES.md", "package.json"],
  "win": { "target": ["nsis", "portable"] },
  "nsis": { "oneClick": false, "allowToChangeInstallationDirectory": true },
  "linux": { "target": ["AppImage"], "category": "Graphics" }
}
```
（`dependencies` の `node_modules` は electron-builder が自動で入れる。）`.gitignore` に `dist/`。

- [ ] **Step 4: ビルドして確認** — `npm run dist` → `dist/` に `konai-draw-0.1.0.AppImage`（名前は既定のまま）と `dist/linux-unpacked/`。続けて `npm run check-package` → 全チェック ok、終了コード 0。`npm test` と `npm run smoke` も通る。

- [ ] **Step 5: コミット**
```bash
git add package.json package-lock.json .gitignore scripts/check-package.mjs
git commit -m "build: package with electron-builder and check the packaged app"
```

---

### Task 2: README のビルド手順

**Files:**
- Modify: `README.md`（「起動」の後に「パッケージを作る」節）

**Interfaces:**
- Consumes: Task 1 の `npm run dist`・`npm run check-package`

- [ ] **Step 1: 書く** — 節の中身：
  - 共通：Node.js 20 以上。`git clone https://github.com/ichiokondo007/konai-draw.git` → `cd konai-draw` → `npm ci` → `npm run dist`。**使う OS の上でビルドする**（他の OS 用は作らない）。`node_modules` は OS ごとに別なので、別の OS のフォルダを使い回さない。
  - Windows：**Windows 側の** PowerShell で、Windows のフォルダ（例 `C:\dev`）に clone する。WSL の中で実行すると Linux 用ができる。できる物：`dist\konai-draw Setup 0.1.0.exe`（インストーラー）と `dist\konai-draw 0.1.0.exe`（ポータブル）。初回起動で SmartScreen が出たら「詳細情報 → 実行」。
  - Linux：できる物 `dist/konai-draw-0.1.0.AppImage`。`chmod +x` して起動。動かないときは fuse 2（Fedora：`sudo dnf install fuse fuse-libs`、Ubuntu：`libfuse2`）。
  - 開発者向け：Linux では `npm run check-package` でパッケージ版を画面なしで確かめられる。
  - 実際のファイル名は Task 1 のビルド結果に合わせる。

- [ ] **Step 2: 確認** — README の Linux 手順のファイル名が `ls dist` と一致する。`npm test` が通る。

- [ ] **Step 3: コミット**
```bash
git add README.md
git commit -m "docs: how to build the Windows and Linux packages"
```
