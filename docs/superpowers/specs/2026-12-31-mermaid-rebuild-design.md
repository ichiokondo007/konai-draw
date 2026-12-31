# Mermaid の作り直し 段階 1 設計（issue #45）

要件はオーナーの要件整理（v0.2、2026-12-29）。ここには決めたことと、その根拠の実測だけを書く。

## 1. 結論

- **Mermaid 本体は 13.0.0 を使う**（`@mermaid-js/mermaid-base` ＋ 種類ごとのパッケージ。版は固定）。13 は画面（DOM）なしで描けるので、アプリの画面・MCP サーバー（Node.js）・テストのどこでも同じコードで同じ図になる。
- **手書き風は「本体の SVG を rough.js で描き直す」で 6 種とも成立した**（試作、3 章）。代わりの案が要る種類は無かった。
- Mermaid 図は **コードを持つ 1 つの要素**（`type: "mermaid"`）。描いた結果は保存しない（コードから毎回同じ図になる）。

## 2. 依存を足す影響（実測、Linux x64、Node 22.21 / Electron 45.8）

| 項目 | 結果 |
|---|---|
| 足すもの | `@mermaid-js/mermaid-base`・`diagram-flowchart`・`-sequence`・`-er`・`-mindmap`・`-state`・`-class`（すべて 13.0.0、MIT）。その下は `@mermaid-js/core`・`shared` だけ（MIT）。d3・DOMPurify などは入らない。rough.js は今の 4.6.6 のまま（`dependencies`） |
| 配布物の大きさ | 6 種で `out/app.js` と `out/mcp.cjs` がそれぞれ +2.2 MB（今は 1.36 MB・1.49 MB）。圧縮後は +0.56 MB ずつ（PR 1 で `mermaidEngine` を入口にした束で測り直した値）。11 種すべてで +2.56 MB（圧縮後 +0.68 MB）。`node_modules` は増えない（束ねて入れる。Mermaid は dagre と同じ `devDependencies`） |
| 起動時間 | 使うまで読まない（最初の Mermaid 図・エディタ・`mermaid` 操作のときに読む）。読み込み＋登録 約 65 ms、最初の 1 枚 約 25 ms、その後は 1 枚 2〜10 ms（Node でも、sandbox の画面でも同じ程度）。PR 1 の実測：束に入れると、使わなくても束を読む時間が 1 プロセスあたり約 +33 ms（Node 22、2.2 MB 分の解析）。PR 1 では `out/` に入らないので起動は変わらない（窓が出るまで 中央値 259 ms → 271 ms、8 回、差は揺れの内）。PR 2a の実測は 10 章の下 |
| どこで描くか | **`src/core/`（純粋）**。画面（renderer）と MCP サーバーが同じ関数を呼ぶ。main プロセスでは描かない |
| MCP（画面なし） | Node.js の中でそのまま描ける（文法の検査・大きさ・解除）。PNG は今までどおり `--konai-render` のアプリが描く |
| 文字の幅 | Mermaid に konai の幅の表（`core/textWidth.ts`）を測り方として渡す。画面でも MCP でも箱の大きさが 1 px も違わない（canvas では測らない） |
| CSP・sandbox | 今の CSP（`default-src 'self'`）と sandbox のまま動いた。`eval`・`new Function` なし |
| エラー | `MermaidError` に `line`・`column` がある。`message` は `Error at line 3, column 4: 理由` に、その行の写し・`Expected: …`・`Note at …` が続く複数行。使うのは 1 行目の理由だけ（`shortMessage`） |
| 気になる点 | 13.0.0 は 2026-12-16 に出たばかり（12 系とは作りが別物）。版を固定し、上げるときは 6 種の絵の検査で差を見る |

同期と非同期の継ぎ目：

