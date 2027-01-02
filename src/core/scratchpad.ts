// The scratchpad: things drawn once and kept to be put into any drawing again. An item is a small drawing of its
// own (the text of a .konai file holding the chosen elements and the pictures they use), kept by the app in a
// folder of its data, one file each: a file that cannot be read is passed over, and the others stand.
// Here: an item's text made and read, its file's name, and the copies of it that go into a drawing (as a paste's).
// Pure, no DOM.
import { remapBindings } from './bindings.ts';
import { placePasted } from './clipboard.ts';
import { randomId } from './elements.ts';
import type { Rng } from './elements.ts';
import { remapGroupIds, wholeGroups, withoutGroups } from './groups.ts';
import { kindsWithin } from './kindCopies.ts';
import type { KindRecord } from './kindBase.ts';
import { parse, serialize } from './scene.ts';
import type { DrawElement, Files, Point } from './types.ts';

/** The folder of the items, inside the app's data folder. */
export const SCRATCHPAD_DIR = 'scratchpad';
export const SCRATCHPAD_EXTENSION = 'konai';
/** At most this many items are kept (and read). */
export const MAX_SCRATCHPAD_ITEMS = 200;
/** An item's file larger than this is passed over, and refused when it is to be kept. */
export const MAX_SCRATCHPAD_BYTES = 20 * 1024 * 1024;
/** An item's small picture (a PNG) is no larger than this. */
export const MAX_SCRATCHPAD_THUMB_BYTES = 256 * 1024;

/** An item read: its id (its file's name without the extension), its elements, the pictures they use, and the diagrams among them (kindCopies.ts). */
export interface ScratchpadItem { id: string; elements: DrawElement[]; files: Files; kinds?: KindRecord[] }

/**
 * The text of an item made of `chosen`, which are some of `all` (a drawing's elements): as they are copied — a
 * group only partly chosen is left off them, and a line's end tied to something not chosen stays as it is until
 * the item is placed (see scratchpadCopies). Null when nothing is chosen.
 */
export function scratchpadText(chosen: readonly DrawElement[], all: readonly DrawElement[], files: Files, kinds: readonly KindRecord[] = []): string | null {
  if (!chosen.length) return null;
  const whole = wholeGroups(all, new Set(chosen.map((el) => el.id)));
  const kept = chosen.map((el) => withoutGroups(el, new Set((el.groupIds ?? []).filter((g) => !whole.has(g)))));
  const held = kindsWithin(chosen, all, kinds);
  return serialize(kept, held.length ? { kinds: held } : {}, files);
}

/** An item from its file's text; null when it is no drawing, or an empty one. */
export function readScratchpadItem(text: string, id: string): ScratchpadItem | null {
  const r = parse(text);
  if (!r.ok || !r.elements.length) return null;
  return { id, elements: r.elements, files: r.files, ...(r.appState.kinds?.length ? { kinds: r.appState.kinds } : {}) };
}

/**
 * Copies of an item's elements for a drawing, their middle on `center`: each with a new id and seed and no key,
 * the lines tied to each other's copies (an end tied to anything else comes loose), its groups new groups —
 * inside the groups of `chain` (the group being edited, and those it lies in).
 */
export function scratchpadCopies(item: Pick<ScratchpadItem, 'elements'>, center: Point, chain: readonly string[] = [], rng: Rng = Math.random, now: number = Date.now()): DrawElement[] {
  const fresh = placePasted(item.elements, center, rng, now);
  const bound = remapBindings(fresh, new Map(item.elements.map((el, i) => [el.id, fresh[i].id])));
  return remapGroupIds(bound, wholeGroups(bound, new Set(bound.map((el) => el.id))), chain, () => randomId(rng));
}

/** An id of an item is a file's plain name: letters, digits and hyphens only. */
export const isScratchpadId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-z]+(-[0-9a-z]+)*$/.test(v) && v.length <= 40;

/**
 * An id for an item made at `now`: the time first (so the names sort as the items were made), then a few random
 * letters (two made in one millisecond are two).
 */
export function scratchpadId(now: number, rng: Rng = Math.random): string {
  const tail = Math.floor(rng() * 36 ** 6).toString(36).padStart(6, '0');
  return `${Math.max(0, Math.floor(now)).toString(36).padStart(10, '0')}-${tail}`;
}

/** The scratchpad's part of the preferences: whether its list is shown (it is, unless it was folded away). */
export function readScratchpadPrefs(prefs: Record<string, unknown>): { scratchpadOpen: boolean } {
  return { scratchpadOpen: !(Object.hasOwn(prefs, 'scratchpadOpen') && prefs.scratchpadOpen === false) };
}

/** What is said when an item could not be kept. */
export function scratchpadErrorText(error: string): string {
  if (error === 'full') return `スクラッチパッドがいっぱいです（${MAX_SCRATCHPAD_ITEMS} 個まで）。使わない物を右クリックで消してください`;
  if (error === 'too-large') return '大きすぎて、スクラッチパッドに登録できません';
  if (error === 'empty') return '登録する物がありません';
  if (error === 'unreadable') return 'この登録物は読めませんでした（一覧から外しました）';
  return `スクラッチパッドに登録できませんでした: ${error}`;
}
