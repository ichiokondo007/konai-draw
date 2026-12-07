# MCP Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude Code draws konai-draw diagrams (`.konai`) through a stdio MCP server that edits files with the shared operations entry point, and can look at the result as a PNG.

**Architecture:** `core/ops.ts` gains the vocabulary an AI needs (colour names, presets, default sizes, sides of a shape for connections, `reconnect`, frames, icons, warnings). A Node MCP server (`src/mcp/`) keeps no app state beyond a per-file undo stack: each tool reads the `.konai`, runs `applyOps`, writes it back atomically. `render` spawns konai-draw headless with `--konai-render`, which loads the file in a hidden window and writes the export PNG.

**Tech Stack:** TypeScript (Node 22.18+, run as `.ts` in tests), esbuild, Electron 45, the official MCP TypeScript SDK + zod (pin exact versions at install; check the import paths with Context7, they differ between SDK majors).

**Spec:** docs/superpowers/specs/2026-12-07-mcp-server-design.md

## Global Constraints

- Only `.konai` paths are written; nothing is deleted; no network (stdio only). The PNG from `render` lives in a temp dir that is removed after reading.
- stdout of the MCP process carries MCP messages only (logs go to stderr).
- Every change goes through `applyOps` (all or nothing, read-back check).
- A file made by MCP, opened and saved by the app, is unchanged except text/note box sizes.
- Colours: `#rrggbb`, `transparent`, `black` (`#1e1e1e`), `white` (`#ffffff`), or a palette hue `red|skyBlue|yellow|green|purple|orange|indigo|gray` with optional `.1`–`.5`; bare hue = level 4 for `strokeColor`, level 2 for `backgroundColor`.
- Presets: `style.preset` ∈ `single|container|card|badge|icon` with `style.color` = hue name, through `paletteStyle(mode, hue, level, hasBackground)`.
- Linux first; Windows MCP/render out of scope.
- Project rules: no `any`, `@ts-ignore`, new `as` casts, `!` non-null, or `as const`. Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sample fixture regenerated (`node tests/fixtures/makeAllElements.ts`) in its own commit.
- Done: unit (451 now) + smoke (615 now) + check-package (10 now) all pass, plus the new tests.

## Review Focus

1. A connection side given on a turned (rotated) shape — expect the end to sit on that side as drawn on screen (test in Task 2).
2. Two `apply_ops` calls whose `expectedRevision` is stale because a person saved the file in between — expect refusal, file untouched (Task 5).
3. A relative `file` path with `..` or a non-`.konai` extension, or a directory — expect refusal (Task 5).
4. A library icon id escaping the root (`../x.png`, symlink) or over the image size limit — expect refusal, nothing written (Task 5).
5. `render` when Electron cannot start (missing binary, timeout) — expect a tool error with the reason, no stuck process (timeout 30 s, Task 7).

---

### Task 1: Colour names, presets and default sizes in `ops.ts`

**Files:**
- Modify: `src/core/ops.ts` (`color`, `styleFrom`, `create`)
- Test: `tests/ops.test.ts`

**Interfaces:**
- Produces: `export function namedColor(v: unknown, role: 'stroke' | 'background'): string | null` in `src/core/ops.ts` (null = not a colour). `styleFrom` accepts `preset` and `color`. Shapes' `width`/`height` optional.

- [ ] **Step 1: failing tests** — `test('colour names and levels')`: `namedColor('red','stroke') === '#cb103d'`, `namedColor('red','background') === '#feb8c0'`, `namedColor('skyBlue.1','background') === '#d6edfc'`, `namedColor('black','stroke') === '#1e1e1e'`, `namedColor('red.6','stroke') === null`, `namedColor('#ABCDEF','stroke') === '#abcdef'`. `test('a preset with a colour')`: create rectangle with `style: { preset: 'card', color: 'skyBlue' }` → `backgroundColor '#b3e3fc'`, `strokeColor '#1153bf'`, `fillStyle 'solid'`; adding `strokeColor: 'red'` overrides the stroke only; `preset` without a known `color` → error at that index. `test('sizes left out follow the labels')`: rectangle with `labels: { center: 'API Server' }` and no size → width ≥ measured text + 2×padding and height ≥ label line height + 2×padding; rectangle without labels → 160×80; ellipse → 120×80; diamond → 140×100; giving only `width: 300` keeps 300.
- [ ] **Step 2:** `node --test tests/ops.test.ts` → the three fail.
- [ ] **Step 3: implement.** `color()` uses `namedColor` (role from the field). Default size: label size `labelSize ?? 20`, padding 16 (ellipse and diamond multiply the box by 1.4 so the text fits inside the curve); longest line by `ctx.measure`, line height `size * 1.25`. Defaults: rectangle 160×80, ellipse 120×80, diamond 140×100, blockArrow 160×60, brace 30×120.
- [ ] **Step 4:** ops tests pass; `npm run typecheck`.
- [ ] **Step 5: commit** `feat(ops): colour names, palette presets, sizes from labels`.

