# Live sync, stage 3 (how it feels) — plan

Spec: docs/superpowers/specs/2026-12-20-live-sync-design.md §8 (decisions: §8.9, all twelve as recommended, 2026-12-21; the lit outline's colour and length stay as they are). Ledger: docs/superpowers/2026-12-21-live-sync-polish-ledger.md. Branch `feat/live-sync-polish` from main ee4d9c9. No push, no merge, no dependency; the MCP wording is not touched.

## 3-1: what merely moved is not lit nor counted; the wait is said

- [ ] `core/liveSync.ts` `movedOnly`: the elements of a change that only stand elsewhere (4 px and more). Tests first.
- [ ] The line and the light leave them out ("AI が 1 個を足しました"; a change of places alone: "5 個を動かしました").
- [ ] A change that waits longer than 1.5 s is said; after 10 s 今すぐ取り込む; the mark says it waits.

## 3-2: the ground of the motion; added elements appear in turn; less motion

- [ ] `core/liveSync.ts` `revealPlan`: boxes, then their lines, frames with their first box; 60 ms apart, 1.2 s at most. Tests first.
- [ ] A clock the tests can drive; drawing with what has not appeared yet left out or faint; any touch ends it; the next change ends the one before.
- [ ] 動き (自動 / 入 / 切, the system's wish followed), 変更を順に見せる — in the settings, kept in the preferences.

## 3-3: what merely moved slides

- [ ] Positions between, tied lines led anew each frame; first the slide (240 ms), then what was added appears; limits (200 moved, out of sight).

## 3-4: following

- [ ] Three states (watching — off once the person moves the view — 追いかける until switched off); the view slides (300 ms) to what changed; 3 s of quiet after the person's hand; 変更を追って視点を動かす.

## After each

- [ ] npm test, build, mcp-check, smoke; the times (reaction and the page held, small and large; a frame of the motion); pictures in `.superpowers/live-sync-polish-shots/`.

## At the end

- [ ] wiring-bus six times, the three live cases once (2 USD at most). The sheet for the check by hand (§8.7) put right for what was built.
