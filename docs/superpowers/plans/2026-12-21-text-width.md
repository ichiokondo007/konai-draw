# Text width (B-4) — plan

Spec: docs/superpowers/specs/2026-12-21-text-width-design.md (decisions §5). Branch `feat/text-width`.

## Before

- [ ] Three cases where width matters (`english`, `tight-boxes`, `other-font`), with model answers and expected numbers.
- [ ] The evaluation before, on main's code: wiring-bus ×6, the three ×2, web3tier, themed, annotated (3 USD at most).

## Stage 1: the table of widths

- [ ] `scripts/font-widths.cjs` (`npm run font-widths`): the app, headless, measures every bundled font in its own canvas and writes `src/core/fontWidths.ts` (generated, in git). Only characters whose width is not the default.
- [ ] `src/core/textWidth.ts` `tableMeasure(text, size, font)`: the table, else the estimate (wide 1.0, emoji 1.25, other 0.6); an unknown font is Yusei Magic. Tests first.
- [ ] The MCP server measures with it; so does the evaluation's counting. The model answers' numbers looked at and written again.
- [ ] npm test, build, mcp-check.

## Stage 2: pairs

- [ ] The generator measures every pair of ASCII characters; `tableMeasure` adds them. Tests first.
- [ ] npm test, build, mcp-check.

## At the end

- [ ] Smoke: the table against the canvas (sample texts, five fonts, within 0.5 %); what an MCP-made drawing's texts do when the app opens it. Full smoke.
- [ ] Samples in `.superpowers/text-width-shots/`: before and after.
- [ ] The numbers of §3.2 before and after; the evaluation after (3 USD at most); wiring-bus 5/6 or better; the MCP's words unchanged.
- [ ] Spec §6 (what the implementation decided), README / architecture, the ledger.
