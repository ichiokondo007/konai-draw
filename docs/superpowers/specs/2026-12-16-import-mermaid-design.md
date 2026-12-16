# Mermaid の取り込み 設計

STEP2（LLM から使える手書き風作図）の 5 番目。構想メモ `konai-draw-step2-ai.md` の A-3。これまで：自動レイアウト、`diagram` 操作と `key`、`render` の名札、形を増やす。

## 1. ねらい

LLM は Mermaid のフローチャートを書くのが得意で、大量に書き慣れている。`diagram` の JSON を一から組み立てるより、Mermaid で書いてもらうほうが、関係の書き間違いが少なく、短い。

**Mermaid の flowchart の文字をそのまま渡せば、konai-draw の手書き風の図になる入口を足す。** 中身は A-2 の `diagram` への変換だけにする（新しい作り方は持たない）。

```
flowchart LR
  user([User]) --> api[API]
  subgraph APP
    api --> db[(orders)]
  end
```

### 何のための機能か（オーナーの判断基準）

**LLM からの自動生成がよりよくなること。** そこから外れる作り込みはしない。利用者が手動で使う場面もあるので、画面からの入口は小さく用意する（画面は後で作り直す予定）。

### 成功の姿

- LLM が書いた普通の flowchart（箱・判断・DB・サブグラフ・ラベル付きの矢印）が、1 回の呼び出しで注意 0 の図になる。形・囲み枠・向きが Mermaid の意味どおりに出る。
- 取り込んだ後は、Mermaid の ID がそのまま `key` なので、「`api` を赤く」「`db` を消して」が今の操作で書ける。同じ Mermaid を直してもう一度渡すと、差分だけ直る。
- 読めない書き方があれば、何行目の何が読めないかが返り、LLM が直せる。黙って違う図にならない。

### やらないこと（この段階では）

- flowchart（`flowchart`・`graph`）以外の種類（シーケンス図・クラス図・ER 図・ガント・状態遷移・マインドマップなど）。構想メモ C-3 の領分。
- Mermaid の見た目の再現（テーマ・フォント・曲線の種類・ノードの位置）。位置は konai-draw の自動レイアウトが決める。
- konai-draw の図を Mermaid に書き出すこと。
- クリックの動作（`click`・`href`）、アイコン（`fa:` など）、画像、HTML、数式。
- Mermaid の公式のライブラリを同梱すること（5 章）。

### 失敗とみなすこと（動いても）

- 読めない行を黙って飛ばして、箱や線が足りない図ができる。
- 取り込みのために、`diagram` と違う作り方・違うデータができる（同じ内容の `diagram` と同じ図になること）。
- Mermaid の文字に入っている HTML やリンクが、そのまま実行・表示される（文字としてだけ扱う）。
- 既存製品の名称・アイコン・文言・コードの流用。

## 2. 入口

| 案 | 内容 | 評価 |
|---|---|---|
| **A（推奨）** | `apply_ops` の操作を 1 つ足す：`{ op: 'mermaid', text, layout?, x?, y? }` | `diagram` と同じ並びに置ける。全部か何もしないか・`expectedRevision`・`undo`・注意が今のまま効く。同じ呼び出しの中で、取り込んだ直後に `update` などを続けて書ける（`key` で指せる）。アプリの画面も同じ操作を使える。MCP のツールは 5 つのまま |
| B | MCP に新しいツール `import_mermaid(file, text)` | 名前で見つけやすい。ただし `apply_ops` と同じ仕組み（リビジョン・undo・注意）をもう 1 本持つことになり、取り込みとほかの操作を 1 回にまとめられない |
| C | `diagram` の入力に `mermaid: "…"` を足す | `nodes`・`edges` と同時に書かれたときの決まりが要り、分かりにくい |

**決めてほしいこと 1**：入口は A（`apply_ops` の `mermaid` 操作）でよいか。LLM が見つけやすいよう、サーバーの説明の先頭近くに「Mermaid で書けるなら `mermaid` 操作」と書く（7 章）。

### 操作の形（A の場合）

