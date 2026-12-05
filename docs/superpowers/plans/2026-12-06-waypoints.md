# Waypoints and smooth corners Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Straight lines get draggable waypoints; `corners` (sharp/round/smooth) replaces `roundElbows`.
**Architecture:** `corners` field + `linePath`/`lineOutline` in route.ts; waypoint editing functions in bindings.ts (next to moveEnd); render waypoint dots; pointer 'waypoint' action and dblclick removal.
**Spec:** docs/superpowers/specs/2026-12-06-waypoints-design.md

## Global Constraints
- No new dependencies; no `any`/`@ts-ignore`, no new `as`/`!`; file version 2; sample regenerated in its own commit; editor modules don't import each other.

## Review Focus
- A 0.6.0 file / prefs with `roundElbows: true` stays round.
- Dragging a waypoint of a bound line: ends re-aim at the new neighbour.
- Inserting at a midpoint without moving adds nothing (no undo step).
- A turned straight line: waypoint edits keep the other points where they are drawn.
- Smooth line hit test follows the curve, not the polygon.

### Task 1: corners field (rename + legacy read), linePath round/smooth for straight, lineOutline + hit test (unit first).
### Task 2: waypoint functions in bindings.ts (unit first).
### Task 3: render dots, pointer actions, dblclick, panel row, smoke, README, architecture.
