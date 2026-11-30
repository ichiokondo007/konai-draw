# ブロック矢印 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development.

**Spec:** `docs/superpowers/specs/2026-11-30-block-arrow-design.md`

## Global Constraints
- 要素 `blockArrow`：`headRatio` 0.1–0.9（既定 0.35）、`shaftRatio` 0.1–1（既定 0.5）、`double` 既定 false。右向きを基準に `angle` で向きを表す。
- 図形ボタン（四角・ひし形・楕円・ブロック矢印）。キー R/D/O/2/3/4 は今どおり。ブロック矢印にキーは無し。直前の図形を設定に保存。
- 接続線：ブロック矢印は箱の縁でつなぐ。ファイル version 2 のまま。見本の作り直しは別コミット。
- any/@ts-ignore なし、新しい as/! を増やさない、エディタのモジュール同士は import しない、選択・要素の変更は select/setElements だけ。デスクトップでアプリを起動しない。既存製品のアイコン流用なし。

## Review Focus
1. 図形ボタンにまとめても、既存のツールの切り替え（キー・クリック・鍵・カーソル・スモークの既存チェック）が今どおり。
2. 4方向とも、ドラッグの始点と終点の位置に矢印の尾と先が来る（向きが逆にならない）。
3. 黄色い操作点が、回転・ズーム・リサイズ後も正しい位置にあり、8つの操作点・回転の操作点・端の丸と取り合わない。
4. 両方向で矢じりが重ならない、比率が範囲外のファイルでも落ちない。
5. 書き出し・ぼかし・接続線・消しゴムでブロック矢印が他の図形と同じに扱われる。

### Task 1: データと形（DOM なし）
- [ ] 型・ELEMENT_TYPES・STYLE_SECTIONS（rectangle と同じ項目から rounded を除き、`double` を足す）・parse の検査・isBindable・hit。`src/core/blockArrow.ts`：頂点の計算、ドラッグから箱と角度を決める関数、黄色い操作点の位置と、ドラッグからの比率の計算。
- [ ] テスト先行（`tests/blockArrow.test.ts`、fullElements にブロック矢印、見本の作り直しは別コミット）。
- [ ] コミット `feat: block arrow data and geometry`、`test: regenerate the file-format sample with block arrows`

### Task 2: ツール・描画・操作点・パネル
- [ ] 図形ボタンと一覧（右クリックメニューの部品）、直前の図形の保存、描画（rough の多角形）、黄色い操作点の描画とドラッグ（undo 1手）、パネルの「向き」。
- [ ] スモーク先行：一覧から選ぶ、4方向のドラッグで向きと尾・先の位置、操作点で比率が変わり undo で戻る、両方向、R/D/O でボタンの絵が変わる、細い矢印がつながりついてくる、PNG 書き出しに写る、再起動で直前の図形が残る。既存チェックで図形ボタンの並びに依存するものは直して報告。
- [ ] `npm test`・`npm run smoke`・`npm run dist`→`npm run check-package`。README と docs/architecture.md。
- [ ] コミット `feat: block arrows and the shapes button`
