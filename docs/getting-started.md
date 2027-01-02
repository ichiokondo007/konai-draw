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
  - `dist\konai-draw-0.9.13-windows-x64-setup.exe` … インストーラー（インストール先を選べます）
  - `dist\konai-draw-0.9.13-windows-x64-portable.exe` … ポータブル版（インストール不要、そのまま起動）
- 自分でビルドした未署名のアプリは、初回起動時に Windows の警告が表示されることがあります。

### Linux

- できるもの：`dist/konai-draw-0.9.13-linux-x86_64.AppImage`
- 実行権限を付けて起動します。

  ```bash
  chmod +x dist/konai-draw-0.9.13-linux-x86_64.AppImage
  ./dist/konai-draw-0.9.13-linux-x86_64.AppImage
  ```

- 起動しないときは fuse 2 を入れてください（Fedora：`sudo dnf install fuse fuse-libs`、Ubuntu：`sudo apt install libfuse2`）。
- サンドボックス：AppImage は起動のたびに、Chromium のサンドボックスが使えるかを確かめます。使える所（Fedora など）ではサンドボックス付きで動きます。Ubuntu 24.04 以降の既定の設定では使えないので（AppArmor が非特権のユーザー名前空間を止めています）、そこでは自動で `--no-sandbox` を付けて起動します。Gear Lever などでメニューに登録して起動しても同じです。
- `.konai` ファイルの紐づけ：AppImage は、自分をデスクトップに登録しません（下の「.konai ファイルを konai-draw に紐づける（Linux）」）。Windows のインストーラーは、インストールのときに登録します。Windows の portable 版は登録しません。
- 開発者向け：`npm run check-package` で、できたパッケージの中身と、画面を出さずに起動してフォントが読めることを確かめられます。`npm run check-package -- --appimage` は、AppImage のファイルそのものを確かめます。AppImage の中の `.desktop` の `Exec` に `--no-sandbox` が入っていないことも、ここで確かめます。実行ファイルを素の Node.js として動かせること（Electron の `RunAsNode` の fuse が有効なこと。保存先のファイルの読み込みと MCP サーバーが使います）も確かめます。

## .konai ファイルを konai-draw に紐づける（Linux）

AppImage は、置いただけではデスクトップに登録されません（AppImage のしくみです）。`.konai` をダブルクリックで開くには、次の 3 つを 1 回だけ行います。どれも自分のホームの中（`~/.local/share`、`~/.config`）だけを変えます。

1. **ファイルの種類を教える**（`.konai` は `application/x-konai-draw`）。Gear Lever などで AppImage を取り込んであっても、この手順は行ってください（取り込む道具が、種類の定義まで入れるとは限りません）。

   ```bash
   mkdir -p ~/.local/share/mime/packages
   cat > ~/.local/share/mime/packages/konai-draw.xml <<'EOF'
   <?xml version="1.0"?>
   <mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
     <mime-type type="application/x-konai-draw">
       <comment>konai-draw の図</comment>
       <glob pattern="*.konai"/>
     </mime-type>
   </mime-info>
   EOF
   update-mime-database ~/.local/share/mime
   ```

2. **アプリを教える**。Gear Lever・AppImageLauncher で取り込んであれば、この手順は要りません（取り込んだときに、AppImage の中の `.desktop` から作られています。`MimeType=application/x-konai-draw;` の行が入っているかは、`grep -H MimeType ~/.local/share/applications/*.desktop | grep -i konai` で見られます。0.9.6 以前の AppImage から作ったものには入っていないので、新しい AppImage で取り込み直します）。取り込んでいないときは、AppImage を置いた場所を書いて作ります。置き場所は、空白の入らないパスにして、引用符（`"`）で囲まずに書きます（`xdg-open` は、引用符で囲んだ `Exec` を読めず、ほかのアプリで開こうとします）。

   ```bash
   mkdir -p ~/.local/share/applications
   cat > ~/.local/share/applications/konai-draw.desktop <<EOF
   [Desktop Entry]
   Type=Application
   Name=konai-draw
   Exec=$HOME/Applications/konai-draw-0.9.13-linux-x86_64.AppImage %U
   Terminal=false
   MimeType=application/x-konai-draw;
   Categories=Graphics;
   EOF
   update-desktop-database ~/.local/share/applications
   ```

3. **既定のアプリにする**。`konai-draw.desktop` の所は、2 で作った（または取り込んだ道具が作った）`.desktop` のファイル名です。ファイルマネージャーで `.konai` を右クリック →「別のアプリケーションで開く」→ konai-draw を選んで既定にしても同じです。

   ```bash
   xdg-mime default konai-draw.desktop application/x-konai-draw
   ```

確かめ方：`xdg-mime query filetype 図.konai` が `application/x-konai-draw`、`xdg-mime query default application/x-konai-draw` が 2 の `.desktop` の名前を返します。

- **GNOME・KDE など、デスクトップを見分けられる所での確かめ方です**。見分けられない所（sway などのウィンドウマネージャーだけの環境、`XDG_CURRENT_DESKTOP` が空の端末）では、`xdg-mime query filetype` は `application/json` を返し、`xdg-open 図.konai` は開けません（「no method available」）。この道では、`xdg-mime` と `xdg-open` が `file` コマンドでファイルの中身から種類を決め、1 で作った `*.konai` の定義を使わないためです。登録がまちがっているのではありません。そういう所では、`gio open 図.konai`（GLib の道具。1〜3 の登録を使います）で開くか、`konai-draw 図.konai` のようにコマンドで渡します。ファイルマネージャーからのダブルクリックは、そのファイルマネージャーが 1 の定義を読むかどうかで決まります。

AppImage を別の場所に動かしたり、新しい版に入れ替えたりしたら、2 の `Exec` の行を直します。やめるときは、作った 2 つのファイル（`~/.local/share/mime/packages/konai-draw.xml`、`~/.local/share/applications/konai-draw.desktop`）を消して、`update-mime-database ~/.local/share/mime` と `update-desktop-database ~/.local/share/applications` をもう一度実行します。3 の `xdg-mime default` は、`~/.config/mimeapps.list` に 1 行（`application/x-konai-draw=konai-draw.desktop`）を書いています。これは残ります。残っていても害はありません（指している `.desktop` が無ければ、使われません）。きれいにするなら、`~/.config/mimeapps.list` を開いて、その 1 行だけを消します。
