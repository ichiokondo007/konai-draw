# Ops refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One operations entry point (`applyOps`) for people, AI and new features; split render.ts and smoke.cjs. No change in look or behaviour.
**Spec:** docs/superpowers/specs/2026-12-07-ops-refactor-design.md

## Global Constraints
- No new dependencies; no `any`/`@ts-ignore`, no new `as`/`!`; editor modules don't import each other; elements change only via setElements; file version 2.
- All 440 unit tests and 609 smoke checks keep passing after every task.

## Review Focus
- A batch with one bad op changes nothing (all or nothing), including ops after a good create.
- `ref` names resolve only within the batch; unknown refs/ids are errors.
- Revision mismatch is refused; a refused or failed batch records nothing.
- Created elements pass the file checks (parse) unchanged.
- Delete/duplicate/reorder behave exactly as before (selection, bindings, undo).

### Task 1: core/ops.ts — Op types, validation, applyOps, describeScene (unit tests first).
### Task 2: editor.applyOps + revision + debug hooks; delete/duplicate/reorder through it; smoke checks.
### Task 3: split src/render.ts into src/render/ modules (pure move).
### Task 4: split scripts/smoke.cjs into scripts/smoke/ parts (pure move).
