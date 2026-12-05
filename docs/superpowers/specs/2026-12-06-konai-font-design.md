# konai-font とフォントの選び方 設計（2026-12-06 承認）

## 目的
依頼者の検討資料（Rough.js × Electron フォント選定）を受け、Excalidraw に近い手書きの英数字を使えるようにする。技術用語（API Gateway など）の英字も手書き風にそろえる。

## 依頼者が決めたこと
- 英数字 Excalifont ＋ 日本語 Klee One の組み合わせを「konai-font」と呼ぶ（中のフォントファイルの名前は変えない）。
- konai-font を最初から既定にする。
- フォントを選ぶ形：今のフォントを1つのボタンで見せ、押すと各フォントで書いた見本の一覧（図形ボタンの ▾ と同じ形）。

## 設計者の判断
- Kosefont-JP / Xiaolai は使わない（保守終了・大きい）。日本語は Klee One（Fontsource、OFL-1.1）。
- Excalifont は Fontsource に無いため、Excalidraw が分割した woff2（7 ファイル、約 65KB）を `@excalidraw/excalidraw` 0.18.1 から改変せず取り出して `src/assets/fonts/excalifont/` に同梱し、Excalidraw と同じ unicode-range で `@font-face` を書く。著作権表示はフォントの name テーブル（"Copyright (c) 2024 by Excalidraw. All rights reserved."）、ライセンスは公式ページの OFL-1.1。予約フォント名は宣言されていない。
- 既存の図の見た目は変えない：ファイルでフォントが無い・知らない文字は Yusei Magic（以前の既定）として読む。
- 既存の設定：この版で一度だけ次のフォント（文字・付箋）を konai-font にし、以後は選んだものを覚える（設定に `konaiFont: true`）。
- 見本の文字：「Aa あ API 認証」。どのフォントにも無い文字は Yusei Magic で補う。

## 対象外
- SVG 書き出しとフォントの埋め込み、Code / Standard プリセット、konai-font 以外の新フォント。

## 変更（2026-12-06、依頼者の確認後）
- konai-font の日本語を Klee One から **Xiaolai** に差し替える（Excalidraw と同じ組み合わせ）。依頼者が「Excalidraw のような日本語にならない」とし、見本（Klee One / Yusei Magic / Xiaolai）を見比べて決めた。Klee One は「ペン字」として残す。
- Xiaolai は Excalidraw が分割した woff2（205 ファイル、約 13MB）を `@excalidraw/excalidraw` 0.18.1 から改変せず取り出して `src/assets/fonts/xiaolai/` に同梱し、Excalidraw と同じ unicode-range で読む。ライセンスは lxgw/kose-font の OFL-1.1（予約フォント名なし）。フォントの name テーブルは "Copyright © 2020 LXGW"。
- 既存の文字で konai-font を使っているものは、日本語が Xiaolai で描かれるようになる（文字幅が変われば読み込み時に測り直す）。