### Task 2: Sides of a shape for connections, spreading, `reconnect`

**Files:**
- Modify: `src/core/types.ts` (`Binding`), `src/core/scene.ts` (`cleanBinding`), `src/core/bindings.ts` (`edgePoint` callers, `follow`, `relayout`, `remapBindings` keeps side/at), `src/core/route.ts` (`RouteEnd` gains `side?`), `src/core/ops.ts` (`connect`, new `reconnect`), `tests/fixtures/makeAllElements.ts` (one arrow with sides)
- Test: `tests/bindings.test.ts`, `tests/route.test.ts`, `tests/scene.test.ts`, `tests/ops.test.ts`

**Interfaces:**
- Produces: `type Side = 'top' | 'right' | 'bottom' | 'left'`; `interface Binding { elementId: string; side?: Side; at?: number }` (`at` 0–1 along the side, left→right / top→bottom in the shape's own frame). `export function sidePoint(target: BindableElement, side: Side, at: number, gap: number): Point` in bindings.ts (turned shapes: point rotated with the shape). ops: `connect` takes `fromSide, fromAt, toSide, toAt`; `{ op: 'reconnect', id, from?, to?, fromSide?, fromAt?, toSide?, toAt? }` (a side `'auto'` removes it).

- [ ] **Step 1: failing tests.**
  - scene: a binding `{ elementId, side: 'top', at: 0.25 }` round-trips; `side: 'up'` or `at: 2` read back as `{ elementId }` only.
  - bindings: `sidePoint` on a 100×50 box at 0,0, `'bottom', 0.5, gap 4` → `[50, 54]`; on the same box turned π/2 about its centre, `'top', 0.5` → the rotated point. A straight arrow bound `start: {side:'right'}`, `end: {side:'left'}` starts at the right middle and ends at the left middle after `updateBoundArrows`.
  - route: elbow with start side `bottom`, end side `top` leaves downward and enters from above (first segment vertical, last vertical).
  - spreading: three arrows bound to the same shape's `right` side with no `at` → their ends at 1/4, 2/4, 3/4 of the side (ordered by the other end's y); one with `at: 0.9` keeps it.
  - ops: `connect` with `fromSide:'bottom', toSide:'top'`; `reconnect` changes `to` and keeps the id; `reconnect` with `fromSide:'auto'` drops the side; bad side → error with index.
  - duplicate keeps side/at on copied bindings.
- [ ] **Step 2:** run them, all fail.
- [ ] **Step 3: implement.** `follow` uses `sidePoint` for an end with a side (straight lines too); `relayout` passes the side into `routePoints` so the port is that side's point and the leaving direction is perpendicular to it (level when left/right). Spreading happens in `updateBoundArrows`: group ends by `(elementId, side)` where `at` is undefined, order by the other end's position along the side, give `(i+1)/(n+1)`. Pointer re-binding in the app already writes a fresh `{ elementId }`, so a person's drag clears the side (check `src/editor/pointer.ts`; no change expected).
- [ ] **Step 4:** unit tests pass, typecheck clean.
- [ ] **Step 5: commit** `feat: connections can name a side of a shape and a place on it; reconnect`. Then regenerate the sample (`node tests/fixtures/makeAllElements.ts`), run `npm test`, commit `test: sample file with a sided connection` separately.

### Task 3: Frames, icons and warnings

**Files:**
- Modify: `src/core/ops.ts`
- Test: `tests/ops.test.ts`

**Interfaces:**
- Consumes: `namedColor`, presets (Task 1).
- Produces: `OpsContext.image?: (icon: string) => { fileId: string; entry: FileEntry; width: number; height: number } | string` (string = why it was refused); `OpsResult` ok gains `files: Files` (entries added for images) and `warnings: string[]`. `create` accepts `contains: string[]` (rectangle/ellipse only) and `type: 'image'` with `icon`, optional `width`/`height`.

- [ ] **Step 1: failing tests.**
  - frame: two rectangles at (100,100,160×80) and (400,100,160×80), then a rectangle with `contains: [a, b]` and `labels: { topLeft: 'APP' }` → box (100−24, 100−24−labelSpace) … (560+24, 180+24) (padding 24; label space = label line height when a `top*` label is set); it is first in `elements` (sent to back); default style dashed with the `container` preset of gray. `contains` with an unknown id → error.
  - icon: ctx.image returns a 32×16 entry → element `type:'image'`, `fileId`, size 64×32 (long side 64 when not given), `files[fileId]` in the result; ctx.image returning `'too big'` → error with index and that reason; no ctx.image → error `icons are not available`.
  - warnings: two overlapping rectangles (neither containing the other) → one warning naming both ids; a frame around them → no warning for the frame; a label wider than its 40×40 box → a warning; an arrow whose straight segment passes over a third shape → a warning; a clean diagram → `[]`.