- `applyOps`（`core/ops.ts`）と canvas の描画は同期。Mermaid の `render` は Promise。`renderSync` は種類が登録済みのときだけ動く（遅延登録のままだと `NOT_LOADED`）。
- 手順：MCP は `mermaid` 操作があれば `applyOps` の前に、画面はエディタを開く・Mermaid 図のあるファイルを開くときに、読み込みと登録（6 種とも先に）を済ませ、その後は `renderSync` だけを使う。
- 文が種類のほかに要るもの（文に書いたテーマなど）は、その文を渡して先に読む：`await loadMermaid([文…])` → `renderMermaid(文)`。読んでいない文は `not-loaded` で断る（エディタは入力のたびに `loadMermaid([文])` を待ってから描く）。
- ファイルを開いた直後は読み込みが間に合わないので、1 枚目は枠だけ描き、読み込み後に描き直す（`src/mermaidStore.ts`：画像の `imageStore` と同じ役。画面では枠が 1 コマ出てから読む。書き出しは `whenLoaded` で待つ。読み込みに失敗したら理由を枠に出し、次に待つときにやり直す）。
- 遅らせ方：`out/app.js`・`out/mcp.cjs` は 1 ファイルのまま、束の中の `import()` にする（読む量は増えるが、実行は最初に使うときまで遅れる）。起動時間が悪ければ別ファイルに分ける（PR 2a で測り、画面は 1 ファイルのままにした。10 章の下）。

12 系は DOM が要る（MCP では描けない）、依存が大きい、シーケンス図に手書き風が無い、ので選ばない。

## 3. 手書き風の統一（試作の結果）

方法：Mermaid が書いた SVG を読み（使われるのは `g`・`a`・`rect`・`path`・`line`・`circle`・`polygon`・`polyline`・`text`・`tspan` だけ（`title`・`desc` は描かない）、`transform` は `translate` だけ）、形を 1 つずつ rough.js で描き直す。文字は konai-font、線は要素の線の色と konai の太さ、塗りは明るい色だけ残してほかは紙の色（図の背景色。背景なしの書き出しでは白）、矢じりは塗りつぶしのまま、影は捨てる。描き直しは 1 枚 2〜10 ms。

| 種類 | 本体そのまま ／ 描き直し後 | 結果 |
|---|---|---|
| フローチャート | ![](images/mermaid-rebuild-flowchart.png) | ○ |
| シーケンス図 | ![](images/mermaid-rebuild-sequence.png) | ○（本体の手書き風が無い種類） |
| ER 図 | ![](images/mermaid-rebuild-er.png) | ○ |
| マインドマップ | ![](images/mermaid-rebuild-mindmap.png) | ○ |
| ステート図 | ![](images/mermaid-rebuild-state.png) | ○ |
| クラス図 | ![](images/mermaid-rebuild-class.png) | ○ |

- 段階 1 に入れる：上の描き直し（これがキャンバス・プレビュー・書き出しの唯一の描き方。本体の SVG を画像として貼る道は作らない）。
- 段階 2 に回す仕上げ：テーマの色、塗り方（斜線・えんぴつ）、細い線（表の仕切り）の太さ、文字の大きさ、行の一部だけの太字・斜体（段階 1 は 1 行を 1 つの文字として描き、行の全部がそうなら太字・斜体・下線にする）、文で書いた濃い塗り・線・文字の色（段階 1 は紙と線の色になる。明るい塗りは `#abc`・`rgb()`・`hsl()`・色名でも残る）、スタイルパネルからの変更。
- 本体の版を上げたとき、知らないタグ・属性が 6 種の SVG に出たら検査が落ちる（`tests/mermaidEngine.test.ts` の一覧）。
- 知らないタグが出たら（段階 3 の種類）：その形は描かずに警告に出す。種類ごと駄目なら、その種類は対応外として断る。
- 試作のコードは残さない（依存を足さないため）。描き直しの本体（約 130 行）は PR のコメントに付ける。

## 4. データの形と保存

