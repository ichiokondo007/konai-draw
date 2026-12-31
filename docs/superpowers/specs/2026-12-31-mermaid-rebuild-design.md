# Mermaid の作り直し 段階 1 設計（issue #45）

要件はオーナーの要件整理（v0.2、2026-12-29）。ここには決めたことと、その根拠の実測だけを書く。

## 1. 結論

- **Mermaid 本体は 13.0.0 を使う**（`@mermaid-js/mermaid-base` ＋ 種類ごとのパッケージ。版は固定）。13 は画面（DOM）なしで描けるので、アプリの画面・MCP サーバー（Node.js）・テストのどこでも同じコードで同じ図になる。
- **手書き風は「本体の SVG を rough.js で描き直す」で 6 種とも成立した**（試作、3 章）。代わりの案が要る種類は無かった。
- Mermaid 図は **コードを持つ 1 つの要素**（`type: "mermaid"`）。描いた結果は保存しない（コードから毎回同じ図になる）。

## 2. 依存を足す影響（実測、Linux x64、Node 22.21 / Electron 45.8）

| 項目 | 結果 |
|---|---|
| 足すもの | `@mermaid-js/mermaid-base`・`diagram-flowchart`・`-sequence`・`-er`・`-mindmap`・`-state`・`-class`（すべて 13.0.0、MIT）。その下は `@mermaid-js/core`・`shared` だけ（MIT）。d3・DOMPurify などは入らない。rough.js は今の 4.6.6 のまま |
| 配布物の大きさ | 6 種で `out/app.js` と `out/mcp.cjs` がそれぞれ +2.1 MB（今は 1.36 MB・1.49 MB）。圧縮後は +0.55 MB ずつ。11 種すべてで +2.56 MB（圧縮後 +0.68 MB）。`node_modules` は増えない（今の rough.js・dagre と同じく束ねて入れる。`devDependencies`） |
| 起動時間 | 使うまで読まない（最初の Mermaid 図・エディタ・`mermaid` 操作のときに読む）。読み込み＋登録 約 65 ms、最初の 1 枚 約 25 ms、その後は 1 枚 2〜10 ms（Node でも、sandbox の画面でも同じ程度）。アプリの起動そのものの時間は未測定（PR 1 で smoke の起動時間を前後で比べる） |
| どこで描くか | **`src/core/`（純粋）**。画面（renderer）と MCP サーバーが同じ関数を呼ぶ。main プロセスでは描かない |
| MCP（画面なし） | Node.js の中でそのまま描ける（文法の検査・大きさ・解除）。PNG は今までどおり `--konai-render` のアプリが描く |
| 文字の幅 | Mermaid に konai の幅の表（`core/textWidth.ts`）を測り方として渡す。画面でも MCP でも箱の大きさが 1 px も違わない（canvas では測らない） |
| CSP・sandbox | 今の CSP（`default-src 'self'`）と sandbox のまま動いた。`eval`・`new Function` なし |
| エラー | `MermaidError` に `line`・`column`・短い理由がある（例：`line 3, column 11: Expected label text or ']'`） |
| 気になる点 | 13.0.0 は 2026-12-16 に出たばかり（12 系とは作りが別物）。版を固定し、上げるときは 6 種の絵の検査で差を見る |

12 系は DOM が要る（MCP では描けない）、依存が大きい、シーケンス図に手書き風が無い、ので選ばない。

## 3. 手書き風の統一（試作の結果）

方法：Mermaid が書いた SVG を読み（使われるのは `g`・`rect`・`path`・`line`・`circle`・`polygon`・`text`・`tspan` の 8 つだけ、`transform` は `translate` だけ）、形を 1 つずつ rough.js で描き直す。文字は konai-font、線は konai の線の色と太さ、塗りは明るい色だけ残してほかは紙の色、矢じりは塗りつぶしのまま、影は捨てる。描き直しは 1 枚 2〜10 ms。

| 種類 | 本体そのまま ／ 描き直し後 | 結果 |
|---|---|---|
| フローチャート | ![](images/mermaid-rebuild-flowchart.png) | ○ |
| シーケンス図 | ![](images/mermaid-rebuild-sequence.png) | ○（本体の手書き風が無い種類） |
| ER 図 | ![](images/mermaid-rebuild-er.png) | ○ |
| マインドマップ | ![](images/mermaid-rebuild-mindmap.png) | ○ |
| ステート図 | ![](images/mermaid-rebuild-state.png) | ○ |
| クラス図 | ![](images/mermaid-rebuild-class.png) | ○ |