- [ ] **Step 2:** run, fail.
- [ ] **Step 3: implement.** Frame contents may be refs from the same list. Warnings compare only boxes of shapes/images/notes (`elementBounds` axis-aligned); "contains" = one box inside the other. Label width via `labelBoxes(el, ctx.measure)`. Line crossing: each segment of `lineOutline` against shapes other than its bound ones.
- [ ] **Step 4:** pass, typecheck.
- [ ] **Step 5: commit** `feat(ops): frames around elements, icons, warnings`.

### Task 4: Library walk without Electron

**Files:**
- Create: `src/main/libraryWalk.ts` (moved `readFolder`, `walk` and their limits from `src/main/library.ts`, taking `fs`/`path` only)
- Modify: `src/main/library.ts` (imports them)
- Test: `tests/library.test.ts`

**Interfaces:**
- Produces: `export async function walkLibrary(root: string, current?: () => boolean): Promise<{ images: LibraryImage[]; truncated: boolean; metaErrors: string[] } | null>`; `export async function savedLibraryRoot(userDataDir: string): Promise<string | null>` (reads `library.json`, same rule as `savedRoot`).

- [ ] **Step 1: failing test** — in a temp dir with `a/server.png`, `b/db.svg` and a `konai-library.json` giving `db.svg` the tag `database`: `walkLibrary(dir)` finds both with paths `a/server.png`, `b/db.svg` and the tag; `savedLibraryRoot(tmpUserData)` returns the root written as `{ "root": dir }`, null for a relative root.
- [ ] **Step 2:** fails (module missing).
- [ ] **Step 3:** move the code, no behaviour change.
- [ ] **Step 4:** `npm test` and `npm run smoke` (library section) pass.
- [ ] **Step 5: commit** `refactor: library walk usable without Electron`.

### Task 5: MCP tools (no transport)

**Files:**
- Create: `src/mcp/tools.ts`, `src/mcp/measure.ts`
- Test: `tests/mcp.test.ts`

**Interfaces:**
- Consumes: `applyOps`, `describeScene` (ops.ts), `parse`/`serialize` (scene.ts), `walkLibrary`/`savedLibraryRoot` (Task 4), `filterLibraryImages`, `normalizeRelPath`, `imagePixelSize`, `computeFileId`, `MAX_IMAGE_BYTES`.
- Produces: `export function approxMeasure(text: string, size: number, font: string): number` (full-width ×1.0, others ×0.55 of size; calibrate the two factors against konai-font in the app once, note them in a comment). `export function createTools(opts: { cwd: string; userDataDir: string | null }): Tools` with
  - `describe(file): Promise<ToolResult>` → JSON `{ revision, bounds, elements }`
  - `applyOps(file, ops, expectedRevision?)` → `{ ok, revision, ids, refs, warnings }` or `{ ok:false, error, index }`
  - `undo(file)` → `{ ok, revision }`
  - `listIcons(query, tag?)` → `{ icons: [{ id, name, tags, width, height }] }`
  - `type ToolResult = { ok: true; data: unknown } | { ok: false; error: string }`
  `revision` = first 12 hex of SHA-256 of the file text ('' when the file does not exist). Style for creates: `DEFAULT_STYLE`, font `konai-font`. Writes: temp file in the same folder, then rename.

- [ ] **Step 1: failing tests** (temp dirs):
  - `applyOps('d.konai', [create rect])` on a missing file creates it; `parse` of the text is ok with 1 element; `describe` returns the same revision.
  - stale: change the file on disk, then `applyOps(..., expectedRevision: old)` → refused, file text unchanged.
  - refused paths: `'x.json'`, `'../d.konai'` outside cwd, a directory named `e.konai`.
  - undo twice after two applies returns to the first text, then to the empty drawing; undo after an outside change → refused.
  - icons: with a library root holding `db.png` (real PNG bytes), `listIcons('db')` finds it; `applyOps` with `{type:'image', icon:'db.png'}` embeds it (file has one `files` entry); `icon: '../secret.png'` → refused.
  - warnings pass through.
- [ ] **Step 2:** fail.
- [ ] **Step 3: implement.**
- [ ] **Step 4:** pass, typecheck (add `src/mcp` to the Node tsconfig that covers `src/main`).
- [ ] **Step 5: commit** `feat(mcp): tools on .konai files: describe, apply_ops, undo, list_icons`.

### Task 6: stdio server, build, registration check

