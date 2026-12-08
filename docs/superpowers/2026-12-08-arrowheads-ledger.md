# Ledger — plan: docs/superpowers/plans/2026-12-08-arrowheads.md
Task 1: complete — Arrowhead 'arrow' | 'triangle', arrowheadSize small/medium/large (15/30/45, half the line at most) in types, parse, ops (update refuses bad values), render (▲ = solid rough polygon in the line colour); unit RED→GREEN — native.
Fix: arrowheadSize written after a line's ends (sample file round-trip byte for byte).
Task 2: complete — 始点 ◀ / 終点 ▶ buttons, 矢じりの大きさ row (a selected line with a head, or the arrow tool), size is the next line style (prefs), paste style carries it; smoke 5 checks RED→GREEN.
Task 3: complete — sample file (triangle heads, sizes) in its own commit; README, architecture, MCP instructions.
Final review: nothing serious; 1 moderate, 3 low, 2 nits.
Final: fixed PNG export clipped heads (medium slightly, large ~6px) — export box takes the heads' corners (arrowheadCorners in core/arrowheads.ts); unit test.
Final: fixed every new line saving arrowheadSize — only when not medium; pickStyle gives medium for a line without one, so pasting is the same either way; unit test.
Final: fixed MCP describe now shows arrowheads and size where they differ from the kind's own; unit test.
Final: stale comment in konai-api.ts.
Not fixed (noted): under a see-through ▲ the line shows through to the tip; a thick line with 小 shows its width at the tip. Trimming the line would distort curves; left as is.
Not fixed: picking 中 on an old line without the field records one do-nothing step (as label size does).
Verification: typecheck clean, npm test 506/506, smoke 648/648, mcp-check 12/12, dist + check-package 12/12.