```
{ op: 'mermaid', text: 'flowchart LR\n  a[API] --> b[(DB)]', layout?: 'TB'|'LR'|'BT'|'RL'|'keep', nodesep?, ranksep?, x?, y? }
```

- `text`：Mermaid の文字（2 万字まで）。先頭と末尾の ``` ```mermaid ``` の囲みは、あれば外す（LLM が付けて渡すことが多い）。
- `layout`：省くと Mermaid の向き（`flowchart LR` の `LR`。`TD` は `TB`）。書けばそちらを使う。`keep` は `diagram` と同じ。
- ほかは `diagram` と同じ（`nodesep`・`ranksep`・`x`・`y`）。
- 中身：`core/mermaid.ts`（純粋・DOM なし）が文字を読んで `diagram` の内容（`nodes`・`edges`・`groups`・`layout`）に直し、`diagram` と同じ道（`applyDiagram`）に渡す。結果（`refs` の `key → ID`、注意）も `diagram` と同じ。読むときに無視したものは、注意（warnings）に `mermaid: line 7: click is ignored` のように足す。

## 3. 読める文法の範囲

### 3.1 読むもの

| 文法 | 例 | konai-draw では |
|---|---|---|
| 種類と向き | `flowchart TD`・`graph LR`（`TB`・`TD`・`BT`・`LR`・`RL`。省くと `TB`） | 自動レイアウトの向き（図に保存される） |
| 箱 | `id`、`id[文字]` | 四角。文字が無ければ ID を文字にする（Mermaid と同じ） |
| 文字 | `"引用符付き"`、`<br>`・`<br/>` は改行、`` "`markdown`" `` は記号を外した文字 | ラベル（HTML のタグは文字として外す） |
| 線 | `A --> B`、`A --- B`、`A -.-> B`、`A ==> B`、`A <--> B`、長さ違い（`---->`） | 矢印・線。点線は破線、太線は太い線、両矢印は両端に矢じり。長さは無視（位置はレイアウトが決める） |
| 線の文字 | `A -->|文字| B`、`A -- 文字 --> B`、`A -. 文字 .-> B`、`A == 文字 ==> B` | 線のラベル |
| 続き書き | `A --> B --> C`、`A & B --> C & D` | 線を 1 本ずつに展開 |
| サブグラフ | `subgraph id [題名]` … `end`（入れ子も） | 囲み枠（`groups`）。題名は枠のラベル。サブグラフへの線は、枠への線 |
| コメントなど | `%% …`、行末の `;`、空行、先頭の `---` の設定ブロック、`%%{ … }%%` | 読み飛ばす |

### 3.2 形の対応

| Mermaid | konai-draw の `shape` |
|---|---|
| `id[文字]`、`@{ shape: rect }` | `rectangle` |
| `id(文字)`、`@{ shape: rounded }` | `rectangle`（角丸） |
| `id([文字])`、`@{ shape: stadium }` | `pill` |
| `id[(文字)]`、`@{ shape: cyl }` | `cylinder` |
| `id((文字))`、`id(((文字)))`、`@{ shape: circle }` | `ellipse` |
| `id{文字}`、`@{ shape: diam }` | `diamond` |
| `id{{文字}}`、`@{ shape: hex }` | `hexagon` |
| `id[/文字/]`、`id[\文字\]`、`@{ shape: lean-r }`・`lean-l` | `parallelogram`（逆向きも同じ形） |
| `id[/文字\]`、`id[\文字/]`、`@{ shape: trap-b }`・`trap-t` | `trapezoid`（逆向きも同じ形） |
| `@{ shape: doc }` | `document` |
| `@{ shape: cloud }` | `cloud` |
| `id[[文字]]`（サブルーチン）、`id>文字]`（旗形）、そのほかの `@{ shape: … }` | `rectangle`（注意に「この形は四角にした」と出す） |

- `@{ shape: …, label: "…" }` は `shape` と `label` だけ読む（ほかの項目は無視して注意）。形の別名（`cylinder`・`database`・`document` など）の一覧は、実装時に Mermaid の文書で確かめて対応表に入れる。
- 人（`person`）は Mermaid の flowchart に無いので、取り込みでは出てこない（取り込んだ後に `update` の `set.shape` で変えられる）。

### 3.3 読まないもの

| 文法 | 扱い |
|---|---|
| `click`・`href`・`linkStyle`・`accTitle`・`accDescr`、サブグラフの中の `direction`、`~~~`（見えない線）、`--o`・`--x` の端の印（線としては読み、印は矢印にする） | **無視して、注意に出す**（図はできる。何行目の何を無視したかを返す） |
| `classDef`・`class`・`:::`・`style` | 3.4（色） |
| flowchart 以外の種類（`sequenceDiagram` など） | **全体を断る**：`mermaid: only flowchart / graph is read (this is a sequenceDiagram)` |
| どれにも当てはまらない行（かっこが閉じていない、知らない記号） | **全体を断る**：`mermaid: line 12: cannot read "…"`。何も作らない |

**私の判断**：知っているが対応しない書き方（`click` など）は無視して進め、**意味の分からない行は断る**。分からない行を飛ばすと、箱や線が欠けた図が黙ってできてしまう。断れば LLM は行番号を見て直せる。

### 3.4 色と線の種類

Mermaid では `style id fill:#f9f,stroke:#333` や `classDef`＋`class`／`:::名前` で色を付ける。LLM は役割ごとに `classDef` で色分けすることが多い。

