# TypeScript への移行 設計（2026-11-29 承認）

## 目的
konai-draw に今後 draw.io のような機能（図形につながる矢印、グループ、レイヤー、図形ライブラリなど）を足していく。要素のデータの形が複雑になる前に、型をコンパイラに確かめさせたい。コードが約 2,900 行と小さい今のうちに、**一度に全部** TypeScript へ移す（依頼者が「進め方 A」を選択）。

## ゴール / 対象外 / してはいけないこと
- ゴール
  - `main.cjs`、`preload.cjs`、`src/**/*.js`、`tests/*.test.js` をすべて TypeScript（`.ts`）にする。
  - `npm run typecheck`（`tsc --noEmit`、`strict`）がエラー0で通る。
  - 要素の型を「`type` で見分ける共用体（discriminated union）」で表す。文字だけが `text`・`fontSize`・`fontFamily` を持ち、画像だけが `fileId` を持つ、などをコンパイラが確かめる。
  - 移行の前後で**見た目と動きを変えない**。今あるユニットテスト（108）、スモークテスト（116）、パッケージ確認（10）がそのまま通ることを完了の条件にする。
  - `npm start`・`npm test`・`npm run smoke`・`npm run dist`・`npm run check-package` の使い方は今と同じ。
  - README と `docs/architecture.md` を新しい構成に合わせて直す。
- 対象外（今回）
  - 機能の追加・変更、`src/app.js`（1,184 行）の分割などの整理。移行のあとに別の作業として行う。
  - ファイル保存形式（`.konai`）の変更。
  - 確認用スクリプト（`scripts/`）の TypeScript 化。これらはテストの道具なので JavaScript のまま。
  - 開発時の自動再ビルド（watch）。
- してはいけないこと
  - 型エラーを `any` や `@ts-ignore` で黙らせない。外から来るデータ（ファイル、IPC、クリップボード）は `unknown` で受けて、今ある検査関数で型を絞る。
  - 移行と同じコミットで処理の中身を変えない（型を付けるための最小の書き換えは除く）。

## 作り方の比較
- **A（採用）：一度に全部 TypeScript。esbuild で JavaScript に変換し、`tsc` は型の検査だけに使う。** esbuild は速く設定も少ない。Node 22.18 以降は `.ts` をそのまま実行できる（この PC の Node 22.21 で確認済み）ので、ユニットテストは変換なしで動く。依頼者が選択。
- B：まず今の `.js` に JSDoc で型を書き、`tsc` で検査だけする。そのあと1ファイルずつ `.ts` にする。安全だが2段階になり、手間が増える。
- Vite や webpack を使う：画面1枚と小さなメインプロセスには大きすぎる。

## 設計

### 道具
- `devDependencies` に `typescript`（現行の最新版）、`esbuild`、`@types/node`（22 系）を足す。Electron の型は `electron` パッケージに入っている。
- `tsconfig.json`：`strict: true`、`noEmit: true`、`allowImportingTsExtensions: true`、`erasableSyntaxOnly: true`（Node がそのまま実行できる書き方だけにする。`enum`・`namespace`・コンストラクタ引数のプロパティは使わない）、`module` / `moduleResolution` は `NodeNext` か `Bundler`、`lib` に `DOM`。画面側とメインプロセス側で DOM の有無が違うので、必要なら設定を分ける。
- import は `.ts` の拡張子付きで書く（`import { bounds } from './elements.ts'`）。esbuild と Node の両方がそのまま読める。

### ビルド
- `npm run build`：esbuild で次の3つを作る。出力先は `out/`（Git には入れない）。
  - `out/main.cjs`（メインプロセス。`electron` は外部扱い）
  - `out/preload.cjs`（`electron` は外部扱い）
  - `out/app.js`（画面側。rough.js を含めた1ファイル）
- `src/index.html`、`src/style.css`、`src/assets/` は今の場所のまま。`index.html` は `<script type="module" src="../out/app.js">` を読む。フォントの CSS（`../node_modules/@fontsource/…`）は今のまま。
- `out/main.cjs` は `__dirname` が `out/` になるので、`index.html`・アイコン・`preload.cjs` への道筋を直す。
- `package.json`：`main` を `out/main.cjs` に。`start` は `build` してから `electron .`。`dist` は `build` してから `electron-builder`。
- rough.js は画面側の1ファイルに含まれるので、実行時に `node_modules/roughjs` を読まなくなる。それでも `dependencies` に残す（パッケージ確認の「rough.js で描ける」チェックをそのまま使うため。約 100KB 重複するだけ）。`THIRD_PARTY_LICENSES.md` にも同梱物として残す。

### 型
- `src/core/types.ts`（名前は実装者に任せる）に要素の型を置く：共通の項目（`id`、`x`、`y`、`width`、`height`、`angle`、`seed`、スタイル）と、`type` ごとの型（四角・ひし形・楕円、直線・矢印、ペン、文字、画像）の共用体。ファイル全体（`elements`、`appState`、`files`）の型も置く。
- IPC（`preload` が画面に渡す `window.konai`）の型を1か所に書き、画面側とメインプロセス側の両方で使う。
- 既存の「読み込み時の検査」（`parse`、設定・クリップボードの読み込み）は、`unknown` を受けて型の付いた値を返す形にする。

### テスト・確認
- `tests/*.test.ts` は Node のテストランナーでそのまま動かす（`node --test tests/*.test.ts`）。
- `npm run smoke`・`npm run check-package` は、ビルドしてから今と同じ確認をする。`check-package` の中身の確認は新しい配置（`out/`）に合わせる（`out/main.cjs`、`out/app.js` があり、`.ts` のソースや `tests/` が入っていない）。
- `npm run typecheck` を足し、`npm test` の前に通るようにする。

### 文書
- README：必要な Node.js を **22.18 以上**にする（Windows の端末も同じ）。`npm run typecheck` を書く。
- `docs/architecture.md`：言語・ビルド・依存の記述を新しい構成にし、作成日時点の古い記述（「TypeScript は使っていない」「ビルド工程なし」など）を直す。

## 受け入れ基準
- `npm run typecheck` がエラー0。`any` と `@ts-ignore` / `@ts-expect-error` が0件（外から来るデータは `unknown`）。
- `npm test`（108 件以上）、`npm run smoke`（116 件以上）、`npm run dist` → `npm run check-package` がすべて通る。
- `npm start` で今と同じに動く（スモークテストで確認。オーナーのデスクトップでは起動しない）。
- リポジトリに `.js` のソースが残っていない（`scripts/` の確認用スクリプトを除く）。

## 設計者が決めたこと（レビューで出た点）
- **型の断言（`as X`）と非 null 断言（`!`）**：使ってよいが、外との境目に限る。たとえば `document.getElementById` の結果を要素の型にする小さな関数1か所、キーで項目を読み書きする所（項目名を型で絞ったうえで）。中身の処理の途中で型エラーを消すために使わない。最後に件数を報告する。
- **型を付けて見つかった本物の不具合**（null になりうる所、`type` と項目が合わない所など）：移行の中では**今の動きを変えない**。見つけた所はコメントと記録（ledger）に残し、移行の報告で一覧にする。直すかどうかは、移行のあとにオーナーが決める。
- **rough.js**：`dependencies` に残し、パッケージ確認の10項目はそのまま使う（上記）。

## 実装者に任せること
- `tsconfig` を1つにするか分けるか、esbuild の設定をスクリプトにするか CLI にするか。
- 型ファイルの名前と分け方。
- ファイルを移す順番（検査が通る単位で区切る）。
