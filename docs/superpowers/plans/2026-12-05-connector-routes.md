# Connector routes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lines and arrows get a route (straight / elbow / curve), round elbows, a bend handle, and a start arrowhead.
**Architecture:** Pure routing in `src/core/route.ts` (`routePoints`, `linePath`, `bendHandle`, `bendAt`); `follow` in bindings.ts relays out elbow/curve lines on every setElements; render draws a rough path for round elbows and curves; panel rows; a 'bend' pointer action.
**Tech Stack:** TypeScript, rough.js, node:test, Electron smoke.
**Spec:** docs/superpowers/specs/2026-12-05-connector-routes-design.md

## Global Constraints
- No new dependencies; no `any`/`@ts-ignore`, no new `as`/`!`; file version 2; sample regenerated in its own commit; editor modules don't import each other; elements change only via setElements.

## Review Focus
- An elbow line whose ends sit level (same y): no zero-length middle section or NaN.
- Ends bound to overlapping shapes, or both ends free at the same point: no crash, a sane line.
- A turned elbow line, resized or moved: stays orthogonal after relayout.
- Old files: lines without route/bend/startArrowhead read as before (straight, 0.5, none) and look the same.
- Copy-paste of a bound elbow arrow alone: comes loose and keeps its shape.

### Task 1: route.ts + types/elements/scene + fixture (unit tests first).
### Task 2: follow relayout in bindings.ts (unit tests: moving a bound shape re-routes; same object when unchanged).
### Task 3: render (paths, start/end heads), panel rows + currentLineStyle + prefs, creation, bend handle action, smoke, README, architecture.