| 案 | 内容 | 評価 |
|---|---|---|
| **A（推奨）** | `style`・`classDef`・`class`・`:::` の `fill`（背景）と `stroke`（線の色）だけ読む。色は `#rgb`・`#rrggbb` と基本の色名。`stroke-width`・`stroke-dasharray`・`color`（文字色）・そのほかは無視して注意 | LLM の色分けがそのまま伝わる。読むのは 2 項目だけで小さい |
| B | 色はすべて無視（注意に出す）。色は取り込んだ後に `update` で付ける | いちばん小さい。LLM が Mermaid に書いた色分けが消える |
| C | 線の太さ・破線・文字色まで読む | konai-draw に無い項目（文字色）があり、読める・読めないの境目が増える |

**決めてほしいこと 2**：色は A（`fill` と `stroke` だけ読む）でよいか。

## 4. `key` と 2 回目以降

- **箱の `key` は Mermaid の ID**（`api`・`db`）。サブグラフは `subgraph id [題名]` の `id`、題名だけのときは題名から作る（空白を `_` に。例：`subgraph Data Layer` → `Data_Layer`）。`key` に使えない文字（空白・`>`）を含む ID は断る。
- **線の `key`** は `diagram` と同じ `from>to`。同じ 2 つの間の 2 本目以降は `from>to#2`、`#3`（Mermaid は線に名前を付けないので、書いた順で決める）。
- **2 回目以降は `diagram` と同じ**：同じ `key` は書いた項目だけ直し、新しい `key` は足し、書かなかったものは触らない・消さない。位置は既定で並べ直し（`layout: 'keep'` で動かさない）。向きは Mermaid の向きで上書きされる。

**決めてほしいこと 3**：Mermaid から行を消して取り込み直したとき、図に残る要素をどうするか。
- A（推奨）：`diagram` と同じで、消さない（消すのは `delete`）。書き漏らしで図が消えない。LLM には「消すときは `delete`」と説明に書く。
- B：`replace: true` を付けたときだけ、今回の Mermaid に無い key 付きの箱・線・枠を消す。Mermaid を「正」として同期する使い方ができるが、Mermaid で作っていない key 付きの要素（`diagram` や手で付けたもの）も消える。

## 5. パーサー

