# Corner radius, pencil fills, the paper colour — plan

Spec: docs/superpowers/specs/2026-12-20-corner-radius-and-pencil-fill-design.md (decisions: §6, all as recommended). Ledger: docs/superpowers/2026-12-20-corner-pencil-ledger.md. Branch `feat/corner-radius-and-pencil-fill` from main e9f9457. Test first; no new dependency; no push, no merge.

## Stage 1: the corner's radius

- [ ] `cornerRadius` (px) on rectangles, notes and tables: types, file reading, the radius drawn (absent: the roundness there was).
- [ ] The style panel: a slider under とがり / まる (0–64, 自動 when none).
- [ ] Operations and MCP: `style.cornerRadius`, `rounded: 16`, describe; themes carry it; ports kept off the round part.

## Stage 2: pencil fills

- [ ] `fillStyle: "pencil"`, `fillDensity` 1–5 (hatch and cross-hatch too): types, file, drawing (two layers, a cap on lines), tables.
- [ ] The style panel: 色鉛筆, 塗りの濃さ.
- [ ] Operations and MCP: the fields, the preset `pencil` (no line, light pencil fill), the palette's way; themes carry them; the built-in theme 色鉛筆; a filled shape with no line behind others is no overlap; the hint's colour mixed by coverage.

## Stage 3: the paper colour, the fill's direction

- [ ] 紙の色… in the … menu; `{op:"paper"}`; describe.
- [ ] `fillAngle`; four buttons; MCP.

## Each stage's end

- [ ] npm test, build, mcp-check, smoke; sample pictures in `.superpowers/corner-pencil-shots/`.

## Last

- [ ] Cases `soft-look` and `highlight-area`; one light round (Sonnet, wiring cases three times), compared with `2026-12-20-light-sonnet-8`, cap 5 USD; README, architecture; ledger.
