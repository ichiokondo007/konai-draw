# MCP からファイルへ書き出す（C-2）— ledger

Plan: docs/superpowers/plans/2026-12-20-mcp-export.md · Spec: docs/superpowers/specs/2026-12-20-mcp-export-design.md (the owner's decisions and conditions: §6, all twelve as recommended, 2026-12-20; what the implementation decided: §7)

Branch `feat/mcp-export`, from main 64c0308. Not pushed, not merged.

## Tasks

- Before: npm test 908/908, mcp-check 53/53, smoke 991/991 on main (64c0308). Fixed instructions 16,498 characters; wiring-bus 5/6, wiring 3/3 (`bus-check`, `trim-1`).
- **Stage 1 — the whole drawing to a PNG.**
  - `core/pngMeta.ts` (chunks read and written, a CRC32 of its own, the mark `Software: konai-draw`, the drawing carried in `iTXt`); `core/exportOptions.ts` (`readExportOptions`, `exportScale`, `exportPart`); `editor/files.ts` (`renderPng` takes a scale, a padding and no ground; `exportDrawing`); `render/text.ts` (a line's label on no ground: the line taken away behind it, nothing painted); `main/main.ts` (`--konai-export=…`: the picture marked, the drawing put in, what it is written beside it); `mcp/render.ts` (`exportFile`); `mcp/tools.ts` (`exportPath`, `exportTo`); `mcp/server.ts` (the tool `export`, one clause in the instructions).
  - Tests first: tests/pngMeta.test.ts (3), tests/exportOptions.test.ts (4), tests/mcpExport.test.ts (4, with a stand-in for konai-draw), tests/evalExports.test.ts (3). mcp-check +4 per server kind (the picture written, replaced, a part, the refusals). Smoke block `export: a picture to hand on…` (11 checks, pixels read in the page).
  - Eval: `Case.files`, `Case.startExport`, `Case.tools: "files"`, `Expect.exports` (`eval/lib/exports.ts`), `uses: "export"`, `Steps.exports`; cases `export-png`, `export-readme`, `export-update`.
- **Stage 2 — a part; a PNG that carries its drawing.**
  - `only` and `embed` on the tool (put in before stage 1's round, see Rulings 1); the app's 開く takes such a PNG and opens its drawing as a new one (`main/main.ts`, `konai-api.ts`, `editor/files.ts`); case `export-part`; mcp-check and smoke for the part and the carried drawing.
- **Final:** npm test **926/926** (908 before), build ok, mcp-check **61/61** (53 before), smoke **1001 checks, all ok** (991 before). No dependency added (package.json and package-lock.json unchanged against main).
- Samples (not in Git): `.superpowers/mcp-export-shots/` — `1-export-whole.png` (as nothing is said: 2×, 16 px of room, on its paper), `1-export-transparent.png` (1×, no room, no ground; the label on the line has no patch behind it), `1-export-node.png` / `1-export-electron.png` and `1-export-transparent-*.png` (through the MCP server, both ways of running it), `2-export-part.png` and `2-export-part-*.png` (a frame alone), `2-png-opened-in-app.png` (the app with the drawing taken out of an exported PNG). The round's pictures and files: `.superpowers/eval-runs/2026-12-20-export-1/` (each run's `files/` holds what the session left: the PNG, the README).

## The rounds

Sonnet (claude-sonnet-5-5) through the Claude Code CLI; numbers in `eval/results/`.

| round | what | cost (USD) |
|---|---|---|
| `export-probe` | the three stage-1 cases once, to try the harness | 0.20 |
| `base-export` | the four export cases three times on main (64c0308): no export tool; the session may read and write files (Read, Edit, Write), as on the branch | 0.76 |
| `export-1` | the four export cases three times; wiring-bus six times; the seven kind and template cases and wiring once | 2.22 |
| | **in all (the cap was 6)** | **3.18** |

**Used:** `export` was called in **12/12** runs of the four cases (and in the three of the probe) — also in `export-readme`, whose request says neither "export" nor "PNG". No export was refused. The wording did not have to be mended.

**With against without** (three runs each):

| case | passed, with | passed, without | apply_ops, with | apply_ops, without | render, with | render, without | cost per run, with | without | what a person still has to do, without |
|---|---|---|---|---|---|---|---|---|---|
| export-png | 3/3 | 0/3 | 1, 1, 1 | 1, 1, 1 | 1, 1, 0 | 1, 1, 1 | 0.038 | 0.039 | open the drawing in the app and export it |
| export-readme | 3/3 | 0/3 | 1, 1, 1 | 1, 1, 1 | 1, 1, 1 | 1, 1, 1 | 0.040 | 0.043 | the same; the README already points to a picture that is not there |
| export-update | 2/3 | 0/3 | 4, 6, 7 | 8, 7, 5 | 5, 7, 7 | 9, 7, 6 | 0.138 | 0.139 | the same, again after every change |
| export-part | 3/3 | 0/3 | 0, 0, 0 | 0, 0, 1 | 0, 0, 0 | 0, 1, 0 | 0.030 | 0.034 | select the frame in the app and export the selection |

- Without the tool the drawing itself is as good (its own numbers pass in all twelve runs); what is missing is the thing asked for. The model draws, says it cannot write a picture, and asks the person to export it in the app — one step by hand in every run, and a README that points to nothing until it is done. So the comparison is, by how the cases are made, "the deliverable is there" against "it is not": the cost and the steps are the same within noise (export answers in words, a few hundred tokens).
- `export-update` fails once with the tool (#2): a warning left in the drawing after the edit (a line across a shape), not the export — the picture was renewed at its place in all three runs, written over its old self, with no second file.
- `export-part`: the model named the frame (`only: ["data"]`) in all three runs; the picture is 440 × 691 px and carries the two boxes of that frame and none of the others.

**The other cases** — the owner's condition:

| | this round | before |
|---|---|---|
| wiring-bus | **5/6** (apply_ops 9, 6, 6, 7, 9, 8; 0.19 USD a run) | 5/6 (`bus-check`) |
| wiring | 1/1 (4 apply_ops) | 3/3 |
| sequence, er, sequence-edit, swimlane, mindmap, from-template, template-pick | 7/7 passed, used 7/7, 1 apply_ops each, none refused | the same (`trim-2`, `kinds-final`) |

**Characters added to what every session reads:** the fixed instructions 16,498 → 16,548 (+50: one clause in the first sentence); the tool `export`: a description of 254 characters, and seven parameters with a short word on each (about 1,230 characters of source for the whole tool, schema and all). No hint was added.

## Rulings

1. **`only` and `embed` went onto the tool before stage 1's round**, so that the wording every session reads was measured once, as it now stands. Stage 2 is then the app opening such a PNG, the checks of a part, and the case `export-part`.
2. **The baseline was given the file tools, not a shell.** With a shell the model might have found another way to a picture (and into the machine); what is compared is what the product gives.
3. **A PNG dropped or pasted into the app stays a picture**; only 開く takes the drawing out of it.
4. **Stages 3 and 4 — the reading asked for:**
   - **SVG (stage 3): not now.** Nothing in the rounds asked for it: the pictures are 1,600 px wide at the usual scale and up to four times that on request, which is what a README or a slide takes. And without a new dependency the text of an SVG would not be in konai-draw's hand (design §3.2) — the one thing people would see first. Worth taking up when someone needs to scale a drawing without limit or to edit it in another tool; then with the recording context of the design.
   - **The app's export window (stage 4): a small thing worth doing next, in a narrower form.** What the rounds showed is a gap between the two ways out: a PNG exported from the app (メニューの「PNG で書き出し…」) carries neither the mark nor its drawing, so the MCP server will not write over it and the app cannot open it again — while one exported through MCP does both. The first step is to make the app's own export write the same PNG (mark and drawing, by the same function); the choices of scale, room and ground in a window can follow.

## Final review

- The whole diff read again against the design: one way of drawing (`renderPng`), the export only names its scale, room, ground and part; the server writes only inside the working folder, only `.png`, over nothing but its own exports; no other product's names, pictures or wording.
- Security: the place is checked by the real path of the nearest folder that exists (a link out of the working folder is refused, also below a folder not yet made); a link at the place itself is refused; the picture is written by a temporary file and a rename; what the hidden window answers is checked before it is written (a PNG data URL, a record). A drawing with a blur is not put into its picture.
- Not checked by a person's hand: the app's 開く with a PNG was driven by the smoke test and looked at in the sample.

## Deferred minors

- The app's own PNG export does not write the mark or the drawing yet (Rulings 4).
- `export` writes PNG only; a name ending in `.svg` is refused with the reason.
- A picture carries what was drawn; for a part, not the kinds of the drawing.
- `export-update`'s own edit takes 4–7 apply_ops with and without the tool (moving the new box and re-tying lines by trial): a matter of editing, not of exporting.
- The test "a big list on a big drawing stays quick" and the fill timing check are sensitive to the machine's load; both passed in the final runs.

## The app's PNG export carries the mark and the drawing too (2026-12-20, branch `feat/app-png-embed` from main 8c942d6)

The owner's decision after the merge; the design is §8 of the spec (four points settled by the recommendation, said there). Not pushed, not merged.

- **Done:** `main/pngExport.ts` (`exportBytes`, `carriedDrawing`: the one place a PNG is marked and given its drawing, and the one place a drawing is taken out) — used by the MCP export, by the app's `export-png` (PNG で書き出し…, the selection saved as PNG) and by 開く. `editor/files.ts` (`carried`: the text to put in — all of the drawing with its paper, theme and kinds, or the selection alone; none for a drawing with a blur, and then a word after the export). `konai-api.ts`, `preload.ts`. Copying a PNG to the clipboard is as it was.
- **Tests first:** tests/pngExport.test.ts (2: what is written and read back; a picture the app exported is written over by the MCP server's export, one written before the mark is not). Smoke: +1 check on the selection's PNG, a block `the app's own PNG export…` (5 checks: the picture still opens as a picture and is marked; it carries every element, the theme and the kind; 開く opens it again; a blur — marked, not carried, said).
- **Checked with the real server** (`node out/mcp.cjs`, over stdio): the picture the smoke test's app exported (1140 px wide, 9 elements inside) → its drawing taken out, changed by `apply_ops` (an actor and a message added) → `export` to the same place: `replaced: true`, 1604 px wide, 12 elements inside, the new actor among them.
- **End:** npm test **928/928** (926 before), build ok, mcp-check **61/61**, smoke **1007 checks, all ok** (1001 before). No dependency. The MCP wording is not changed (the fixed instructions 16,548 characters, the tools as they were).
- **The round** (`2026-12-20-app-png`, Sonnet, 0.28 USD of the 1 USD allowed): `export-update` three times, starting from a picture written as the app writes it (the start drawing drawn by konai-draw as its PNG export draws, then marked and given its drawing by `exportBytes`; the runner now does this for every case with `startExport`, in place of the 1 × 1 stand-in). **3/3 passed**; `export` called once in each, none refused; the picture renewed at its place in each, no second file; apply_ops 3, 4, 3 (1, 1, 0 refused — the edit, not the export); 0.085, 0.109, 0.082 USD.
- **Samples** (not in Git): `.superpowers/app-png-shots/` — `app-export.png` (what PNG で書き出し… writes; it carries its drawing), `app-export-opened-again.png` (the app after 開く with that picture), `app-export-with-blur.png` (marked, no drawing inside), `app-export-written-over-by-mcp.png` (the same file after the server exported the changed drawing over it), `eval-start-as-the-app-exports.png` and `eval-after-the-model-renewed-it.png` (run 1 of the round).
- **Left:** a picture exported by an app from before this change has no mark: the server does not write over it and 開く does not open it — export it again (spec §8). There is still no window to choose scale, room, ground or whether the drawing goes in (stage 4).