| 案 | 内容 | 評価 |
|---|---|---|
| **A（推奨）** | 自作の小さなパーサー（`core/mermaid.ts`）。3 章の範囲だけを、行ごとに読む | 小さい（数百行）。DOM なし・同期・依存なしで `core/` に置ける。読めない行を行番号付きで返せる。既存製品のコードは使わず、公開されている文法の説明だけを見て書く |
| B | Mermaid の公式のライブラリ（`mermaid` 12.4.1、MIT）を同梱して、その解析結果を使う | 文法を全部読める。ただしパッケージは約 130MB（展開後）で依存が 22 個（d3・cytoscape・katex・elkjs など）、描画のためのライブラリでブラウザの DOM を前提にしている。Node だけで動く MCP サーバー（`out/mcp.cjs`）に入れにくく、アプリも重くなる。flowchart の解析だけを取り出す公開の口は、2026-12-16 時点の npm の情報からは確認できていない（`@mermaid-js/parser` 2.0.1 は別の種類の図のための部品） |

**決めてほしいこと 4**：パーサーは A（自作の小さなもの）でよいか。B を選ぶ場合は、実装の前に、flowchart の解析だけを DOM なしで使えるかを確かめる必要がある。

## 6. アプリの画面（小さく）

利用者が Mermaid を手で貼って使う場面のための入口。画面は後で作り直す予定なので、今の画面に合わせて最小限にする。

| 案 | 内容 | 評価 |
|---|---|---|
| **A（推奨）** | 「…」メニューに「Mermaid を取り込む」。小さな窓に文字を貼る欄と「取り込む」ボタン。押すと `mermaid` 操作を当て、今見えている所の中央あたりに置く。読めないときは窓の中に理由（何行目）を出す。元に戻す 1 回で消える | 小さい（窓 1 つ）。操作は MCP と同じものを使うので、画面を作り直しても中身は残る |
| B | 画面には作らない（MCP からだけ） | いちばん小さい。利用者は手で使えない |
| C | A に加えて、Mermaid らしい文字（`flowchart`・`graph` で始まる）を貼り付けたら取り込むか聞く | 便利だが、普通の文字の貼り付けと紛れる。作り直す予定の画面に判定を足すことになる |

**決めてほしいこと 5**：画面の入口は A（メニュー＋小さな窓）でよいか。

- 窓の文言・見た目は自前（既存製品のものは使わない）。窓のしくみは今の「表のデータ」の窓と同じ部品を使う。
- アプリでは図に `key` が付く（人には見えない）。同じ Mermaid をもう一度取り込むと、2 つ目はできず、同じ箱が更新される（4 章）。別の図として足したいときは ID を変える — これを窓に 1 行書く。

## 7. MCP の説明

- サーバーの説明の先頭近く（`diagram` の前）に足す：

```
If you can write it as a Mermaid flowchart, send the Mermaid: {op:"mermaid", text:"flowchart LR\n  a[API] --> b[(DB)]"}.
Read: flowchart/graph with TB|TD|BT|LR|RL; nodes id[text] id(text) id([text]) id[(text)] id((text)) id{text} id{{text}}
id[/text/] id[/text\] and id@{shape: cyl|doc|cloud|hex|…, label: "…"}; links --> --- -.-> ==> <--> with |text| or
-- text -->, chains and &; subgraph … end (a frame); style / classDef fill and stroke. Each Mermaid id becomes the
element's key, so later operations name it ({op:"update", id:"api", …}); sending the Mermaid again changes what it names
and deletes nothing (use delete). Other diagram kinds, and lines that cannot be read, are refused with the line number;
click, linkStyle and the like are left out and listed in warnings. For anything Mermaid cannot say (icons, tables,
notes, exact sides), use diagram and the other operations.
```

- `diagram` の説明は今のまま。どちらを使うかは「Mermaid で書けるなら `mermaid`、アイコン・人の形・細かい指定が要るなら `diagram`」。

## 8. ほかの機能との関係

| 機能 | 扱い |
|---|---|
| `diagram`・`key`・自動レイアウト・向きの保存 | そのまま使う（`mermaid` は `diagram` の内容を作るだけ） |
| 形 | 3.2 の対応表。`core/shapes.ts` の名前を使う |
| 囲み枠 | サブグラフ → `groups`。入れ子・枠への線は `diagram` と同じ |
| `render`・名札・`describe` | 変更なし（取り込んだ要素は普通の要素） |
| ファイル形式 | 変更なし（Mermaid の文字は保存しない。保存されるのは図だけ） |
| 依存 | 増やさない（5 章が A の場合） |

