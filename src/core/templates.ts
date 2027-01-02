// Templates: a drawing kept to start other drawings from. A template is an ordinary .konai file that also says,
// under `template`, what it is called, when to use it, its tags and its slots — the keyed elements whose words
// are meant to be written over. Here: reading and writing that, finding one among several, and the copy of a
// template's elements that goes into a drawing (new ids, the ends and groups carried over, the keys kept or
// given a prefix). Putting the copy into a drawing is the template operation's (ops.ts).
// Pure, no DOM. See docs/superpowers/specs/2026-12-20-diagram-kinds-and-templates-design.md §3.5–3.11.
import { remapBindings } from './bindings.ts';
import { randomId, randomSeed } from './elements.ts';
import type { Rng } from './elements.ts';
import { remapGroupIds } from './groups.ts';
import { move } from './hit.ts';
import { isLinear } from './bindings.ts';
import { labelOf, canHoldLabels } from './labels.ts';
import { unionOuterBounds } from './rotate.ts';
import { isKey, isRecord, parse, serialize, MAX_KEY } from './scene.ts';
import type { AppState, Box, DrawElement, Files } from './types.ts';
import type { KindName } from './kinds.ts';
import { wordsIn } from './kindBase.ts';
import { heldKind } from './kindHeld.ts';
import { datedNow } from './wrap.ts';

/** The folder of a working folder's templates, and of the user's (inside the app's data folder). */
export const PROJECT_TEMPLATES_DIR = 'konai-draw.templates';
export const USER_TEMPLATES_DIR = 'templates';
export const TEMPLATE_EXTENSION = 'konai';
export const MAX_TEMPLATE_NAME = 64;
export const MAX_TEMPLATE_DESCRIPTION = 500;
export const MAX_TEMPLATE_TAGS = 20;
export const MAX_SLOTS = 100;
export const MAX_SLOT_HINT = 200;
/** At most this many templates are read from one folder, and listed for one search. */
export const MAX_TEMPLATES = 200;
export const MAX_LISTED_TEMPLATES = 20;

export type SlotWhat = 'label' | 'cells' | 'icon';
/** A place of a template meant to be written over: the element's key, what goes there, and what of it is replaced. */
export interface TemplateSlot { key: string; hint: string; what?: SlotWhat }
/** What a template says of itself. */
export interface TemplateMeta { name: string; description: string; tags: string[]; slots: TemplateSlot[] }
/**
 * What an open drawing says of itself as a template: what the 保存 window is filled with the next time. Its slots may
 * be of elements that are gone by now (the window says so), and one saved from a drawing whose element had no key
 * names the element by its id (`of`): the key was given to the template's copy only. `id`: which of the user's
 * templates it is (two may have one name).
 */
export interface KeptTemplate extends TemplateMeta { slots: KeptSlot[]; id?: string }
export interface KeptSlot extends TemplateSlot { of?: string }
/** Where a template comes from: the working folder, the user's own, or konai-draw itself. */
export type TemplateSource = 'project' | 'user' | 'builtin';
/** A template read: its id (the file's name without the extension), what it says of itself, and the drawing. */
export interface Template extends TemplateMeta {
  id: string;
  source: TemplateSource;
  elements: DrawElement[];
  appState: AppState;
  files: Files;
  /** The one operation that made it (JSON), for one of konai-draw's own made by a kind: an agent writes it over. */
  how?: string;
}

const fold = (s: string): string => s.normalize('NFKC').toLowerCase();
const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** What a file says under `template`, each item that is good; a slot whose element is not there is dropped (`elements` null: none is). */
export function readTemplateMeta(raw: unknown, fallbackName: string, elements: readonly DrawElement[] | null): TemplateMeta {
  const t = isRecord(raw) && !Array.isArray(raw) ? raw : {};
  const keys = elements && new Set(elements.map((el) => el.key));
  const tags: string[] = [];
  if (Array.isArray(t.tags)) {
    const list: readonly unknown[] = t.tags;
    for (const v of list) {
      const tag = clip(v, 100);
      if (tag && !tags.includes(tag) && tags.length < MAX_TEMPLATE_TAGS) tags.push(tag);
    }
  }
  const slots: TemplateSlot[] = [];
  if (Array.isArray(t.slots)) {
    const list: readonly unknown[] = t.slots;
    for (const v of list) {
      if (!isRecord(v) || !isKey(v.key) || (keys && !keys.has(v.key)) || slots.some((s) => s.key === v.key) || slots.length >= MAX_SLOTS) continue;
      slots.push({ key: v.key, hint: clip(v.hint, MAX_SLOT_HINT), ...(v.what === 'label' || v.what === 'cells' || v.what === 'icon' ? { what: v.what } : {}) });
    }
  }
  return { name: clip(t.name, MAX_TEMPLATE_NAME) || fallbackName.slice(0, MAX_TEMPLATE_NAME), description: clip(t.description, MAX_TEMPLATE_DESCRIPTION), tags, slots };
}

