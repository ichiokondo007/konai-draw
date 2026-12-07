// Groups: each element may carry `groupIds`, innermost first (a group inside another lists both). Nothing is
// drawn for a group; it only decides what is chosen together. The *unit* of an element is what a click
// chooses: its outermost group, or, inside an entered group, the group just inside that one, or the element
// alone. Pure, no DOM. See docs/superpowers/specs/2026-12-08-group-design.md.
import type { DrawElement } from './types.ts';

export type Unit = { kind: 'group'; id: string } | { kind: 'element'; id: string };

/** A file holds at most this many groups per element. */
export const MAX_GROUP_DEPTH = 20;

const groupsOf = (el: DrawElement): readonly string[] => el.groupIds ?? [];

/** Group ids read from a file: strings, no empty ones or repeats, at most MAX_GROUP_DEPTH. */
export function readGroupIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const list: readonly unknown[] = raw;
  const out: string[] = [];
  for (const v of list) if (typeof v === 'string' && v && !out.includes(v) && out.length < MAX_GROUP_DEPTH) out.push(v);
  return out;
}

/** The element with these groups (the field left out when there are none). */
function withGroups<T extends DrawElement>(el: T, groupIds: readonly string[]): T {
  const plain: T = { ...el };
  if (!groupIds.length) {
    delete plain.groupIds;
    return plain;
  }
  return { ...plain, groupIds: [...groupIds] };
}

/** What a click on `el` chooses while `editing` is the entered group (null: none). */
export function unitOf(el: DrawElement, editing: string | null): Unit {
  const groups = groupsOf(el);
  const at = editing === null ? -1 : groups.indexOf(editing);
  if (at < 0) return groups.length ? { kind: 'group', id: groups[groups.length - 1] } : { kind: 'element', id: el.id };
  return at > 0 ? { kind: 'group', id: groups[at - 1] } : { kind: 'element', id: el.id };
}

/** The elements a unit is made of. */
export function unitMembers(elements: readonly DrawElement[], unit: Unit): DrawElement[] {
  return unit.kind === 'element' ? elements.filter((el) => el.id === unit.id) : elements.filter((el) => groupsOf(el).includes(unit.id));
}

/** Each group's members' ids, in one pass. */
function membersByGroup(elements: readonly DrawElement[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const el of elements) {
    for (const g of groupsOf(el)) {
      const list = out.get(g);
      if (list) list.push(el.id);
      else out.set(g, [el.id]);
    }
  }
  return out;
}

/** The ids of the whole units of `ids` (element ids or group ids; unknown ones are left out). */
export function expandToUnits(elements: readonly DrawElement[], ids: Iterable<string>, editing: string | null): Set<string> {
  const wanted = new Set(ids);
  const groups = membersByGroup(elements);
  // No groups at all (most drawings): the ids themselves, as there were before groups.
  if (!groups.size) return new Set(elements.filter((el) => wanted.has(el.id)).map((el) => el.id));
  const out = new Set<string>();
  for (const el of elements) {
    if (out.has(el.id)) continue;
    // A group id named directly chooses that group; an element chooses its unit.
    const named = wanted.has(el.id) ? undefined : groupsOf(el).find((g) => wanted.has(g));
    if (!wanted.has(el.id) && !named) continue;
    const unit: Unit = named ? { kind: 'group', id: named } : unitOf(el, editing);
    if (unit.kind === 'element') out.add(unit.id);
    else for (const id of groups.get(unit.id) ?? []) out.add(id);
  }
  return out;
}

/** The ids of the units all of whose members are in `inside` (a box choosing only what it holds whole). */
export function unitsFullyIn(elements: readonly DrawElement[], inside: ReadonlySet<string>, editing: string | null): Set<string> {
  const groups = membersByGroup(elements);
  if (!groups.size) return new Set(elements.filter((el) => inside.has(el.id)).map((el) => el.id));
  const out = new Set<string>();
  for (const unit of selectedUnits(elements, inside, editing)) {
    const members = unit.kind === 'element' ? [unit.id] : groups.get(unit.id) ?? [];
    if (members.every((id) => inside.has(id))) for (const id of members) out.add(id);
  }
  return out;
}

