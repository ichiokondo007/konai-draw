# Bézier curves for lines and outlines (線と図形のベジェ曲線) — ledger

Plan: docs/superpowers/plans/2026-12-22-bezier.md · Spec: docs/superpowers/specs/2026-12-22-bezier-design.md. Branch `feat/bezier` from main f7e698c. Pushed for the CI (the owner allowed this branch); main not pushed.

| When | What | Result |
|---|---|---|
| 2026-12-22 | Before: npm test on main's code (f7e698c) | 1041 pass |
| 2026-12-22 | The code read (routes, waypoints, freeshapes, ties, ops, the MCP texts); the design written, the plan | — |
| 2026-12-22 | Stages 1–3: the curve (`bezier.ts`), a line's curve with handles, a freeshape's curve form, a box made a free curve, the cloud | npm test 1041 → 1072 pass |
| 2026-12-22 | Stage 4: the app (points, handles, Alt+click, double click, 形 › 曲線, 自由な曲線に変える), the smoke step `curves` (21 checks) | smoke 1129 ok / 0 FAIL (draw, restore, curves) |
| 2026-12-22 | Stage 5: MCP — `via` with `route:"curve"`, `freeshape` from `points` or `contains`, describe; found on the way and mended: a pencil fill was not drawn on a freeshape that is not by hand; a cloud's title sat on its bumps (a curve freeshape's texts now go in its points' box) | npm test 1078 pass; mcp-check 70 ok / 0 FAIL |
| 2026-12-22 | The file format: `handles` on curve lines and curve freeshapes (optional; version 2 stays). The sample file holds one of each | old files read as they did (the sample was byte for byte the same until the two were added); main's code reads the new sample: the curve line as the automatic curve, the curve freeshape by hand |
| 2026-12-22 | Live sync: a shaped curve tied to a shape that moved was counted as changed (its end handle's numbers follow the end); its print is now its points, handles and the end handles' tips as places | npm test 1081 pass |
| 2026-12-22 | CI on feat/bezier (8e57db6), started by hand (the workflows run on pushes to main only) | ci success (4 m 52 s), smoke success (Ubuntu and Windows, 12 m 32 s) |
| 2026-12-22 | Evaluation 1, sonnet, 8 cases (cloud-background ×3, curved-arrow ×3 new; web3tier, highlight-area, annotated, wiring, soft-look, edit-keyed), before = main's server built apart | before 8/8 pass, 0.95 USD; after 8/8 pass, 1.07 USD. Not better: the model did not use the new forms — it drew a cloud box by coordinates (before 8, 5, 6 apply_ops; after 3, 3, 5) and wrote the curved arrow as `create` of an arrow with `from` / `to` (refused: "points must be…"), then by points (before 4, 4, 6 apply_ops, 0.22 USD; after 10, 5, 7, 0.39 USD) |
| 2026-12-22 | So: what the model writes is taken as meant — `create` of a line with `from` / `to` is a connect; a diagram group `shape:"cloud"` and `type:"cloud"` with `contains`; a cloud is a frame for the layout; `update set:{contains}`; an edge's `via` with `layout:"keep"` | npm test 1085 pass; mcp-check 72 ok / 0 FAIL |
| 2026-12-22 | Evaluation 2, the same cases, after | 8/8 pass, 0.67 USD (before 0.95). cloud-background: 1, 5, 3 apply_ops, 0.15 USD (before 8, 5, 6; 0.33) — all three as one diagram group with shape cloud; curved-arrow: 4, 4, 3 apply_ops, 0.18 USD (before 4, 4, 6; 0.22), no coordinates. The old cases pass as before. The dearest run 0.17 USD (the cap of 0.6 not raised). All three evaluations together 2.69 USD |
| 2026-12-22 | The MCP texts, main → this branch | instructions 18,277 → 18,235 characters (the tools' descriptions 2,769, unchanged) |
| 2026-12-22 | At the end, this branch | npm test 1085 pass; build; mcp-check 72 ok / 0 FAIL; smoke 1129 ok / 0 FAIL (local); CI on 365e136: ci success, smoke success (Ubuntu and Windows) |
