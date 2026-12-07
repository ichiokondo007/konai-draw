# Ledger — plan: docs/superpowers/plans/2026-12-08-group.md
Task 1: complete — core/groups.ts (units, expandToUnits, unitsFullyIn, groupElements, ungroupElements, wholeGroups, remapGroupIds, editingChain), groupIds read/written as each element's last field; unit RED→GREEN — native.
Ruling: remapGroupIds needs to know which groups were copied whole, so it takes `wholeGroups(...)` from the caller (the plan's 3-argument form could not tell).
Ruling: the sample's `Required<>` became `Full<>` (every field but groupIds), since most elements are in no group and the file leaves it out.
Task 2: complete — ops group/ungroup, group ids (and refs) stand for their members in every ids list, duplicate keeps whole groups as new ones and stays in the group it was made in; describeScene groupIds; MCP text; unit RED→GREEN.
Task 3: complete — editingGroupId, select always whole units, click/Shift/box/double click/Escape, Ctrl+G/Ctrl+Shift+G, menu items, copy/paste remap, dashed frame; smoke RED→GREEN (18 checks).
Ruling: a click on empty space inside the entered group's frame stays inside (else the first click of a double click inside an unfilled shape left the group and text editing could not be reached); design doc updated.
Task 4: complete — sample with nested groups in its own commit; README, architecture 5.15.
Final review: 0 Critical, 3 Important.
Final: fixed box select / select all went quadratic on big drawings (3000 shapes: 60–77 ms per step) — members indexed once per call, no-groups fast path; unit test (10000 elements).
Final: fixed after undo a group could come back partly chosen — setElements always re-chooses whole units; smoke check added after the fix.
Final: fixed Ctrl+G inside a group with all its members chosen failed silently, and Ctrl+D inside a group differed from paste — group/duplicate take `within` (the entered group) from the editor; unit test.
Final: fixed (minor) nesting past 20 gives a clear error; a group left with one member edits its text on the first double click; a drawing tool leaves the group; the frame's padding band counts as inside; ops group index built without copying.
Verification: typecheck clean, npm test 489/489, smoke 634/634, mcp-check, dist + check-package.
