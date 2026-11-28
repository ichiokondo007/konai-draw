# TypeScript への移行 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** すべてのソースとテストを TypeScript にし、`npm run typecheck`（strict）をエラー0で通す。動きは変えない。

**Architecture:** esbuild が `out/main.cjs`・`out/preload.cjs`・`out/app.js` を作り、`tsc --noEmit` が型を検査する。ユニットテストは Node 22.18+ の型除去でそのまま `.ts` を実行する。import は `.ts` 拡張子付き。

**Tech Stack:** TypeScript（最新）、esbuild、@types/node 22、Electron 45 の型、`node --test`。

**Spec:** `docs/superpowers/specs/2026-11-29-typescript-migration-design.md`

## Global Constraints

- `strict: true`、`noEmit: true`、`allowImportingTsExtensions: true`、`erasableSyntaxOnly: true`。`enum`・`namespace`・コンストラクタ引数プロパティを使わない。
- `any`・`@ts-ignore`・`@ts-expect-error` を使わない。外から来るデータは `unknown`。
- `as` と `!` は外との境目だけ（DOM 要素の取得関数、項目名で読み書きする所）。中身の処理の途中で型エラーを消すために使わない。
- 型を付けて見つかった不具合は直さない。コメント `// NOTE(types):` と ledger に記録する。
- 動きを変えない。完了条件：ユニット 108 件以上、スモーク 116 件以上、パッケージ確認 10/10。
- オーナーのデスクトップでアプリを起動しない（スモークとパッケージ確認は画面なしで動く）。
- `scripts/` の確認用スクリプトは JavaScript のまま。

## Review Focus

1. `out/` が古いまま `npm start` / `npm run smoke` / `npm run dist` が走らない（各スクリプトが先に `build` する）。
2. パッケージに `.ts` のソースや `tests/` が入らず、`out/` が入る（Task 3 の check-package の項目で押さえる）。
3. `__dirname` が `out/` になっても、`index.html`・アイコン・`preload` が見つかる（スモークとパッケージ確認で押さえる）。
4. 型のための書き換えで動きが変わっていない（スモーク・ユニットがそのまま通る）。
5. Windows 端末の Node が 22.18 未満だとテストが分かりにくく失敗する（README と `package.json` の `engines` に 22.18 以上を明記）。

---

### Task 1: 道具・ビルド・中核モジュールとテストの TypeScript 化

**Files:**
- Create: `tsconfig.json`、`scripts/build.mjs`、`src/core/types.ts`
- Rename+type: `src/core/*.js` → `.ts`、`tests/*.test.js` → `.ts`
- Modify: `src/*.js` の import（`./core/x.js` → `./core/x.ts`。ファイル自体はまだ JS）、`src/index.html`（`<script type="module" src="../out/app.js">`）、`package.json`（scripts・devDependencies）、`.gitignore`（`out/`）、`scripts/run-smoke.mjs`（先に build）

**Interfaces:**
- Produces: `npm run build`（`node scripts/build.mjs`）→ `out/app.js`（Task 1 では画面側だけ。Task 3 で main/preload を足す）。`npm run typecheck`（`tsc --noEmit -p .`）。`npm test` = `node --test tests/*.test.ts`。`npm start` = `npm run build && electron .`。`npm run smoke` は build してから走る。
- Produces（`src/core/types.ts`）：`ElementBase`、`ShapeElement`（rectangle/diamond/ellipse）、`LinearElement`（line/arrow）、`FreedrawElement`、`TextElement`、`ImageElement`、`DrawElement`（共用体）、`FileEntry`、`Files`、`AppState`、`Box`、`Point`。後続の Task はこれを使う。

- [ ] **Step 1: 失敗を確かめる** — `tsconfig.json` を置き、道具を入れて `npm run typecheck` → `.js` のままなので検査対象が無いか、型エラーが出る状態を確認（ログを残す）。
- [ ] **Step 2: 中核モジュールを `.ts` にして型を付ける** — `src/core/` の全ファイル。`parse` など外からの入力は `unknown`。
- [ ] **Step 3: テストを `.ts` に** — import を `.ts` に。中身は変えない（型の注記だけ）。
- [ ] **Step 4: 画面側を esbuild で束ねる** — `src/app.js` を入口に `out/app.js`（`format: 'esm'`、`bundle: true`、`platform: 'browser'`）。`index.html` の script を差し替える。
- [ ] **Step 5: 確認** — `npm run typecheck` → エラー0。`npm test` → 108 件以上 pass。`npm run smoke` → 116 件以上 ok、終了コード 0。
- [ ] **Step 6: コミット** — `git commit -m "build: typescript tooling, esbuild bundle and typed core modules"`

