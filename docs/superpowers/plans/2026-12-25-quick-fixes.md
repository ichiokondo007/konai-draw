# Quick fixes (すぐ直せる 5 件) — plan

Spec: docs/superpowers/specs/2026-12-25-quick-fixes-design.md. Ledger: docs/superpowers/2026-12-25-quick-fixes-ledger.md. Branch `fix/quick-fixes` from main ca57886. Test first; no new dependency; the MCP texts not longer than before. The branch is pushed for the CI only (main is not). Merged into the local main when everything passes (the owner agreed).

- [x] 1. `tests/chatSession.test.ts`: the folder compared by its real path; the other tests looked through.
- [x] 2. 「手描きを図形に変換」 out of the "…" menu; the README; the smoke test.
- [x] 3. `update` on a line with its ends in `set` is a reconnect (tests first).
- [x] 4. `connect` gives its line the key `from>to` when it is free (tests first).
- [x] 5. chat-check in `ci.yml`; the actions on Node.js 24.

## At the end

- [x] npm test, build, mcp-check, smoke, chat-check. The MCP texts' length against main.
- [x] Evaluation, sonnet, before / after: annotated, wiring-bus, wiring ×2.
- [x] The CI on the pushed branch: ci on Windows, Linux, macOS; smoke.
- [x] Docs (architecture, README), ledger, merge into the local main, tests again there.
