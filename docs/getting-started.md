# 起動とパッケージ作成

[konai-draw](../README.md) · [操作ガイド](user-guide.md) · [開発ガイド](development.md)

## ソースから起動する

Windows または Linux で Git と Node.js 22.18 以上を用意します。Windows 版を使う場合は、Windows 側の PowerShell で作業してください。

```bash
git clone https://github.com/ichiokondo007/konai-draw.git
cd konai-draw
npm ci
npm start
```

`npm start` は先にビルド（`npm run build`、`out/` に出力）してから起動します。

初めて使う場合は、[操作ガイド](user-guide.md) の手順で小さな構成図を描いてみてください。基本の作図には AI の設定は不要です。

## パッケージを作る

**使う OS の上でビルドします。** Windows 用は Windows で、Linux 用は Linux で作ります（ほかの OS 用は作りません）。`node_modules` の中身は OS ごとに違うので、別の OS で作ったフォルダを使い回さず、OS ごとに clone してください。

起動手順を終えたら、同じフォルダで次のコマンドを実行します。

```bash
npm run dist
```

できたものは `dist/` に入ります。

### Windows

- **Windows 側の** PowerShell で、Windows のフォルダ（例 `C:\dev`）に clone してください。WSL の中で `npm run dist` すると、Linux 用ができます。
- Windows 用の Node.js 22.18 以上と、Git for Windows が必要です。
- PowerShell で `npm` のスクリプト実行が無効と表示されたら、`npm.cmd ci`、`npm.cmd start`、`npm.cmd run dist` を使えます。`npm` のまま使いたい場合は、一度だけ `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` を実行してください。
- ビルドの途中で「Cannot create symbolic link」と出て止まるときは、Windows の設定で「開発者モード」をオンにするか、PowerShell を管理者として開いてやり直してください。
- できるもの：
  - `dist\konai-draw-0.9.6-windows-x64-setup.exe` … インストーラー（インストール先を選べます）
  - `dist\konai-draw-0.9.6-windows-x64-portable.exe` … ポータブル版（インストール不要、そのまま起動）
- 自分でビルドした未署名のアプリは、初回起動時に Windows の警告が表示されることがあります。

### Linux

- できるもの：`dist/konai-draw-0.9.6-linux-x86_64.AppImage`
- 実行権限を付けて起動します。

  ```bash
  chmod +x dist/konai-draw-0.9.6-linux-x86_64.AppImage
  ./dist/konai-draw-0.9.6-linux-x86_64.AppImage
  ```

- 起動しないときは fuse 2 を入れてください（Fedora：`sudo dnf install fuse fuse-libs`、Ubuntu：`sudo apt install libfuse2`）。
- サンドボックス：AppImage は起動のたびに、Chromium のサンドボックスが使えるかを確かめます。使える所（Fedora など）ではサンドボックス付きで動きます。Ubuntu 24.04 以降の既定の設定では使えないので（AppArmor が非特権のユーザー名前空間を止めています）、そこでは自動で `--no-sandbox` を付けて起動します。Gear Lever などでメニューに登録して起動しても同じです。
- 開発者向け：`npm run check-package` で、できたパッケージの中身と、画面を出さずに起動してフォントが読めることを確かめられます。`npm run check-package -- --appimage` は、AppImage のファイルそのものを確かめます。AppImage の中の `.desktop` の `Exec` に `--no-sandbox` が入っていないことも、ここで確かめます。実行ファイルを素の Node.js として動かせること（Electron の `RunAsNode` の fuse が有効なこと。保存先のファイルの読み込みと MCP サーバーが使います）も確かめます。
