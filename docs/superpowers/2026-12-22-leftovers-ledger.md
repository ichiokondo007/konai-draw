# Leftovers (小さな残りの直し) — ledger

Plan: docs/superpowers/plans/2026-12-22-leftovers.md · Spec: docs/superpowers/specs/2026-12-22-leftovers-design.md. Branch `fix/leftovers` from main 3094495. Pushed for the CI (the owner allowed this branch); main not pushed.

| When | What | Result |
|---|---|---|
| 2026-12-22 | Before: npm test on main's code (3094495) | 1014 pass |
| 2026-12-22 | Every item looked into; the design written (nine sections), the plan | — |
| 2026-12-22 | CI on the first push (the page as it comes on Windows, probes of setting its size) | ci green on Windows, Linux, macOS; smoke: Ubuntu 1094 ok / 1 FAIL (a row's place read before the table was measured again — the test's), Windows 575 ok / 11 FAIL and a crash: the page was 1264 × 735, not 1280 × 772 |
| 2026-12-22 | Stages 1–3, the timing tests; the smoke test sets the page's size on Windows too | npm test 1022 pass; CI: smoke Ubuntu 1101 ok / 0 FAIL, Windows 1097 ok / 4 FAIL (less motion asked for by the system; the temporary folder's short name; a picture taken before the page drew) |
| 2026-12-22 | Stage 4 (SVG), stage 5 (a folder's libraries), the four Windows checks | npm test 1037 pass; mcp-check 68 ok / 0 FAIL; smoke (local) 1108 ok / 0 FAIL. One run made under load (two evaluations beside it) failed one timing check (taking a change into 2,000 boxes: 466 ms against 200 ms); alone it passes |
| 2026-12-22 | Found on the way: an SVG's clip was moved twice (a hand-drawn shape's hatching was cut away) — seen by looking at the SVG in Chromium beside the PNG; mended, and the smoke test now counts the hatching's colour in both | — |
| 2026-12-22 | Found by the evaluation: `update` by key / target / without set, a font's English name, a font on a diagram's node; found by trying it: through the MCP server `update`'s icon and a template's picture slot were refused (`no icon`) since main | npm test 1041 pass; mcp-check 68 ok / 0 FAIL |
| 2026-12-22 | The MCP texts (instructions + tools), main → this branch | 24,215 → 24,206 characters |
| 2026-12-22 | CI with a Windows smoke failure failing the whole (`continue-on-error` off), five pushes | smoke: d21aa58 Windows 1108 ok / 0 FAIL, Ubuntu 1108 / 0; 9fe18e0 Windows 1107 / 1 (the preferences file read before it was written: the check now waits), Ubuntu 1108 / 0; 0d3f00f and e6dd9a0 both 1108 / 0 on both (84ff6bd's run was cancelled by the next push). ci (unit tests, mcp-check, the package) on e6dd9a0: green on Windows, Linux, macOS — after two unit tests that failed on Windows only were mended (the timing measure's own test leaned on the processor clock's step; a rename over a file the watch was reading) |
| 2026-12-22 | At the end, this branch | npm test 1041 pass; build; mcp-check 68 ok / 0 FAIL; smoke 1108 ok / 0 FAIL (local, and on the CI on Windows and Ubuntu) |

## The evaluation (sonnet), before and after

Before: main's server (3094495, built apart, `--server`). After: this branch. The same cases, the same counting (this branch's `eval/`). No session passed 0.6 USD (the most: 0.34), so the cap was left as it is.

| Case | Before | After |
|---|---|---|
| wiring-bus ×3 | 3/3 pass; apply_ops 10.3, 96 s, 0.287 USD, crossings 1.3, warnings read 18 | 3/3 pass; apply_ops 5.7, 55 s, 0.162 USD, crossings 0, warnings read 7 |
| wiring ×2 | 2/2; apply_ops 5.5, 31 s, 0.121 USD | 2/2; apply_ops 6.0, 30 s, 0.114 USD |
| tight-boxes ×2 | 2/2; apply_ops 4.0, refused 2.0, 0.059 USD | 2/2; apply_ops 3.0, refused 1.0, 0.050 USD — on the last build (`update` by target): apply_ops 2.5, refused 0.5, 0.047 USD |
| other-font ×2 | 2/2; apply_ops 5.5, refused 2.0, 0.073 USD | 2/2; apply_ops 6.0, refused 2.0, 0.080 USD — on the last build: refused 1.5, 0.091 USD (what is left: the model asks for a font that is none to read the list; a font in a diagram's style, taken since) |
| er-overview ×2 | 2/2; 1 apply_ops, 0.036 USD | 2/2; 1 apply_ops, 0.037 USD |
| wireframe ×2 | 2/2; 1 apply_ops, 0.043 USD | 2/2; 1 apply_ops, 0.043 USD |
| export-png ×1 | pass, 0.053 USD | pass, 0.046 USD |
| export-svg ×2 (new) | — (main has no SVG) | 2/2 pass: docs/architecture.svg 820 × 232, 1 apply_ops, 1 export, 0.035 USD |
| live-selected, live-user-change, live-conflict ×1 | 3/3 pass; refused 1 each | 3/3 pass; refused 0, 1, 0 |

Cost: before 1.72 USD, after 1.39 USD, the two cases again on the last build 0.28 USD — 3.39 USD in all. Numbers: `eval/results/leftovers-before.json`, `leftovers-after.json`, `leftovers-after-2.json`.
