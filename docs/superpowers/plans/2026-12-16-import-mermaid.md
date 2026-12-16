# Mermaid Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `mermaid` operation: the text of a Mermaid flowchart becomes a konai-draw drawing through the `diagram` operation, each Mermaid id an element key; and a small window in the app that calls it.

**Architecture:** A pure module `src/core/mermaid.ts` reads the text (its own small parser, no dependency) and returns the fields of a `diagram` operation plus notes about what it left out, or a refusal with the line number. `core/ops.ts` gets a `mermaid` case that runs that diagram through the same code as the `diagram` case and adds the notes to the warnings. The app's window only calls `editor.applyOps`.

**Tech Stack:** TypeScript (Node ≥ 22.18), `node --test`, Electron smoke tests. No new package.

**Spec:** `docs/superpowers/specs/2026-12-16-import-mermaid-design.md`.

## Global Constraints

- The purpose: generation by an LLM gets better. Nothing beyond the small window for people.
- No new dependency; no code, names, icons or wording from existing products (the parser is written from the published description of the syntax).
- Only `flowchart` / `graph`. Another kind of diagram, or a line that cannot be read, refuses the whole operation with `mermaid: line N: …` and makes nothing. Known but unsupported things (`click`, `linkStyle`, `direction` in a subgraph, `~~~`, `--o` / `--x` marks, style properties other than `fill` and `stroke`, shapes with no counterpart) are left out and listed in the result's warnings as `mermaid: line N: …`.
- A Mermaid node id is the element's key; a subgraph's id (or its title with spaces as `_`) the frame's key; an edge's key `from>to`, the next between the same two `from>to#2`, `#3`.
- Everything is made by `diagram` (same result as the same diagram written out). A second import changes what it names and deletes nothing.
- Text is text: HTML tags are dropped, links and clicks never kept.
- `text` at most 20000 characters. Operation fields: `text`, `layout`, `nodesep`, `ranksep`, `x`, `y`; anything else refused.
- Commit trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Branch `feat/import-mermaid`; no push, no merge.

## Review Focus

1. What LLMs really write: a fenced block (```mermaid), `graph TD;` with semicolons, a node defined on a link line, labels with brackets or Japanese in quotes, `<br/>` — read as meant. (Task 1)
2. A node named inside a subgraph and linked from outside, a link to the subgraph itself, a subgraph used before it is declared, an empty subgraph — a frame with the right members (an empty one a plain box), never a lost node. (Task 1)
3. A typo (`A --> B[unclosed`) or `sequenceDiagram` — refused with the line number, nothing made, the drawing untouched. (Tasks 1, 2)
4. The same Mermaid sent twice, and sent again with a node's label and one link changed — nothing changes the second time; the third changes only those, ids kept. (Task 2)
5. Text with `<script>` or `click A href "…"` — shown as plain words or left out; nothing of it in the file but text. (Task 1)

---

### Task 1: `core/mermaid.ts`

**Files:** Create `src/core/mermaid.ts`, `tests/mermaid.test.ts`.

**Interfaces (produced):**

```ts
/** What a Mermaid flowchart says, as the fields of a diagram operation; `notes` name what was left out. */
export type MermaidResult =
  | { ok: true; diagram: { nodes: Record<string, unknown>[]; edges: Record<string, unknown>[]; groups: Record<string, unknown>[]; layout: FlowDirection }; notes: string[] }
  | { ok: false; error: string };
export const MAX_MERMAID_TEXT = 20000;
export function parseMermaid(text: string): MermaidResult;
```

Mapping (spec ch. 3): shapes per the table (rounded `(text)` → rectangle with `style.rounded: true`); a node with no text gets its id as label; `---` → `kind: 'line'`; dotted → `style.strokeStyle: 'dashed'`; thick → `style.strokeWidth: 4`; `<-->` → `startArrowhead: 'arrow'`; `fill` → `style.backgroundColor` + `fillStyle: 'solid'`; `stroke` → `style.strokeColor`; a subgraph → a group (label its title); a node belongs to the first subgraph it is named in; a subgraph with nothing in it becomes a plain node.

- [ ] **Step 1: Failing tests** (`tests/mermaid.test.ts`): the eight example groups of the spec's ch. 9 — smallest; every shape and text form; every link and label form; chains and `&`; subgraphs (titled, with id, nested, linked to, used before declared, empty, node defined inside and linked from outside); colours (`style`, `classDef` + `class`, `:::`, `classDef default`, `#rgb`); three real examples (a three-tier web system, an order approval flow, a CI pipeline) compared with the diagram written by hand; left out with notes; refused with line numbers; fences and front matter removed; HTML dropped.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** `npm test` PASS. **Step 5: Commit**.

### Task 2: The `mermaid` operation and MCP

**Files:** Modify `src/core/ops.ts`, `src/mcp/server.ts`, `tests/ops.test.ts`, `tests/mcp.test.ts`, `scripts/mcp-check.mjs`.

- `case 'mermaid'`: fields checked; `parseMermaid(op.text)`; refusal → `OpError('mermaid: …')`; else the diagram (its `layout` unless `op.layout` is given) runs through the code of the `diagram` case (made one local function), and the notes go to the result's warnings.
- Instructions: the block of the spec's ch. 7, with the four things the owner asked to be said plainly (ids become keys; sending the Mermaid again changes only what differs; delete with `delete`; unsupported things come back as warnings, other diagram kinds are refused).
- [ ] **Step 1: Failing tests** (ops: the three examples make drawings with no warnings and equal the same diagram; keys are the Mermaid ids; twice changes nothing; a changed label and link change only those; `layout` overrides; the direction is handed back; notes arrive as warnings; refusals leave the drawing untouched; too long a text; unknown fields. mcp: apply_ops with mermaid, describe shows the keys, undo). **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** `npm test`, `npm run mcp-check` PASS. **Step 5: Commit**.

### Task 3: The window, smoke, samples, docs

**Files:** Create `src/editor/mermaidImport.ts`; modify `src/index.html`, `src/style.css`, `src/editor/moreMenu.ts`, `src/editor/editor.ts`, `src/app.ts`, `scripts/smoke/restore.cjs`, `scripts/check-package.mjs`, `README.md`, `docs/architecture.md`, ledger.

- 「…」 menu item 「Mermaid を取り込む…」 opens a small modal window: a text area, a line of help, an error line, 取り込む and 閉じる. 取り込む calls `editor.applyOps([{ op: 'mermaid', text, x, y }])` with the top-left of the free part of the view; on a refusal the reason is shown and the window stays; on success it closes. Nothing else is in the window's code.
- [ ] **Step 1: Smoke checks (failing):** the menu has the item; it opens the window; a flowchart typed in and 取り込む makes keyed boxes, a frame and lines and closes the window; one undo removes them all; a bad text shows the reason with its line and makes nothing; Escape closes.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** `npm test`, `npm run smoke`, `npm run mcp-check`, `npm run dist && npm run check-package` PASS.
- [ ] **Step 5:** Samples in `.superpowers/import-mermaid-shots/` (three Mermaid texts imported; a second import before and after; the window). README, architecture, ledger. **Commit**.
