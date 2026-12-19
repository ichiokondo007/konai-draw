# 角の丸さ・色鉛筆の塗り・紙の色 — ledger

Plan: docs/superpowers/plans/2026-12-20-corner-radius-and-pencil-fill.md · Spec: docs/superpowers/specs/2026-12-20-corner-radius-and-pencil-fill-design.md (the owner's decisions: §6, all ten as recommended, 2026-12-20; what the implementation decided: §7)

Branch `feat/corner-radius-and-pencil-fill`, from main e9f9457. Not pushed, not merged.

## Tasks

- Before: npm test 837/837, mcp-check 39/39, smoke 908/908 on main.
- **Stage 1 — the corner's radius.**
  - `core/look.ts` (`cornerRadiusOf`, `readCornerRadius`, `cornerPatch`, `withCorner`, `lookFor`), `core/types.ts` (`cornerRadius?`), `core/scene.ts`, `core/elements.ts` (a new element carries a radius only with corners to round), `core/wrap.ts` (the next note's), `core/bindings.ts` (`sidePoint`: a place stays on the straight part of a side whose radius is written).
  - `core/ops.ts` (`style.cornerRadius`, `rounded: 16`, `update`, describe), `core/theme.ts` (roles carry it; laid on by restyle).
  - `render.ts`, `render/shared.ts`, `render/table.ts`, `render/text.ts`; `editor/panel.ts` + `index.html` (the slider under とがり / まる).
  - tests/corners.test.ts (8), seen failing first; smoke block `the corner's radius` (17 checks); mcp-check +1 (per server kind).
  - End of stage: npm test 845/845, build ok, mcp-check 41/41, smoke 923 ok and 1 failure: the timing check `fill: at 3× device pixels an open region is refused in under 150 ms` (174 ms) — not touched by this work, and green in the later runs made with nothing else going.
- **Stage 2 — pencil fills.**
  - `core/look.ts` (`fillLayers`, `fillCoverage`, `readFillDensity`, `hasFill`), `core/types.ts` (`FillStyle` + `pencil`, `fillDensity?`, `fillAngle?`), `core/scene.ts`, `core/palette.ts` (the way `pencil`), `core/table.ts`.
  - `core/ops.ts` (`fillStyle: "pencil"`, `fillDensity`, the preset `pencil`, describe says a fill that is not solid), `core/theme.ts` (roles carry fill, density; the built-in theme `pencil` 色鉛筆; a theme made from a drawing picks up corners and density), `core/warnings.ts` (a filled shape with no line behind another is no overlap; a text on a pencil fill is read against the fill mixed with the paper).
  - `render/shared.ts` (`fillOptions`), `render.ts` (layers, then the outline; freeshapes), `render/table.ts`; `editor/panel.ts` + `index.html` (色鉛筆, 塗りの濃さ), `editor/palette.ts`, `editor/settingsWindow.ts` (a role's fill, density and corners).
  - tests/pencil.test.ts (10), seen failing first; smoke block `pencil fills…` (19 checks, with pixels counted); mcp-check +1.
  - End of stage: npm test 855/855, build ok, mcp-check 43/43, smoke 940 ok and 1 failure of this stage's own new check (the pixel sampled for the paper colour lay under a window that is open in the whole run): mended.
- **Stage 3 — the paper's colour, a fill's direction.**
  - `core/look.ts` (`PAPER_COLORS`, `paperColor`; `fillAngle` as the way the lines run), `core/ops.ts` (`{op:"paper"}`, `OpsResult.paper`, `fillAngle`), `mcp/tools.ts` (the paper kept in the file, said by describe), `editor/paper.ts` + `index.html` (紙の色…), `editor/moreMenu.ts`, `editor/panel.ts` (線の向き).
  - tests/paper.test.ts (4), seen failing first; smoke block `the paper's colour, a fill's direction` (13 checks); mcp-check +1.
  - End of stage: npm test 859/859, build ok, mcp-check 45/45, smoke **953/953**.
- **After the first round (see The rounds):** `fill` / `stroke` / `roundness` / `radius` as words for a style's fields; the warning `covered` (an opaque filled shape drawn over the things it holds); the soft look and the area to colour in said in the Style paragraph and in the `apply_ops` description; the measure of `highlight-area` made what was meant. tests/pencil.test.ts (+2), tests/evalMetrics.test.ts (+2).
- **Final:** npm test 865/865 (837 before), build ok, mcp-check 45/45 (39 before), smoke 953/953 (908 before). No dependency added (package.json and package-lock.json unchanged against main).
- Sample pictures (not in Git): `.superpowers/corner-pencil-shots/` —
  - the radius at 0, 16, 64 (and none written; a note and a table): `1-corner-radius-0-16-64.png`; the slider: `1-corner-slider.png`;
  - the four fills and the five densities: `2-fill-styles-and-densities.png`; the panel: `2-fill-panel.png`; the directions: `2-fill-directions.png`;
  - an area coloured in: `3-highlight.png`, `3-highlight-palette.png`;
  - the four paper colours: `4-paper-white.png`, `4-paper-cream.png`, `4-paper-gray.png`, `4-paper-blue.png`;
  - the same drawing as the theme samples in 色鉛筆: `5-theme-pencil.png`;
  - written out as a PNG: `6-exported.png` (the file the app's PNG export wrote).

## The rounds (Sonnet = claude-sonnet-5-5, CLI 2.1.332; the two wiring cases and the two new cases three times)

Two whole rounds and one check of one case. **Cost: 2.01 (`-9`) + 1.97 (`-10`) + 0.12 (`-10b`: `soft-look` three times) = 4.10 USD** of the 5 allowed.

| | `-8` (before) | `-9` | `-10` | `-10b` |
|---|---|---|---|---|
| passed | 18/19 | 18/21 | 18/21 | — |
| the 19 old cases | 18/19 | 17/19 | 17/19 | — |
| `soft-look` (new) | — | failed 0/3 | failed 0/3 | **passed 3/3** |
| `highlight-area` (new) | — | passed 3/3 (failed 0/3 as counted then) | passed 3/3 | — |
| apply_ops refused, all sessions | 3 (27 sessions) | 10 (29) | 7 (29) | 1 (3) |
| warnings per drawing (median), loose lines | 0, 0 | 0, 0 | 0, 0 | 0, 0 |
| `wiring` | 3/3 | 3/3 | 3/3 | — |
| `wiring-bus` | 3/3 | 3/3 | 2/3 | — |
| cost | 1.95 USD | 2.01 USD | 1.97 USD | 0.12 USD |

- **The model answers of the 19 old cases replay to the same numbers** (`node eval/expected.ts`: none changed; tests/evalCases.test.ts). With nothing written, a drawing is as it was.
- **The 19 old cases, drawn by the model:** 17/19 in both rounds against 18/19. The two that fail are `large` (the layout's limit, every round) and `from-mermaid`: one line across a frame, left unmended (one apply_ops, no second look). That is the fault its own model answer has; the case has now passed in 2 rounds of 7 (`-6`, `-8`) and failed in 5 (`-4`, `-5`, `-7`, `-9`, `-10`). Nothing of this work is in its drawing (no corner, fill or paper field is written in either run).
- **`wiring-bus` failed once in `-10`** (run 2: 18 warnings — joint circles drawn on thin bar rails, and wires across the bars). The same drawing gets the same 18 warnings from main's code: it is the bar-rails variant known since `-6`, not this work. Steps and cost are where they were in `-8` (apply_ops 7 (5–11) and 7 (5–7) against 7 (6–10); 0.18 and 0.17 USD against 0.17).
- **`soft-look`** (色鉛筆で塗ったような、やわらかい … 箱の角は大きく丸めて): in `-9` and `-10` (six runs) the model rounded the corners (`cornerRadius` 32–40, after trying `roundness`) but coloured the boxes with `fillStyle:"hachure"` in pastel colours of its own — never `pencil`, never the theme — though the instructions named both. Two changes did not move it (the aliases; a sentence in the Style paragraph saying "pencil, not hachure"). The third did: one sentence in the **`apply_ops` tool description**. In `-10b`: 3/3, `theme:"pencil"` with `fillStyle:"pencil"` on the diagram in the first call, 1–2 apply_ops against 4–5, 0.03–0.04 USD against 0.05–0.07. **This last sentence was tried on `soft-look` only**: the other 20 cases were last drawn without it (`-10`).
- **`highlight-area`** (データベースとキャッシュのあたりを、黄色で薄く塗って): the model never used the preset. It made a yellow filled rectangle with a yellow outline over the two boxes — as a frame behind them (a `diagram` group, or `contains`), or see-through (opacity 40) over them. Both read as what was asked. The measure first demanded "no line", which was this work's idea of an area, not the request's: it now asks for a filled shape under the boxes (or see-through over them), and `-9` was counted again with it (3/3). All six runs kept every box and line of the start drawing as it was.
- **What the first round showed and was mended:** `style.fill` and `roundness` (3 refusals in `-9`) are taken as `backgroundColor`, `cornerRadius`; an opaque filled rectangle made over boxes hides them and nothing said so (the `covered` warning, with the reorder that mends it).
- **Refusals in `-10` (7):** a line with one point (`er`, `sequence`), `labels` on `connect` (`er`), `roundness` beside `cornerRadius` (`soft-look` ×2: the alias refuses the two together — it could let them pass when they say the same number), an arrowhead word and a broken JSON (`wiring-bus`).

## Rulings

- **With nothing written, everything is as it was**: no radius → the roundness worked out from the size; no density or direction → the hatch there was; places on a side move toward the straight part only where a radius is written.
- `fillAngle` is the way the lines run (0 level, 90 upright, 45 rising to the right); the drawing library's own angle counts from upright, and the first version passed it through — seen in the sample picture (0 drew upright lines) and turned.
- The preset `pencil` fills with the colour's second (light) step through MCP, as the design said (the third was tried and was too strong for an area behind things), and with the clicked step in the palette window.
- Hatched and cross-hatched fills are read against "half the fill, half the paper" as before (the design said to bring them to the new formula; they were not counted as solid, so nothing was wrong there). Only pencil uses its coverage.
- 紙の色… is a small window of its own (four colours and a colour input), not the style panel's colour window with the eyedropper, which is built round a style field.
- The paper is not part of undo; changing it marks the drawing as changed.
- `describe` says a fill that is not solid (it said nothing of fills before).
- A new warning kind, `covered`, came of the round: an opaque (50 % or more) filled shape drawn over things it holds. The model answers of all 21 cases and the smoke test have none.
- An area coloured in is exempt from `overlap` only behind the other shape and only with no line of its own; in front, the warning says the reorder.
- The theme editor shows a role's fill, density and corners; not the direction.
- `-9` is kept in `eval/results/`, counted again with the final measure of `highlight-area`.

## Final review

- Self-review (no helper allowed by the task).
- Whole smoke runs: after stage 1 — 923 ok, 1 timing failure (see Tasks); after stage 2 — 940 ok, 1 failure of the stage's own check, mended; after stage 3 — 953/953; after the last change — **953/953**.
- `a big list on a big drawing stays quick` (limit 5 s) failed in three whole `npm test` runs (5.1–5.5 s) and passed in the others; it takes 0.9–1.8 s alone. The operations it times take the same time on this branch and on main (measured side by side: 0.07–0.11 s and 0.16–0.21 s on both); the machine's load average was 7 at the time. Passing in the last runs.
- Seen in the sample pictures and mended: the fill's direction (above); the preset's colour.

## Deferred minors

- minor (deferred): the sentence in the `apply_ops` description was tried on one case only; the next round shows whether it costs anything elsewhere.
- minor (deferred): the model colours an area with a rectangle of its own (filled, with a line), not the preset `pencil`; the result is fine, the preset unused by it.
- minor (deferred): `roundness` beside `cornerRadius` with the same number is refused (2 refusals).
- minor (deferred): a style pasted from a shape with no radius onto one with a radius leaves the radius.
- minor (deferred): a theme's direction of fill cannot be set in the settings window (only in the file).
- minor (deferred): hit testing and anchors at a much rounded corner still take the square corner.
- minor (deferred): `from-mermaid` passes only when the model mends its one line across a frame (2 rounds of 7); `large` does not pass.
- minor (deferred): grain (ざらつき), paper textures and SVG export are not built, as decided.
