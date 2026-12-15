# Diagram Operation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One `diagram` operation that makes or updates a drawing from nodes, edges, groups (frames) and a direction, on top of a lasting `key` each element may carry.

**Architecture:** Elements get an optional `key` (saved in the file, unique per drawing, never copied); every operation resolves `ref` → id → `key`. A new pure module `src/core/diagram.ts` checks a diagram, compares it with the scene and turns it into a list of the existing operations (`create`, `update`, `label`, `connect`, `reconnect`, `group`, `ungroup`, `delete`, `layout`); `core/ops.ts` runs that list through its own loop. Nothing is made in a new way.

**Tech Stack:** TypeScript (run directly by Node ≥ 22.18), `node --test`, Electron smoke tests; auto layout from `core/autoLayout.ts` (Dagre 3.1.4, already in).

**Spec:** `docs/superpowers/specs/2026-12-15-diagram-op-design.md` — read it first; this plan argues from it. Also `docs/superpowers/specs/2026-12-14-auto-layout-design.md` (5.2: frames) and its ledger.

## Global Constraints

- `key`: 1–64 characters, none of them whitespace or a control character; a node's or group's key in a `diagram` also has no `>` (a line's default key is `from>to`). Unique per drawing. File version stays 2; a file without keys reads as before.
- Copies never carry a `key`: `duplicate`, paste (`placePasted`), anything placed from the library.
- Resolving a name in any operation: `ref`, then element id, then `key`.
- `diagram` writes only what it is told: fields left out of a node, edge or group stay as they are; things not named are not touched and never deleted.
- All or nothing; the same `diagram` applied twice changes nothing the second time (every element the same object, so no undo step).
- Limits: nodes + groups ≤ 500, edges ≤ 2000 (`MAX_LAYOUT_BOXES`, `MAX_LAYOUT_EDGES`). Unknown fields are refused (so `theme` is refused until C-1).
- The direction a `diagram` lays out in is saved in the file as `appState.diagramDirection` (`TB`, `LR`, `BT`, `RL`; version stays 2; missing or unknown reads as none). A `diagram` without `layout` uses the saved one, else `TB`, and saves what it used; `keep` leaves it. Only `diagram` reads or writes it (not the `layout` operation, not the app's 自動 buttons). It travels as `OpsContext.direction` in and `OpsResult.direction` out.
- An edge's key when left out: `` `${from}>${to}` `` with the keys as written.
- `diagram.ts` is pure: no DOM, no randomness, no clock; it only reads the scene and returns operations.
- No names, wording or code from existing products. UI wording in Japanese; comments and commits in English. Commit trailer: `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Work on `feat/diagram-op`; do not merge to main.
- `npm test` passes at the end of every task.

## Review Focus

1. A person ungrouped a node's box and icon, or deleted the icon, in the app — the next `diagram` naming that node with the same `icon` puts one icon back and groups it; it never leaves two icons. (Task 4)
2. A node's key equal to an existing element's id or to a `ref` used earlier in the same list — resolved by the stated order without creating a second element; a `key` given to `create` that is already in the drawing is refused. (Task 2)
3. A keyed box a person dragged out of its frame (or into another) — a later `diagram` not naming that frame lays it out where it stands (outside), and one naming the frame with it in `members` puts it back. (Task 4)
4. An edge whose line a person disconnected at one end, or deleted — the next `diagram` naming that edge reconnects it, or makes it again; it never errors. (Task 4)
5. A file whose two elements carry the same `key`, or a `key` with a space — read without an error, the first kept and the bad or repeated one dropped; saving it again writes what was read. (Task 1)

## File Structure

| File | Responsibility |
|---|---|
| `src/core/types.ts`, `src/core/scene.ts`, `src/core/clipboard.ts` | The `key` field: its type, reading and checking, dropping it from pasted copies |
| `src/core/ops.ts` | Resolving keys, `key` in `create` / `connect` / `update`, `update set.shape`, uniqueness, `diagram` case, `describeScene` |
| `src/core/diagram.ts` (new) | Checking a diagram and turning it into operations (new things, changes, frames, the layout, `keep` places) |
| `src/mcp/server.ts` | Instructions |
| `tests/diagram.test.ts` (new), `tests/ops.test.ts`, `tests/scene.test.ts`, `tests/fileFormat.test.ts`, `tests/clipboard.test.ts`, `tests/mcp.test.ts`, `tests/fixtures/makeAllElements.ts`, `scripts/mcp-check.mjs`, `scripts/smoke/restore.cjs` | Tests |
| `README.md`, `docs/architecture.md`, `docs/superpowers/2026-12-15-diagram-op-ledger.md` | Docs, ledger |

---

### Task 1: The `key` field in the file

**Files:** Modify `src/core/types.ts`, `src/core/scene.ts`, `src/core/clipboard.ts`, `tests/scene.test.ts`, `tests/fileFormat.test.ts`, `tests/clipboard.test.ts`, `tests/fixtures/makeAllElements.ts` (+ regenerate `tests/fixtures/all-elements.konai`).

**Interfaces (produced):**
- `ElementBase.key?: string` (doc comment: a lasting name given by an agent or a template; unique in a drawing; left out when none).
- `src/core/scene.ts`: `export const MAX_KEY = 64; export function isKey(v: unknown): v is string` (1–64 chars, no `/[\s\u0000-\u001f\u007f>]/`); `export function withoutKey<T extends DrawElement>(el: T): T` (the same object when it has none).
- `parse`: an element's `key` is kept when `isKey` and not seen on an earlier element of the file; written after `groupIds` as the element's last field.
- `placePasted` returns copies through `withoutKey`.
- `types.ts`: `export type FlowDirection = 'TB' | 'LR' | 'BT' | 'RL'` (autoLayout's `LayoutDirection` becomes an alias of it); `AppState.diagramDirection?: FlowDirection`. `parse` keeps it when it is one of the four (else leaves the field out); `serialize` writes it when given. Tests in `tests/scene.test.ts`: `diagramDirection: kept when one of the four, left out otherwise, absent in an old file; written back as read`.

- [ ] **Step 1: Failing tests.**
  - `tests/scene.test.ts` — `key: kept when valid, dropped when not`: elements with `key` `'api'`, `'データベース'`, `'a b'`, `'a>b'`, `''`, `'x'.repeat(65)`, `42` → keys read: `['api', 'データベース', undefined ×5]`. `key: the first of a repeated key keeps it`: two elements `key: 'api'` → `['api', undefined]`. `key: a file without keys reads as before` and `serialize(parse(...))` of a keyed scene equals the text it came from.
  - `tests/fileFormat.test.ts`: the sample gains one rectangle with `key: 'sample-key'` (add it in `makeAllElements.ts`, regenerate the fixture in a commit of its own as earlier features did); the existing round-trip test covers it.
  - `tests/clipboard.test.ts` — `pasted copies carry no key`: `placePasted([{…rect, key: 'api'}], [0, 0])[0].key === undefined`, and `'key' in copy === false`.
  - Review Focus 5 is the first two scene tests plus `a file with a repeated or bad key saves as it was read` (`serialize(parse(text).elements, …)` parsed again deep-equals the first read).
- [ ] **Step 2:** `node --test tests/scene.test.ts tests/clipboard.test.ts tests/fileFormat.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test` — PASS.
- [ ] **Step 5: Commit** `test: sample file gets a keyed element` (fixture) and `feat: elements can carry a lasting key`.

### Task 2: Keys in the operations

**Files:** Modify `src/core/ops.ts`, `tests/ops.test.ts`.

**Interfaces:**
- Consumes: `isKey`, `withoutKey` (Task 1).
- Produces:
  - `resolve` / `resolveAll` / `groupNamed` look a name up as `ref`, then id, then `key` (a key index kept beside `byId` in `index()`).
  - `create`: `element.key`; `connect`: `key`; `update`: `set.key` (a key, or `null` to take it away). A bad key → `'key must be 1 to 64 characters with no space and no >'`. A key already on another element → `` `key ${key} is already used` `` at that operation's index.
  - `update`: `set.shape` — `rectangle`, `ellipse` or `diamond` on an element of one of those three types changes its type and nothing else; on any other element → `'shape: only a rectangle, an ellipse or a diamond can change its shape'`.
  - `duplicate`: copies go through `withoutKey`.
  - `named(ref, id)`: a `ref` may not be an existing `key` either (same message as today).
  - `describeScene`: `SceneElement.key?: string`, set when the element has one (after `id`).
  - `OpsResult` unchanged.

- [ ] **Step 1: Failing tests** in `tests/ops.test.ts`:
  - `key: create, connect and update set it; describe shows it` — `create` with `element.key: 'api'`, `connect {from:'api', to:'db', key:'api>db'}` (both named by key in the same list), `update {id:'api', set:{key:'gateway'}}`, then `{id:'gateway', set:{key:null}}`; `describeScene` shows `key` only where set.
  - `key: every operation takes a key where it takes an id` — over a scene with keys `a`, `b`, `c`, a group, a table `t`: `move {ids:['a']}`, `delete {ids:['c']}`, `label {id:'a'}`, `reorder`, `align {ids:['a','b']}`, `layout {ids:['a','b'], frames:{…}}`, `reconnect {id:'a>b', to:'b'}`, `group {ids:['a','b']}`, `tableInsert {id:'t', row:0}`, `duplicate {ids:['a']}` → each `ok` and acts on the keyed element.
  - `key: looked up after a ref and after an id` — an element whose id is `X` and another whose key is `X`: `update {id:'X'}` changes the first; with a `ref: 'X'` made earlier in the list, the ref wins. (Review Focus 2.)
  - `key: refused when bad or already used` — the two messages, with `index`; nothing changes. A `ref` equal to an existing key is refused.
  - `key: a duplicate has none` — `duplicate {ids:['a']}` → the copy has no `key`, the original keeps it.
  - `shape: a rectangle becomes a diamond and keeps its id, place, size, style, labels and connected lines`; refused on a text.
  - `key: the result reads back from a file` (the final check passes with keys).
- [ ] **Step 2:** run — FAIL. **Step 3: Implement.** **Step 4:** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat: operations name elements by key; update can change a shape's kind`.

### Task 3: `diagram` — making a drawing

**Files:** Create `src/core/diagram.ts`, `tests/diagram.test.ts`; modify `src/core/ops.ts`.

**Interfaces:**
- Consumes: key resolution, `create.key`, `connect.key` (Task 2); `layout` with `frames` (auto layout); `MAX_LAYOUT_BOXES`, `MAX_LAYOUT_EDGES`.
- Produces (`src/core/diagram.ts`):

```ts
/** A diagram turned into operations, or why it cannot be (the path says which entry: 'nodes[2].style', 'edges[0]'). */
export type DiagramPlan = { ok: true; ops: Record<string, unknown>[]; keys: string[] } | { ok: false; error: string };
/** The operations that make or change what `raw` (an agent's diagram) says, given the drawing as it is. */
export function planDiagram(raw: unknown, elements: readonly DrawElement[]): DiagramPlan;
/** An icon's long side inside a node's box, and the room between the box, the icon and the label. */
export const NODE_ICON_SIZE = 48, NODE_ICON_PADDING = 12;
```
- `OpsContext.direction?: FlowDirection | null` (the drawing's saved direction); the ok `OpsResult` gains `direction?: FlowDirection` (set when a diagram laid out: the direction it used). `planDiagram(raw, elements, saved)` takes the saved direction as its third argument and returns `direction` in its ok result (undefined for `keep`).
- `ops.ts`: `case 'diagram'` — `planDiagram(op, els, ctx.direction ?? null)`; on `ok: false` → `OpError(error)`. Else each planned operation runs through the same switch (the loop body becomes a local `run(op)`; an `OpError` from a planned operation is thrown again as `` `diagram: ${message}` ``). After them, for every `key` in `plan.keys`, `refs` gets `key → id`; then every element that is data-equal (`same`) to the element of that id before the diagram is replaced by the old object. Icons named in `nodes[].icon` are collected by `iconsFor` in `src/mcp/tools.ts` too (it looks at `op.nodes[].icon` as well as `op.element.icon`).
- In this task every key named is new (Task 4 handles keys that are already there; until then a key already in the drawing → `` `nodes[i]: key ${key} is already used` ``, which Task 4 replaces).

What `planDiagram` returns for new things, in this order:
1. per node: `{op:'create', element:{type: shape ?? 'rectangle', x:0, y:0, key, labels:{center: label}, style, width?, height?}}`. With `icon`, three operations: the box `{op:'create', element:{type:'rectangle', x:0, y:0, key, labels:{bottom: label}, style, width?, height?}, atLeast:[72, 72 + one label line]}`; the picture `{op:'create', ref:`${key}#icon`, element:{type:'image', icon, x:0, y:12, width or height 48 on its long side}, centreIn: key}`; `{op:'group', ids:[key, `${key}#icon`]}`. The box's size comes from its label, which only `create` measures, so two hints are carried on planned operations and carried out by the ops case (they are not fields an agent may write: `diagram`'s own runner strips and applies them): `atLeast: [w, h]` — after the create, the element is widened to at least that; `centreIn: key` — after the create, the picture's `x` is set so its middle is the box's middle and its `y` to the box's `y + 12`.
2. per group, innermost first: `{op:'create', element:{type:'rectangle', key, contains: members, labels:{topLeft: label}, style}}`.
3. per edge: `{op:'connect', from, to, key: key ?? `${from}>${to}`, label, style, kind, route, startArrowhead, endArrowhead}` (only the fields given).
4. `{op:'layout', ids: [every node and group key of this call], direction: layout ?? 'TB', frames: {groupKey: members…}, nodesep?, ranksep?, x?, y?}`.

Checks (each refused with its path, spec 3.6): raw is an object; unknown fields at any level (`diagram.theme: not a field of a diagram`); `nodes`, `edges`, `groups` lists (all three empty → `'a diagram needs nodes, edges or groups'`); counts; keys by `isKey`, unique among nodes and groups of the call; `shape` one of the three; `icon` a non-empty text and `shape` absent or `rectangle`; `edges[].from`/`to` texts, not the same, each a node or group key of this call (Task 4 widens this to the drawing); edge keys unique, a repeated default → `` `edges[i]: a second line from ${from} to ${to} needs its own key` ``; `members` non-empty, each a node or group key of this call, no key in two groups, no group inside itself (walk the parents); `layout` one of `TB`, `LR`, `BT`, `RL`, `keep`; `nodesep`, `ranksep`, `x`, `y` left to the `layout` operation's own checks.

- [ ] **Step 1: Failing tests** in `tests/diagram.test.ts` (helpers `ctx()` and `ok()` as in `tests/ops.test.ts`; `SERVICE = { nodes: user, proxy, lb, ws1–3, mongo, minio, mysql; edges: the nine of the auto layout spec's finished scene; groups: [{key:'app', label:'APP', members:['ws1','ws2','ws3']}] }`):
  - `one diagram makes the finished scene with no warnings` — `applyOps([], [{op:'diagram', ...SERVICE}], ctx())` → `warnings` `[]`; 10 shapes + 9 arrows; `refs` has all 19 keys (`'user>proxy'` among them); `user.y < proxy.y < lb.y < app.y < ws1.y < mongo.y`; the frame holds ws1–3 with 24 px; mongo, minio, mysql stand in the order of ws1–3.
  - `the same drawing as the operations written out` — the list `create`×9 (with `key`), `create` + `contains`, `connect`×9 (with `key`), `layout` with `frames` gives elements deep-equal to the diagram's once `id` (and ids inside bindings and `groupIds`) and `seed` are mapped away (both runs use `ctx()` with the same `rng`, so compare after replacing ids by keys).
  - `the direction is handed back, and one left out is the saved one` — `layout:'LR'` → `result.direction === 'LR'`; no `layout` with `ctx.direction: 'LR'` → laid out left to right, `direction` `'LR'`; no `layout`, nothing saved → `'TB'`.
  - `each direction, and nodesep, ranksep, x, y are passed on` — `LR`: `user.x < proxy.x`; `x: 500, y: 300` → the top-left of the keyed boxes is (500, 300).
  - `shapes` — `shape: 'ellipse'` and `'diamond'` make those types; left out, a rectangle; the label is `labels.center`.
  - `a node with an icon is a box and a picture in one group` — with `ctx.image` answering a 100×50 picture: the box has `key`, `labels.bottom`, is at least 72 wide; the image is 48×24, centred in the box (`image.x + image.width / 2 === box.x + box.width / 2`), `image.y === box.y + 12`; both share one `groupIds` entry; the arrow to it is bound to the box; in the layout it is one box (no overlap with its neighbours, image still inside the box).
  - `nested groups and a line to a group` — `groups: [{key:'inner', members:['a','b']}, {key:'outer', members:['inner','c']}]`, `edges: [{from:'x', to:'outer'}]` → `outer` holds `inner` holds a, b; x above outer.
  - `edges: kind, route, label, style and arrowheads go to the line; two lines between a pair need a key`.
  - each refusal above with its message and path; after each, `applyOps` returns `ok: false` with the diagram's `index` and the scene is untouched; a failing planned operation (`nodes[1].style: …` bad colour) reports `` `diagram: …` ``.
  - `a diagram among other operations` — `[create text, diagram, {op:'update', id:'api', set:{strokeColor:'red'}}]` → the later operation names a node by key.
- [ ] **Step 2:** run — FAIL (module not found). **Step 3: Implement.** **Step 4:** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat: diagram operation makes a drawing from nodes, edges and groups`.

### Task 4: `diagram` — changing a drawing

**Files:** Modify `src/core/diagram.ts`, `src/core/ops.ts` (only if a planned operation needs a field it lacks), `tests/diagram.test.ts`.

**Interfaces:** Consumes Task 3's `planDiagram` (same signature) and `update set.shape` / `set.key` (Task 2). Produces no new exports.

What changes in `planDiagram` when a key is already in the drawing (found by `key` among `elements`):
- **Kind check:** a node or group key on a line, or an edge key on something that is no line → `` `nodes[i]: key ${key} names a ${type}, not a box` `` / `` `edges[i]: key ${key} names a ${type}, not a line` ``. A node key on a non-shape that can take lines (table, note, image…) is taken as that element: `label`, `shape`, `icon` are refused for it (`` `nodes[i]: ${key} is a ${type}; only its lines and place are laid out` ``), `style` goes through `update`.
- **Node:** only what is written and differs becomes an operation: `label` → `{op:'label', id:key, slot: 'center' (or 'bottom' when the node has an icon), text}`; `style` → `{op:'update', id:key, set: style fields}` (the style object is passed as written; the ops case's "same data → old object" keeps an unchanged element the same object); `shape` → `{op:'update', id:key, set:{shape}}`; `width`/`height` → `update`.
- **Icon:** the node's picture is the image sharing the box's innermost group. `icon` equal to the one there (same `fileId` cannot be known in the plan, so the plan always replaces when `icon` is written and the ops case skips the replacement when the new picture's `fileId` equals the old one's): else `ungroup` (that group only), `delete` the old image, `create` the new one in the box (as Task 3, at the box's present place), `group`. `icon: null` → `ungroup`, `delete` the image, and the label moves from `bottom` to `center`. No image found (a person ungrouped or deleted it) → treated as none: one is made and grouped (Review Focus 1). The box's label slot moves from `center` to `bottom` when an icon is first given.
- **Group:** `label` → `label` op (`topLeft`); `style` → `update`. No `create`. Its `members` (when written) replace what it held for the layout.
- **Edge:** found by its key (given or default). `from`/`to` differing from the line's bindings (or an end loose) → `{op:'reconnect', id:key, from, to}`; fields written → `update` / `label` (`slot: 'line'`). A default key whose line is gone → `connect` as new (Review Focus 4).
- **Endpoints and members** may now be any node or group key of this call **or of the drawing** (by `key`; an id is taken too).
- **Layout (`TB`…`RL`):** `ids` = every element of the drawing with a key that can take lines (`isBindable`) and is not a line, plus this call's new nodes and groups. `frames` = for each group of this call: its `members`; for every other keyed rectangle or ellipse (unturned) of the drawing that holds another keyed box whole (`outerBounds` containment, smallest holder wins, as `layoutTree` reads places): the keyed boxes it holds — never a node made in this call (it stands at 0, 0). A member named in this call under one group is left out of every other frame's list.
- The 500 / 2000 limits count the keyed boxes and lines of the drawing after the call.

- [ ] **Step 1: Failing tests** (each starts from `made = applyOps([], [{op:'diagram', ...SERVICE}], ctx())`):
  - `the same diagram again changes nothing` — every element `===`, `ids` `[]`. Also with an icon node (the picture is not replaced when it is the same file).
  - `a node and a line are added; what was there keeps its id` — `{nodes:[{key:'cache', label:'Redis'}], edges:[{from:'lb', to:'cache'}]}` → 11 shapes, 10 arrows, old ids equal, `cache` placed without overlap, the frame still holds ws1–3 (read from places), warnings `[]`.
  - `only what is written changes` — after `update` sets `user`'s `strokeColor` to red and its `labels.topRight`, `{nodes:[{key:'user', label:'Visitor'}]}` → center label `'Visitor'`, colour still red, `topRight` still there; `{nodes:[{key:'user', style:{backgroundColor:'yellow'}}]}` changes only that.
  - `a shape changes kind in place` — `{nodes:[{key:'lb', shape:'diamond'}], layout:'keep'}` → same id, place, size, lines still bound.
  - `an icon is given, replaced, and taken away` — sizes and group as Task 3; replaced: one image, new `fileId`; `icon:null`: no image, label back at `center`, box no longer in that group. Review Focus 1: after the test ungroups the box and its icon (and, second case, deletes the icon), the same node with the same `icon` → exactly one image, grouped with the box.
  - `a line is connected elsewhere and keeps its id` — `{edges:[{from:'ws1', to:'minio', key:'ws1>mongo'}]}`. Review Focus 4: the test deletes `mongo` (the line's end comes loose), then `{nodes:[{key:'mongo', label:'mongo'}], edges:[{from:'ws1', to:'mongo'}]}` makes the box again and reconnects the same line (same id); after the line itself is deleted, the same edge makes a new line.
  - `a group's members are what is written; an unnamed group's are read from where they stand` — `{groups:[{key:'app', members:['ws1','ws2']}]}` → ws3 outside the frame after the layout; Review Focus 3: after `move` takes ws2 out of the frame, `{nodes:[{key:'cache'}]}` leaves ws2 outside, and `{groups:[{key:'app', members:['ws1','ws2','ws3']}]}` brings it back.
  - `things without a key, and keyed things not named, stay` — a note without a key keeps its place through a relayout; `{nodes:[{key:'cache'}]}` deletes nothing.
  - `a key of the wrong kind is refused` — a node key that names an arrow; an edge key that names a box; `label` for a keyed table.
- [ ] **Step 2:** run — FAIL. **Step 3: Implement.** **Step 4:** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat: diagram operation changes a drawing by key`.

### Task 5: `layout: 'keep'`

**Files:** Modify `src/core/diagram.ts`, `tests/diagram.test.ts`.

**Interfaces:** `planDiagram` with `layout: 'keep'` plans no `layout` operation. Instead, after the creates, each new node, in the order written, is put in a free place worked out by:

```ts
/** Where a new box of this size goes when nothing else may move: under `under` (null: under everything), moved right while it would lie on any of `taken`. */
export function freePlace(size: Size, under: Box | null, all: Box | null, taken: readonly Box[], gap: number): Point;
```
- `under` = the present box of the first existing keyed box this node shares an edge with in this call (either direction); `x = under.x`, `y = under.y + under.height + gap`. None: `x = all.x`, `y = all.y + all.height + gap` (`all` = the box round every element; an empty drawing: 0, 0).
- `gap` = `ranksep ?? 60`. While the place overlaps a box of `taken` (the outer boxes of every element that can take lines, and the new boxes already placed in this call), `x` = that box's right edge + `nodesep ?? 40`.
- The new box's size is not known to the plan (labels are measured by `create`), so the plan carries a third hint, `placeUnder: key | null`, on the node's create, and the diagram's runner in the ops case moves the new box (its whole group, for an icon node) to `freePlace(...)` once it exists (as it does for `atLeast` and `centreIn` in Task 3).
- A group of this call that gained new members: `{op:'update', id:groupKey, set:{x, y, width, height}}` to the box round its members with `FRAME_PADDING` and `titleRoom` (the same numbers as `contains`), by a fourth hint on a planned `update` of the group, `fitRound: members`, carried out the same way. New groups are made with `contains` after their members are placed.
- New lines: `connect` without sides. Existing boxes, frames not named and lines are not touched.

- [ ] **Step 1: Failing tests:**
  - `keep leaves the saved direction` — `result.direction === undefined`.
  - `keep: what is there does not move` — every pre-existing element `===` after `{nodes:[{key:'cache', label:'Redis'}], edges:[{from:'lb', to:'cache'}], layout:'keep'}`.
  - `keep: a new box goes under the box it is joined to, clear of the others` — `cache.y === lb.y + lb.height + 60`, no overlap with any box (in the finished scene the frame is under `lb`, so it is moved right of it).
  - `keep: a box joined to nothing goes under everything`; `keep: two new boxes do not lie on each other`.
  - `keep: a frame grows round a new member` — `{nodes:[{key:'ws4'}], groups:[{key:'app', members:['ws1','ws2','ws3','ws4']}], layout:'keep'}` → the frame holds ws4 with 24 px; ws1–3 `===`.
  - `keep on an empty drawing puts the boxes one beside another` (no overlap).
  - `freePlace` unit cases: under a box; all null; moved right past two boxes.
- [ ] **Step 2:** run — FAIL. **Step 3: Implement.** **Step 4:** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat: diagram layout keep places new boxes and leaves the rest`.

### Task 6: MCP, the app, docs

**Files:** Modify `src/mcp/server.ts`, `src/mcp/tools.ts` (icons in `nodes`), `tests/mcp.test.ts`, `scripts/mcp-check.mjs`, `scripts/smoke/restore.cjs`, `scripts/check-package.mjs`, `README.md`, `docs/architecture.md`; create `docs/superpowers/2026-12-15-diagram-op-ledger.md`.

- [ ] **Step 1: Failing tests.**
  - `tests/mcp.test.ts` — `a diagram's direction is saved in the file and used by the next diagram without one` (first call `layout:'LR'` → the file's `appState.diagramDirection === 'LR'`; second call adds a node with no `layout` → still left to right, still `'LR'`; a `layout` operation with `direction:'TB'` does not change it). Editor (`src/editor/editor.ts`, `files.ts`): `state.diagramDirection: FlowDirection | null`, read from an opened file, null for a new drawing, passed to `applyOps`, set from its result, written by `sceneText` and the autosave; smoke check `a diagram's direction is saved with the drawing and comes back when it is opened`.
  - `tests/mcp.test.ts` — `apply_ops with a diagram makes the file; a second diagram adds to it; describe shows the keys; undo steps back`: first call `SERVICE`-like (4 nodes, 1 group, 4 edges) → warnings `[]`; second call adds a node and an edge with the first's `revision` → the first's ids unchanged in `describe`, every keyed element has `key`; `undo` → the file's text after the first call. `a diagram's icon is read from the library` (the sandbox's library, as the existing icon test does).
  - `scripts/mcp-check.mjs`: one `apply_ops` with a `diagram` (座標なし) → no error, warnings `[]`; `describe` → a `key` on each node.
  - `scripts/smoke/restore.cjs` — a `diagram` through `__konaiDebug.applyOps`: one undo step puts the drawing back; applied twice the revision does not rise the second time; `Ctrl+D` on a keyed box → the copy has no `key`, the original keeps it; copy and paste → the pasted one has no `key`; save (`sceneText`) and open again → the same keys.
  - `scripts/check-package.mjs`: the packaged MCP server answers a `diagram`.
- [ ] **Step 2:** run each — FAIL where the instructions or `iconsFor` are missing (unit), smoke checks new.
- [ ] **Step 3: Implement.** `INSTRUCTIONS` in `server.ts`: a new first block after the opening paragraph —

```
The easy way for boxes and arrows — one diagram operation, no coordinates:
{op:"diagram", layout?:"TB"|"LR"|"BT"|"RL"|"keep", nodes:[{key, label?, shape?:"rectangle"|"ellipse"|"diamond", style?, icon?}],
 edges:[{from, to, label?, style?, kind?:"arrow"|"line", route?, key?}], groups:[{key, label?, members:[keys], style?}]}
key: a lasting name you choose (1–64 characters, no space, no ">"); describe shows it, and every operation takes a key
where it takes an id ({op:"update", id:"api", set:{...}}, {op:"delete", ids:["old"]}). groups are frames drawn round their
members. A second diagram changes only what it names: a new key is made, a known key is changed in what you write (label,
style, shape, icon; an edge is connected elsewhere), everything else stays; nothing is deleted — use delete. An edge's key
is "from>to" unless you give one (give one for a second line between the same two). By default all keyed boxes are laid
out again, in the direction given, or the one the drawing was last given (it is saved; TB at first); layout:"keep" moves nothing and puts new boxes under
what they are joined to. nodesep, ranksep, x, y as in layout. For pin-by-pin wiring sketches use create, connect and
layout with sides:"keep" instead.
```
  and `key?` added to the `create` and `connect` lines.
- [ ] **Step 4:** README (頼み方の例に「2 回目は足す分だけ」、できることに `diagram` と `key`), `docs/architecture.md` (file table row `core/diagram.ts`; 4.1 要素に `key`; 4.3 ファイル形式に `key`（版 2 のまま）; 5.13 に `key` の解決と `diagram`; new 5.20 `diagram` 操作).
- [ ] **Step 5:** `npm test`, `npm run smoke`, `npm run mcp-check`, `npm run dist && npm run check-package` — all PASS. Write the ledger (tasks, test counts, rulings, final review, deferred minors — in the form of `docs/superpowers/2026-12-14-auto-layout-ledger.md`).
- [ ] **Step 6: Commit** `feat: diagram operation in MCP` and `docs: diagram operation`.
