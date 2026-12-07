# Ledger — plan: docs/superpowers/plans/2026-12-07-mcp-server.md
Task 1: complete — namedColor (palette names .1–.5, black, white), style presets through paletteStyle, sizes from labels (rect 160×80, ellipse 120×80, diamond 140×100 at least); unit RED→GREEN — native.
Task 2: complete — Binding.side/at (read back, bad values dropped), sidePoint (ellipse/diamond outline, turned shapes), ends sharing a side spread evenly, sided elbow/curve routes (stubs when facing away), connect from/to sides, reconnect; sample regenerated in its own commit; unit RED→GREEN.
Task 3: complete — frames (contains), icons (ctx.image), warnings (overlap, label too big, line across a shape; grid-indexed); unit RED→GREEN.
Task 4: complete — libraryWalk.ts moved out of library.ts (pure move; test written after the move, passed at once).
Task 5: complete — src/mcp/tools.ts (describe, apply_ops, undo, list_icons; cwd-only .konai, sha256 revision, atomic write), measure.ts; unit RED→GREEN.
Task 6: complete — stdio server (@modelcontextprotocol/server 2.4.0, zod 4.6.7, bundled into out/mcp.cjs), konai-draw --mcp, npm run mcp-check.
Task 7: complete — render: --konai-render in main (hidden window, editor.renderDrawing refits texts then renderPng ≤1600px), render.ts spawns konai-draw headless, 30 s limit.
Task 8: complete — the two reference diagrams (wiring, docker) as op lists + generated samples; unit (no warnings, counts), smoke (opens whole; resave changes only text sizes), check-package (mcp.cjs in package, --mcp draws and renders), licences (MCP SDK Apache-2.0, zod MIT), README, architecture 5.14.
Ruling: rendering the samples showed badge/container labels unreadable (label text = line colour) — for AI presets on shapes, container takes its colour's dark line and badge a white line/text; the app's own palette is unchanged.
Ruling: pictures never count as overlapping (icons are put on shapes on purpose); a line is checked against every shape not round its ends, including turns inside a shape; curved shapes size from the text box × 1.4 only.
Ruling: smoke step limit raised 300 s → 480 s (the restore step reached its last checks at ~300 s).
Final review: 0 Critical, 3 Important.
Final: fixed every render left a profile in /tmp — profile inside the server's temp folder (--konai-profile), else removed on exit; --mcp keeps Electron's files in a throwaway folder (library root still read from real user data).
Final: fixed huge shapes made the warning grid explode (30 boxes of 100000²: 18 s / 1 GB) — push into cells, boxes over 1000 cells kept apart; unit test added.
Final: fixed a frame made inside an earlier frame went behind it — a frame goes just below the lowest of what it holds; frame test corrected (it had pinned the old order).
Final: fixed (minor) sided routes on turned shapes left the wrong way — turnedSide (quarter turns); describe shows route/fromSide/fromAt/toSide/toAt; undo keeps 50 steps; a failed write removes its temp file and says so.
Final: minor (deferred): overlap uses boxes (diagonal ellipses may warn); a shape moved onto an unchanged line is not warned; frames reserve title room only for top labels; Windows --mcp stdio unchecked (Linux only for now).
Verification: typecheck clean, npm test 478/478, smoke 617/617, mcp-check 12/12, dist + check-package 12/12.
