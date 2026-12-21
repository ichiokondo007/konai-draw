# wiring-bus — plan

Spec: docs/superpowers/specs/2026-12-21-wiring-bus-design.md (decisions §8). Branch `fix/wiring-bus`, from main 724ae9f.

## Before

- [x] npm test, mcp-check, smoke on main's code; the size of the instructions and the tools' descriptions.
- [x] The stored drawings counted with main's rules (`.superpowers/wiring-bus/rescore.mjs`): which pass.

## A: a dot on a bar is a joint (`core/warnings.ts`)

- [x] Tests first: a bar, dots on it and wires tied to the dots — no warning; a bar no wire is joined to is still crossed with a warning; another wire over a joint is still said; a dot of 25 px is no joint; a dot with a text is no joint.
- [x] One rule for "a bar" (`isBar`), used by the warnings and by connect.

## B: a wire tied to a bar drops straight onto it (`core/ops.ts`: connect, reconnect)

- [x] Tests first: a level bar and an upright one; from a port and from a box's middle; the bar as `from`; a port, a side, a place or an anchor written — as before; a box that is no bar — as before; reconnect.

## C, D: warnings that say how (`core/warnings.ts`)

- [x] Tests first: `label too big` on a bar says the operation that takes the name off, and that operation clears it; on another shape it says what to do.
- [x] `line over text` on a bar's title names a free end of the bar and the operation; run, the warning is gone. No free end: the name beside the bar.

## Checks

- [x] npm test, build, mcp-check, smoke. The instructions and the tools' descriptions to the byte as before.
- [x] The stored wiring-bus drawings: none that passed fails; those that change looked at.
- [x] The other cases' stored drawings: which warnings change.
- [x] `npm run eval:expected`: no difference.
- [x] (Found on the way) the evaluation's counting follows a wire over a joint on a bar (`eval/lib/metrics.ts`). Test first.

## Evaluation (7 USD at most; 0.6 USD a run)

- [x] wiring-bus, main and the branch turn about, 12 pairs. Stop at 6 pairs if the branch has failed twice more than main.
- [x] The other cases: wiring ×3; the kinds, the templates and sequence once.
- [x] The conditions of §8.5, each said.

## At the end

- [x] The rule in two steps for wiring-bus from now on, and the 0.6 USD a run, in docs/architecture.md 7.1.
- [x] One line in the Windows spec §8.6.
- [x] Spec §9 (what the implementation decided, the results), architecture, the ledger. Not merged, not pushed.
