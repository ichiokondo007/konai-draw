# Shared rails as they get drawn, names that last between calls, anchors by hand — Implementation Plan

**Goal:** A model draws a wiring sketch that passes (`wiring` and `wiring-bus`), without being refused for a name it gave one call earlier; a person puts a line's end exactly where they want it on a shape with Alt.

**Spec:** docs/superpowers/specs/2026-12-19-bus-rails-and-refs-design.md (the owner took all five recommendations and added two conditions, §8; the anchor is §9)

## Global constraints

- File version stays 2 (`Binding.anchor` can be left out). No new dependency. Tests first.
- Nothing accepted before is refused, but: connect now refuses fields it does not know (it dropped them), and a `ref` that is already another element's key is refused as before.

## Task 1: names (core/ops.ts, tests/opsNames.test.ts)

- [ ] `create` / `connect` with `ref` and no `key`: the ref becomes the element's key when it can be one and is free.
- [ ] The refusal of a name that is no element says what a ref is; of a ref that is taken, who has it.
- [ ] `from` / `to` as `{id, port}`; connect refuses unknown fields with the list.
- [ ] Instructions' examples use `key`.

## Task 2: rails (core/warnings.ts, mcp/tools.ts, mcp/server.ts)

- [ ] A thin bar others are tied to counts as a rail: a line across it is no warning.
- [ ] A line crossing a rail it is not tied to is no `lines cross` hint (the evaluation's count stays).
- [ ] `apply_ops` answers `otherWarnings` (warnings elsewhere in the drawing).
- [ ] The wiring paragraph of the instructions says rails; the rail text under connect is shortened.

## Task 3: anchors (core/bindings.ts, scene.ts, ops.ts, editor)

- [ ] `Binding.anchor`: the end sits on that point of the shape; follows move, resize, turn; read from files; copies; fixed place for the sharing of a side.
- [ ] `connect` / `reconnect` `fromAnchor` / `toAnchor`; `describe`.
- [ ] Pointer: Alt = anchor where the end is let go (drawing and end drags); no Alt = the same rule for both (no kept place); Ctrl / ⌘ = tied to nothing. The mark while Alt is held.
- [ ] Right-click on a placed end: つなぐ位置を自動に戻す.
- [ ] Smoke checks and sample pictures (`.superpowers/anchor-shots/`).

## Task 4: the round

- [ ] `eval/run.ts --repeat wiring=3,wiring-bus=3`; one light round, compared with `2026-12-19-light-sonnet-5`; cap 5 USD.
- [ ] npm test, build, mcp-check, smoke; README, architecture; ledger.
