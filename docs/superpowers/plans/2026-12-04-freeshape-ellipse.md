# Freeshape ellipse and round corners Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 形 gains 楕円 (ellipse fit); straight/orthogonal freeshapes can have round corners (角).
**Architecture:** Pure fitting and path building in `src/core/freeshapeForm.ts`; `roundCorners` field and `currentFreeshapeStyle.roundCorners`; render non-hand shapes that are elliptic or rounded via rough.js `path`.
**Tech Stack:** TypeScript, rough.js, node:test, Electron smoke.
**Spec:** docs/superpowers/specs/2026-12-04-freeshape-ellipse-design.md

## Global Constraints
- No new dependencies; no `any`/`@ts-ignore`, no new `as`/`!`; file version 2; sample regenerated in its own commit.
- Toast verbatim: 「楕円に整えられませんでした」.

## Review Focus
- An ellipse resized non-uniformly or rotated stays drawn right (points only).
- Switching from 楕円 back to 直交 uses the hand points, not the 64 ellipse points.
- Old files: freeshapes without `roundCorners` read as false; `rounded` keeps having no effect.
- Mixed selection (freeshape + rectangle) choosing 角 for the rectangle does not add `roundCorners` to the rectangle.
- A tiny or degenerate loop asked to be 楕円 never throws.

### Task 1: Fitting and paths (core)
- [ ] Tests (tests/freeshapeForm.test.ts): wobbly circle → circle (radii equal, centre ±3); wobbly 300×150 ellipse → axes ±6; 30° tilted ellipse keeps tilt; 5° tilt snaps level; square and L → null; reform 'ellipse' failure keeps el; ellipse → orthogonal from hand points; formToast ellipse; readFreeshapeStyle roundCorners; roundedPolygonPath / smoothClosedPath return closed SVG paths with Q.
- [ ] Implement `fitEllipse(points): Point[] | null`, reform branch, `freeshapePath(el): string | null`.
### Task 2: Data (types, createElement, parse, STYLE_SECTIONS, applyStyleTo, fixture) — tests in tests/freeshape.test.ts; sample regenerated.
### Task 3: Render, panel (楕円 button, 角 row shown for straight/orthogonal), pointer, paste, smoke, README, architecture.
