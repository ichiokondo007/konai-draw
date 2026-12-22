# Mermaid で編集 (the text and the drawing, back and forth) — plan

Spec: docs/superpowers/specs/2026-12-22-mermaid-editor-design.md. Branch `feat/mermaid-editor` from main 52a57ee. Each stage test first.

- [x] 1. `core/mermaid.ts`: the map of the text (which line and which part said what), read with the same grammar. Tests: the old ones unchanged; the map.
- [x] 2. `core/mermaidFlow.ts`: a flowchart's contents (boxes, lines, frames, direction) from a text and from a drawing; the names of what has no key; the text written from contents; the difference of two.
- [x] 3. `core/mermaidPatch.ts`: changes to a text, only the lines that change.
- [x] 4. `core/mermaidSync.ts`: the three-way step (what the text changed goes to the drawing as operations, what the drawing changed goes into the text), what the text does not have, a name typed again.
- [x] 5. `core/ops.ts`: a mermaid text's id that is an element's id becomes its key; a link between two boxes already joined is that line. `core/liveSync.ts`: a key alone is no conflict.
- [x] 6. `core/mermaidKindText.ts`: a sequence diagram, an ER diagram and a mind map the drawing holds, as Mermaid text.
- [x] 7. `editor/mermaidPane.ts`, index.html, style.css, the … menu: the pane. The smoke step `mermaid`.
- [x] 8. MCP: `describe` with `mermaid:true`; the instructions (no longer than before); mcp-check.
- [x] 9. Evaluation (sonnet): edit-keyed, edit-unkeyed, edit-flow (new), before = main's server, after = this branch.
- [x] 10. README, architecture, the ledger; npm test, build, mcp-check, smoke; CI on the branch; merge to the local main (--no-ff), checked again there.