```ts
interface MermaidElement extends ElementBase {
  type: 'mermaid';
  code: string;            // 元。最大 20,000 字（今の MAX_MERMAID_TEXT）
  kind?: 'flowchart' | 'sequence' | 'er' | 'mindmap' | 'state' | 'class';  // 文の 1 行目から本体が決める。どれでもなければ書かない
  naturalWidth: number;    // 等倍で描いた大きさ。width / naturalWidth が倍率
  naturalHeight: number;
}
```

- `x`・`y`・`width`・`height`・`angle`・`seed`・`opacity`・`groupIds`・`key` はほかの要素と同じ。大きさは縦横比を保つ。線の相手になれる（画像と同じく箱として）。
- 色：線・矢じり・文字は `strokeColor`（普通の図形と同じに変えられる。既定 `#1e1e1e`）。明るい塗りは線の色によらず残し、その上で読めない明るさの文字だけ既定の色で書く。
- 大きさ：どのつまみでも、グループの中でも、MCP の `update` でも縦横比を保つ（辺のつまみは向かいの辺の中央、グループは割り当ての中央）。
- 消しゴムは画像と同じく、縁を横切ったときだけ消す（上に描いたものを消せるように）。
- 描いた結果（線と文字の一覧）は保存しない。コード・seed・本体の版が同じなら同じ絵。メモリに覚えておき、コードが変わったら捨てる。
- 描く流れ：`core/mermaidEngine.ts`（文 → 本体の SVG・大きさ・エラー）→ `core/mermaidParts.ts`（SVG → 線と文字の一覧）→ `render.ts`（今の canvas／SVG 書き出しの口で描く）。PNG・SVG の書き出しは今の道のまま通る。
- 読み込み：`code` が読めない・種類が対応外・20,000 字を超えるときも要素は残し、枠と理由を描く（コードを失わない）。`code` が文字列でなければ捨てる。`x`・`y` が数でなければ 0（ほかの種類は捨てる）。大きさが無ければ `naturalWidth`・`naturalHeight`、それも無ければ 320×200。
- 箱の縦横比が描いた絵と違うとき（本体の版が変わったなど）は、比を保って箱の中央に収める。
- **古い版で開いたとき**：今の版（0.9.9 まで）は知らない `type` の要素を黙って捨てる。そのまま保存すると Mermaid 図が消える。ファイルの `version` は見ていないので、番号では止められない。何もしない（リリースノートに書く。11 章の 3）。

## 5. エディタ画面

- 1 つの窓（モーダル）。左がコード、右がプレビュー。上に種類のリスト（段階 1 は 6 種）。
- 入口：「…」メニュー「Mermaid 図…」（新規）、置いた図のダブルクリックと右クリック「Mermaid を編集…」。
- 種類を変えると見本コードを入れる。書きかけがあれば確認を 1 回。
- コード欄：行番号、元に戻す／やり直し（欄の中だけ）。エラーは行番号を赤くし、下に「3 行目: 理由」（理由は本体の英語のまま）。
- プレビュー：入力の 150 ms 後に描き直す（キャンバスと同じ描き方）。拡大・縮小・リセット。エラー中は最後に描けた図を薄く残す。
- ボタン：新規は「キャンバスに置く」（見えている範囲の中央）、既存は「更新」（左上と倍率を保つ）、「キャンセル」。エラー中は置く／更新を押せない。置く・更新は元に戻す 1 手。

## 6. MCP