### Task 2: 画面側の TypeScript 化

**Files:**
- Rename+type: `src/app.js`、`src/render.js`、`src/contextMenu.js`、`src/imageStore.js`、`src/importImage.js` → `.ts`
- Create: `src/konai-api.d.ts`（`window.konai` の型。Task 3 の preload と共有）
- Modify: `scripts/build.mjs`（入口を `src/app.ts`）

**Interfaces:**
- Consumes: `src/core/types.ts`
- Produces: `KonaiApi` 型（preload が公開する関数群）。`declare global { interface Window { konai?: KonaiApi; __konaiDebug: … } }`。

- [ ] **Step 1: 失敗を確かめる** — 入口を `src/app.ts` に変えた build が「ファイルが無い」で失敗することを確認。
- [ ] **Step 2: 各ファイルを `.ts` にして型を付ける** — DOM 要素は `$<T extends HTMLElement>(id): T` の1か所で取得（中で null なら例外）。
- [ ] **Step 3: 確認** — `npm run typecheck` → 0。`npm test`、`npm run smoke` が通る。
- [ ] **Step 4: コミット** — `git commit -m "refactor: typed renderer modules"`

### Task 3: メインプロセスと preload の TypeScript 化、パッケージ

**Files:**
- Rename+type: `main.cjs` → `src/main/main.ts`、`preload.cjs` → `src/main/preload.ts`
- Modify: `scripts/build.mjs`（`out/main.cjs`・`out/preload.cjs`、`platform: 'node'`、`format: 'cjs'`、`external: ['electron']`）、`package.json`（`main: out/main.cjs`、`dist` は build してから、`build.files`）、`scripts/smoke.cjs`（`require('../out/main.cjs')`）、`scripts/check-package.mjs`（必須ファイルを `/out/main.cjs`・`/out/preload.cjs`・`/out/app.js` に、`.ts` と `/tests/` が無いこと、古さ比較は `out/` と `src/` の非 TS ファイル）

**Interfaces:**
- Consumes: `KonaiApi`（Task 2）
- Produces: パッケージの中身 `out/**`、`src/index.html`、`src/style.css`、`src/assets/**`、`LICENSE`、`THIRD_PARTY_LICENSES.md`、`package.json`、実行時の依存。

- [ ] **Step 1: 失敗を確かめる** — check-package の必須ファイルを先に新配置へ直し、古い dist に対して FAIL することを確認。
- [ ] **Step 2: main/preload を `.ts` にする** — `__dirname` は `out/`：`index.html` は `../src/index.html`、アイコンは `../src/assets/kd-draw.png`、preload は同じ `out/` の `preload.cjs`。
- [ ] **Step 3: 確認** — `npm run typecheck` → 0。`npm test`、`npm run smoke`、`npm run dist` → `npm run check-package` 10/10。リポジトリに `scripts/` 以外の `.js`/`.cjs` ソースが無い（`git ls-files '*.js' '*.cjs' '*.mjs'` が `scripts/` だけ）。
- [ ] **Step 4: コミット** — `git commit -m "refactor: typed main process and preload; package from out/"`

### Task 4: 文書

**Files:**
- Modify: `README.md`（Node 22.18 以上、`npm run typecheck`、構成の説明）、`docs/architecture.md`（言語・ビルド・依存・ファイル配置を現状に）、`package.json`（`engines.node: ">=22.18"`）

- [ ] **Step 1: 書く**
- [ ] **Step 2: 確認** — README の構成表のパスがすべて実在する（`ls` で確認）。`npm test` が通る。
- [ ] **Step 3: コミット** — `git commit -m "docs: typescript build, node 22.18 and current architecture"`
