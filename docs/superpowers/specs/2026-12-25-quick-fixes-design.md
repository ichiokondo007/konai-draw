# Quick fixes (すぐ直せる 5 件) — design

Five small things from the list of what is left (2026-12-22: items 1, 2, 3, 4, 11), and the note about Node.js 20
in the CI. Branch `fix/quick-fixes` from main ca57886 (0.9.3; the list was written at 7c606c5, 0.9.2 — main has
moved on by the label-size change only). No new dependency; the MCP texts not longer than before.

## 1. The macOS CI: a temporary folder compared by its real path

`tests/chatSession.test.ts` ("the agent runs in the folder given") compares the folder it made
(`/var/folders/…`) with the one the agent says it runs in (`/private/var/folders/…`): on macOS `/var` is a link.
The app is right; the test compares names. **Mended in the test:** both sides through `fs.realpathSync.native`
(as `tests/folderLibraries.test.ts` and `tests/windows.test.ts` do).

Looked for the same habit elsewhere: the tests that make a temporary folder (15 files) either compare paths
they built themselves on both sides, or already take the real path. The only comparison of a made path with one
a child process reports is this one — and it is the only test that failed on macOS in the three red runs
(7c606c5, 972aada, ca57886). `scripts/chat/main.cjs` (the chat check) already compares real paths.

## 2. The "…" menu: what cannot be pressed is not shown

「手描きを図形に変換」 stood in the menu, grey, with "次のフェーズで追加します". **Taken out** (the item, its
tooltip text, the README's sentence); it comes back with the feature. Every other item of the menu can be
pressed, or is grey for a reason of the moment (「…をテンプレートに保存」 on an empty drawing) — those stay.
The smoke test counts eleven items and no longer looks for the grey one.

## 3. `update` on a line with its ends in `set` is a reconnect

`{op:"update", id:<line>, set:{from, to, fromSide, toSide, fromAt, toAt, fromPort, toPort, fromAnchor, toAnchor,
fromRow, toRow, via}}` was refused ("a line's ends are changed with reconnect") — one refusal in every round of
the evaluation. **Taken as it is meant:** on a line or arrow, those fields are taken out of `set` and given to
`reconnect` for the same line, after the other fields of `set` were set; a refusal of either refuses the whole
operation, as before. On anything that is no line they are refused as before. `reconnect` itself is unchanged.

Recommended over a better refusal: the refusal already named the operation, and the model still spent a call
on it each time. Nothing is added to the MCP texts: the model writes this unprompted.

## 4. A line made with `connect` is called `from>to`

A `diagram` edge's key is `from>to`; a `connect` line had none unless given one, and the model named it
`led>mcu` or `mcu.v3>bus3v3` in a later call and was refused. **`connect` gives the line that key when it is
free:** when it is given no `key` and takes none from its `ref`, both ends have keys, and the name is a key
(64 characters at most, no space) that no element, id or ref of the list has. The name is the two ends' keys;
an end on a port or a table's row named by words is `key.port` / `key.row`, as `connect` reads `"mcu.v3"`.
A second line between the same two ends gets no key (the name is taken), as before.

- A later `diagram` or `mermaid` edge between the same two then names that line instead of making a second
  one — what the model means.
- The kinds, the templates and `diagram` give their lines keys themselves: nothing changes for them.
- Lines drawn by hand in the app are not made by `connect`: unchanged.

Recommended over reading `from>to` as a name only when it is looked up: one rule for a line's name whoever
made it, and `describe` shows the name the model may use.

## 5. The chat check in the CI

`npm run chat-check` drives the real app's chat with a stand-in for Claude Code
(`tests/fixtures/fake-claude.mjs`): no outside AI is called, about 25 seconds. **Recommended: in `ci.yml`, on all
three systems** — not in `smoke.yml`: the reason to have it is what happened on macOS, and smoke does not run
there; it is short, and `ci` already starts Electron for the MCP check. `--real` (the Claude Code of the
computer) stays a thing run by hand. If a system cannot run it as it is (Windows and macOS were never tried), it
is mended there or left out for that system, and the ledger says which.

## 6. Node.js 20 in the actions

`actions/checkout`, `actions/setup-node`, `actions/upload-artifact` v4 run on Node.js 20 (a warning on every
run). Their v7 run on Node.js 24: the three version numbers are changed, nothing else.

## Testing

Unit tests first for 3 and 4 (`tests/opsLineEnds.test.ts`); 1 is the failing test itself, seen green on the
macOS CI; 2 by the smoke test; 5 by the CI on the pushed branch. At the end: npm test, build, mcp-check, smoke,
chat-check; the MCP texts' length against main; one small evaluation (sonnet) before and after for 3 and 4:
`annotated`, `wiring-bus`, `wiring`, twice each — refusals and cost.
