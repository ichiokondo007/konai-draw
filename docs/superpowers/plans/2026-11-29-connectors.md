# 接続線 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 矢印・直線の端を四角・ひし形・楕円・画像につなぎ、図形の変更に追従させる。準備として選択の変更を `editor.select()` に、要素の変更を `setElements` に一本化する。

**Architecture:** つながりは矢印側の `startBinding` / `endBinding`（`{ elementId } | null`）だけに持つ。純粋な計算は `src/core/bindings.ts`。エディタでは `setElements` が毎回 `unbindMissing` → `updateBoundArrows` を通す。矢印を1本選ぶと両端の丸だけを出し、丸のドラッグで つなぐ／つなぎ直す／外す。

**Tech Stack:** TypeScript（strict）、esbuild、`node --test`、スモークテスト（画面なし Electron）。

**Spec:** `docs/superpowers/specs/2026-11-29-connectors-design.md`（「設計者が決めたこと」を含めて従う）

## Global Constraints

- つなげる相手：`rectangle`・`diamond`・`ellipse`・`image`。つなげる側：`line`・`arrow`。
- `any`・`@ts-ignore`・`@ts-expect-error` を使わない。外からの値は `unknown`。
- つながりのない矢印・直線の見た目と動きは、「1本だけ選んだときは両端の丸だけ」以外変えない。
- ファイル形式の version は 2 のまま。見本ファイルの作り直しは、それだけのコミットにする。
- オーナーのデスクトップでアプリを起動しない（スモーク・パッケージ確認は画面なし）。
- エディタのモジュール同士は import し合わない（`tests/editorImports.test.ts`）。

## Review Focus

1. ドラッグ中のプレビューが `setElements` を通るようになっても、undo の1手の区切り（ドラッグ1回＝1手）が変わらない。
2. 矢印と図形を一緒に動かしたとき、つながりが外れない（移動・大きさ・回転・矢印キーのすべて）。
3. 図形を消して undo すると、図形もつながりも戻る（`unbindMissing` が履歴の中のつながりを壊さない）。
4. 回転した図形・画像の縁に、回転を考えて付く。
5. 大きな枠の中の小さな図形の上で離すと、小さいほうにつながる。

---

### Task 1: 選択の一本化と要素の変更の一本化（動きは変えない）

**Files:** `src/editor/editor.ts`、`src/editor/*.ts`（`state.selectedIds = …` の 9 か所、ドラッグ中に `state.elements = …` と書いている所）
- `editor.select(ids: Iterable<string>): void` を足し、選択の代入はすべてこれを通す（`clear` や `add`/`delete` で中身を変える所も、新しい Set を作って `select` に渡す形にそろえる）。
- `state.elements` への直接の代入を `setElements` に置き換える（`setElements` は選択から消えた id を外すので、プレビュー中に選択が変わらないことを確かめる）。
- テスト：`tests/editorImports.test.ts` と同じ要領で、`src/editor/` と `src/app.ts` に `selectedIds =` と `state.elements =` の代入が `editor.ts` 以外に無いことを確かめるテスト（`tests/editorWrites.test.ts`）。先に書いて失敗を見る。
- 確認：`npm test`、`npm run smoke`（116）。
- コミット：`refactor: one way to change the selection and the elements`

### Task 2: つながりのデータと計算（`src/core/bindings.ts`）

**Files:** `src/core/types.ts`、`src/core/scene.ts`、`src/core/bindings.ts`、`src/core/elements.ts`（必要なら）、`tests/bindings.test.ts`、`tests/fixtures/makeAllElements.ts`、`tests/fixtures/all-elements.konai`、`tests/fileFormat.test.ts`
- `Binding = { elementId: string }`、`LinearElement` に `startBinding?: Binding | null`、`endBinding?: Binding | null`。`createElement` の直線・矢印は両方 `null`。
- `parse`：`elementId` が文字列で、相手がファイル内に存在し、つなげる種類のときだけ残す。それ以外は `null`。両端が同じ相手なら終点側を `null`。
- `src/core/bindings.ts`：
  - `isBindable(el): boolean`
  - `bindableAt(elements, point, tolerance): DrawElement | null` — 内側（透明でも）と縁の外側 `tolerance` 以内。複数あれば面積が最小のもの。
  - `edgePoint(target, toward, gap): Point | null` — `toward` から `target` の中心へ向かう線と輪郭の交点を `gap` 外側へ。回転を考える。`toward` が `target` の内側なら `null`。
  - `updateBoundArrows(elements): DrawElement[]` — つながった端を計算し直す。両端がつながっていれば相手の中心どうしを向ける。片端なら隣の点（2点なら他方の端）を向ける。`edgePoint` が `null` の端は動かさない。最初と最後の点だけ動かす。変わらない要素は同じオブジェクトを返す。つながった矢印に `angle` があれば点に織り込んで 0 にする。
  - `unbindMissing(elements): DrawElement[]` — 相手がいない・つなげない種類のつながりを外す。
  - `remapBindings(copies, idMap): DrawElement[]` — 一緒に複製された相手へ付け替え、それ以外を外す。
- テスト（`tests/bindings.test.ts`）：各関数。四角・ひし形・楕円・画像・回転した四角の縁、入れ子で小さいほうが選ばれる、内側の `toward` で `null`、両端・片端、3点の線で途中が動かない、`remapBindings`。
- 安全網：`fullElements()` に両端つながった矢印を足し、`fullElements()` の種類が全 `ElementType` を含むテストを足す。見本ファイルを生成スクリプトで作り直す（別コミット）。
- 確認：`npm test`。
- コミット：`feat: connector data and geometry`、`test: regenerate the file-format sample with connectors`

### Task 3: エディタに組み込む

**Files:** `src/editor/editor.ts`、`src/editor/pointer.ts`、`src/editor/commands.ts`、`src/editor/images.ts`（貼り付け）、`src/editor/files.ts`（読み込み）、`src/render.ts`、`src/core/hit.ts`（必要なら）、`scripts/smoke.cjs`
- `setElements` の中で `unbindMissing` → `updateBoundArrows`。
- `loadScene` は計算し直した結果を `history.reset` に渡し、`dirty` を立てない。
- 描くとき：始点と終点で `bindableAt`（候補の枠を出す）、離したらつなぐ。両端が同じ図形ならつながない。
- 矢印・直線を1本だけ選んだら両端の丸だけ（枠・回転の操作点は出さない）。丸のドラッグを新しい操作 `endpoint` にする（候補の枠、離したらつなぐ／外す、1回のドラッグで1手）。
- 矢印だけの変形（移動・大きさ・回転・矢印キー・まとめての拡大縮小）で、相手が一緒に変形されていない端のつながりを外す。
- 複製・貼り付けで `remapBindings`。
- スモークテスト（新規）：つないで追従、回転した図形、端の丸でつなぎ直し・外す、矢印だけ動かすと外れる・一緒なら外れない、図形を消して undo、複製どうしでつながる、保存して開き直し・自動保存から戻す、入れ子で小さいほうにつながる。既存のチェックで矢印1本の枠の操作点を使っているものは端の丸を使う形に直す（直したチェックは報告）。
- 確認：`npm test`、`npm run smoke`、`npm run dist` → `npm run check-package`。
- コミット：`feat: connect arrows to shapes and follow them`
- 文書：`docs/architecture.md`（つながりのデータ、`bindings.ts`、`select`、`setElements` の流れ）、README の使い方（端の丸）。
