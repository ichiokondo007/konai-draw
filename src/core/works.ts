// A work: the drawing a window has open, as the app keeps it by itself in its data folder (main/works.ts,
// docs/architecture.md §5.10) — a drawing with no file yet (a draft), or one of a file with what is not yet saved
// there. Every work has an id of its own, a ULID: 26 letters, the time it was made and 80 random bits. The id is
// the name of the work's folder, so one that comes from the page is checked letter by letter before it is used.
import type { MermaidDraft } from './mermaidDraft.ts';
import type { ReopenedFile } from './reopen.ts';

/** The letters of an id (Crockford's base 32: no I, L, O, U). */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** An id: 26 of those letters, the first at most 7 (48 bits of time). Capitals only: a folder's name is one id on every system. */
const WORK_ID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

/** In the message of the error the start gets when the autosave of an older konai-draw could not be taken in (main/worksIpc.ts `works-start`; app.ts says so). */
export const NOT_TAKEN_IN = 'konai-draw: the old autosave could not be taken in';

export const isWorkId = (v: unknown): v is string => typeof v === 'string' && WORK_ID.test(v);

/** The id of a work made at `now` (ms), with `random` — ten bytes nobody can guess. */
export function workIdFrom(now: number, random: Uint8Array): string {
  if (random.length < 10) throw new Error('an id takes ten random bytes');
  let time = '';
  for (let i = 0, t = Math.min(2 ** 48 - 1, Math.max(0, Math.floor(now))); i < 10; i++, t = Math.floor(t / 32)) time = LETTERS[t % 32] + time;
  let bits = 0n;
  for (let i = 0; i < 10; i++) bits = (bits << 8n) | BigInt(random[i]);
  let rest = '';
  for (let i = 0; i < 16; i++, bits >>= 5n) rest = LETTERS[Number(bits & 31n)] + rest;
  return time + rest;
}

/** A work's small picture (its card in the list of drafts) is at most this many pixels on its long side. */
export const WORK_THUMB_SIDE = 320;

/** The name of a draft that has none of its own. */
export const UNTITLED_DRAFT = '無題';
/** The names drafts are given: 無題 1, 無題 2… — the first no draft has (main/works.ts). */
export const draftNumbered = (n: number): string => `${UNTITLED_DRAFT} ${n}`;

/**
 * What a draft is called where it is shown (the window's title, the top left, its card): the name it was given;
 * with none, a draft that was a file's work says so — `a（保存されなかった変更）` for a.konai —; else 無題.
 */
export function draftLabel(name: string, origin: string | null): string {
  if (name) return name;
  if (origin) return `${origin.replace(/\.(konai|json)$/i, '') || origin}（保存されなかった変更）`;
  return UNTITLED_DRAFT;
}

/**
 * A name the page gives for a new draft (a picture's name, for the drawing that was in it) as a draft may bear
 * it: one line, nothing a file's name may not hold (the name is what saving offers), 60 letters at most. '' when
 * nothing is left of it.
 */
export function draftNameFrom(given: unknown): string {
  if (typeof given !== 'string') return '';
  const name = [...given.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '')].slice(0, 60).join('').trim();
  // (Nothing to be seen in it — blanks, letters of no width, marks that only steer the writing: no name.)
  return UNSEEN_ONLY.test(name) ? '' : name;
}
/**
 * A text of nothing but what cannot be seen: white space, control letters and halves of a pair, marks of format and
 * direction, what Unicode says is drawn as nothing (letters of no width, U+034F, blank Hangul fillers…), marks that
 * only go onto a letter (there is none here), the blank Braille pattern.
 */
const UNSEEN_ONLY = /^[\s\p{Cc}\p{Cs}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}\u2800]*$/u;

/** When a work was last changed, as its card says it: the time alone today (14:32), else the day and the time (12/29 14:32) — with the year when it is another one. */
export function workWhen(at: number, now: number): string {
  const d = new Date(at), n = new Date(now);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return time;
  const day = `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getFullYear() === n.getFullYear() ? '' : `${d.getFullYear()}/`}${day} ${time}`;
}

/** A work as a list shows it (the works there are, the newest first: main/works.ts `list`). */
export interface WorkInfo {
  id: string;
  /** What it is called: a draft's name (無題 1…; see draftLabel); '' for a work of a file (its file's name says it). */
  name: string;
  createdAt: number;
  /** When the person last changed it (looking at it, moving the view, changes nothing). */
  updatedAt: number;
  /** The file it belongs to; null: a draft. */
  file: string | null;
  /** It has changes not saved to that file. */
  dirty: boolean;
  /** A text being written in the Mermaid editor is kept with it. */
  mermaid: boolean;
  elements: number;
  /** A draft that was a file's work: that file's name. */
  origin: string | null;
  /** A window has it open. */
  open: boolean;
}

/** What a start finds (main/worksIpc.ts `works-start`). */
export interface WorksAtStart {
  /** The works a person would look for (as `worksList` gives them). */
  works: WorkInfo[];
  /** This start was given a drawing to open: it is opened, and nothing is offered to choose from. */
  asked: boolean;
}

/** A new work for a window (main/worksIpc.ts `work-new`). */
export interface NewWork {
  id: string;
  /** A draft's name (無題 N, the first that is free — or the one asked for); '' for a file's work. */
  name: string;
}

/** A work read for the page to show. */
export interface OpenedWork {
  /** The drawing, its pictures put back. */
  text: string;
  /** What it is called as a draft (see draftLabel): the name it bears, or where it is from. */
  name: string;
  /** Its file as it is now (core/reopen.ts says what is done with it); null: it has none. */
  link: ReopenedFile | null;
  /** The text that was being written in the Mermaid editor; null: none. */
  mermaid: MermaidDraft | null;
  /** The person changed it at some time (false: a new drawing nobody drew in). */
  touched: boolean;
  /** How many other works held changes of the same file that were not saved (older ones): made drafts as this one comes with the file — they stay in the list. */
  older: number;
}

/**
 * What became of a file's work whose changes do not come with the file (the file changed meanwhile, and is opened
 * as it is now): 'draft' — it is a draft from here on, called `name`, and stays in the list; 'none' — there was
 * nothing in it, and it is gone; 'file' — it could not be made a draft, and is still that file's work (in the
 * list all the same).
 */
export type SetAside = { kept: 'draft'; name: string } | { kept: 'none' } | { kept: 'file' };

/** What the page says of the drawing with each write. */
export interface WorkState {
  /** The drawing's file — a path the user opened or saved; null: none. */
  file: string | null;
  /** It has changes not saved to that file. */
  dirty: boolean;
  /** The revision of the file last taken in from outside (null: none since it was opened or saved). */
  seen: string | null;
  /** The person changed the drawing at some time. */
  touched: boolean;
  /** The drawing changed since it was last written (not only the view). */
  changed: boolean;
  /** The page's count of the changes — of the drawing, and of a text being written in the Mermaid editor — as it is written (a save says the same of what it writes: main/worksIpc.ts `saving`). */
  edits: number;
}