## 9. テスト

- `tests/mermaid.test.ts`（新規）。読んだ結果（`diagram` の内容）を、期待する `nodes`・`edges`・`groups`・向きと比べる。代表的な例：
  1. いちばん小さい図：`graph TD; A-->B`。
  2. 形すべて（3.2 の表の各行）と、文字の書き方（引用符・`<br>`・日本語・かっこを含む文字）。
  3. 線すべて（矢印・線・点線・太線・両矢印・長さ違い）と、ラベルの 4 つの書き方。
  4. 続き書き：`A --> B --> C`、`A & B --> C & D`、1 行に箱の定義と線が混ざる書き方。
  5. サブグラフ：題名付き・ID 付き・入れ子・サブグラフへの線・サブグラフの中で定義した箱を外から線でつなぐ。
  6. 色：`style`・`classDef`＋`class`・`:::`。
  7. LLM が書きがちな実例を 3 つ（Web の 3 層構成、注文の承認フロー、CI のパイプライン）。それぞれ `mermaid` 操作で注意 0 の図になり、同じ内容を `diagram` で書いたものと同じ図になる。
  8. 読まないもの：`click`・`linkStyle` などは注意に出て図はできる。`sequenceDiagram`・閉じていないかっこ・知らない記号は、行番号付きで断られ、何も作られない。``` ```mermaid ``` の囲みは外れる。
- `tests/ops.test.ts`：`mermaid` 操作（`key` が Mermaid の ID、2 回目で差分だけ直る、`layout` の上書き、向きが返る、同じ Mermaid をもう一度当てても何も変わらない、後の操作から `key` で指せる、2 万字を超えると断る）。
- `tests/mcp.test.ts`・`npm run mcp-check`：`apply_ops` に `mermaid` → 注意 0、`describe` に `key`、`undo` で戻る。
- 画面テスト（6 章が A の場合）：メニューから窓が開く、貼って「取り込む」で図ができる、元に戻す 1 回で消える、読めない文字では窓に理由が出て何も作られない。
- 見本の画像（例 7 の 3 つ）を作り、オーナーが目で確かめる。

## 10. 完了の条件

- 例 7 の 3 つの Mermaid が、1 回の呼び出しで注意 0 の図になる（形・囲み枠・向き・色が出る）。
- 取り込んだ後、Mermaid の ID で `update`・`delete` ができ、直した Mermaid をもう一度渡すと差分だけ直る。
- 読めない Mermaid は行番号付きで断られる。
- 既存のユニット・画面・パッケージのテストがすべて通る。README・architecture・MCP の説明を更新。

## 11. オーナーに決めてほしいこと（まとめ）

どれも推奨は A。「LLM からの自動生成がよりよくなること」から外れなければ推奨で進めてよい、とのことなので、異論が無ければこのまま計画に進める。

1. 入口：**A**（`apply_ops` の `mermaid` 操作）／B（新しい MCP ツール `import_mermaid`）／C（`diagram` の入力の 1 つ）。
2. 色：**A**（`style`・`classDef` の `fill` と `stroke` だけ読む）／B（色はすべて無視）／C（太さ・破線・文字色まで）。
3. 取り込み直しで消えた行：**A**（消さない。`diagram` と同じ）／B（`replace: true` のときだけ消す）。
4. パーサー：**A**（自作の小さなパーサー。依存を増やさない）／B（Mermaid の公式ライブラリを同梱）。
5. アプリの画面：**A**（「…」メニューに「Mermaid を取り込む」＋小さな窓）／B（作らない）／C（貼り付けの自動判定も）。

## 12. builder に任せること

- パーサーの作り（行の分け方・トークンの切り方）、`@{ shape: … }` の別名の一覧、色名の一覧、注意と断りの文面、文字数の上限、窓の見た目と文言の細部、サブグラフの題名から `key` を作る細かい決まり、線の太さ・破線の対応する値。
