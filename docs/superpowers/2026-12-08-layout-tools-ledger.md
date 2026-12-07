# Ledger — plan: docs/superpowers/plans/2026-12-08-layout-tools.md
Task 1: complete — core/layout.ts (targets = units, boxes by outerBounds, align/distribute/space moves), ops align/distribute/space, MCP text; unit RED→GREEN — native.
Task 2: complete — 配置 section (6 align icons, 2 distribute, ↔/↕ + gap + 間隔), shown for 2+ things, distribute for 3+, gap/direction in prefs (default 20 px vertical), toasts; smoke RED→GREEN (9 checks); panel looked at in a headless screenshot.
Ruling: not in the right-click menu (no submenus; 11 items would swamp it), no keys (Ctrl+Shift+↑↓ is stacking order) — changed from the first proposal, written in the design.
Task 3: complete — README, architecture 5.16.
Final review: 0 Critical, 2 Important.
Final: fixed a line in a group bound at one end was stretched when the group was laid out — every member of a group unit moves; following lines only stay out of the box (and alone); unit test.
Final: fixed over MCP, members of one group could not be laid out without `within` — within inferred as for group, and when all named are one group, laid out inside it; unit test.
Final: minor — SavedPrefs comment order; distribute's "ends kept" stated as "the span kept" in the comment.
Verification: typecheck clean, npm test 499/499, smoke 643/643, mcp-check, dist + check-package.
