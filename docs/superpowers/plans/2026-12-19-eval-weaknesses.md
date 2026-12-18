# Weak points 1–4 of the first evaluation round — Implementation Plan

**Goal:** What an LLM ordinarily writes to change a text, a style or a line's points is taken instead of refused; where it cannot be, the refusal says what to write.

**Spec:** docs/superpowers/specs/2026-12-19-eval-weaknesses-design.md

## Global constraints

- Nothing that was accepted before changes its result; no change to the drawing's data or the file format; no new dependency.
- All of it is in `src/core/ops.ts` (and the MCP server's instructions): `update`, `label`, `styleFrom`, the unknown-operation message.

## Task 1: core (tests first, tests/ops.test.ts)

- [ ] `update` set: `labels` (a shape's texts by slot; null or "" removes; others stay), `text` / `label` (a shape's centre, a line's label, a text's or note's words), `style` (its fields as if written in `set`), `points` on a line or arrow (as in create; ends let go, route straight; id, style, label kept). Refusals that stay, with the hint.
- [ ] `label` without `slot`: centre for a shape, the line's for a line.
- [ ] `style` as one of solid / dashed / dotted, everywhere a style is read (create, connect, diagram nodes, edges, groups); any other word refused with an example.
- [ ] The unknown-operation message lists every operation `applyOps` has (a test reads both).
- [ ] The evaluation's model answers still give their numbers (tests/evalCases.test.ts untouched and green).

## Task 2: instructions, checks, the round

- [ ] `src/mcp/server.ts`: update, label, style, and one line on connect against free lines; tests/mcp.test.ts and scripts/mcp-check.mjs take one changed text through the server.
- [ ] npm test, build, mcp-check, smoke.
- [ ] `npm run eval:run -- --name 2026-12-19-light-sonnet-2`, score, report `--base 2026-12-19-light-sonnet`; numbers committed; README / architecture where they name these operations; ledger.
