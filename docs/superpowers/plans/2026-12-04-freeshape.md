# 自由図形 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development.

**Spec:** `docs/superpowers/specs/2026-12-04-freeshape-design.md`

## Global Constraints
- 要素 `freeshape`（points、閉じた形）。図形ボタンの一覧から選ぶ。終点が始点から 20 画面 px 以内で閉じる、そうでなければ作らずトースト。3 画面 px 未満は作らない。
- スタイルは四角と同じ（角の丸め無し）、次の既定は共通の currentStyle。背景は閉じた形の内側。
- 当たり：背景ありは内側、透明は輪郭。消しゴムは輪郭。接続線の相手・塗りの持ち主。
- ファイル version 2 のまま、見本の作り直しは別コミット。
- any/@ts-ignore なし、新しい as/! を増やさない、エディタのモジュール同士は import しない、選択・要素の変更は select/setElements だけ。デスクトップでアプリを起動しない。

## Review Focus
1. 閉じる判定が画面 px（ズームに依存しない見た目の距離）で決まる。
2. 背景の斜線が閉じた形の内側だけに描かれ、外にはみ出さない（へこんだ形・自分と交差する形でも落ちない）。
3. 大きさ変更・回転で線と背景がずれない。
4. 図形ボタン・鍵・既存のツールの切り替えが今どおり。
5. 壊れたファイル（点が足りない・おかしい値）で落ちない。

### Task 1（1タスク）
- [ ] データ・当たり判定・接続線・塗りの持ち主・parse とユニットテスト先行。`fullElements()` に自由図形、見本の作り直しは別コミット（`feat: freeshape data` → `test: regenerate the file-format sample with freeshapes`）。
- [ ] スモーク先行：一覧から選ぶ、閉じる・閉じない（トースト）、背景と斜線、内側クリックで選ぶ、移動しても中の図形は動かない、接続線、塗りつぶし、PNG 書き出し、保存して開き直し、鍵。
- [ ] 実装（描画・ツール・パネル）。
- [ ] `npm test`・`npm run smoke`・`npm run dist`→`npm run check-package`。README・docs/architecture.md。
- [ ] コミット `feat: freeshape`