- 置く・直す：`{op:"mermaid", text, key?, x?, y?}`。Mermaid 図要素を 1 つ作る。同じ `key` があればコードを置き換える（左上と倍率を保つ。`x`・`y` を書けば動かす）。`layout`・`theme`・`nodesep`・`ranksep`・`restyle` は受けない（向きは文に書く）。
- エラー：`mermaid: line 3, column 11: 理由`（本体の `message` の 1 行目から）で断り、何も置かない（apply_ops は今も全部か無しか）。対応外の種類は `mermaid: gantt is not drawn yet (flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram, classDiagram are)`。
- 取り出す：`describe` の要素に `{type:"mermaid", key, x, y, width, height, kind, text}`。`describe` の `mermaid: true` は無くす。
- 解除：`{op:"mermaid", key, release:true}`（7 章、11 章の 4）。
- `diagram`・図の型（`sequence`・`er`・`mindmap` ほか）の操作はそのまま残す。
- 説明文：今の Mermaid の 7 行を同じ行数以内で書き直す。`describe` の引数が 1 つ減る。検査で前より長くないことを見る。`mermaid` 操作から `theme` を外すので、`src/mcp/guide.ts` の文（theme の説明）も直す。

## 7. 解除

- 画面：右クリック「解除して図形にする…」→ 確認 1 回 → 元に戻す 1 手（Ctrl+Z で Mermaid 図に戻る）。MCP：確認なし、`undo` で戻る。
- 解除後、Mermaid の id を `key` にする（線は `from>to`）。図の中にもう同じ `key` があるときは `id-2` のように番号を付け、警告に出す。

| 種類 | 分解の方法 | 線のつながり |
|---|---|---|
| フローチャート | 今の変換（`core/mermaid.ts` → `diagram`）。図の左上に置く | 箱に付く |
| シーケンス図・ER 図・マインドマップ | 今の変換（`core/mermaidKinds.ts` → 図の型） | 型のとおり（ER は行に付く） |
| ステート図・クラス図 | 本体の SVG の印（`n:id`・`e:a>b`・`s:id`）から：箱 → 四角・楕円・自由図形、中の文字 → ラベル（クラスの欄は文字と仕切り線を箱とグループに）、線 → 通り道の点を持つ矢印、線の文字 → 線のラベル、入れ子の状態 → 枠 | 両端を `e:a>b` の箱に結ぶ。クラス図の白抜き三角・ひし形の矢じりは konai の三角になる（警告に出す） |

- 今の変換を使う 4 種は、並び方が konai の並べ方に変わり、倍率と回転は引き継がない。今の変換が読まない書き方は、今と同じく警告に出る。今の変換が断る書き方のときは、ステート図・クラス図と同じ方法（形・線・文字に分解）に落とす。
- ステート図・クラス図は見えていた位置・倍率・回転のまま分解する。

## 8. 旧機能の廃止

- 無くす：「Mermaid で編集」の欄、「文にない要素」、「Mermaid を取り込む…」の窓、`describe {mermaid:true}`、文と図を合わせるコード（`mermaidSync`・`mermaidPatch`・`mermaidFlow`・`mermaidKindText`・`mermaidPane`・`mermaidImport`）とその検査。
- 残す：`core/mermaid.ts`・`core/mermaidKinds.ts`（解除で使う）。
- 今までに置いた図：普通の図形のまま。何も変換しない（図の型の記録 `kinds` もそのまま）。

## 9. LLM 評価（作り直し前後）

- 今の仕組み（`eval/`）で、前 = main の `out/mcp.cjs`（`--server`）、後 = ブランチ。sonnet、各 3 回。
- 題材：今ある `from-mermaid`・`edit-flow`・`sequence`・`sequence-edit`・`er`・`mindmap` と、足す `state`・`class`・「置いた Mermaid 図を直す」・「解除して手直し」。
- 比べるもの：合格率、道具を呼んだ回数、時間、費用。
- 採点の直し：Mermaid 図要素は、コードを本体で読んだ id・線（`n:`・`e:`）を「箱・線」として数える（今の期待値をそのまま使える）。

## 10. 段階 1 の PR