**Files:**
- Create: `src/mcp/server.ts`, `scripts/mcp-check.mjs`
- Modify: `package.json` (dependencies: MCP SDK, zod — exact versions; script `"mcp-check": "node scripts/mcp-check.mjs"`), `scripts/build.mjs` (bundle `src/mcp/server.ts` → `out/mcp.cjs`, cjs, node), `src/main/main.ts` (`--mcp`: run `out/mcp.cjs` instead of the UI, no window)

**Interfaces:**
- Consumes: `createTools` (Task 5).
- Produces: tools `describe`, `apply_ops`, `undo`, `render` (stub returning "not yet" until Task 7), `list_icons`, with zod input schemas and descriptions; server `instructions` text listing colours, presets, shapes, sides, refs and a short example (the Pico wiring as 6 ops). Text results are JSON strings; errors are `isError: true` with the message.

- [ ] **Step 1: failing check** — `scripts/mcp-check.mjs` spawns `node out/mcp.cjs` (cwd = a temp dir), speaks JSON-RPC over stdio: `initialize` → `tools/list` has the five names → `apply_ops` creating two rectangles and a `connect` with sides → `describe` shows 3 elements → exits 0; prints `ok`/`FAIL` lines like the smoke test. Run before the server exists → FAIL.
- [ ] **Step 2:** implement server + build; `npm run build && npm run mcp-check` → all ok.
- [ ] **Step 3:** `--mcp` in main.ts: at the very top, before `app` setup, if `process.argv.includes('--mcp')` load the bundled server and return (no window, no single-instance lock, no userData writes; `userDataDir` = `app.getPath('userData')` for the library root). Extend `mcp-check` to also run `electron . --mcp` and repeat `tools/list`.
- [ ] **Step 4:** `npm test`, `npm run mcp-check` pass.
- [ ] **Step 5: commit** `feat(mcp): stdio server (node out/mcp.cjs or konai-draw --mcp)`.

### Task 7: `render`

**Files:**
- Modify: `src/main/main.ts` (`--konai-render <in> <out>`), `src/app.ts` (debug hook `renderFile(text): Promise<string | null>` = load scene without history/autosave, wait for fonts, `renderPng`), `src/mcp/tools.ts` (`render(file, region?)`), `src/mcp/server.ts`, `scripts/mcp-check.mjs`
- Test: `tests/mcp.test.ts` (command building only)

**Interfaces:**
- Produces: `export function renderCommand(env: { execPath: string; electron: boolean; appDir: string }): { cmd: string; args: string[] }` — inside Electron (`--mcp` mode) `execPath` itself, else the repo's `electron` with `appDir`; args always include `--ozone-platform=headless`, `--konai-render`, a throwaway `--user-data-dir`. `render` returns MCP image content (`image/png`, base64), long side scaled to ≤1600 px, optional `{x,y,width,height}`.

- [ ] **Step 1: failing tests** — `renderCommand` for both cases (args contain the three flags; `appDir` only outside Electron). mcp-check: `render` returns an image block whose PNG header is valid and size > 0.
- [ ] **Step 2:** fail.
- [ ] **Step 3: implement.** Render mode: hidden window with the normal page; main calls the hook via `executeJavaScript`, writes the PNG, exits 0; any failure exits 1 with the reason on stderr; the server kills it after 30 s and returns the reason.
- [ ] **Step 4:** unit, mcp-check, smoke pass.
- [ ] **Step 5: commit** `feat(mcp): render a drawing to PNG (konai-draw headless)`.

### Task 8: Reference diagrams, package check, docs

**Files:**
- Create: `tests/fixtures/mcp/wiring.json`, `tests/fixtures/mcp/docker.json` (op lists modelled on the spec's two reference figures)
- Modify: `tests/mcp.test.ts`, `scripts/smoke/restore.cjs` (open a file built from `docker.json`), `scripts/check-package.mjs` (`out/mcp.cjs` in the package; `--mcp` answers `tools/list`; `--konai-render` makes a PNG), `README.md` (registration: `claude mcp add konai-draw -- node <repo>/out/mcp.cjs` and the AppImage `--mcp` form; how to ask; do not save the file in the app while the AI draws), `docs/architecture.md` (MCP chapter)

- [ ] **Step 1: tests** — each fixture applies cleanly through `createTools` with no warnings, and the result has the expected counts (wiring: 3 boxes with row labels, ≥3 sided arrows, 2 notes, bus line; docker: frames APP and Metrics containing their circles, elbow and dashed arrows, legend). Smoke: the docker file opens, no console problems, element count matches, saving it again changes nothing but text/note sizes.
- [ ] **Step 2:** run; fix anything found in earlier tasks' code.
- [ ] **Step 3:** check-package additions; `npm run dist && npm run check-package` all ok.
- [ ] **Step 4:** docs.
- [ ] **Step 5: commit** `test+docs: reference diagrams through MCP; package check; README and architecture`.
