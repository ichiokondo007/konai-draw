# 受け入れ確認の手順

[konai-draw](../README.md) · [リリースの手順](release.md) · [開発ガイド](development.md)

リリースを公開する前に、CI が下書きに付けた配布物を Windows と Linux で確かめる手順です。OS ごとに、上から順に進めれば終わります（もう一方の OS の項目は飛ばします）。目安は Linux が 20〜25 分、Windows が 25〜30 分です（節の見出しの分を足した数です。まだ人の手では測っていません）。

- 見るのは、**人の目でしか分からないもの**だけです：見た目、触り心地、インストールと初回起動、OS との付き合い、本物の Claude Code との連携。
- 図形・線・表・Mermaid・テンプレート・書き出し・MCP サーバーの細かい動きは、自動テストが毎回確かめています（[いちばん下の表](#自動で確かめているもの)）。ここでは繰り返しません（C10 の Mermaid の取り込みは、3a で使う図を作るために入れてあります）。
- 項目は「操作」と「OK」の 2 行です。だめだった項目は、番号（例 `C5`）を控えて[判定](#6-判定)の書式で伝えます。
- **Linux の項目は、0.9.3 の AppImage を仮想の画面で動かして一度通してあります**（日本語入力、ほかのアプリへの貼り付け、Gear Lever への登録、下書きからのダウンロードは通していません）。0.9.5 の AppImage では、この版で手順を変えた所だけを仮想の画面で確かめ直しました：起動（L1・C1）、版の行（C2 の「…」メニュー）、矢印の付いた縁をつかんで箱を動かして戻す（C5）、Mermaid の取り込みと、OS の保存の窓を通した保存・閉じて開き直す・PNG の書き出し（C10 の図で、C6〜C8 の操作）。そのあとで足した所（C5 のすばやい消しゴム、C6 の描き足しと ●、C7 で描き足しが戻ること、C8 の保存の窓の始まる所）も、同じやり方で確かめました。Claude Code は、API キーの環境変数（`ANTHROPIC_API_KEY`）ではなく、サインインで使っている前提です。**Windows の項目（W で始まるものと、PowerShell のコマンド）は、コードと文書から書いたもので、まだ実機で通していません。** 手順が実際と違っていたら、それも伝えてください。

## 0. 準備（3 分）

確認は、**使い捨てのフォルダ `konai-acceptance`** の中だけで行います。アプリの設定と自動保存もそこに置くので（`KONAI_APP_DATA`）、毎回まっさらな「初回起動」になり、ふだん使っている konai-draw の設定や描きかけの図には触りません。

- [ ] **P1 ダウンロード** — 操作：[Releases](https://github.com/ichiokondo007/konai-draw/releases) の下書き（Draft）から、その OS のファイルと `SHA256SUMS.txt` を `konai-acceptance` フォルダに落とす（Linux：`…-linux-x86_64.AppImage`。Windows：`…-windows-x64-setup.exe` と `…-windows-x64-portable.exe`）。
  OK：ファイル名の版が、確かめる版（タグ `v<版>` の数字）と同じ。（下書きが 2 つ以上並んでいるときは、確かめる版（0.9.5）のものを選びます。）
- [ ] **P2 チェックサム** — 操作：ターミナル（Windows は PowerShell）で `konai-acceptance` に入り、下のコマンドを実行する。
  OK：Linux は、落としたファイルがどれも `ファイル名: 完了`（英語の表示では `ファイル名: OK`）。Windows は `OK  ファイル名`。

  ```bash
  # Linux
  cd ~/konai-acceptance
  sha256sum -c --ignore-missing SHA256SUMS.txt
  ```

  ```powershell
  # Windows
  cd $HOME\konai-acceptance
  Get-Content SHA256SUMS.txt | Select-String windows | ForEach-Object {
    $h, $f = $_.Line -split '\s+', 2; $f = $f.TrimStart('*')
    if ((Get-FileHash $f).Hash -ieq $h) { "OK  $f" } else { "NG  $f" }
  }
  ```

- [ ] **P3 このターミナルの設定** — 操作：ふだん使っている konai-draw を閉じる（Windows は、konai-draw を MCP サーバーに登録してある Claude Code も閉じます。動いたままだと、インストーラーが「実行中です」と止まることがあります）。同じターミナルで下を実行する。**以後、アプリも `claude` もこのターミナルから起動します**（閉じたら、もう一度実行します）。
  OK：エラーが出ない。

  ```bash
  # Linux
  export V=0.9.5                                   # 確かめる版
  export APP="$PWD/konai-draw-$V-linux-x86_64.AppImage"
  export KONAI_APP_DATA="$PWD/data"
  chmod +x "$APP"
  ```

  ```powershell
  # Windows
  $V = '0.9.5'                                     # 確かめる版
  $env:KONAI_APP_DATA = "$PWD\data"
  ```

**前の版の扱い**：前の版は消さなくて構いません。Linux の AppImage は別のファイルなので並べて置けます。Windows のインストーラーは、同じ場所に入っている前の版を置き換えます（設定と自動保存は `%APPDATA%\konai-draw` に残ります）。Gear Lever への登録（L3）は前の版を置き換えるので、任意の項目として最後（4）に置いています。

## 1. インストールと起動（Linux 1 分・Windows 4 分）

### Linux

- [ ] **L1 そのまま起動できる** — 操作：P3 のターミナルで `"$APP" & APP_PID=$!` を実行する（`APP_PID` は L2 で使います）。
  OK：追加のインストールなしで、数秒でウィンドウが出る（起動しないときは fuse 2 が要ります。[起動とパッケージ作成](getting-started.md)）。
- [ ] **L2 サンドボックス（任意）** — AppImage の中のランチャー（`.desktop`）に `--no-sandbox` が無いことと、AppRun が要る所でだけ付けることは、CI の `check-package` が確かめています。実際に動いているプロセスで見たいときだけ行います。操作：アプリを起動したまま、**同じターミナル**で下のコマンドを実行する。
  OK：Fedora など、サンドボックスが使える所では `0`。Ubuntu 24.04 以降の既定の設定では、AppRun が `--no-sandbox` を付けるので `1` 以上になります（NG ではありません。[起動とパッケージ作成](getting-started.md)）。

  ```bash
  ps -o args= -p $APP_PID $(pgrep -P $APP_PID) | grep -c -- --no-sandbox
  ```

### Windows

- [ ] **W1 SmartScreen** — 操作：`…-setup.exe` をダブルクリックする。
  OK：「Windows によって PC が保護されました」と出る（未署名のため）。「詳細情報」→「実行」で進める。
- [ ] **W2 インストーラー** — 操作：画面のとおりに進める。だれのために入れるかは「現在のユーザーのみ」のまま、インストール先も変えない。最後の画面の「konai-draw を実行」のチェックは**外して**から「完了」。
  OK：入れる相手を選ぶ画面と、インストール先を選ぶ画面が出る。最後まで終わり、スタートメニューに konai-draw が入る。（「すべてのユーザー」で入れると `C:\Program Files\konai-draw` に入り、この先のコマンドのパスが合わなくなります。）
- [ ] **W3 スタートメニューから起動** — 操作：スタートメニューの konai-draw を押し、すぐ閉じる。
  OK：起動する。タスクバーのアイコンが konai-draw の絵。（ここで出るのは、ふだんの設定と描きかけの図です。）

## 2. 共通の確認（10 分）

- [ ] **C1 初回起動** — 操作：Linux は L1 で起動したウィンドウを見る。Windows は PowerShell から起動する（`& "$env:LOCALAPPDATA\Programs\konai-draw\konai-draw.exe"`。インストール先を変えたときはその場所）。
  OK：数秒でウィンドウが出る。白紙のキャンバスに「ツールを選んで、ドラッグして描きます」と出ていて、前に描いた図が出ない。タイトルバーとタスクバー（Dock）のアイコンが konai-draw の絵。文字化け・欠けたアイコン・真っ白な画面がない。
- [ ] **C2 版の確認** — 操作：ツールバー右端の「…」を押し、メニューのいちばん下の「バージョン …」の行を見る。その行を押して、メモ帳などに貼り付ける。メニューの「ヘルプ」→「konai-draw について」を開き、「GitHub を開く」を押す。
  OK：行が `バージョン <版> (<コミットの短い ID>, <ビルドした日>)` の形（例：`バージョン 0.9.5 (a3b2a9b, 2026-12-27)`）で、版が確かめる版と同じ。ID のあとに `-dirty` が付いていない。押すと「バージョンをコピーしました：…」と出て、貼り付けると `konai-draw <版> (<コミットの短い ID>, <ビルドの時刻>Z)` の 1 行になる。「konai-draw について」に同じ版が出て、ブラウザにリポジトリのページが開く。（メニューの行・配布物の中の記録・MCP サーバーが同じ版とビルドを言うことは、`check-package` が確かめています。コミットの ID をタグと見比べるのは任意です：下書きから落としたものは `git rev-parse --short=7 v<版>^{commit}` と同じ、PR の Artifacts から落としたものは PR のブランチの最後のコミットと同じになります。）
- [ ] **C3 描く・文字** — 操作：`R` でドラッグして四角を描き、ダブルクリックして**日本語入力で**「認証」と打ち、`Esc`。右にもう 1 つ四角を描いて「DB」。
  OK：線が手書き風に揺れている。変換中の文字が箱の中に見え、変換を確定する Enter で入力が終わらない。文字が手書き風のフォントで箱の真ん中に出る。
- [ ] **C4 矢印・付箋・表** — 操作：`A` で「認証」の右の縁から「DB」の左の縁へドラッグ。`N` で空いた所をクリックして付箋に「メモ」。図形ボタンの右の ▾ →「表」→ 升目で 3×2 を選ぶ。
  OK：矢印を引く間、つながる箱に色の枠が出て、両端が箱に付く。付箋と表が置かれ、どれも見た目が崩れていない。
- [ ] **C5 動かす・戻す・消す** — 操作：キャンバスの空いた所を 1 回クリックして、何も選んでいない状態にする。「認証」の箱の**右の縁の、矢印が付いている所**をつかんで下へドラッグし、`Ctrl+Z`。ホイールで画面を動かし、`Ctrl+ホイール`で拡大・縮小。最後に、`L` で空いた所に直線を 1 本引き、`E`（消しゴム）で、その線を横切るように**すばやく** 1 回ドラッグする。
  OK：動くのは箱で、矢印の端が付いてくる（矢印だけが動いて箱から外れたら NG）。`Ctrl+Z` で元の場所に戻る。動きが引っかからず、線や文字がぼやけない。すばやく横切った消しゴムで、直線が消える（ゆっくり動かさないと消えなければ NG）。（背景なしの箱は、縁か、中の文字の上をクリックして選びます。文字のない内側は選びません。箱を選んだままだと、縁の真ん中は大きさを変えるつまみなので、箱は動きません。やり直すときは、先に空いた所をクリックします。）
- [ ] **C6 保存** — 操作：`Ctrl+S` → OS の保存の窓で `konai-acceptance` に `hand` という名前で保存。保存が終わったらすぐ、`R` で空いた所に小さい四角を 1 つ描き足し、タイトルを見てから、もう一度 `Ctrl+S`。
  OK：OS のいつもの保存の窓が出る。`hand.konai` ができ、タイトルが「hand.konai — konai-draw」になる。描き足すと、タイトルの頭に未保存の印 ● が付く。2 回目の `Ctrl+S` は窓を出さずに終わり、● が消える。
- [ ] **C7 閉じて開き直す** — 操作：ウィンドウを閉じ、P3 のターミナルからもう一度起動する（Linux：`"$APP" &`。Windows：C1 のコマンド）。
  OK：起動した時点で、さっきの図が、C6 で描き足した小さい四角も入って戻っていて、タイトルが「hand.konai — konai-draw」（未保存の印 ● が付かない）。
- [ ] **C8 書き出し** — 操作：`Ctrl+Shift+E` → 保存の窓を見てから、そのまま「保存」。できた `hand.png` を OS の画像ビューアで開く。
  OK：保存の窓が、図のフォルダ（`konai-acceptance`）と図の名前（`hand.png`）から始まる。図の全体が切れずに写っていて、文字が手書き風のフォント。（SVG の書き出しと、書き出した中身は、自動の確認が見ています。）
- [ ] **C9 クリップボード** — 操作：全部選んで（`Ctrl+A`）右クリック →「PNG としてコピー」。ほかのアプリ（Word、Slack、ペイントなど）に貼り付ける。
  OK：図が画像として貼られる。
- [ ] **C10 Mermaid の取り込み** — 操作：`Ctrl+N`（「保存していない変更があります」と出たら「保存しない」）。「…」→「Mermaid を取り込む…」に下の文を貼り、「取り込む」。`Ctrl+S` で `sample` という名前で保存。
  OK：「利用者」（角の丸い箱）→「Web」→「API」→「DB」（円柱）が左から右に並ぶ。取り込んだ直後に、図の全体が上のツールバーに隠れずに見える（`Shift+1` は要りません）。`sample.konai` ができる。**この図は次の 3a で使うので、開いたままにします。**

  ```
  flowchart LR
    user([利用者]) --> web[Web]
    web --> api[API]
    api --> db[(DB)]
  ```

## 3. AI 連携の固定シナリオ（7 分）

AI の返事の文面は毎回違います。**見るのは図に起きた変化だけ**です。Claude Code にサインイン済みのパソコンで行います。頼んだ内容と図は、Claude Code を通して Anthropic に送られます（利用枠はあなたの Claude Code のものです）。

### 3a. アプリ内の AI チャット

> この節は、アプリ内の AI チャット（[AI チャット](ai-chat.md)）を作り直すときに、節ごと差し替えます。ほかの節とのつながりは、C10 の `sample.konai` を使うことだけです。

C10 の `sample.konai` を開いたまま始めます（閉じていたら `Ctrl+O` で開きます。C10 が通らなかったときは、下の「見本の図」を使います）。

- [ ] **A1 チャットを開く** — 操作：`Ctrl+J`。
  OK：右にチャットが開き、頼み方の例が 3 つ出る。「まだ入っていないようです」という案内は出ない。
- [ ] **A2 選んだものを直す** — 操作：「DB」の円柱の**縁**をクリックして選ぶ。チャットの欄に `選んだ箱を赤くして。` と入れて Enter。
  OK：1 分以内に、**DB の円柱だけ**が赤くなる（線か塗り）。チャットに「図を編集しています」のような進み具合が出て、最後に返事が出る。画面は読み込み直されず、ほかの箱は動かない。
- [ ] **A3 足す** — 操作：続けて `「Redis」という箱を足して、API から Redis へ矢印を引いて。` と入れて Enter。
  OK：1 分以内に、「Redis」と書いた箱が 1 つ増え、API から矢印でつながる。ほかの箱は消えない。
- [ ] **A4 元に戻す** — 操作：キャンバスの空いた所をクリックして、`Ctrl+Z` を 2 回。
  OK：1 回目で Redis と矢印が消え、2 回目で DB が黒に戻る（AI の 1 回の変更が、元に戻す 1 回）。
- [ ] **A5 サインインしていないとき** — 操作：アプリを閉じ、下のコマンドで起動し直す（Claude Code の設定を空のフォルダに向けるだけで、サインアウトはしません）。タイトルが `sample.konai` でなければ、`Ctrl+O` で `sample.konai` を開く（「保存していない変更があります」と出たら「保存しない」）。チャット（閉じていたら `Ctrl+J`）に `この図を説明して` と入れて Enter。終わったらアプリを閉じる。
  OK：赤い枠で「Claude Code にサインインしていないようです。ターミナルで claude を起動し、/login を実行してから、もう一度お試しください。」と出る。アプリは固まらず、図は変わらない。

  ```bash
  # Linux
  mkdir -p nologin && CLAUDE_CONFIG_DIR="$PWD/nologin" "$APP" &
  ```

  ```powershell
  # Windows（4 行まとめて貼って構いません。アプリは起動した時点の値を持っています）
  New-Item -ItemType Directory -Force nologin | Out-Null
  $env:CLAUDE_CONFIG_DIR = "$PWD\nologin"
  & "$env:LOCALAPPDATA\Programs\konai-draw\konai-draw.exe"
  Remove-Item Env:CLAUDE_CONFIG_DIR
  ```

**見本の図**：C10 が通らなかったときは、[`acceptance/sample.konai`](acceptance/sample.konai)（C10 と同じ図）を `konai-acceptance` に落として開きます。

### 3b. Claude Code から MCP サーバー経由で描く

配布物そのものを MCP サーバーとして使います（[MCP 連携](mcp.md)）。ふだんの Claude Code の設定に登録してある konai-draw（前の版）は使いません。P3 のターミナルで行います。

- [ ] **M1 設定ファイルを作る** — 操作：下のコマンドを実行する。
  OK：`mcp.json` ができる。

  ```bash
  # Linux
  printf '{"mcpServers":{"konai-draw":{"command":"%s","args":["--mcp"]}}}\n' "$APP" > mcp.json
  ```

  ```powershell
  # Windows（インストーラーで入れたものを使います）
  Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue   # A5 の設定が残っていたら消す
  $json = @{ mcpServers = @{ 'konai-draw' = @{ command = "$env:LOCALAPPDATA\Programs\konai-draw\konai-draw.exe"; args = @('--mcp') } } } | ConvertTo-Json -Depth 5
  [IO.File]::WriteAllText("$PWD\mcp.json", $json)
  ```

- [ ] **M2 図を作る** — 操作：下のコマンドを実行する（Linux・Windows 同じ）。終わったら、アプリを起動して `Ctrl+O` で `mcp.konai` を開く。（Windows で「スクリプトの実行が無効」と出て `claude` が止まるときは、`claude` を `claude.cmd` に変えます。）
  OK：1 分以内に返事が出て、`mcp.konai` ができる。開くと、利用者 → Web → API → DB が矢印でつながり、DB が円柱で、図の全体が上のツールバーに隠れずに見える。返事に「ツールが使えない」「接続できない」とあれば NG。

  ```
  claude -p 'mcp.konai に、利用者 → Web → API → DB の構成図を描いて。DB は円柱にして。' --mcp-config mcp.json --strict-mcp-config --allowedTools mcp__konai-draw --disallowedTools Bash Write Edit
  ```

- [ ] **M3 開いたまま直す・書き出す** — 操作：アプリで `mcp.konai` を開いたまま、下のコマンドを実行する。画面を見ている。
  OK：開き直さなくても、画面の図に「Redis」の箱と API からの矢印が現れる（右上に「つながっています」と出る）。`mcp.png` ができ、画像ビューアで開くと同じ図が写っている。

  ```
  claude -p 'mcp.konai の図に Redis を足して、API からつないで。終わったら mcp.png に書き出して。' --mcp-config mcp.json --strict-mcp-config --allowedTools mcp__konai-draw --disallowedTools Bash Write Edit
  ```

## 4. OS ごとの残り（Linux 任意 2 分・Windows 4 分）

ここからは、ふだんの環境に手を入れる項目です。3 までが全部終わってから行います。

### Linux

- [ ] **L3 Gear Lever への登録（任意）** — 操作：ふだん使う版を入れ替えるときだけ行う。AppImage を Gear Lever で開いてアプリのメニューに登録し、アプリの一覧から起動する。そのあと、下のコマンドでランチャーの `Exec` の行を見る（Gear Lever が作るランチャーは `~/.local/share/applications/` の `.desktop` ファイルです。例：`konaidraw.desktop`。AppImage は `~/AppImages/` に置かれます）。
  OK：一覧に konai-draw の名前とアイコンが出て、起動する。C2 の方法で見た版が、確かめる版になっている（ここで出るのは、ふだんの設定と描きかけの図です）。`Exec` の行に `--no-sandbox` が無い（例：`Exec=env DESKTOPINTEGRATION=1 /home/<名前>/AppImages/konaidraw.appimage %U`）。0.9.3 までの AppImage は中の `.desktop` に `--no-sandbox` が入っていたので、そのときに登録したランチャーには残っていることがあります。残っていたら、Gear Lever でその登録を消してから、新しい AppImage を登録し直して、もう一度見る。

  ```bash
  grep -H '^Exec=' ~/.local/share/applications/*.desktop | grep -i konai
  ```

### Windows

- [ ] **W4 ポータブル版** — 操作：エクスプローラーで `konai-acceptance` を開き、`…-portable.exe` を**ダブルクリック**する。版を確かめたら（C2）、何も描かずに閉じる。
  OK：W1 と同じ警告が出て、「詳細情報」→「実行」で進める。インストールなしで起動する（自分を展開するので、起動は数秒〜十数秒遅い）。版が合っている。（エクスプローラーから開くので、出るのはふだんの設定と描きかけの図です。PowerShell から起動すると警告は出ません。）
- [ ] **W5 表示の倍率** — 操作：Windows の「ディスプレイ」の拡大率が 125% か 150% の画面で、`hand.konai` を開いて見る。
  OK：線・文字・ツールバーのアイコンがぼやけていない。
- [ ] **W6 アンインストール** — 操作：Windows の「設定」→「アプリ」→ konai-draw →「アンインストール」。公開後も使うなら、そのあと W1〜W2 で入れ直す。
  OK：スタートメニューから消え、`%LOCALAPPDATA%\Programs\konai-draw` が無くなる。

`.konai` ファイルの関連付けはありません（ダブルクリックでは開きません）。確かめる項目もありません。

## 5. 片付け（1 分）

- [ ] **E1** — 操作：アプリを閉じる。`konai-acceptance` フォルダを消す（だめな項目があったときは、報告を送るまで残します）。
  OK：フォルダが消えている。ふだんの konai-draw を起動すると、設定と描きかけの図が確認の前のまま。

## 6. 判定

**公開してよい条件**

1. Windows と Linux の両方で、上の項目に全部チェックが付いている（「任意」と書いた L2・L3 を除く）。
2. チェックが付かない項目があるときは、PM と「今回は直さずに出す」と決めたものだけである（決めたものは、下の「今の版で分かっている動き」に書きます）。
3. 確かめたファイルが、下書きに付いているファイルと同じである（P2 が OK で、確認のあとに下書きが作り直されていない）。

1 つでも外れたら公開しません。PM に下の書式で伝えます（1 項目につき 1 つ）。直しが入ったら、[リリースの手順](release.md) の「やり直すとき」で下書きを作り直し、**だめだった項目と、その OS の 0・1 と C1・C2 だけ**をやり直します。

```
版：v0.9.5
OS：Linux（Fedora 45） / Windows 11
項目：A2
したこと：DB の縁をクリックして「選んだ箱を赤くして。」を送った
起きたこと：返事は出たが、図が変わらなかった
期待：DB の円柱だけが赤くなる
再現：毎回 / 2 回に 1 回 / 1 回だけ
添付：画面の写真、konai-acceptance の中の図（sample.konai など）
```

**今の版で分かっている動き**（直ったら、この一覧から消します）

- 今はありません。（0.9.4 のときの 2 つ — 図が上のツールバーの下に隠れる、強制終了のあとに保存済みの図が「無題・未保存」で戻る — は 0.9.5 で直しました。）

## 自動で確かめているもの

PR と main で毎回動きます。ここに入っているものは、手で確かめなくて構いません。

| 確認 | 動く所 | 見ているもの |
| --- | --- | --- |
| `npm test` | Windows・Linux・macOS | 型の検査と、画面に依存しないロジック（図形・線・表・Mermaid・テンプレート・図の型・ファイル形式・MCP の操作と書き出し） |
| `npm run mcp-check` | Windows・Linux・macOS | MCP サーバーを実際に動かす：7 つのツール、レイアウト、Mermaid、図の型、テーマ、アイコン、`render`、PNG・SVG の `export`、作業フォルダの外を断ること |
| `npm run chat-check` | Windows・Linux・macOS | アプリ内のチャットを**にせの Claude Code** で通す：開閉、保存してから送る、図への反映、許可の問い、止める、新しい会話、Claude Code が無いときの案内 |
| `npm run smoke` | Windows・Linux | 実際のアプリを画面なしで操作する約 1,260 項目：描く・選ぶ・動かす・文字・表・接続線・保存と自動保存の復元・書き出し・Mermaid で編集・素材ライブラリ・設定・取り込んだ直後や開いた直後に図がツールバーやパネルに隠れないこと・矢印の付いた辺や文字での選び方（倍率 10〜100%）・テンプレートの窓の Ctrl+Enter・PNG と SVG の書き出しの窓が始まるフォルダと名前・速く動かした消しゴム・保存の途中に入った変更が未保存のまま残ること |
| `npm run reopen-check` | Windows・Linux・macOS | 実際のアプリを起動し直す：保存した図が保存先つき・保存済みで戻る、未保存の変更が保存先つきで戻る、閉じている間に外で変わった・無くなった・読めないファイルの扱い、保存の直後に強制終了したあとも保存先つきで戻ること、二重起動 |
| `npm run open-check` | Windows・Linux・macOS | 図を指定した起動（`konai-draw <図のファイル>`）：その図が開く、開いている図は読み直さず前に出す、別の図は未保存の変更を尋ねてから同じウィンドウで開く、`--konai-about`、アプリが開いている間の `--konai-render` |
| `npm run check-package` | Windows（PR ごと）。リリースのときは Windows と Linux の AppImage | 配布物の中身（フォント・ライセンス・余計なものが無いこと）、画面なしで起動すること、フォントが読めること、`--mcp` が答えること、アプリが自分を Node.js として動かせること（`RunAsNode`。MCP サーバー・AI チャット・起動時の保存先の読み込みが使います）。配布物の中の記録・「…」メニューの行・MCP サーバーが、`package.json` と同じ版と同じビルドを言うこと。AppImage では、中の `.desktop` の `Exec` に `--no-sandbox` が無いことと、AppRun が要る所でだけ付けること |

自動では見ていないもの（＝この手順書の中身）：本物のウィンドウと OS の保存・開くの窓、日本語入力、見た目と触り心地、インストール・アンインストール・SmartScreen、OS のクリップボードやほかのアプリとの受け渡し、**本物の** Claude Code との連携とサインインしていないときの表示。