- 段階 1 に入れる：上の描き直し（これがキャンバス・プレビュー・書き出しの唯一の描き方。本体の SVG を画像として貼る道は作らない）。
- 段階 2 に回す仕上げ：テーマの色、塗り方（斜線・えんぴつ）、細い線（表の仕切り）の太さ、文字の大きさ、スタイルパネルからの変更。
- 知らないタグが出たら（段階 3 の種類）：その形は描かずに警告に出す。種類ごと駄目なら、その種類は対応外として断る。
- 試作のコードは残さない（依存を足さないため）。描き直しの本体（約 130 行）は PR のコメントに付ける。

## 4. データの形と保存

```ts
interface MermaidElement extends ElementBase {
  type: 'mermaid';
  code: string;            // 元。最大 20,000 字（今の MAX_MERMAID_TEXT）
  kind: 'flowchart' | 'sequence' | 'er' | 'mindmap' | 'state' | 'class';  // 文の 1 行目から本体が決める
  naturalWidth: number;    // 等倍で描いた大きさ。width / naturalWidth が倍率
  naturalHeight: number;
}
```

- `x`・`y`・`width`・`height`・`angle`・`seed`・`opacity`・`groupIds`・`key` はほかの要素と同じ。大きさは縦横比を保つ。線の相手になれる（画像と同じく箱として）。
- 描いた結果（線と文字の一覧）は保存しない。コード・seed・本体の版が同じなら同じ絵。メモリに覚えておき、コードが変わったら捨てる。
- 描く流れ：`core/mermaidEngine.ts`（文 → 本体の SVG・大きさ・エラー）→ `core/mermaidParts.ts`（SVG → 線と文字の一覧）→ `render.ts`（今の canvas／SVG 書き出しの口で描く）。PNG・SVG の書き出しは今の道のまま通る。
- 読み込み：`code` が読めない・種類が対応外でも要素は残し、枠と理由を描く（コードを失わない）。
- **古い版で開いたとき**：今の版（0.9.9 まで）は知らない `type` の要素を黙って捨てる。そのまま保存すると Mermaid 図が消える。ファイルの `version` は見ていないので、番号では止められない。→ 7 章の決めごと 3。

## 5. エディタ画面

- 1 つの窓（モーダル）。左がコード、右がプレビュー。上に種類のリスト（段階 1 は 6 種）。
- 入口：「…」メニュー「Mermaid 図…」（新規）、置いた図のダブルクリックと右クリック「Mermaid を編集…」。
- 種類を変えると見本コードを入れる。書きかけがあれば確認を 1 回。
- コード欄：行番号、元に戻す／やり直し（欄の中だけ）。エラーは行番号を赤くし、下に「3 行目: 理由」（理由は本体の英語のまま）。
- プレビュー：入力の 150 ms 後に描き直す（キャンバスと同じ描き方）。拡大・縮小・リセット。エラー中は最後に描けた図を薄く残す。
- ボタン：新規は「キャンバスに置く」（見えている範囲の中央）、既存は「更新」（左上と倍率を保つ）、「キャンセル」。エラー中は置く／更新を押せない。置く・更新は元に戻す 1 手。

## 6. MCP

- 置く・直す：`{op:"mermaid", text, key?, x?, y?}`。Mermaid 図要素を 1 つ作る。同じ `key` があればコードを置き換える（左上と倍率を保つ。`x`・`y` を書けば動かす）。`layout`・`theme`・`nodesep`・`ranksep`・`restyle` は受けない（向きは文に書く）。
- エラー：`mermaid: line 3, column 11: 理由` で断り、何も置かない（apply_ops は今も全部か無しか）。対応外の種類は `mermaid: gantt is not drawn yet (flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram, classDiagram are)`。
- 取り出す：`describe` の要素に `{type:"mermaid", key, x, y, width, height, kind, text}`。`describe` の `mermaid: true` は無くす。
- 解除：`{op:"mermaid", key, release:true}`（7 章の決めごと 4）。
- `diagram`・図の型（`sequence`・`er`・`mindmap` ほか）の操作はそのまま残す。
- 説明文：今の Mermaid の 7 行を同じ行数以内で書き直す。`describe` の引数が 1 つ減る。検査で前より長くないことを見る。

