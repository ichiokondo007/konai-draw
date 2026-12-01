# カラーパレットとカラースポイト Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development.

**Spec:** `docs/superpowers/specs/2026-12-01-color-picker-design.md`

## Global Constraints
- 15色・濃淡・コード・最近使った色（5）・スポイトは設計書の値どおり。線の色では透明を出さない。
- 適用は今の見本と同じ経路（applyStyle 相当、undo 1手、次の既定、付箋・ぼかしの決まり）。
- スポイトは画面の飾り無しで描いた色。Esc・右クリックでやめる。スポイト中はほかの操作をしない。
- any/@ts-ignore なし、新しい as/! を増やさない、エディタのモジュール同士は import しない、選択・要素の変更は select/setElements だけ。デスクトップでアプリを起動しない。Excalidraw の値・文言の流用なし。

## Review Focus
1. dpr・ズーム・スクロール・回転のどれでも、スポイトがカーソルの真下の色を拾う。
2. 選択の枠・操作点・ぼかしの点線・候補の枠・ドロワーなどの飾りを拾わない。ぼかしは効いた色を拾う。
3. 色の画面が画面の端で切れない、スタイルパネル・ドロワー・メニューと重ならない。
4. 正しくないコード・壊れた設定の最近使った色で落ちない。
5. 付箋の紙の色・文字の色、混在した選択、次の既定（図形・付箋・ぼかしで別）が正しく更新される。

### Task 1（1タスク）
- [ ] `src/core/color.ts` とテスト（コードの検査・正規化、HSL 変換、濃淡、最近使った色）。テスト先行。
- [ ] スモーク先行：今の色のボタン、画面の中身（15色・線では透明なし）、一覧・濃淡・コード・最近で適用と undo、正しくないコード、スポイトで画像の点・選択の枠の上・ズーム中の色、Esc でやめる、最近使った色が再起動後も残る。
- [ ] 実装（`src/editor/colorPicker.ts`、パネル・設定・スタイル）。
- [ ] `npm test`・`npm run smoke`・`npm run dist`→`npm run check-package`。README・docs/architecture.md。
- [ ] コミット `feat: colour palette and canvas eyedropper`
