# パッケージ化（Windows・Linux） 設計（2026-11-29 承認）

## 目的
konai-draw を、開発環境（`npm start`）なしで Windows と Linux で使えるようにする。依頼者の運用は「**使う OS の上でパッケージを作る**」：Windows 用は Windows の開発端末で GitHub（`https://github.com/ichiokondo007/konai-draw`、public、`main` のみ push 済み）から clone してビルドし、Linux 用は Linux の端末（Fedora 45）でビルドする。開発端末はプロジェクトごとに Linux と Windows（WSL）の2台。

## ゴール / 対象外 / してはいけないこと
- ゴール
  - `npm run dist` 1つで、**いま動いている OS 用だけ**のパッケージが `dist/` にできる。
    - Windows：インストーラー（NSIS の `.exe`）とポータブル版（`.exe`）
    - Linux：AppImage（依頼者が選択。Fedora でもそのまま動き、どのディストリビューションでも使える）
  - アプリのアイコンは、依頼者が作った KD のモノグラム `src/assets/kd-draw.png`（1024×1024）を使う。
  - パッケージ版でも、手書きフォント3つと rough.js が読め、画像の取り込み・保存・自動保存が開発版と同じに動く。
  - README に OS ごとのビルド手順を書く。
- 対象外（今回）
  - macOS 用のパッケージ。
  - Windows のコード署名（SmartScreen の警告は出る。個人利用では「詳細情報 → 実行」で起動できる）。
  - GitHub Actions での自動ビルドとリリース。
  - `.konai` ファイルとアプリの関連付け（ダブルクリックで開く）。今のアプリは起動時の引数でファイルを開けないため、登録しても開けない。
  - 自動アップデート。
  - `.deb`・`.rpm`（Linux 端末が Fedora のため `.deb` は入らず、`.rpm` は `rpmbuild` が要る。依頼者が AppImage だけを選択）。
- してはいけないこと
  - パッケージにテスト、スクリプト、docs、`.superpowers/` を入れない。
  - 他の OS 用を別の OS で無理に作る運用（Wine など）を前提にしない。

## 作り方の比較
- **electron-builder（採用）**：設定1か所で Windows（NSIS・ポータブル）と Linux（AppImage）を作れる。1024px の PNG から各 OS のアイコンを自動で作る。
- Electron Forge：公式だが設定と依存が多い。この規模では手間が見合わない。
- Tauri などへの移行：作り直しになるので不採用。

ビルドする場所は、依頼者の運用どおり各 OS の上だけ。**WSL の中でビルドすると Linux 用になる**ので、Windows 用は Windows 側の Node.js で、Windows のフォルダ（例 `C:\dev\konai-draw`）に clone して作る。`node_modules` は OS ごとに別物なので、OS をまたいで使い回さない。

## 設計

### 設定
- `electron-builder`（26 系）を `devDependencies` に入れる。設定は `package.json` の `build` に書く。
- `appId`：`dev.konai.draw`、`productName`：`konai-draw`。ユーザーデータの場所（自動保存・設定）は開発版と同じ `konai-draw` のまま。
- アイコン：`src/assets/kd-draw.png` を `build.icon` に指定する。
- 出力先は `dist/`。`.gitignore` に足す。
- パッケージに入れる物：`main.cjs`、`preload.cjs`、`src/`、`package.json`、実行時の依存（`roughjs`、`@fontsource/*` 3つ。各 `LICENSE` を含む）、`THIRD_PARTY_LICENSES.md`、`LICENSE`（MIT、著作権者 KD。コミット済み）。
- `scripts`：`"dist": "electron-builder"`（OS ごとの既定の対象は `build.win.target` / `build.linux.target` に書く）。
- `package.json` の `author` は `KD`（依頼者が決定。メールアドレスは載せない）。`repository` と `homepage` に GitHub の URL を書く。

### パッケージ版の確認（Linux で自動化）
- `scripts/check-package.mjs` を作り、`npm run check-package` で動かす。
  1. `dist/linux-unpacked/` の `app.asar` の中身を一覧し、フォント（各フォントの woff2 が1つ以上と `LICENSE`）、`roughjs`、`src/index.html`、`src/assets/kd-draw.png`、`THIRD_PARTY_LICENSES.md` があり、`tests/`・`scripts/`・`docs/` が無いことを確かめる。
  2. `dist/linux-unpacked/konai-draw` を、画面を出さない方式（スモークテストと同じ `--ozone-platform=headless`）と使い捨てのユーザーデータで起動し、Chrome DevTools Protocol でページに接続して、3つのフォントが読み込めること・rough.js が描けること（キャンバスに何か描かれること）・コンソールにエラーや CSP 違反が無いことを確かめる。
- Windows のパッケージは私の環境では作れないので、依頼者が Windows の端末で `npm run dist` → 起動を一度確かめる。手順は README に書く。

### README
- 「パッケージを作る」節を足す：
  - 共通：Node.js 20 以上、`git clone https://github.com/ichiokondo007/konai-draw.git` → `npm ci` → `npm run dist`、できる物と場所。
  - Windows：**Windows 側の** PowerShell で、Windows のフォルダに clone する。WSL の中では Windows 用はできない。SmartScreen の警告と回避。
  - Linux：AppImage に実行権限を付けて起動する。動かないときは fuse 2（Fedora なら `fuse` / `fuse-libs`）を入れる。

## 受け入れ基準
- Linux で `npm run dist` すると `dist/` に AppImage ができる。
- `npm run check-package` が通る（中身の確認と、起動してフォント・描画・エラー無しの確認）。
- 既存のユニットテストとスモークテストが通る。
- README の手順どおりに、依頼者が Windows で `.exe` を作って起動できる（依頼者が確認）。

## 設計者が決めたこと（レビューで出た点）
- Linux の形式は AppImage だけ、作者は `KD`（依頼者の回答）。
- README の clone 元は GitHub の URL（依頼者がリポジトリを用意し、`main` を push 済み）。

## 実装者に任せること
- electron-builder の細かな設定値（NSIS の画面、ファイル名の付け方）。
- DevTools Protocol への接続方法の細部。
