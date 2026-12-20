# MCP export — plan

Spec: docs/superpowers/specs/2026-12-20-mcp-export-design.md (decisions: §6, all twelve as recommended, 2026-12-20). Ledger: docs/superpowers/2026-12-20-mcp-export-ledger.md. Branch `feat/mcp-export` from main 64c0308. Stages 1 and 2 only; no push, no merge, no dependency.

## Stage 1: the whole drawing to a PNG

- [x] `core/pngMeta.ts`: a PNG's chunks read and written (CRC32 of its own), the mark of a konai-draw export. Tests first.
- [x] `core/exportOptions.ts`: scale (1–4, default 2), padding (0–200, default 16), background (the paper, a colour, transparent), read and checked. Tests first.
- [x] `editor/files.ts` `renderPng` / `renderDrawing`: scale, padding, background; a line's label on a transparent ground. `main/main.ts` `--konai-render` takes them.
- [x] `mcp/tools.ts` `exportPath` (inside the working folder, `.png`, parents made, overwriting only an export of konai-draw); `mcp/render.ts` `exportFile`; `mcp/server.ts` the tool `export` (≤ 300 characters) and one clause in the instructions.
- [x] Eval: `Case.files`, `Case.tools`, `Expect.exports`, `uses: "export"`; cases `export-png`, `export-readme`, `export-update`.
- [x] End: npm test, build, mcp-check, smoke; samples in `.superpowers/mcp-export-shots/`; the round (the three cases three times with and without; wiring-bus six times; the seven kind and template cases and wiring once).

## Stage 2: a part; a PNG that carries its drawing

- [x] `only: [key…]` (a frame or a group brings what it holds; lines with both ends inside; blurs over it).
- [x] The drawing in the PNG (`iTXt`, compressed; not when the drawing has a blur; `embed: false`); the app opens such a PNG as its drawing.
- [x] Eval: `export-part`; the scorer reads the drawing out of an exported PNG.
- [x] End: as stage 1's; whether stages 3 (SVG) and 4 (the app's export window) are wanted, said with the numbers.

Evaluation cost: 6 USD in all.
