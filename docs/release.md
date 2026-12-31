# リリースの手順

[konai-draw](../README.md) · [開発ガイド](development.md) · [起動とパッケージ作成](getting-started.md) · [受け入れ確認の手順](acceptance.md)

配布物（Windows のインストーラーとポータブル版、Linux の AppImage）は、GitHub Actions の `release` ワークフロー（`.github/workflows/release.yml`）が作ります。1.0.0 より前の版はすべてベータ（GitHub では Pre-release）で、0.9.x で進めます。

## 流れ

1. **版を上げる** — 作業ブランチで `npm version <新しい版> --no-git-tag-version`（タグは打たない）。文書に直書きしている版も同じ PR で直します：`git grep -n '<前の版>' -- README.md docs ':!docs/superpowers' ':!docs/evaluation'`（その版のときの記録と、テストの中の版は直しません）。[受け入れ確認の手順](acceptance.md) の「この版で足す確認」も書き替えます。
2. **PR を作る** — main 向け。`package.json` が変わるので、PR の上でも `release` ワークフローが動き、両 OS で配布物ができて起動することを確かめます（リリースは作りません）。
3. **マージする** — PR のチェックが通ったら main にマージします。
4. **タグを打つ** — main のコミットを指定して打ち、そのタグだけを push します。

   ```bash
   git fetch origin
   git show origin/main:package.json | grep '"version"'   # 打つタグと同じ版か
   git tag v0.9.10 origin/main
   git push origin v0.9.10
   ```

   `origin/main` を省くと今いるブランチの先頭に打たれ、ワークフローが止まります。`git push --tags` は、手元のほかのタグも送るので使いません。

5. **CI が下書きを作る** — タグの push で、GitHub Release の**下書き**に配布物が付きます（1.0.0 より前は Pre-release の印）。下書きは、リポジトリに書き込める人にだけ見えます。Actions の実行が緑かも見ます（下の「ワークフローが確かめること」）。
6. **両 OS で受け入れ確認をする** — [Releases](https://github.com/ichiokondo007/konai-draw/releases) の下書きから落として、[受け入れ確認の手順](acceptance.md) を通します。
7. **説明文を書き直して、公開する** — 下書きの説明文は PR の題を並べただけ（`--generate-notes`。変更履歴のファイルはありません）なので、「Edit」で利用者向けに書き直します：利用者に見える変更だけを、直したもの・変わったもの・分かっている制限（未署名、自動更新なし）に分けて、短く。「Publish release」は、オーナーの受け入れ確認が OK になった後に、人が押します。CI は公開しません。

## できるファイル

`konai-draw-<版>-windows-x64-setup.exe`（インストーラー。インストール先を選べます）、`konai-draw-<版>-windows-x64-portable.exe`（インストール不要）、`konai-draw-<版>-linux-x86_64.AppImage`、`SHA256SUMS.txt`（上の 3 つの SHA-256。下書きにだけ付きます）。

## ワークフローが確かめること

- タグと `package.json` の版が同じこと、タグのコミットが main に入っていること。違えば失敗し、何も作りません。
- 配布物が、画面を出さずに起動すること（`npm run check-package`。Linux は AppImage そのもの）。同梱物・フォント・MCP サーバーを見ます。
- Windows のインストーラーが `.konai` を konai-draw に紐づけること（`installer` というジョブ、`npm run check-installer`）。**失敗しても配布物と下書きはできます**が、実行の全体が赤くなります。赤ければ、まず「Re-run failed jobs」、だめなら `installer` のログを読みます。
- 同じタグの下書きがもうあれば、ファイルを置き換えます。公開済みのリリースは書き換えません（失敗します）。

## リリースを作らずに試す

タグを打たずに、ブランチの上で配布物だけ作れます（Artifacts に 14 日間残ります。`SHA256SUMS.txt` は付きません）。`release.yml`・`scripts/check-package.mjs`・`scripts/check-installer.mjs`・`package.json`・`package-lock.json` を変える PR では、同じものが自動で動きます。

```bash
gh workflow run release.yml --ref <ブランチ>
gh run list --workflow release.yml --limit 1   # run の番号を見る
gh run watch <run の番号>                       # 終わるまで待つ
gh run download <run の番号>                    # Artifact の名前のフォルダの中に落ちる
```

## 知っておくこと

- **未署名** — Windows では初回に警告（SmartScreen）が出ます（`gh` で落とした exe では出ないことがあります）。**自動更新はありません**。新しい版は Releases から入れ直します。
- Linux で起動しないときは fuse 2 を入れます（[起動とパッケージ作成](getting-started.md)）。
- **どのビルドかを見る** — 「…」メニューのいちばん下に `バージョン 0.9.10 (a3b2a9b, 2026-12-27)`（版、コミット、ビルドした日）。押すとコピーされ、不具合の報告に貼れます。「ヘルプ」→「konai-draw について」にも出ます。コミットは、タグの配布物ではタグのコミット、PR の配布物ではそのブランチの最後のコミット。未コミットの変更があるビルドは `-dirty` が付きます。

## やり直すとき

- **下書きを作り直す**（同じコミットのまま）— Actions の該当の実行で「Re-run all jobs」。ファイルが置き換わります。
- **直しが要る** — 下書きとタグを消し、直しを PR で main に入れてから、タグを打ち直します。公開前なら同じ版のままで構いません。

  ```bash
  gh release delete v0.9.10 --yes          # 下書きを消す
  git push origin --delete v0.9.10         # リモートのタグを消す
  git tag -d v0.9.10                       # 手元のタグを消す
  ```

- **出さずに版を上げた** — 前の版の下書きが Releases に残ります。消すのは**オーナーに確かめてから**（`gh release delete v<前の版> --yes`）。前の版のタグは残します。
- **公開したあと**に直すときは、版を上げて最初からやります。公開済みのタグは動かしません。
