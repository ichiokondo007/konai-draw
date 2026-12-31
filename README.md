<p align="center">
  <img src="src/assets/kd-draw.png" alt="" width="72">
</p>

<h1 align="center">konai-draw</h1>

<p align="center">
  <strong>描きながら、AIと考える。</strong><br>
  エンジニアのための手書き風図解ツール<br>
  <sub>Windows · Linux · Electron · TypeScript</sub>
</p>

<p align="center">
  <a href="#getting-started">起動方法</a> ·
  <a href="#documentation">ドキュメント</a> ·
  <a href="https://github.com/ichiokondo007/konai-draw/issues">不具合報告・機能要望</a>
</p>

<!-- 配布開始時に「ダウンロード」、LP 公開時に「製品サイト」を上のリンクに追加。 -->

<!-- メイン画像（推奨 1920 × 1080）を配置したら、次のブロックのコメントを外してください。 -->
<!--
![システム構成図と右側の AI チャットを開いた konai-draw の編集画面](docs/images/hero.png)
-->

API と DB を選んで、AI に「この間に Redis を追加して」と依頼。矢印の位置を手で調整し、設計の意図を付箋に書き添えたら、そのまま図を設計書に貼り付けられます。

## Features

- **手書き風の作図** — 図形や矢印に、日本語の手書き風フォントや色鉛筆の塗りを組み合わせられます。
- **AI チャット** — 開いている図を AI と一緒に編集できます。AI に頼んだ変更は Ctrl+Z で取り消せます。
- **素材ライブラリ** — 手元のアイコンをタグで探し、キャンバスに配置できます。
- **Mermaid** — 文から手書き風の図を置き、ダブルクリックで直せます。色・太さ・文字の大きさ・フォントはパネルで変えられます。図形に解除すると、箱や線を一つずつ編集できます。AI にも頼めます。
- **ローカル保存** — 作図にアカウントは不要です。編集用の図は `.konai` ファイルで保存できます。
- **書き出し** — PNG・SVG で保存したり、選択した部分だけを PNG としてコピーしたりできます。

<!-- 作例 3 枚を docs/images/ に配置したら、以下の Gallery 全体を公開してください。 -->
<!--
## Gallery

| システム構成図 | 処理フロー | 画面仕様メモ |
| :---: | :---: | :---: |
| ![Web アプリのシステム構成図](docs/images/architecture.png) | ![注文処理のフローチャート](docs/images/flowchart.png) | ![画面に操作説明を添えた設計メモ](docs/images/design-notes.png) |
-->

## Getting Started

Windows または Linux で、Git と Node.js 22.18 以上を用意してください。

```bash
git clone https://github.com/ichiokondo007/konai-draw.git
cd konai-draw
npm ci
npm start
```

[AI チャット](docs/ai-chat.md)を使う場合は、Claude Code へのサインインが必要です。依頼内容と AI が読み取った図・ファイルの内容は Anthropic に送信されます。

## Documentation

- [起動・パッケージ作成](docs/getting-started.md) · [操作ガイド](docs/user-guide.md) · [ショートカット一覧](docs/shortcuts.md)
- [AI チャット](docs/ai-chat.md) · [MCP 連携](docs/mcp.md) · [ほかのアプリから呼ぶ](docs/command-line.md)
- [開発ガイド](docs/development.md) · [アーキテクチャ](docs/architecture.md) · [リリースの手順](docs/release.md) · [受け入れ確認の手順](docs/acceptance.md)

## License

[MIT](LICENSE) · [ライブラリとフォントのライセンス](THIRD_PARTY_LICENSES.md)