| # | 内容 | 終わりの条件 |
|---|---|---|
| 1 | 依存を足す。`mermaidEngine`・`mermaidParts`（文 → 線と文字の一覧）。ライセンスの表 | 6 種の検査（大きさ・印・エラーの行・2 回描いて同じ）が通る。束の大きさと起動時間を前後で記録。画面は変わらない |
| 2a | 要素 `mermaid`：型・読み書き・描画・PNG／SVG 書き出し | 6 種を持つ見本ファイルが開けて、保存し直しても同じ。書き出しの smoke が通る |
| 2b | 当たり判定・線の相手・移動／大きさ／回転／複製 | 選ぶ・動かす・線を結ぶ・複製の検査と smoke が通る |
| 3 | エディタ画面と入口。旧「Mermaid で編集」の欄を外す | 置く → ダブルクリック → 更新、エラー表示、キャンセルの smoke が通る |
| 4 | MCP：`mermaid` 操作と `describe` の置き換え、説明文、`guide.ts`、`docs/mcp.md`。合わせ込みのコードを消す。LLM 評価の採点の直しと、今ある題材での前後比較 | mcp-check が通る。説明文が前より長くない。前後の表を PR に付け、合格率が前より下がらない |
| 5 | 解除（6 種、画面と MCP）。「Mermaid を取り込む…」の窓を外す | 種類ごとの検査（key・線が箱に付いてくる）と Ctrl+Z の smoke が通る |
| 6 | 足す評価の題材（`state`・`class`・直す・解除）とその結果、利用者向けの文書、版 | 結果の表を PR に付ける |

- PR 1 の大きさの測り方：この時点では束に入れる入口が無く、足したコードは tree-shake で落ちる。`mermaidEngine` を入口にした束を別に作って測る（`out/` の大きさは PR 2a で比べる）。
- PR 2a の束の実測（Linux、Node 22.21、Electron 45.8。順番を入れ替えながら画面は各 11 回、MCP は各 19 回の中央値）：

| | 前 | 後（1 ファイル） | 別ファイルに分けた場合 |
|---|---|---|---|
| `out/app.js` | 1.36 MB | 3.65 MB | 1.38 MB ＋ 部品 |
| アプリの起動（使えるまで） | 368 ms | 366 ms | 366 ms |
| `out/mcp.cjs` | 1.49 MB | 1.49 MB（Mermaid は入らない） | — |
| MCP の起動（最初の返事まで） | 215 ms | 217 ms | — |

- 画面は差が見えないので 1 ファイルのままにする。MCP は PR 4 で Mermaid が入る。試しに入れた束は 268 ms（約 +50 ms）だったので、分けるかは PR 4 で決める。
- 「Mermaid を取り込む…」の窓は PR 5 まで残す（Mermaid から普通の図形を作る道を main から無くさない）。PR 4 で、窓は `mermaid` 操作ではなく今の変換を直接呼ぶように変える。
- PR 4 と PR 5 の間は版を出さない（MCP に分解の道が無い間）。

## 11. 決まったこと（2026-12-31）

1. Mermaid 13.0.0 を使う。版は固定する（PM）。
2. 手書きの描き直し（基本）は段階 1 に入れる。色・塗り・太さの仕上げは段階 2（PM）。
3. 古い版で開いたときは何もしない。古い版では Mermaid 図が見えず、図に付いていた線の結び先も外れ、そこで保存すると消えることを、リリースノートに書く（オーナー）。
4. MCP の解除は `{op:"mermaid", key, release:true}`（PM）。
5. フローチャート・シーケンス図・ER 図・マインドマップの解除は今の変換を使う（並びは konai の並べ方になる）（PM）。
6. 「Mermaid を取り込む…」の窓も無くす（オーナー）。外すのは解除と同じ PR（PM）。
7. Mermaid 図の大きさは縦横比を保つ（PM）。
8. LLM 評価の前後比較（今ある題材）と採点の直しは、MCP を置き換える PR に入れる（PM）。
9. PR 2 は「型・読み書き・描画・書き出し」と「当たり判定・線の相手・変形」に分ける（PM）。