## 7. 解除

- 画面：右クリック「解除して図形にする…」→ 確認 1 回 → 元に戻す 1 手（Ctrl+Z で Mermaid 図に戻る）。MCP：確認なし、`undo` で戻る。
- 解除後、Mermaid の id を `key` にする（線は `from>to`）。図の中にもう同じ `key` があるときは `id-2` のように番号を付け、警告に出す。

| 種類 | 分解の方法 | 線のつながり |
|---|---|---|
| フローチャート | 今の変換（`core/mermaid.ts` → `diagram`）。図の左上に置く | 箱に付く |
| シーケンス図・ER 図・マインドマップ | 今の変換（`core/mermaidKinds.ts` → 図の型） | 型のとおり（ER は行に付く） |
| ステート図・クラス図 | 本体の SVG の印（`n:id`・`e:a>b`・`s:id`）から：箱 → 四角・楕円・自由図形、中の文字 → ラベル（クラスの欄は文字と仕切り線を箱とグループに）、線 → 通り道の点を持つ矢印、線の文字 → 線のラベル、入れ子の状態 → 枠 | 両端を `e:a>b` の箱に結ぶ。クラス図の白抜き三角・ひし形の矢じりは konai の三角になる（警告に出す） |

- 今の変換を使う 4 種は、並び方が konai の並べ方に変わり、倍率と回転は引き継がない。今の変換が読まない書き方は、今と同じく警告に出る。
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
| 2 | 要素 `mermaid`：型・読み書き・描画・当たり判定・線の相手・移動／大きさ／回転／複製・PNG／SVG 書き出し | 6 種を持つ見本ファイルが開けて、保存し直しても同じ。書き出しの smoke が通る |
| 3 | エディタ画面と入口。旧の欄と取り込み窓を外す | 置く → ダブルクリック → 更新、エラー表示、キャンセルの smoke が通る |
| 4 | MCP：`mermaid` 操作と `describe` の置き換え、説明文、`docs/mcp.md`。合わせ込みのコードを消す | mcp-check が通る。説明文が前より長くない |
| 5 | 解除（6 種、画面と MCP） | 種類ごとの検査（key・線が箱に付いてくる）と Ctrl+Z の smoke が通る |
| 6 | LLM 評価の題材と採点、前後の結果、利用者向けの文書、版 | 前後の表を PR に付ける。合格率が前より下がらない |

## 11. 決めてほしいこと

1. **Mermaid 13.0.0（出て 2 週間）を使う。** おすすめ：使う（版を固定）。MCP で描けるのは 13 だけ。代わり：12 系（MCP では文法の検査も大きさも出せず、画面なしのアプリを毎回起動することになる）。
2. **手書きの描き直し（基本）を段階 1 に入れる。** おすすめ：入れる（描き方を 1 つにできる）。段階 2 は色・塗り・太さの仕上げ。
3. **古い版で開いたときの扱い。** (A) 何もしない：古い版では Mermaid 図が見えず、そこで保存すると消える。(B) 要素を画像として保存し（描き直した SVG をファイルに入れる）、コードを別の欄に持つ：古い版でも絵は見える（文字は別のフォント、編集は不可、保存するとコードは消える）。ファイルが 1 図あたり 10〜30 KB 増え、作りが増える。おすすめ：**A**（公開前の 0.9 系。リリースノートに書く）。
4. **MCP の解除の書き方。** (A) `{op:"mermaid", key, release:true}`、(B) `{op:"update", id, set:{release:true}}`。おすすめ：**A**（Mermaid のことが 1 つの操作にまとまり、説明文が 1 行で済む）。
5. **4 種の解除は今の変換を使う（並びが変わる）。** 要件どおり。見えていた並びのまま分解したいなら、6 種ともステート図・クラス図と同じ方法にできる（箱の形の対応は今の変換より粗くなる）。おすすめ：要件どおり。
6. **「Mermaid を取り込む…」も無くす。** おすすめ：無くす（置く → 解除で同じことができる）。
