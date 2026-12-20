# 文字幅（B-4）— ledger

Plan: docs/superpowers/plans/2026-12-21-text-width.md · Spec: docs/superpowers/specs/2026-12-21-text-width-design.md (the owner's decisions: §5, all ten as recommended, 2026-12-21; what the implementation decided: §6)

Branch `feat/text-width`, from main eefd0a3. Not pushed, not merged.

## Tasks

- Before: npm test 949/949, mcp-check 62/62, smoke 1083 checks on main (eefd0a3).
- Cases (c. "eval: three cases…"): `english`, `tight-boxes`, `other-font` with model answers; 36 cases.
- Before, on main's way of measuring (`text-width-before`, sonnet, 2.00 USD of 3): wiring-bus 4/6; web3tier, themed, annotated 3/3; english 2/2; tight-boxes 2/2; other-font 2/2 (8 and 13 refusals over the font's id); apply_ops per session 7 (median).
- Stage 1 (c. "feat: text width 1"): `core/textWidth.ts` tableMeasure, `core/fontWidths.ts` (generated), `scripts/font-widths.cjs`; the server and the evaluation's counting measure with it. npm test 956/956. Thirteen model answers' widths changed (1–18 px), nothing else.
- Stage 2 (037f8bf): pairs of ASCII characters; ffi / ffl (found by the samples: Yomogi draws ffi one letter narrower); the unit 1/10000 of the size; the smoke checks; `eval/widths.ts`. npm test 958/958, build, mcp-check 62/62.
- After (`text-width-after`, 1.83 USD; `text-width-after-font`, 0.24 USD — 2.07 of 3): wiring-bus 5/6; web3tier, themed, annotated 3/3; english 2/2; tight-boxes 2/2; other-font 1/4; apply_ops per session 6.
  - other-font: the three that failed stopped at the font's id ("fontFamily must be a font id", 7–10 refusals), no title placed; before, the same refusals (8, 13) and a lucky guess. Not the width of text. Left as it is and reported (outside B-4; the MCP's words are not to grow).
  - False alarms about text: 2 before (tight-boxes, both runs: "label too big … Kafka:" — it fits), 0 after. Texts sized anew on opening: 14 of 15 before, 0 of 14 after. The title off the middle (other-font): 4 and −22 px before, 0 after.
- Smoke: the first full run ran beside the evaluation (its renders start the app): 1083 ok, 1 FAIL — "polish: 追いかける stays on when the person moves the view" (the turn of the wheel was not taken within 3 s); the two new checks passed. Run again alone: the same FAIL. Not the machine: the check passes only when the pictures of stage 3 are taken (KONAI_POLISH_SHOTS) — the clock was put past the view's slide inside the picture loop only. **A plain `npm run smoke` on main fails this one check since stage 3 was merged**; every full run of stage 3 had the pictures on. Mended in the test (the clock is put on either way); the app's code is not touched by it.
- At the end: npm test 958/958, build, mcp-check 62/62, smoke 1084 ok, 0 FAIL (a plain run with the width samples on; two new checks; the one check that only runs with stage 1's pictures is not in the count).
- Fonts by name (owner: "mend the font names too, then merge"): `fontNamed` — id, the app's name (筆ペン), a family (Zen Kurenaido); labelFont / fontFamily / font taken for the word the element has; a refusal names the fonts there are; a new note takes its font. Tests first (tests/opsFonts.test.ts, 5). npm test 963/963, build, mcp-check 62/62; the MCP's descriptions unchanged.
  - other-font ×4 (`text-width-font-names`, 0.36 USD): 4/4; refusals 2, 2, 1, 2 (before: 8, 13 on main's measuring; 7, 7, 20, 10 after the table).
  - Smoke after it: 1084 ok, 0 FAIL.
  - wiring-bus (`text-width-final-bus`, 1.18 USD): 5 of 5 run passed; the sixth was not run — the cap was reached (1.54 USD in all against 1.5: the fifth run went over it).

## Numbers of the width itself (`.superpowers/text-width-shots/`)

- The table against the canvas: 23 lines × 5 fonts × 3 sizes, the worst 0.0009 % apart.
- An English drawing made the server's way and opened in the app: texts sized anew 5 of 5 → 0; boxes not the app's own 5 of 8 (90 px at most) → 0; the drawing 1,896 px against the app's 1,797 → 1,797 / 1,797.
- Lines against the canvas (20 px), before → after: 314 stored lines in konai-font p95 +10.8 % → 0 %, within ±2 %: 67 % → 99 %, worst −40 / +36.5 % → −6 / 0 % (Ω, a font of the system); 30 English lines in konai-font median +13.4 % → 0 %, in Zen Kurenaido +34.8 % → 0 %.

## Rulings

- The table holds what differs from the estimate (937–1,117 characters a font), not only what is not a whole size wide: simpler to make and to read back; 37 KB.
- 1/10000 of the size, not 1/1000: the app sizes a text anew at half a pixel.
- ffi / ffl taken in though the design left three letters out: a sample showed 4.7 %.
- The font's id not found by its Japanese name: reported, not mended.

## Deferred / open

- Characters a font of the system draws (Greek, some arrows and signs, emoji): estimated.
- Pairs of kana (Klee One: ザー +1 %). Bold and italic in tables.
- A font's id by its Japanese name (筆ペン): accept the name, or name the ids when refusing.