/** What a drawing's file says under `template`, for the drawing to keep: its slots as they are written, whether their elements are there or not. Null: it says nothing. */
export function readKeptTemplate(raw: unknown): KeptTemplate | null {
  const meta = readTemplateMeta(raw, '', null);
  if (!meta.name) return null;
  const list: readonly unknown[] = isRecord(raw) && Array.isArray(raw.slots) ? raw.slots : [];
  const of = (key: string): string | undefined => {
    const id = list.find((v) => isRecord(v) && v.key === key);
    return isRecord(id) && typeof id.of === 'string' && id.of ? id.of : undefined;
  };
  const id = isRecord(raw) && typeof raw.id === 'string' ? raw.id : '';
  return { ...meta, slots: meta.slots.map((s) => ({ ...s, ...(of(s.key) ? { of: of(s.key) } : {}) })), ...(id ? { id } : {}) };
}

/** The element a kept slot is of, among `elements`: the one with its key, else the one it was saved from. */
export const slotElement = (s: KeptSlot, elements: readonly DrawElement[]): DrawElement | undefined =>
  elements.find((el) => el.key === s.key) ?? (s.of === undefined ? undefined : elements.find((el) => el.id === s.of && el.key === undefined));

/** A template from a file's text; `id` is the file's name without its extension. Null when it is no drawing, or an empty one. */
export function readTemplate(text: string, id: string, source: TemplateSource): Template | null {
  const r = parse(text);
  if (!r.ok || !r.elements.length) return null;
  let raw: unknown = null;
  try {
    const data: unknown = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    raw = isRecord(data) ? data.template : null;
  } catch {
    return null;
  }
  return { id, source, ...readTemplateMeta(raw, id, r.elements), elements: r.elements, appState: r.appState, files: r.files };
}

/** A template's file: the drawing as any other, with what it says of itself. The view is not kept (a template opens whole). */
export function templateText(elements: readonly DrawElement[], appState: Partial<AppState>, files: Files, meta: TemplateMeta): string {
  const drawing: unknown = JSON.parse(serialize(elements, { ...appState, zoom: 1, scrollX: 0, scrollY: 0 }, files));
  const clean = readTemplateMeta(meta, meta.name, elements);
  return JSON.stringify({ ...(isRecord(drawing) ? drawing : {}), template: clean }, null, 2);
}

