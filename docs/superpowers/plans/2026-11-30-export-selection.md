# 選んだものだけを PNG にする Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development.

**Spec:** `docs/superpowers/specs/2026-11-30-export-selection-design.md`

## Global Constraints
- 余白 10px・2倍・8000px 上限・背景色はキャンバス、描くのは選んだ要素だけ（図の順）。
- 新しい IPC `copy-png`（引数は `data:image/png;base64,` の文字列だけを受け、検査する）。`export-png` に既定の名前（任意の文字列、検査する）。
- any/@ts-ignore なし。エディタのモジュール同士は import しない。デスクトップでアプリを起動しない。

## Review Focus
1. 選択の枠の内側の空いた所で右クリックしても選択が残り、枠の外では今どおり外れる。
2. 回転した要素・つながった矢印・画像・付箋・文字を選んでも、写り方が全体の書き出しと同じ。
3. 選んでいない要素は写らない（重なっていても）。
4. クリップボードへの書き込みに失敗してもアプリが落ちず、トーストで知らせる。
5. 全体の「PNG で書き出し」は今と同じ画像を作る。

### Task 1（1タスク）
- [ ] スモークに失敗するチェックを先に書く：範囲選択 → 枠内の空所で右クリックでメニューに2項目／選択が残る、枠外では外れる／コピーで `clipboard.readImage()`（メインプロセス側で読む）の大きさが期待どおりで、選んでいない図形の位置が背景色／保存（ダイアログ差し替え）でファイルができ同じ大きさ／全体書き出しが変わらない。
- [ ] 実装：書き出しを `renderPng(elements)` に分ける、`copy-png` IPC と preload・`KonaiApi`、`export-png` の既定名、右クリックの選択保持、メニュー2項目、トースト。
- [ ] `npm test`・`npm run smoke`・`npm run dist`→`npm run check-package`。README に追記。
- [ ] コミット `feat: copy or save the selection as PNG`
