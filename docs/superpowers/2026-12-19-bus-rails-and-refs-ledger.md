# 共通の線の描かれ方・呼び出しをまたぐ名前・Alt のアンカー — ledger

Plan: docs/superpowers/plans/2026-12-19-bus-rails-and-refs.md · Spec: docs/superpowers/specs/2026-12-19-bus-rails-and-refs-design.md (the owner's decisions and two conditions: §8; the anchor: §9; what the implementation decided: §9.4)

Branch `fix/bus-rails-and-refs`, from main dbc23ba. Not pushed, not merged.

## Tasks

- Before: npm test 782/782, mcp-check 32/32, smoke 831/831 on main.
- **Task 1 — names.** `core/ops.ts`: a `ref` given without a `key` is the element's key (`lasting`), in `create` and `connect`; "no element X" says what a ref is; a ref another element is called is refused with whose it is; `from` / `to` as `{id, port}`; `connect` refuses fields it does not know. tests/opsNames.test.ts (5), seen failing first. Seven older tests assumed a ref leaves no key (their scenes now use a ref with a space in it, or expect the key).
- **Task 2 — rails.** `core/warnings.ts`: a rail is a line, or a thin bar (no text, at most 24 px wide, 8 times as long), that two or more lines are tied to; a line across a rail is neither `line across a shape` nor `lines cross`. `mcp/tools.ts`: `otherWarnings`. `mcp/server.ts`: the wiring paragraph says rails, examples name by `key`. tests/warnings.test.ts (+1), tests/mcp.test.ts (+1).
- **Task 3 — anchors.** `core/types.ts` `Binding.anchor`; `core/bindings.ts` (`anchorPoint`, `anchorAt`, `anchorTargetAt`, `anchorEdge`, `spotOf`); `core/scene.ts`; `core/ops.ts` (`fromAnchor` / `toAnchor`, describe); `editor/pointer.ts` (`tieAt`, `retie`, the key listeners); `render/overlay.ts` (the mark); `editor/ports.ts` (つなぐ位置を自動に戻す). tests/anchors.test.ts (6), seen failing first; smoke checks `anchor:` (9).
- **Task 4 — the round.** `eval/run.ts --repeat`; one trial of the two wiring cases, then the round.
- **Final:** npm test 795/795 (782 before), build ok, mcp-check 32/32, smoke 838/838 (831 before: 9 new `anchor:` checks, the 2 of B-2's kept place taken out). No dependency added (package.json and package-lock.json unchanged against main).
- Sample pictures (not in Git): `.superpowers/anchor-shots/` — `1-alt-held-on-the-outline.png` (the diamond between two ports: no snapping), `2-anchored-on-the-outline.png`, `3-anchor-follows-a-resize.png`, `4-alt-pressed-while-held-inside.png`, `5-right-click-on-an-anchored-end.png`, `6-a-line-drawn-with-alt.png`, `7`–`9` the round's wiring-bus (rails as lines, rails as bars) and wiring drawings.

## What changed for a person at the screen

- **Alt** held while a line's end is let go on a shape: the end is fixed on that point (outline or inside, a big shape's inside too), before any snapping. A diamond shows where while Alt is held; pressing or letting go of Alt during the drag switches at once. For a line being drawn (Alt at the press fixes the start, at letting go the end) and for an end dragged alike.
- **Ctrl / ⌘** held: the line is tied to nothing (this was Alt's meaning before).
- **No key:** tied to a port near it, to a line under it, else to the shape as a whole — the same when drawing and when dragging an end. The rule of B-2 (an end dragged and let go near an outline keeps that place) is gone: a place is fixed with Alt.
- Right-click on the end dot of the selected line, when that end has a place (anchor, side, port): つなぐ位置を自動に戻す.

## The round (`2026-12-19-light-sonnet-6`; Sonnet = claude-sonnet-5-5, CLI 2.1.332; the two wiring cases three times, the others once)

Cost: the round 1.41 USD (356 s, 21 sessions) and a trial of the two wiring cases before it 0.36 USD — **1.77 USD** of the 5 allowed.

`-5` below is counted again with the final counting (drawings unchanged): its `wiring-bus` drawing (rails as bars, three wires across one) now passes, so 15/17 where it was 14/17.

| | `-5` | `-6` |
|---|---|---|
| passed | 15/17 (14/17 as counted then) | **16/17** |
| `wiring` | passed (1 run) | **passed 3/3** |
| `wiring-bus` | failed as counted then; passes by the final counting | **passed 3/3** |
| apply_ops refused, all sessions | 6 (17 sessions) | 5 (21 sessions) |
| loose lines, all drawings | 0 | 0 |
| cost | 1.06 USD | 1.41 USD (1.02 for one run of each case) |

`wiring-bus`, run by run (and the trial's two): wires from pin to pin 9/9 and no warning in all five.

| | `-5` | `-6` #1 | #2 | #3 | trial #1, #2 |
|---|---|---|---|---|---|
| rails drawn as | bars | bars | lines | bars | lines, lines |
| apply_ops (refused) | 12 (3) | 4 (0) | 8 (1) | 3 (0) | 6 (0), 6 (0) |
| cost | 0.26 USD | 0.10 | 0.16 | 0.09 | 0.12, 0.15 |

- **Condition (a) is met in this round:** both wiring cases pass in every run (3/3 each, and the trial's 3). The one case that fails is `large` (9 lines across shapes: the layout's limit, as in every round).
- `wiring-bus` costs half of what it did (0.09–0.16 against 0.21–0.26 USD) with a third to two thirds of the steps.
- **The instructions did not settle how a rail is drawn:** "a LINE made with create, never a box" is there, and 2 of 5 runs still drew thin bars with ports. Those drawings read well and pass because a bar counts as a rail now. The other 3 of 5 drew lines.
- **Names:** none of the earlier refusals came back (a ref of an earlier call: 7 in four rounds, 0 now; `annotated` had one every round). Three new ones are guesses of a line's name: `mcu.v3>bus3v3`, `led>mcu` (a `diagram` edge is called `from>to`; a `connect` line is not) and `psu_plus`. The other two: `update` with `set: {from, fromSide, …}` on a line (that is `reconnect`), and a `diagram` edge with `route: "around"`.
- `from-mermaid` passed this time (its one line across a frame was mended by the model); it failed in `-4` and `-5`. One run each: chance.
- `sequence`: lifelines and messages are tied (4 rails), as in `-5`.

## Rulings

- **Alt is the anchor; "tied to nothing" moved to Ctrl / ⌘.** Alt meant "never connects" before. Two smoke checks that used Alt for a free line use Ctrl now.
- **Without a key the rule is one for drawing and for end drags**, and it fixes no place. This takes back B-2's "an end dragged and let go near an outline keeps that place" (the owner asked for the two gestures to be aligned on this design).
- With no key, a point deep inside a small shape is the shape's; on a shape's outline a line lying there gets the end before the shape as a whole does.
- An anchor's end touches its point (no 4 px gap). On an edge (within 8 px) it counts as a fixed place of that side and an elbow leaves the edge at right angles; inside, the route runs from the point.
- Alt over no shape but over a line ties to the line at that place; over nothing, to nothing.
- Linux window managers that move a window on Alt + press: Alt pressed after the press reaches the app, so "start dragging, then hold Alt" works everywhere; the key listener re-ties at once when Alt goes down or up. Alt + press at the start of a new line cannot be had there: draw, then move the start dot with Alt. Not tried on such a desktop (the smoke test is headless).
- A ref becomes a key in `create` and `connect` only. Boxes made with a ref therefore have keys, and a later `diagram` (not `layout: "keep"`) lays them out again like any keyed box.
- `edit-unkeyed`'s start drawing keeps its elements without keys by refs that cannot be keys ("box a").
- `connect` refuses unknown fields; the five rounds' records have none but `via`, which is a field now.
- `otherWarnings` is only in the MCP answer (the app's own `applyOps` does not count the whole drawing).
- `-5`'s numbers in `eval/results/` were written again with the final counting, for the comparison.

## Final review

- Self-review (no helper allowed by the task).
- Smoke: green on the first whole run. The ports and anchor block was run by itself while it was written (a name used twice in the script once; no check failed for a fault of the app).
- The anchor mark was first a small filled diamond and lay hidden under the end's own dot (seen in the sample picture); it is a wider diamond outline now.

## Deferred minors

- minor (deferred): a line made with `connect` has no name unless given one, and the model guesses `from>to` (2 refusals). Giving such a line that key when it is free would take them away.
- minor (deferred): `update` with `from` / `to` / sides in `set` on a line could be read as a reconnect (1 refusal, also in `-4`, `-5`).
- minor (deferred): rails are still drawn as bars 2 times in 5 despite the instructions. Tolerated, not steered; a `rail` operation (spec 3.5, not built as decided) would settle it.
- minor (deferred): a bar's ports show their names (`t1`, `m`) beside the bar; harmless, a little noisy.
- minor (deferred): Alt on a Linux desktop that takes Alt + drag was reasoned about, not tried.
- minor (deferred): `large` (the layout's limit) is the one case that does not pass.
