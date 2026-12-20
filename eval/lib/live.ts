// Live sync in the evaluation: a person's part played by a script. Between a case's two requests the script
// changes the drawing's file as a person in the app would (the app saves what a person changes while linked) —
// takes boxes away, moves them, renames them — and what it did is kept, so that the scorer can see whether the
// agent's next change left the person's work standing. And the app's line of the state file, for a case in
// which the person has something selected.
import { realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIVE_STATE_FILE } from '../../src/main/liveState.ts';
import { createTools } from '../../src/mcp/tools.ts';
import type { DrawElement } from '../../src/core/types.ts';
import { readDrawing } from './cases.ts';

/** One thing the person does: boxes found by the words on them. */
export interface PersonStep { remove?: string[]; move?: { text: string[]; dx: number; dy: number }; rename?: { text: string[]; to: string } }
/** What the person did, for the scorer: the boxes taken away (ids, and their words), where the moved ones were put, what the renamed ones say. */
export interface PersonDid { removed: { id: string; text: string }[]; moved: { id: string; text: string; x: number; y: number }[]; renamed: { id: string; to: string }[] }

const wordsOf = (el: DrawElement): string => ('labels' in el && el.labels?.center) || ('text' in el && typeof el.text === 'string' ? el.text : '') || '';
const boxWith = (els: readonly DrawElement[], texts: readonly string[]): DrawElement | undefined =>
  els.find((el) => el.type !== 'line' && el.type !== 'arrow' && texts.some((t) => wordsOf(el).replace(/\s+/g, '') === t.replace(/\s+/g, '')))
  ?? els.find((el) => el.type !== 'line' && el.type !== 'arrow' && texts.some((t) => wordsOf(el).includes(t)));

/** The person's changes written to `<work>/<name>`; what they did. Throws when a box they are to change is not in the drawing. */
export async function personEdits(work: string, name: string, steps: readonly PersonStep[]): Promise<PersonDid> {
  const file = join(work, name);
  const els = readDrawing(file) ?? [];
  const did: PersonDid = { removed: [], moved: [], renamed: [] };
  const ops: unknown[] = [];
  for (const step of steps) {
    if (step.remove) {
      const el = boxWith(els, step.remove);
      if (!el) throw new Error(`the person finds no box saying ${step.remove.join(' / ')}`);
      // The lines tied to it go with it (as when a person deletes a box and its loose lines).
      const lines = els.filter((l) => (l.type === 'line' || l.type === 'arrow') && (l.startBinding?.elementId === el.id || l.endBinding?.elementId === el.id)).map((l) => l.id);
      ops.push({ op: 'delete', ids: [el.id, ...lines] });
      did.removed.push({ id: el.id, text: wordsOf(el) });
    }
    if (step.move) {
      const el = boxWith(els, step.move.text);
      if (!el) throw new Error(`the person finds no box saying ${step.move.text.join(' / ')}`);
      ops.push({ op: 'move', ids: [el.id], dx: step.move.dx, dy: step.move.dy });
      did.moved.push({ id: el.id, text: wordsOf(el), x: el.x + step.move.dx, y: el.y + step.move.dy });
    }
    if (step.rename) {
      const el = boxWith(els, step.rename.text);
      if (!el) throw new Error(`the person finds no box saying ${step.rename.text.join(' / ')}`);
      ops.push({ op: 'update', id: el.id, set: { label: step.rename.to } });
      did.renamed.push({ id: el.id, to: step.rename.to });
    }
  }
  // Written by a server of the person's own (no state folder: it notes nothing as an agent's).
  const r = await createTools({ cwd: work, userDataDir: null }).applyOps(name, ops);
  if (!r.ok) throw new Error(`the person's change was refused: ${r.error}`);
  return did;
}

/** Whether the person's work stands in the finished drawing: what they took away is not back, what they moved is where they put it, what they renamed says what they wrote. */
export function checkPerson(elements: readonly DrawElement[] | null, did: PersonDid): { ok: boolean; why: string[] } {
  const els = elements ?? [];
  const why: string[] = [];
  const byId = new Map(els.map((el) => [el.id, el]));
  for (const r of did.removed) {
    if (byId.has(r.id) || (r.text && boxWith(els, [r.text]))) why.push(`${r.text || r.id}, which the person took away, is back`);
  }
  for (const m of did.moved) {
    const el = byId.get(m.id);
    if (!el) why.push(`${m.text || m.id}, which the person moved, is gone`);
    else if (Math.abs(el.x - m.x) > 2 || Math.abs(el.y - m.y) > 2) why.push(`${m.text || m.id} is not where the person put it (moved by ${Math.round(el.x - m.x)}, ${Math.round(el.y - m.y)})`);
  }
  for (const n of did.renamed) {
    const el = byId.get(n.id);
    if (!el) why.push(`the box the person renamed to ${n.to} is gone`);
    else if (wordsOf(el) !== n.to) why.push(`the box the person renamed to ${n.to} says ${wordsOf(el)}`);
  }
  return { ok: why.length === 0, why };
}

/** The app's line: `<work>/<name>` is open in konai-draw, with these elements (keys) selected. Call again now and then: a line grown old counts for nothing. */
export function tellSelected(userData: string, work: string, name: string, selected: readonly string[]): void {
  writeFileSync(join(userData, LIVE_STATE_FILE), JSON.stringify({ version: 1, drawings: [{ file: join(realpathSync(work), name), revision: '', selected, dirty: false, at: Date.now() }] }));
}