/** The units the selected elements belong to, each once, in the drawing's order. */
export function selectedUnits(elements: readonly DrawElement[], selected: ReadonlySet<string>, editing: string | null): Unit[] {
  const out: Unit[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    if (!selected.has(el.id)) continue;
    const unit = unitOf(el, editing);
    const key = `${unit.kind}:${unit.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(unit);
  }
  return out;
}

/**
 * The elements `ids` made one group `newId`: the id goes just inside `editing` in each list (outermost when
 * `editing` is null or not among an element's groups). The members are brought together in the stacking order
 * at the topmost member's place, keeping their order.
 */
export function groupElements(elements: readonly DrawElement[], ids: ReadonlySet<string>, editing: string | null, newId: string): DrawElement[] {
  const members: DrawElement[] = [];
  let top = -1;
  elements.forEach((el, i) => {
    if (!ids.has(el.id)) return;
    const groups = groupsOf(el);
    const at = editing === null ? -1 : groups.indexOf(editing);
    members.push(withGroups(el, at < 0 ? [...groups, newId] : [...groups.slice(0, at), newId, ...groups.slice(at)]));
    top = i;
  });
  const out: DrawElement[] = [];
  elements.forEach((el, i) => {
    if (i === top) out.push(...members);
    else if (!ids.has(el.id)) out.push(el);
  });
  return out;
}

/** The element without the groups in `gone`. */
export function withoutGroups<T extends DrawElement>(el: T, gone: ReadonlySet<string>): T {
  return withGroups(el, groupsOf(el).filter((g) => !gone.has(g)));
}

/** The selected units that are groups taken apart: their id removed from their members. */
export function ungroupElements(elements: readonly DrawElement[], ids: ReadonlySet<string>, editing: string | null): DrawElement[] {
  const gone = new Set(selectedUnits(elements, ids, editing).filter((u) => u.kind === 'group').map((u) => u.id));
  if (!gone.size) return [...elements];
  return elements.map((el) => (groupsOf(el).some((g) => gone.has(g)) ? withGroups(el, groupsOf(el).filter((g) => !gone.has(g))) : el));
}

/** The entered group and the groups round it (from any member), outermost last; [] when none is entered. */
export function editingChain(elements: readonly DrawElement[], editing: string | null): string[] {
  if (editing === null) return [];
  const member = elements.find((el) => groupsOf(el).includes(editing));
  if (!member) return [];
  const groups = groupsOf(member);
  return groups.slice(groups.indexOf(editing));
}

export function groupExists(elements: readonly DrawElement[], id: string): boolean {
  return elements.some((el) => groupsOf(el).includes(id));
}

/** The groups all of whose members are among `ids` (what a copy of `ids` holds whole). */
export function wholeGroups(elements: readonly DrawElement[], ids: ReadonlySet<string>): Set<string> {
  const partial = new Set<string>(), seen = new Set<string>();
  for (const el of elements) for (const g of groupsOf(el)) (ids.has(el.id) ? seen : partial).add(g);
  return new Set([...seen].filter((g) => !partial.has(g)));
}

/**
 * The groups of copies (duplicated or pasted): a group in `whole` (all its members copied) becomes a new group,
 * the same new id for all its copies; any other group is dropped; then `chain` (the entered group and those
 * round it) is added outside, so copies made inside a group stay in it.
 */
export function remapGroupIds<T extends DrawElement>(copies: readonly T[], whole: ReadonlySet<string>, chain: readonly string[], newId: () => string): T[] {
  const fresh = new Map<string, string>();
  return copies.map((el) => {
    const kept: string[] = [];
    for (const g of groupsOf(el)) {
      if (!whole.has(g)) continue;
      let id = fresh.get(g);
      if (id === undefined) {
        id = newId();
        fresh.set(g, id);
      }
      kept.push(id);
    }
    return withGroups(el, [...kept, ...chain]);
  });
}
