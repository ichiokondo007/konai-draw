# Stroke none, brace, keep filling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three owner requests: a なし stroke colour for shapes, a brace element, the fill tool staying picked.
**Architecture:** Follow the block arrow for the brace (own element type, own next style, shapes list item); stroke なし is a swatch shown only for shape types, honoured by the renderer and the fill probe; the fill leaves HANDS_BACK.
**Tech Stack:** TypeScript, rough.js, node:test, Electron smoke.
**Spec:** docs/superpowers/specs/2026-12-04-brace-stroke-fill-design.md

## Global Constraints
- No new dependencies; no `any`/`@ts-ignore`, no new `as`/`!`; file version 2; sample regenerated in its own commit; editor modules don't import each other.

## Review Focus
- A なし stroke chosen with an arrow also selected must not make the arrow invisible.
- The fill probe must close a なし-stroke shape (no leak).
- A brace drawn by dragging up-left (negative size) is normalised.
- Old files: unknown brace direction reads as the default.
- Hit test: clicking inside an empty brace's box does not select it.

### Task 1: Fill stays picked — tools.ts HANDS_BACK, tests/tools.test.ts, smoke.
### Task 2: Stroke なし — panel swatch (shape palette only, hidden for non-shape types), render (rough stroke none, freeshape pen line skipped), probe outline, smoke.
### Task 3: Brace — core/brace.ts (createBrace, readBraceStyle, bracePath, direction), types/elements/scene/hit/bindings/tools/clipboard, render, shapes list + icon, panel 向き row, pointer, prefs, fixture + sample, unit tests, smoke, README, architecture.