/** A file name (without extension) for a template called `name`: its letters kept, what a file name cannot hold taken out; numbered when taken. */
export function templateIdFrom(name: string, taken: readonly string[]): string {
  const base = name.normalize('NFKC').trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 48) || 'template';
  const has = (id: string) => taken.some((t) => fold(t) === fold(id));
  if (!has(base)) return base;
  for (let n = 2; ; n++) if (!has(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * Whose the name `name` is (width and case folded, as templateNamed finds one). 'own': one of the user's own, which a
 * save may write over — of several with that name the one the drawing is of (`keptId`), and with none such nobody's
 * guess: 'unclear'. 'fixed': one that cannot be written (konai-draw's, the folder's; by its name or its id, which
 * finds it too) — or one of the user's that is not seen for it (`all`: those that are; a folder's of the same id
 * stands before it): written over, nothing that is seen would change.
 */
export function nameTaken(name: string, own: readonly Template[], all: readonly Template[], keptId?: string): { by: 'own' | 'fixed' | 'unclear'; template: Template } | null {
  const w = fold(name.trim());
  const mine = own.filter((t) => fold(t.name) === w);
  const same = mine.find((t) => t.id === keptId) ?? (mine.length === 1 ? mine[0] : undefined);
  const over = same && all.find((t) => t.source !== 'user' && fold(t.id) === fold(same.id) && !all.some((o) => o.source === 'user' && o.id === same.id));
  if (over) return { by: 'fixed', template: over };
  if (same) return { by: 'own', template: same };
  if (mine.length) return { by: 'unclear', template: mine[0] };
  const fixed = all.find((t) => t.source !== 'user' && (fold(t.name) === w || fold(t.id) === w));
  return fixed ? { by: 'fixed', template: fixed } : null;
}

/** A name near `name` that is none of `taken` (names and ids): a number after it ("手順" → "手順 2", "手順 2" → "手順 3"). */
export function freeTemplateName(name: string, taken: readonly string[]): string {
  const folded = new Set(taken.map(fold));
  const m = /^(.*\S)\s+(\d{1,3})$/.exec(name.trim());
  const base = (m ? m[1] : name.trim()).slice(0, MAX_TEMPLATE_NAME - 5);
  for (let n = m ? Number(m[2]) + 1 : 2; ; n++) if (!folded.has(fold(`${base} ${n}`))) return `${base} ${n}`;
}

/**
 * A file taken in as one of the user's templates: its id after the file's name (numbered when taken), its own name —
 * a drawing that is no template is called by its id —, with a number when another has that name (`names`, `ids`: those
 * there are). Null: it is no drawing, or an empty one.
 */
export function takenInTemplate(text: string, fileName: string, ids: readonly string[], names: readonly string[]): { id: string; name: string; was: string; text: string } | null {
  const id = templateIdFrom(fileName, ids), t = readTemplate(text, id, 'user');
  if (!t) return null;
  const all = [...names, ...ids];
  if (!all.some((n) => fold(n) === fold(t.name))) return { id, name: t.name, was: t.name, text };
  const name = freeTemplateName(t.name, all), data: unknown = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const file = isRecord(data) ? data : {};
  return { id, name, was: t.name, text: JSON.stringify({ ...file, template: { ...(isRecord(file.template) ? file.template : {}), name } }, null, 2) };
}

/** The kind a template's drawing was made with (its first), if any. */
export const templateKind = (t: Pick<Template, 'appState'>): KindName | undefined => t.appState.kinds?.[0]?.kind;

/** The words an element shows now: a text's, a shape's (its middle, else where it has some), a line's own, a table's first row. */
export function wordsOf(el: DrawElement): string {
  if (el.type === 'text' || el.type === 'note') return el.text;
  if (el.type === 'table') return el.cells[0]?.map((c) => c.text).join(' | ') ?? '';
  if (isLinear(el)) return labelOf(el, 'line');
  // A shape's middle; one with words elsewhere only (a band's title), those.
  return canHoldLabels(el) ? labelOf(el, 'center') || Object.values(el.labels ?? {}).find((t) => !!t) || '' : '';
}

/** Several templates with one id (a folder's, the user's, konai-draw's, in that order): the first stands. */
export function layeredTemplates(...lists: readonly (readonly Template[])[]): Template[] {
  const out: Template[] = [];
  for (const list of lists) for (const t of list) if (!out.some((o) => fold(o.id) === fold(t.id))) out.push(t);
  return out;
}

/** The template called `name`: by its id, else by its name (width and case folded). Null for none, or for a name several have. */
export function templateNamed(templates: readonly Template[], name: unknown): Template | null {
  if (typeof name !== 'string' || !name.trim()) return null;
  const w = fold(name.trim());
  const byId = templates.find((t) => fold(t.id) === w);
  if (byId) return byId;
  const byName = templates.filter((t) => fold(t.name) === w);
  return byName.length === 1 ? byName[0] : null;
}

/**
 * The templates that match, best first: one with a tag that is a word asked for, then one whose name has a
 * word, then one whose description has it; within each as they came. Every word must be somewhere in the
 * template (name, description, tags, id, the words of its slots). `tag` and `kind` narrow the list.
 */
export function rankTemplates<T extends Template>(templates: readonly T[], query: string, tag?: string | null, kind?: string | null): T[] {
  const words = fold(query).split(/[\s,、，]+/).filter(Boolean);
  const scored: { t: T; rank: number; at: number }[] = [];
  templates.forEach((t, at) => {
    if (tag && !t.tags.some((x) => fold(x) === fold(tag))) return;
    if (kind && templateKind(t) !== kind) return;
    const tags = t.tags.map(fold), name = fold(t.name), id = fold(t.id);
    const rest = [fold(t.description), ...t.slots.map((s) => fold(s.hint))];
    if (!words.every((w) => tags.some((x) => x.includes(w)) || name.includes(w) || id.includes(w) || rest.some((f) => f.includes(w)))) return;
    const rank = words.some((w) => tags.includes(w)) ? 0 : words.some((w) => name.includes(w) || id.includes(w)) ? 1 : 2;
    scored.push({ t, rank: words.length ? rank : 0, at });
  });
  return scored.sort((a, b) => a.rank - b.rank || a.at - b.at).map((s) => s.t);
}

/** Templates near a name that is none's: those sharing a word or a run of letters with it (at most five). */
export function templatesNear(templates: readonly Template[], name: string): Template[] {
  const w = fold(name.trim());
  if (!w) return templates.slice(0, 5);
  const grams = new Set<string>();
  for (let i = 0; i < w.length - 1; i++) grams.add(w.slice(i, i + 2));
  const score = (t: Template): number => {
    const text = `${fold(t.id)} ${fold(t.name)} ${t.tags.map(fold).join(' ')}`;
    let n = 0;
    for (const g of grams) if (text.includes(g)) n++;
    return n;
  };
  return templates.map((t) => ({ t, n: score(t) })).filter((s) => s.n > 0).sort((a, b) => b.n - a.n).slice(0, 5).map((s) => s.t);
}

/** What a template holds of its kinds, with what was changed in them by hand (worked out once for each). */
const heldOf = new WeakMap<readonly DrawElement[], { key: string; spec: Record<string, unknown> }[]>();
function heldSpecs(t: Pick<Template, 'elements' | 'appState'>): { key: string; spec: Record<string, unknown> }[] {
  const was = heldOf.get(t.elements) ?? (t.appState.kinds ?? []).map((k) => ({ key: k.key, spec: heldKind(k, t.elements).spec }));
  heldOf.set(t.elements, was);
  return was;
}

/** The words a slot holds now: what the kind that made the template was told of it (a step's title, a screen's name), else the element's own. */
export function slotWords(t: Pick<Template, 'elements' | 'appState'>, key: string): string {
  const told = heldSpecs(t).map((k) => wordsIn(k.spec, key, k.key)).find((w) => w !== null);
  if (told !== undefined && told !== null) return told;
  const el = t.elements.find((e) => e.key === key);
  return el ? wordsOf(el) : '';
}

/** A template as a list shows it to an agent: no picture, the slots with the words they hold now. */
export function templateListing(t: Template): Record<string, unknown> {
  const box = unionOuterBounds(t.elements);
  const kind = templateKind(t);
  return {
    id: t.id, name: t.name, ...(t.description ? { description: t.description } : {}), ...(t.tags.length ? { tags: t.tags } : {}),
    ...(kind ? { kind } : {}), ...(t.appState.theme ? { theme: t.appState.theme } : {}),
    size: { width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) }, elements: t.elements.length,
    slots: t.slots.map((s) => {
      return { key: s.key, ...(s.hint ? { hint: s.hint } : {}), ...(s.what === 'cells' || s.what === 'icon' ? { what: s.what } : {}), now: slotWords(t, s.key) };
    }),
    ...(t.how ? { how: t.how } : {}),
  };
}

