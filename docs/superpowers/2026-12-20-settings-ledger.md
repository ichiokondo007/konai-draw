# 設定（テーマ・素材ライブラリ・MCP 向けの項目・設定画面） — ledger

Plan: docs/superpowers/plans/2026-12-20-settings.md · Spec: docs/superpowers/specs/2026-12-19-settings-design.md (the owner's decisions: §6, all eleven as recommended, 2026-12-20; what the implementation decided: §7)

Branch `feat/settings`, from main bf9f648. Not pushed, not merged.

## Tasks

- Before: npm test 795/795, mcp-check 32/32, smoke 838/838 on main.
- **Stage 1 — the settings file, themes, what the MCP server reads.**
  - `core/settings.ts` (the file's shape, each item checked, the folder's file laid over the user's, unknown fields kept), `core/theme.ts` (roles box / frame / line / text / note / accent, font, paper, roughness; the four built in; `roleOf`, `restyled`).
  - `core/ops.ts`: `{op:"theme", name, restyle?}`, `theme` / `restyle` on `diagram` and `mermaid`, `style:"accent"` and `style:{role}`, what is not written filled from the theme's role; `core/types.ts`, `core/scene.ts`: `appState.theme`.
  - `mcp/tools.ts` (`settings()` read at every call; the default theme on a drawing with nothing in it, the default direction, the theme and its paper written to the file; `describe` says the theme), `mcp/render.ts` (`renderMaxSide`), `mcp/guide.ts` + `mcp/server.ts` (themes, defaults, fonts and the user's words in the instructions), `editor/editor.ts`, `editor/files.ts` (the theme kept with the drawing in the app).
  - tests/settings.test.ts (5), tests/opsTheme.test.ts (6, seen failing first), tests/mcpSettings.test.ts (6, seen failing first), tests/evalMetrics.test.ts (+1). The first five (settings.test.ts) were written after the code they test — the one lapse from test-first in this work.
  - End of stage: npm test 814/814, build ok, mcp-check 37/37 (5 new), smoke 838/838.
- **Stage 2 — icons and several libraries.**
  - `core/library.ts` (`favorite`, `changeItemMeta`, `splitIconId` / `iconIdOf`, `libraryIdFrom`, `rankIcons`, `namedIcons`, `inIconFolders`), `core/settings.ts` (`effectiveLibraries`).
  - `mcp/tools.ts`: libraries of the folder's file (inside it only) and the user's; `list_icons` over all, ranked, `library`, tags and libraries with an empty query; an icon by its tag or name; `mcp.iconFolders`.
  - `main/library.ts` (the list in `settings.json`, the first still in `library.json`; add / rename / remove / order; every call takes a library; `library-change-meta`), `main/settingsFile.ts`, `main/preload.ts`, `konai-api.ts`.
  - `editor/library.ts`, `index.html`, `style.css`: the row of libraries with すべて and ＋, a library's menu (name, folder, off the list), the star on cards and from the menu, ★ よく使う, Ctrl / Shift + click to choose several, まとめてタグを付ける.
  - tests/libraries.test.ts (8), tests/mcpLibraries.test.ts (5), both seen failing first; smoke block `settings: several asset libraries…` (35 checks).
  - End of stage: npm test 828/828, build ok, mcp-check 39/39, smoke: the first whole run had 4 failures and a crash in the new block (see Final review), mended; the next whole run was after stage 3.
- **Stage 3 — the settings window, handing settings on.**
  - `core/settingsExchange.ts` (`exportContent`, `importPlan`, `applyImport`), `core/theme.ts` (`copyTheme`, `freeThemeId`, `themeFromDrawing`), `core/settings.ts` (`listedFonts`).
  - `main/settings.ts` (`settings-load` / `-save` / `-export` / `-export-folder` / `-import`), `editor/settingsWindow.ts` (… → 設定…: テーマ, 既定, 素材ライブラリ, フォント, AI（MCP）, 書き出し・読み込み), `editor/moreMenu.ts`, `editor/panel.ts` (the font list in the user's order), `editor/files.ts` (a new drawing starts in the default theme; the folder's settings read on open and save).
  - tests/settingsExchange.test.ts (6, seen failing first); smoke block `settings: themes through the operations, the 設定 window, handing settings on` (35 checks).
- **After the first round (see The round):** stress by other words and on things that are there, a usual stress without a theme, texts and line labels written as `labels.center`. tests/opsTheme.test.ts (+2), seen failing first.
- **Final:** npm test 837/837 (795 before), build ok, mcp-check 39/39 (32 before), smoke: see Final review. No dependency added (package.json and package-lock.json unchanged against main).
- Sample pictures (not in Git): `.superpowers/settings-shots/` —
  - the same drawing in the four themes: `1-theme-standard.png`, `1-theme-mono.png`, `1-theme-spec.png`, `1-theme-pop.png`;
  - a theme laid on a drawing that is there: `2-restyle-before.png`, `2-restyle-after.png`;
  - libraries: `3-libraries-one-library.png`, `3-libraries-all.png` (すべて), `3-libraries-menu.png`;
  - the star and tags for several: `4-star-and-several-chosen.png`, `4-menu-of-chosen-pictures.png`, `4-tags-for-several.png`, `4-after-tags-for-several.png`;
  - the settings window: `5-settings-themes.png`, `5-settings-theme-edit.png`, `5-settings-theme-applied.png`, `5-settings-defaults.png`, `5-settings-fonts.png`, `5-settings-ai.png`, `5-settings-libraries.png`, `5-settings-folder-settings.png`;
  - handing on: `6-export.png`, `6-import.png`, `6-after-import-themes.png`.

## The round (Sonnet = claude-sonnet-5-5, CLI 2.1.332; `wiring` and `wiring-bus` three times as before)

Two rounds were run. `2026-12-20-light-sonnet-7` (each new case once) showed a fault of this work in `themed`; it was mended and the round run again as `2026-12-20-light-sonnet-8` (the two new cases three times too). **Cost: 1.68 + 1.95 = 3.63 USD** of the 5 allowed.

| | `-6` (before) | `-7` | `-8` (final code) |
|---|---|---|---|
| passed | 16/17 | 16/19 (15/17 of the old cases) | **18/19 (16/17 of the old cases)** |
| `themed` (new) | — | failed (1 run) | **passed 3/3** |
| `icons-ja` (new) | — | passed (1 run) | **passed 3/3** |
| apply_ops refused, all sessions | 5 (21 sessions) | 16 (23 sessions) | **3 (27 sessions)** |
| warnings per drawing (median), loose lines | 0, 0 | 0, 0 | 0, 0 |
| `wiring`, `wiring-bus` | 3/3, 3/3 | 3/3, 3/3 | 3/3, 3/3 |
| cost | 1.41 USD | 1.68 USD | 1.95 USD |

- **The old 17 cases are where they were:** 16/17 in `-8`, as in `-6`. The one that fails is `large` (9 lines across shapes: the layout's limit, as in every round). `from-mermaid` failed in `-7` (one line across a frame, left unmended) and passed in `-8` and `-6`: chance, as the earlier rounds showed.
- **`themed`** (「仕様書向け」のテーマで … 決済サービスだけ強調): in all four runs the model named the theme on the diagram (`theme:"仕様書向け"`) and wrote no colours. For the stress it never wrote `style:"accent"` at first: it made the drawing, then wrote `update … set:{style:"emphasis"}`. In `-7` that was refused (a word in `set.style`, and not the word `accent`), and after five refusals it painted the box orange — off the theme, so the case failed. Mended: `update` takes a role as `set.style` / `set.role`, other words for stress are stress (`emphasis`, `highlight`, `強調`…), refusals of a style say how stress is written, the instructions say it in the Style paragraph. In `-8`: 3/3, two apply_ops each (one run: three, one refusal — `style:{emphasis:true}`, then `style:"accent"` from the refusal's words).
- **`icons-ja`** (two libraries, tags in Japanese and English, file names that say nothing; the request says 防火壁, 負荷分散の装置, ファイルの置き場): 4/4 runs passed with one `list_icons` (empty query: all eleven icons with their tags and libraries) and one apply_ops, every box with the icon that suits it, ids of the second library written as `team:net/…`. The model did not name an icon by its tag; it took ids from the list. `icons` (the older case) the same.
- **Refusals in `-8` (3):** `update` with `fromSide` on a line (`annotated`; that is `reconnect` — known, deferred before), a line with one point (`sequence`), `style:{emphasis:true}` (`themed`).
- **Texts written as a shape's label** (`{type:"text", labels:{center:"…"}}`): 5 refusals in `-7`, in four sessions (none of this in `-6`'s 5). Not a fault of this work, but cheap to take: a text's or note's words are read from `label` / `labels.center`, a line's label from `labels.center`. 0 such refusals in `-8`.
- **`wiring-bus` took more steps in both of today's rounds:** apply_ops 4 (3–8) and 0.10 USD (0.09–0.16) in `-6`; 8 (8–10) and 0.23 (0.17–0.24) in `-7`; 7 (6–10) and 0.17 (0.16–0.38) in `-8`. It passed 3/3 each time with no warning. The CLI is the same. What changed for this case is only the instructions (13,879 → 15,625 characters with no settings: the theme paragraph, the stress sentence, the icon sentence). Six runs against three do not settle whether that is the cause; it is the one number that went the wrong way. `wiring` did not (3 (3–5) against 6 (5–10)).
- Of the 0.54 USD that `-8` cost more than `-6`: 0.23 is the two new cases with their repeats, 0.36 is `wiring-bus`, and the other 16 cases together cost 0.05 less.
- Not measured: whether `mcp.instructions` changes what the model draws (the design's "one case with ラベルは英語で"). mcp-check shows the words reach the instructions; no round was spent on their effect.

## Rulings

- **The default theme is laid on a drawing with nothing in it only** (MCP), and on ファイル → 新規 (app). A drawing that has things and no theme stays as it is when a default is set later.
- **`standard` says nothing.** Under it (and with no theme) drawings, tests and the old 17 cases are as before. The one exception, added after the first round: `style:"accent"` is a thick red line where the theme says nothing of stress, so that stress asked for is never silently nothing.
- A theme that has a `frame` role replaces the light gray dashed default of frames; `line.route` and `line.arrowheadSize` are the defaults of `connect` and `diagram` lines.
- `list_icons` ranks a name that *is* the word before a name that *has* it (the design said "name"); `library` is in the answer only when there are several libraries.
- **An icon named by a word** is taken when one picture is called that (tag or file name without extension), or one starred among several; else refused with the candidates' ids (decision 4).
- A library's id is made from its folder's name when it is added and never changes; the first library is `main`. Changing a library's folder renames it when its name was still the old folder's name (the drawer's 「フォルダを変更…」 kept its meaning: an existing smoke check).
- Libraries of a folder's settings are read by the MCP server only, before the user's; absolute paths and paths that leave the folder are passed over and said on stderr.
- The app looks for a folder's settings from the open drawing's folder upward (16 levels); an unsaved drawing has none.
- The settings window writes at once (no 保存 for the whole window; the theme form and the AI pane have their own). It changes the user's settings only; a folder's themes can be copied, not changed.
- A `settings.json` that cannot be read is taken as empty and never written over (the app says so in the window, the MCP server on stderr).
- Importing: nothing but new themes is ticked at first; a theme with a built-in theme's id cannot replace it.
- `update` with `set:{style:"dashed"}` is taken now (it was refused; `create` always took it).
- `-7` is kept in `eval/results/` beside `-8`: it is the record of the fault.

## Final review

- Self-review (no helper allowed by the task).
- Smoke, whole runs: after stage 1 — 838/838. After stage 2 — 4 failures and a crash: (1) the older check 「フォルダを変更…」 makes the chosen folder the root — a library kept its name when its folder changed (mended: see Rulings); (2–4 and the crash) the new block's own assumptions (cards out of sight at the card size an earlier step left). After stage 3 — 2 failures: the older check of the … menu's items (seven now, 設定…), and the new theme check assuming the next style konai-draw starts with. Then one run with a single failure of a timing check that this work does not touch (`fill: at 3× device pixels an open region is refused in under 150 ms` — 178 ms; it is sensitive to other work on the machine), then **908/908** with nothing else running. After the last change (stress words, labels): see the last line of this section.
- `a big list on a big drawing stays quick` (tests/ops.test.ts, limit 5 s) failed twice in whole `npm test` runs right after heavy jobs (5.1–5.4 s) and takes 0.7–1.2 s alone; the code it times is unchanged. Passing in every run since.
- Seen in the sample pictures and mended: the folder path stayed in the drawer under すべて (a `hidden` that CSS overrode); the note of the theme samples lay on the database.
- Last whole smoke on the final code (after the stress words and labels): **908/908**.

## Deferred minors

- minor (deferred): `wiring-bus` takes more steps and money than in `-6` (see The round); to be watched in the next round, and the instructions' length looked at if it stays.
- minor (deferred): the model writes stress as a second step (`update … style:"emphasis"`), not on the node when it makes it; one apply_ops more than needed.
- minor (deferred): a theme's `colors` (the palette for telling things apart) is kept and not yet used by any operation.
- minor (deferred): libraries of a folder's settings do not show in the app's drawer (MCP only).
- minor (deferred): a change of the libraries' order in the settings window reloads the drawer only when it is open; the background of a drawing is not part of undo, so この図に当てる undone leaves the theme's paper.
- minor (deferred): the effect of `mcp.instructions` on drawings is not measured.
- minor (deferred): `update` with `fromSide` / `from` in `set` on a line is still refused (that is `reconnect`); one refusal a round, as before.
- minor (deferred): `large` (the layout's limit) is the one case that does not pass.
