// Where an evaluation run keeps its files, and what a run's summary of numbers looks like.
//   .superpowers/eval-runs/<name>/run.json, <case>/<n>/{prompt.txt, start.konai, transcript.jsonl, drawing.konai, render.png, metrics.json}
//   eval/results/<name>.json (the numbers, kept in Git) and <name>.md (the table)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EVAL_DIR } from './cases.ts';
import type { Metrics } from './metrics.ts';
import type { Steps } from './transcript.ts';

export const RUNS_DIR = join(EVAL_DIR, '..', '.superpowers', 'eval-runs');
export const RESULTS_DIR = join(EVAL_DIR, 'results');

/** How a run was made: what is compared must be the same model. */
export interface RunMeta {
  name: string;
  date: string;
  /** `llm`: drawn by a model in headless sessions; `golden`: the model answers replayed; `manual`: drawings put there by hand. */
  kind: 'llm' | 'golden' | 'manual';
  model: string | null;
  cli: string | null;
  commit: string;
  /** The built MCP server's fingerprint (its instructions and its drawing code together). */
  server: string;
  runs: number;
  budgetUsd: number | null;
  timeoutSeconds: number | null;
}
/** `used`: for a case that one of the kinds or a template fits (Case.uses), whether the finished drawing was made with it. */
export interface RunOfCase { n: number; metrics: Metrics; steps: Steps | null; rendered: boolean; used?: boolean }
export interface CaseResult { id: string; title: string; kind: string; runs: RunOfCase[]; pass: boolean }
export interface Summary {
  cases: number;
  /** Cases passed (by most of their runs). */
  passed: number;
  /** Per drawing: warnings and line crossings (medians over all runs). */
  warnings: number; crossings: number;
  /** Per session: apply_ops calls (median), and all refusals together. */
  applyOps: number | null; refused: number | null;
  costUsd: number | null; seconds: number | null; sessions: number; unfinished: number;
  /** Cases that pass by the rule before 2026-12-19 (the first three kinds of warnings; no pins, loose ends allowed): for comparing with older runs. Not in older results. */
  passedBefore?: number;
  /** All drawings together: hints, and lines with a loose end. Not in older results. */
  hints?: number; looseLines?: number;
}
export interface Results { meta: RunMeta; summary: Summary; cases: CaseResult[] }

export const median = (values: readonly number[]): number => {
  const v = [...values].sort((a, b) => a - b);
  return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : 0;
};
export const spread = (values: readonly number[]): { median: number; min: number; max: number } => ({ median: median(values), min: Math.min(...values), max: Math.max(...values) });

/** A case passes a run of several repeats when most of them pass (2 of 3; the one of 1). */
export const mostPass = (runs: readonly RunOfCase[]): boolean => runs.filter((r) => r.metrics.pass).length * 2 > runs.length;

export function summarize(cases: readonly CaseResult[]): Summary {
  const runs = cases.flatMap((c) => c.runs), steps = runs.map((r) => r.steps).filter((s): s is Steps => !!s);
  const sum = (values: (number | null)[]): number | null => (values.some((v) => v !== null) ? Math.round(values.reduce<number>((a, v) => a + (v ?? 0), 0) * 10000) / 10000 : null);
  return {
    cases: cases.length, passed: cases.filter((c) => c.pass).length,
    warnings: median(runs.map((r) => r.metrics.warnings.total)), crossings: median(runs.map((r) => r.metrics.crossings)),
    applyOps: steps.length ? median(steps.map((s) => s.applyOps)) : null, refused: steps.length ? steps.reduce((a, s) => a + s.refused, 0) : null,
    costUsd: sum(steps.map((s) => s.costUsd)), seconds: sum(steps.map((s) => s.seconds)), sessions: steps.length, unfinished: steps.filter((s) => !s.finished).length,
    passedBefore: cases.filter((c) => c.runs.filter((r) => r.metrics.passBefore).length * 2 > c.runs.length).length,
    hints: runs.reduce((a, r) => a + r.metrics.hints.total, 0), looseLines: runs.reduce((a, r) => a + r.metrics.looseLines, 0),
  };
}

export function readResults(name: string): Results | null {
  const file = join(RESULTS_DIR, `${name}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Results) : null;
}

/** The repeats of a case in a run's folder (their numbers, in order). */
export function repeatsOf(run: string, id: string): number[] {
  const dir = join(RUNS_DIR, run, id);
  return existsSync(dir) ? readdirSync(dir).map(Number).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b) : [];
}