/** The tags templates carry, the most used first. */
export function templateTags(templates: readonly Template[]): string[] {
  const count = new Map<string, number>();
  for (const t of templates) for (const tag of t.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

/** `key` as a copy carries it under `prefix` ("shop" → "shop.lb"); null when that is no key (too long). */
export function prefixedKey(key: string, prefix: string | null): string | null {
  if (!prefix) return key;
  const k = `${prefix}.${key}`;
  return k.length <= MAX_KEY && isKey(k) ? k : null;
}

/**
 * A copy of a template's elements for a drawing: each with a new id and seed, its ends tied to the copies, its
 * groups new groups, moved by (dx, dy), its key kept (under `prefix`, when one is given). Notes are dated `now`.
 */
export function templateCopy(t: Pick<Template, 'elements'>, opts: { dx: number; dy: number; prefix: string | null; rng?: Rng; now: number }): DrawElement[] {
  const idMap = new Map(t.elements.map((el) => [el.id, randomId(opts.rng)]));
  const groups = new Set(t.elements.flatMap((el) => el.groupIds ?? []));
  const moved = t.elements.map((el): DrawElement => {
    const key = el.key === undefined ? undefined : prefixedKey(el.key, opts.prefix);
    const { key: _key, ...plain } = el;
    const copy: DrawElement = { ...move(plain, opts.dx, opts.dy), id: idMap.get(el.id) ?? randomId(opts.rng), seed: randomSeed(opts.rng), ...(key ? { key } : {}) };
    return datedNow(copy, opts.now);
  });
  return remapGroupIds(remapBindings(moved, idMap), groups, [], () => randomId(opts.rng));
}

/** Where a template goes in a drawing that holds things, when no place is given: to the right of them, their tops level. */
export function besidePlace(existing: Box | null, template: Box | null, gap = 120): { dx: number; dy: number } {
  if (!existing || !template) return { dx: 0, dy: 0 };
  return { dx: Math.round(existing.x + existing.width + gap - template.x), dy: Math.round(existing.y - template.y) };
}
