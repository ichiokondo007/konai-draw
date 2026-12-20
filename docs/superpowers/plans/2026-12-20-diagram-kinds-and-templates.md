# Diagram kinds and templates — plan

Spec: docs/superpowers/specs/2026-12-20-diagram-kinds-and-templates-design.md (decisions and the owner's condition: §6). Ledger: docs/superpowers/2026-12-20-diagram-kinds-ledger.md. Branch `feat/diagram-kinds-and-templates` from main d66dd91. Test first; no new dependency; no push, no merge.

The owner's condition: these must not be features one can do without. Each stage ends with a light round that shows (a) the model picks the kind or the template where it fits (share of runs), (b) drawings made with it are better than without (passing, apply_ops, warnings, cost; before = main, `light-sonnet-10`). A stage whose numbers do not get better is reported, and the next is not begun. The characters added to the MCP instructions are counted, and the other cases watched.

## Stage 1: the ground, sequence, ER

- [x] `core/kinds.ts`: kinds remembered with the drawing (`appState.kinds`: key, kind, spec); describe says them.
- [x] `{op:"sequence"}`: actors, messages (call / reply / async / to itself), notes; given again, only what differs changes.
- [x] `{op:"er"}`: tables, relations tied at their column's row, laid out; given again, columns follow.
- [x] MCP: short instructions, the tool description, a hint that names the kind when a drawing made by hand is one; refusals with an example.
- [x] Eval: `sequence`, `er` (their model answers by the kinds), `sequence-edit`; usage counted; the round.

## Stage 2: swimlane, mindmap, the window

- [x] `{op:"swimlane"}`, `{op:"mindmap"}` (a theme's colours by branch).
- [x] 型から作る… (… menu): four kinds written line by line; opens again with what was written.
- [x] Eval: `swimlane`, `mindmap`; the round.

## Stage 3: templates

- [x] `template` in a `.konai`; the folders (user, working folder); thumbnails.
- [x] `list_templates`; `{op:"template", id, x?, y?, prefix?, fill?, theme?}`.
- [x] The settings window's テンプレート; テンプレートから作る…; テンプレートに保存… (slots ticked, keys given).
- [x] Eval: `from-template`, `template-pick`; the round.

## Stage 4: Mermaid's other diagrams, templates that come with konai-draw

- [x] `sequenceDiagram`, `erDiagram`, `mindmap` texts through the kinds.
- [x] Built-in templates; `defaults.template`.
- [x] The whole round: the five new cases, the old ones, the wiring cases three times; compared with `light-sonnet-10`.

## Each stage's end

- [x] npm test, build, mcp-check, smoke; sample pictures in `.superpowers/diagram-kinds-shots/`; the light round. Evaluation cost: 8 USD in all.
