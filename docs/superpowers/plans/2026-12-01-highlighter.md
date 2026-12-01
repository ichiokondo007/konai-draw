# 蛍光ペン Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development.

**Spec:** `docs/superpowers/specs/2026-12-01-highlighter-design.md`

## Global Constraints
- 要素 `highlight`（points、strokeColor、strokeWidth 8/16/28、opacity）。ツールキー `M`、ペンの右。乗算・butt・round・1回の stroke・揺らぎ無し。
- 色 5 色（黄 `#ffd43b` 既定）・太さ 3 段階（中 16 既定）・`currentHighlightStyle` を設定に保存。
- Shift でまっすぐ（始点→今の点）。3 画面 px 未満は作らない。
- ファイル version 2 のまま、見本の作り直しは別コミット。
- any/@ts-ignore なし、新しい as/! を増やさない、エディタのモジュール同士は import しない、選択・要素の変更は select/setElements だけ。デスクトップでアプリを起動しない。

## Review Focus
1. 乗算が、画面・PNG 書き出し（全体・選択）・ぼかし・スポイトのすべてで同じ見た目になる。
2. 乗算が後に描く要素へ漏れない（ctx の状態を必ず戻す）。
3. Shift の押し下げ・離しをドラッグ中に切り替えても、最後の状態で正しく決まる。
4. 回転・大きさ変更・複製で太さと形が保たれる。
5. 壊れた・想定外のファイル（太さ・点）で落ちない。

### Task 1（データ＋描画＋ツール、1タスク）
- [ ] データ（型・ELEMENT_TYPES・STYLE_SECTIONS・parse の検査・当たり判定）とユニットテスト先行。`fullElements()` に蛍光ペン、見本の作り直しは別コミット。
- [ ] スモーク先行：M・ボタンの位置、なぞる・Shift でまっすぐ、PNG 書き出しで文字の画素が黒・空白が色、自己交差で濃くならない、色・太さ・透明度、次の既定が再起動後も残る、消しゴム・undo。
- [ ] 実装（描画・ツール・パネル・設定）。
- [ ] `npm test`・`npm run smoke`・`npm run dist`→`npm run check-package`。README・docs/architecture.md。
- [ ] コミット `feat: highlighter`
