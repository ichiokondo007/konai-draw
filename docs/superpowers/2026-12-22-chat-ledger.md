# アプリの中の AI チャット — ledger

Plan: docs/superpowers/plans/2026-12-22-chat.md · Spec: docs/superpowers/specs/2026-12-22-chat-design.md (the owner's decisions, 2026-12-22: the chat goes in before the release; the file is the shared truth (approach A); the agent reads the folder and edits the drawing without asking, everything else asks (scope 2); build it to the end on the recommended choices, the owner revises afterwards. What the implementation decided: §7)

Branch `feat/chat`, from main 3094495. Not pushed, not merged (the owner looks first).

## Tasks

- Before: npm test 1014/1014, mcp-check 66/66 on main (3094495).
- Probes with the real Claude Code (2.1.353, haiku) before any code: the lines of `--output-format stream-json`, a permission question and its answer, an interrupt, several requests to one process, konai-draw's MCP server given by `--mcp-config`, `--tools` making its tools callable at once (about 3 s to a drawn box). The lines kept, scrubbed, as `tests/fixtures/chat-lines.jsonl` (120 lines: a drawing, a refusal, a stop).
- 1 (06f3f07): `core/chat.ts` — the arguments, the added instructions, the lines written, the reader of the lines read, a tool in a few words, a question's words, an answer's text in parts. tests/chat.test.ts 15.
- 2 (06f3f07): `main/chatSession.ts`, `main/chatPaths.ts`, the stand-in agent `tests/fixtures/fake-claude.mjs`. tests/chatSession.test.ts 17 (lines in pieces of 3 bytes, yes and no, stop, an agent deaf to the stop, an agent that dies and the `--resume` after it, the end with a question open, a program that is not there; the places for Linux, macOS and Windows).
- 3, 4 (6173830): `main/chat.ts` and the IPC; `editor/chat.ts`, the drawer, its button; `scripts/chat-check.mjs`. npm test 1046/1046.
- 5 (this commit): the real check, the documents.

## At the end

- npm test 1046/1046 · mcp-check 66/66 · smoke 1095 ok, 0 FAIL · chat-check 41 ok, 0 FAIL · chat-check --real 14 ok, 0 FAIL (haiku: asked for a second box and an arrow; describe, render, apply_ops; the three elements on the canvas; twice).
- Checked on Linux only. Windows and macOS: the unit tests of the places (`claudeCandidates`, `startCommand`, `workRoot` with Windows' paths) and nothing more — the CI does not run chat-check.

## Found while building

- The check called the real Claude Code instead of the stand-in (two small requests about a throwaway drawing): the stand-in is a script without the right to be run, and the first version looked for that right. A script need only be there now; the check looks at how the agent was started.
- A button more in the toolbar made the top bars too wide to stand beside an open drawer at 1,280 px (931 px of 916): the chat's button went to the bottom right.
- The file's mark (つながっています) stood over an open drawer's head; beside the drawer it would stand over the toolbar's end. It is under the top bars while a drawer is open (114 px from the top, under the toast's place) — for the library's drawer too.
- The check's own first box was never drawn (a wrong form of the operation; the count was 0 → 1 all the same). Put right; it is looked at now.

## Deferred / open

- Windows: Claude Code installed with npm is a `.cmd`, started through the shell with every argument in quotes — written and unit-tested, never run on Windows. The native `claude.exe` goes the plain way.
- The conversation ends when the app closes (the drawer does not bring it back; Claude Code keeps its own record). No list of earlier conversations.
- No choice of model in the app (`KONAI_CHAT_MODEL` in the environment only); no pictures or files attached to a request; no other agent than Claude Code (`core/chat.ts` is the one place that knows its lines).
- A person signed in through Bedrock or Vertex by their settings' `env`: `--setting-sources ""` leaves those settings out. Signed in by the environment of the shell it works when the app is started from that shell.
- A page of Claude Code's that is not signed in: the failure's words are shown with what to do (`needsLogin`); not tried with a real signed-out Claude Code.
- The drawer is 340 px like the library's; the answer's text knows paragraphs, lists, `code`, **bold** and fenced code only (a table stays as written).
- The name in the app is 「AI チャット」; Claude Code is named where it is used (the foot of the drawer, the guide when it is missing).
