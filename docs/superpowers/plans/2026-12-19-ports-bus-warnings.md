# Connection points, lines to lines (bus) and more warnings — Implementation Plan

**Goal:** A wiring diagram can be said as an LLM thinks of it — parts with named pins, wires from pin to pin, shared rails — and what looks wrong in a drawing is said in the answer, so it can be mended without a render.

**Specs:** docs/superpowers/specs/2026-12-19-ports-and-bus-design.md · docs/superpowers/specs/2026-12-19-more-warnings-design.md (the owner took every recommendation of §10, 2026-12-19)

## Global constraints

- File version stays 2: every new field can be left out, and a file without them reads as before.
- No new dependency. Nothing that was accepted before is refused; drawings whose lines did not lie on each other look as they did.
- Names, wording and code are our own.
- Tests first (node:test under tests/), then the code; the screen through scripts/smoke.

## Stage 1: connection points, and several lines on one side

- [ ] `core/types.ts`, `core/ports.ts` (new): `Port`, `ports` on rectangles (and their shapes), diamonds, ellipses, pictures; reading from a file; a port's place (its `at`, or an even share of its side); names to ids (`GND`, `GND#2`).
- [ ] `core/bindings.ts`: an end on a port sits at the port; free ends keep clear of fixed places; lines between the same two boxes no longer lie on each other (straight: side by side; elbow and curve: sharing the facing side); a binding whose port is gone falls back.
- [ ] `core/scene.ts`: `ports` and a binding's `port` read and checked.
- [ ] `core/ops.ts`: `create` with `ports` (sized to hold them), `connect` / `reconnect` with `fromPort` / `toPort` and `"part.port"`, `update` `set.ports`, `describe`; `layout` leaves ports alone. Two warnings: a loose end on a shape, pins drawn as boxes. Dotted lines: `dashed` / `dotted` / `dash` taken, the refusal says the fields.
- [ ] Drawing: the dot and the name (`render`).
- [ ] The screen: ports shown while an end is dragged and snapped to; an end let go near an outline keeps its place; right-click adds, renames, removes a port.
- [ ] MCP instructions; the wiring model answer with ports; `pinLinks` and the wiring case's conditions in `eval/lib/metrics.ts`.

## Stage 2: a line tied to a line

- [ ] `core/bindings.ts`: a line or arrow as what an end is tied to (`at` along it, or the nearest point), in order (shapes' lines first), no rings; coming loose, copies, files.
- [ ] `core/ops.ts`: `connect` / `reconnect` to a line; `describe`. Drawing: the joint's dot.
- [ ] The screen: an end let go on a line is tied there.
- [ ] Evaluation: a bus is a joint on the way, a line others are tied to is not loose, tied lines do not cross; the `wiring-bus` case; the `sequence` model answer.

## Stage 3: the rest of the warnings

- [ ] `core/warnings.ts` (the warnings move out of ops.ts): warnings and hints, at most 8 of a kind; outside its frame, title covered, line over text, text over text, text too small; hints: lines cross (shared with the evaluation's count), crowded side, hard to read, very wide / tall, far apart, one-sided, loose end on a line.
- [ ] Thresholds counted on the drawings at hand (16 model answers, 32 LLM drawings) before they are fixed.
- [ ] `apply_ops` and `describe` answer `hints`; instructions; the evaluation counts kinds, passes on warnings only, and shows the old rule's pass beside it.

## Last

- [ ] npm test, build, mcp-check, smoke; sample pictures in `.superpowers/ports-bus-shots/`.
- [ ] One light round (Sonnet, 16 cases × 1, capped), compared with `2026-12-19-light-sonnet-2`; README / architecture; ledger.
