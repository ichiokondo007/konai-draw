# 素材ライブラリ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development.

**Spec:** `docs/superpowers/specs/2026-12-01-asset-library-design.md`（「設計者が決めたこと」を含めて従う）

## Global Constraints
- メタデータ：各フォルダの `konai-library.json`、`{ "version": 1, "items": { "<file name>": { "description"?: string, "tags"?: string[], ...unknown kept } } }`。書き込みは 2 スペース字下げ・キーは名前順・一時ファイル→置き換え・直前に読み直して該当項目だけ更新・壊れた JSON には書かない。
- ルートはダイアログで選んだものだけ。メインプロセスだけが書くファイル（userData の `library.json`）に保存。画面側はルートからの相対パスだけで頼む。`..`・絶対パス・シンボリックリンクでルートの外に出る要求は拒む。
- 検索：ルート全体（深さ 6・画像 5000 件まで・シンボリックリンクはたどらない）。絞り込みが空なら今のフォルダだけ。
- サムネイル：PNG・JPEG は `nativeImage` で長辺 256px、userData のキャッシュ（パス＋更新日時＋大きさで見分ける）。GIF・WebP・SVG は元のファイルをそのまま小さく表示。新しい依存は入れない。
- ドロワー：右、幅 340px、キャンバスに重ねる、`Ctrl+L`・ツールバーの「素材」ボタン（「…」の左）、開閉と大きさ（70–200px）を設定に保存。開いている間はトップバーと「中央に置く」位置をドロワーの左の範囲の中央に。
- 置く：クリックで中央、ドラッグで離した位置。今の `importImages` を通す（20MB 超は拒む）。
- any/@ts-ignore なし、新しい as/! を増やさない、エディタのモジュール同士は import しない、選択・要素の変更は select/setElements だけ。デスクトップでアプリを起動しない。

## Review Focus
1. どの IPC でもルートの外のファイルを読めない・書けない（`..`、絶対パス、シンボリックリンク、ルート未設定）。
2. 壊れた・想定外の形の `konai-library.json` で落ちない、知らない項目が保存で消えない。
3. 大量の画像・深いフォルダ・読めないファイルでも固まらない。
4. ドロワーを開いた状態で、ツールバー・ツールチップ・メニュー・スタイルパネル・トーストが重ならない。
5. ドラッグで置いた位置が、ズーム・スクロール中でも離した位置になる。

### Task 1: メインプロセスと純粋ロジック
- [ ] `src/core/library.ts`（DOM なし）：メタデータの読み込み検査・項目の更新（知らない項目は残す）・書き出し、相対パスの検査、絞り込み（名前・説明・タグ）、タグの一覧。テスト先行（`tests/library.test.ts`）。
- [ ] `src/main/library.ts`（メインプロセス）：ルートの選択と保存、`library-list`（フォルダの中身＋メタデータ）、`library-search`（ルート全体）、`library-thumbnail`、`library-read`（バイト列、20MB 上限）、`library-save-meta`。preload と `KonaiApi`。パスの検査は core の関数＋ `fs.realpath` でルートの中か確かめる。
- [ ] スモーク（一時フォルダにテスト画像・サブフォルダ・JSON・ルート外を指すシンボリックリンクを作り、ダイアログを差し替える）で IPC を直接呼んで確かめる。
- [ ] コミット `feat: asset library in the main process`

### Task 2: ドロワーとキャンバスへの配置
- [ ] `src/editor/library.ts`：ドロワー（フォルダ変更・更新・パンくず・絞り込み・タグ・大きさ・件数・カード・ツールチップ）、クリックで中央・ドラッグで位置に配置、右クリック「説明とタグを編集…」、`Ctrl+L`・「素材」ボタン、開閉の保存、トップバーと中央位置の寄せ。
- [ ] スモーク先行：ドロワーの開閉と保存、一覧の件数、サブフォルダとパンくず、ルートより上に出られない、絞り込みとタグ、クリックで中央・ドラッグで位置、編集で JSON が書かれ知らない項目が残る、ツールバーとドロワーが重ならない。
- [ ] `npm test`・`npm run smoke`・`npm run dist`→`npm run check-package`。README と docs/architecture.md。
- [ ] コミット `feat: asset library drawer`
