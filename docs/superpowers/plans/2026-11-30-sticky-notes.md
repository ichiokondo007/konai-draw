# 付箋 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 新しい要素 `note`（付箋）を足す。ブレインストーミングのメモと、接続線を使った吹き出しに使う。
**Spec:** `docs/superpowers/specs/2026-11-30-sticky-notes-design.md`（「設計者が決めたこと」を含めて従う）

## Global Constraints
- 付箋：既定 200×200、内側の余白 12px、文字 20px、紙の色 `#ffd43b`（黄）・`#fcc2d7`・`#b2f2bb`・`#a5d8ff`・`#ffd8a8`、日付は `M/D`（作った日、`createdAt` が 0 なら出さない）。
- 付箋の次のスタイルは `currentNoteStyle`（紙の色・文字の色・フォント・ばらつき・角・透明度）として図形と別に設定に保存する。
- 手で大きさを変えたら `minHeight` = 新しい高さ。高さ = `max(minHeight, 文字の高さ)`。
- 複製・貼り付けの付箋は `createdAt` = 今。
- 付箋は接続線の相手（`isBindable`）。ファイル形式 version 2 のまま。見本ファイルの作り直しは別コミット。
- any/@ts-ignore なし、新しい as/! を増やさない、エディタのモジュール同士は import しない、選択・要素の変更は `select`/`setElements` だけ。デスクトップでアプリを起動しない。Excalidraw のアイコン・文言を流用しない。

## Review Focus
1. 日本語・英字・長い英単語・改行・空文字の折り返し（ユニットテスト）。
2. 付箋の文字入力中の入力欄が、描かれる付箋と同じ位置・幅・折り返しになる（ズーム・回転中も）。
3. 大きさの変更・フォントの変更・文字の書き直し・undo のどれでも、高さが「max(minHeight, 文字の高さ)」に保たれる。
4. 付箋と図形を一緒に選んでスタイルを変えても、次の図形・次の付箋の既定が混ざらない。
5. 付箋につながった矢印が、付箋の伸び縮みにもついてくる。

### Task 1: データと折り返し（DOM なし）
- [ ] `src/core/types.ts` に `NoteElement`（`type: 'note'`、`text`、`fontSize`、`fontFamily`、`createdAt`、`minHeight`）、`ElementType`・`ELEMENT_TYPES`・`STYLE_SECTIONS` に `note`。
- [ ] `src/core/wrap.ts`：`wrapText(text, maxWidth, measure): string[]`、`noteHeight(note, measure)`、`NOTE_PADDING`、日付の文字列 `noteDate(createdAt)`。
- [ ] `createNote(x, y, style, now, rng)`、`parse` の検査、`isBindable` に `note`。
- [ ] テスト先行：`tests/wrap.test.ts`（日本語1文字単位、英単語、長い単語の分割、改行、空、行頭の空白）、`tests/notes.test.ts`（作成・高さ・parse・日付）、`tests/bindings.test.ts` に付箋。`fullElements()` に付箋を足す。
- [ ] `npm test` が通る。コミット `feat: sticky note data and text wrapping`、見本の作り直しを別コミット `test: regenerate the file-format sample with notes`。

### Task 2: エディタと描画
- [ ] ツールバーに付箋ボタン（キー `N`、文字と消しゴムの間）、`Tool` に `note`、鍵の対象。
- [ ] 置く（クリックで 200×200、ドラッグで大きさ）→ すぐ文字入力。ダブルクリックで書き直し。入力欄は付箋の内側に合わせ、同じ幅で折り返す。
- [ ] 描画：rough の塗った四角（ばらつき・角）＋薄い影＋折り返した文字＋右下の日付。PNG 書き出しにも出る。
- [ ] スタイルパネル：付箋には 文字の色・紙の色（付箋の5色）・フォント・ばらつき・角・透明度。`currentNoteStyle` を設定に保存・検査して読み込む。
- [ ] 大きさの変更で `minHeight` を更新し折り返し直す。フォント変更・入力確定・undo・フォント読み込み後も高さを計算し直す（今の文字の測り直しの流れに乗せる）。
- [ ] 複製・貼り付けで `createdAt` を今に。
- [ ] スモーク：N で置いて打つ、折り返して伸びる、日付、色と既定の色が図形と混ざらない、大きさ変更で折り返し直す、付箋どうしを矢印でつなぎ付箋が伸びると矢印がついてくる、複製で日付が今、保存して開き直し、undo。
- [ ] `npm test`・`npm run smoke`・`npm run dist`→`npm run check-package`。README と `docs/architecture.md` を更新。コミット `feat: sticky notes`。
