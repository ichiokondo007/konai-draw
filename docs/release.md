# リリースの手順

[konai-draw](../README.md) · [開発ガイド](development.md) · [起動とパッケージ作成](getting-started.md) · [受け入れ確認の手順](acceptance.md)

配布物（Windows のインストーラーとポータブル版、Linux の AppImage）は、GitHub Actions の `release` ワークフロー（`.github/workflows/release.yml`）が作ります。手元でコンパイルする必要はありません。

1.0.0 より前の版はすべてベータ（GitHub では Pre-release）です。版は 0.9.x で進め、公開時に 1.0.0 にします。

## 流れ

1. **版を上げる** — 作業ブランチで `npm version <新しい版> --no-git-tag-version`（例 `npm version 0.9.6 --no-git-tag-version`）。`package.json` と `package-lock.json` の版が変わります。タグはまだ打ちません。文書に直書きしている版（配布物のファイル名の例、`docs/architecture.md` の「対象バージョン」）も同じ PR で直します。`git grep -n '<前の版>' -- README.md docs ':!docs/superpowers' ':!docs/evaluation'` で探せます（調査の記録など、その版のときの話は直しません。テストの中の版は見本の値なので、そのままです）。受け入れ確認の手順の「今の版で分かっている動き」も、この版に合わせます。
2. **PR を作る** — main 向けの PR にします。`package.json` が変わるので、PR の上でも `release` ワークフローが動き、両 OS で配布物ができて起動することを確かめます（リリースは作りません）。
3. **マージする** — PR のチェックが通ったら main にマージします。
4. **タグを打つ** — マージ後の **main のコミットを指定して** `v<版>` のタグを打ち、そのタグだけを push します。

   ```bash
   git fetch origin
   git tag v0.9.6 origin/main
   git push origin v0.9.6
   ```

   - `git tag v<版>` だけだと、今いるブランチの先頭に打たれます。作業ブランチにいると main に無いコミットを指し、ワークフローが「タグのコミットが main に入っていること」で止まります。`origin/main` と書けば、どのブランチにいても main の先頭に打てます（スカッシュでマージした PR のブランチのコミットは、main のコミットとは別のものです）。
   - 打つ前に `git show origin/main:package.json | grep '"version"'` で、main の版が打つタグと同じことを見ます（違うタグを打っても、ワークフローが止まります）。
   - `git push --tags` は使いません。手元にあるほかのタグ（試しに打ったもの、消したはずのもの）もまとめて送られます。

