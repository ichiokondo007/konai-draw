# Leftovers (小さな残りの直し) — plan

Spec: docs/superpowers/specs/2026-12-22-leftovers-design.md. Ledger: docs/superpowers/2026-12-22-leftovers-ledger.md. Branch `fix/leftovers` from main 3094495 (1014 tests). Test first; no new dependency; the MCP texts not longer than before. The branch is pushed for the CI only (main is not). Merged into the local main when everything passes (the owner agreed).

## Stage 1: live sync's slide (spec §3)

- [x] The selection frame and the lit frame stand where the sliding element is shown.
- [x] 見る and the pointer slide the view there (300 ms; at once with less motion).
- [x] What moved and was reworked slides too (`movedOnly` → `reworkedMoves`).

## Stage 2: wiring and fontSize (spec §1, §2)

- [x] A dot on a rail drawn as a line is a joint (`jointsOf`; the evaluation's counting follows it).
- [x] `line over text` on a text element says where to move it (an operation).
- [x] `fontSize` on a shape, line or table is its `labelSize`; `labelSize` on a text or note its `fontSize`.

## Stage 3: the examples' leftovers (spec §6)

- [x] An er overview's relation that would run over another table goes round the outside.
- [x] `reconnect` takes `via`; a wireframe's arrows keep their ids.
- [x] The pick window changes a picture slot.
- [x] A kind's memory is part of undo (`History` meta).

## Stage 4: SVG export (spec §9)

- [x] `core/svgContext.ts`: a recording context; the drawing code unchanged.
- [x] The app: ファイル › SVG で書き出し… (a menu item, as PNG's is: there is no export window; spec §10). MCP `export`: `.svg`.

## Stage 5: the rest (spec §8, §7, §5, §4)

- [x] A folder's libraries in the drawer and the settings window (read only).
- [x] The timing tests measure CPU time (`cpuMs`), best of three.
- [x] Text width: decided (spec §5), nothing built.
- [x] Windows smoke: the cause found on the CI, mended, `continue-on-error` off if it is green.

## At the end

- [x] npm test, build, mcp-check, smoke. The MCP texts' length against main.
- [x] Evaluation, sonnet, before / after: wiring-bus, wiring, other-font / tight-boxes (fontSize), er-overview, wireframe, export cases, the live cases.
- [x] Docs (architecture, README), ledger, merge into the local main, tests again there.
