# Leftovers (小さな残りの直し) — plan

Spec: docs/superpowers/specs/2026-12-22-leftovers-design.md. Ledger: docs/superpowers/2026-12-22-leftovers-ledger.md. Branch `fix/leftovers` from main 3094495 (1014 tests). Test first; no new dependency; the MCP texts not longer than before. The branch is pushed for the CI only (main is not). Merged into the local main when everything passes (the owner agreed).

## Stage 1: live sync's slide (spec §3)

- [ ] The selection frame and the lit frame stand where the sliding element is shown.
- [ ] 見る and the pointer slide the view there (300 ms; at once with less motion).
- [ ] What moved and was reworked slides too (`movedOnly` → `reworkedMoves`).

## Stage 2: wiring and fontSize (spec §1, §2)

- [ ] A dot on a rail drawn as a line is a joint (`jointsOf`; the evaluation's counting follows it).
- [ ] `line over text` on a text element says where to move it (an operation).
- [ ] `fontSize` on a shape, line or table is its `labelSize`; `labelSize` on a text or note its `fontSize`.

## Stage 3: the examples' leftovers (spec §6)

- [ ] An er overview's relation that would run over another table goes round the outside.
- [ ] `reconnect` takes `via`; a wireframe's arrows keep their ids.
- [ ] The pick window changes a picture slot.
- [ ] A kind's memory is part of undo (`History` meta).

## Stage 4: SVG export (spec §9)

- [ ] `core/svgContext.ts`: a recording context; the drawing code unchanged.
- [ ] The app's export window: PNG / SVG. MCP `export`: `.svg`.

## Stage 5: the rest (spec §8, §7, §5, §4)

- [ ] A folder's libraries in the drawer and the settings window (read only).
- [ ] The timing tests measure CPU time (`cpuMs`), best of three.
- [ ] Text width: decided (spec §5), nothing built.
- [ ] Windows smoke: the cause found on the CI, mended, `continue-on-error` off if it is green.

## At the end

- [ ] npm test, build, mcp-check, smoke. The MCP texts' length against main.
- [ ] Evaluation, sonnet, before / after: wiring-bus, wiring, other-font / tight-boxes (fontSize), er-overview, wireframe, export cases, the live cases.
- [ ] Docs (architecture, README), ledger, merge into the local main, tests again there.