5. **CI が下書きを作る** — タグの push で `release` ワークフローが動き、GitHub Release の**下書き**に配布物を付けます。1.0.0 より前は Pre-release の印が付きます。説明文は GitHub が PR の題から自動で作ります（`--generate-notes`）。変更履歴のファイルは持っていません（この説明文は、公開の前に 7 で書き直します）。下書きは公開されず、リポジトリに書き込める人にだけ見えます。
6. **両 OS で受け入れ確認をする** — [Releases](https://github.com/ichiokondo007/konai-draw/releases) の下書きから、Windows と Linux でファイルをダウンロードして、[受け入れ確認の手順](acceptance.md) を通します。0.9.x の版では、その版の短い確認だけを行います（0.9.6 は Linux・Windows とも 10〜15 分）。全項目の確認（Linux 20〜25 分、Windows 25〜30 分）は、1.0 の候補で行います。
7. **説明文を書き直して、公開する** — 下書きの説明文は、前のリリースから後の PR の題を並べただけのものです（開発者向けの言い回しで、テストや文書だけの PR も入ります）。下書きの「Edit」で、**利用者向けに書き直します**：利用者に見える変更だけを、短く、ふつうの言葉で。直したもの・変わったもの・分かっている制限（未署名、自動更新なし）を分けると読みやすくなります。PR の一覧は、残すなら下にまとめます。問題がなければ「Publish release」を押します。公開は人が行います。CI は公開しません。

## できるファイル

| ファイル | 中身 |
| --- | --- |
| `konai-draw-<版>-windows-x64-setup.exe` | Windows のインストーラー（インストール先を選べます） |
| `konai-draw-<版>-windows-x64-portable.exe` | Windows のポータブル版（インストール不要） |
| `konai-draw-<版>-linux-x86_64.AppImage` | Linux の AppImage |
| `SHA256SUMS.txt` | 上の 3 つの SHA-256（下書きにだけ付きます） |

## ワークフローが確かめること

- タグ（`v0.9.6`）と `package.json` の版（`0.9.6`）が同じこと。違えば失敗し、何も作りません。
- タグのコミットが main に入っていること。
- 配布物が起動すること（`npm run check-package`）。Windows は `dist\win-unpacked` を、Linux は AppImage そのもの（`npm run check-package -- --appimage`）を、画面を出さずに起動して、同梱物・フォント・MCP サーバーを確かめます。
- Windows のインストーラーが `.konai` を konai-draw に紐づけること（`npm run check-installer`。`installer` というジョブ）。配布物ができた後に、別のジョブで動きます。**このジョブが失敗しても、配布物と下書きはできます**（下書きを作るジョブは、これを待ちません）。失敗すると、実行の全体が赤くなります：タグを打った後は、下書きができていても、Actions の実行が緑かどうかを見てください。赤ければ、`installer` のログを読みます（インストール → 登録の読み取り → 登録を通して図を開く → アンインストール、のどこで落ちたか）。CI の機械の都合で落ちることもあるので、まず「Re-run failed jobs」でやり直します。
- 同じタグの下書きがもうあれば、ファイルを置き換えます。公開済みのリリースは書き換えません（失敗します）。

## リリースを作らずに通しで試す

タグを打たずに、ブランチの上で配布物だけ作れます。リリースは作られず、ファイルは実行結果の Artifacts に 14 日間残ります。

```bash
gh workflow run release.yml --ref <ブランチ>
gh run list --workflow release.yml --limit 1   # run の番号を見る
gh run watch <run の番号>                       # 終わるまで待つ
gh run download <run の番号>                    # 配布物を手元に落とす
```

`release.yml`・`scripts/check-package.mjs`・`scripts/check-installer.mjs`・`package.json`・`package-lock.json` を変える PR では、同じものが自動で動きます。

## 受け入れ確認

手順は [受け入れ確認の手順](acceptance.md) にあります。準備（ダウンロードとチェックサム）、その版で変わった所だけの短い確認（0.9.x の版はこれだけ）、全項目の確認（1.0 の候補で行うもの）として共通の確認、OS ごとの確認、AI 連携の決まったシナリオ、公開してよい条件と、だめだったときの伝え方を、チェックボックスで並べています。

- 配布物を落とす所は、下書き（タグを打ったとき）か、実行結果の Artifacts（上の「リリースを作らずに通しで試す」）です。Artifacts には `SHA256SUMS.txt` が無いので、手順の P2 は飛ばします。`gh run download` は Artifact の名前のフォルダ（`konai-draw-<版>-linux/` など）の中にファイルを置くので、`konai-acceptance` の直下に移してから始めます。`gh` で落とした exe では、Windows の警告（手順の W1・W4）が出ないことがあります。
- 未署名なので、Windows では初回に警告（SmartScreen）が出ます。Linux で起動しないときは fuse 2 を入れます（[起動とパッケージ作成](getting-started.md)）。
- **入れたものがどのビルドかを見る** — ツールバー右端の「…」メニューのいちばん下に、版とビルドが `バージョン 0.9.6 (a3b2a9b, 2026-12-27)` の形で出ます（版、コミットの短い ID、ビルドした日）。押すと `konai-draw 0.9.6 (a3b2a9b, 2026-12-27T03:14:15Z)` の形（時刻は UTC）でコピーされるので、不具合の報告に貼れます。同じ版のままでも、コミットが変わればここが変わります。同じコミットを同じ日に作り直したものは、表示は同じで、コピーされる時刻だけが違います。メニューの「ヘルプ」→「konai-draw について」にも同じ版とビルドが出ます（「バージョンをコピー」でコピー）。タグから作った配布物では、コミットはタグのコミットです。PR の配布物では、その PR のブランチの最後のコミットです（中身は、そのコミットを main に取り込んだ結果です）。手元で未コミットの変更があるままビルドしたものは `a3b2a9b-dirty` になります。

## やり直すとき

- **下書きの中身を作り直す**（同じコミットのまま）— Actions の該当の実行で「Re-run all jobs」。下書きのファイルが置き換わります。
- **直しが要る** — 下書きとタグを消し、直しを PR で main に入れてから、タグを打ち直します。公開前なら同じ版のままで構いません。

  ```bash
  gh release delete v0.9.6 --yes          # 下書きを消す
  git push origin --delete v0.9.6         # リモートのタグを消す
  git tag -d v0.9.6                       # 手元のタグを消す
  ```

- **出さずに版を上げた**（前の版の下書きを公開しないまま、次の版にした）— 前の版の下書きが Releases に残り、次の版の下書きと並びます。前の版の下書きを消すのは、**オーナーに確かめてから**にします（`gh release delete v<前の版> --yes`）。前の版のタグは残します（main のコミットを指していて、害はありません）。
- **公開したあと**に直すときは、版を上げて最初からやります。公開済みのタグは動かしません。

## まだやっていないこと

- **コード署名** — していません。Windows では SmartScreen の警告が出ます。
- **自動更新** — ありません。新しい版は Releases から入れ直します。
