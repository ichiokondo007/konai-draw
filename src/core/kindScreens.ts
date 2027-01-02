// The wireframe kind (a screen design: screens with their parts, top to bottom, and arrows from screen to
// screen) and the manual kind (a how-to: a title, numbered steps with their words, a caution or a note, and
// beside a step the screen it speaks of, drawn with the same parts). Both are done through the ordinary
// operations by lasting keys, as every kind (kinds.ts): what they make are plain boxes, texts, tables and lines.
// Pure, no DOM. See docs/superpowers/specs/2026-12-22-examples-design.md §2.4, §2.5.
import { isLinear } from './bindings.ts';
import { KindError, aKey, dropStale, freeOrigin, isFields, joinedKey, namedAt, number, putBox, putLine, putTable, putText, sizeOf, splitEnd, text, widthOf } from './kindBase.ts';
import type { Fields, KindHost, KindRecord } from './kindBase.ts';
import type { Box } from './types.ts';
import { wrapText } from './wrap.ts';

export const WIREFRAME_EXAMPLE = '{op:"wireframe", screens:[{key:"login", title:"Log in", device:"phone", parts:[{type:"heading", label:"Log in"}, {type:"input", label:"Email"}, {type:"button", key:"go", label:"Log in", primary:true}]}, {key:"home", title:"Home", parts:[{type:"list", items:["News", "Settings"]}]}], links:[{from:"login.go", to:"home"}]}';
export const MANUAL_EXAMPLE = '{op:"manual", title:"Send an expense", steps:[{title:"Open the form", text:"Menu > Expenses > New."}, {title:"Attach the receipt", caution:"A blurred photo is sent back.", screen:{parts:[{type:"button", label:"Attach", accent:true}]}}]}';

const WIREFRAME_FIELDS = ['op', 'key', 'screens', 'links', 'title', 'device', 'width', 'parts', 'x', 'y'];
const SCREEN_FIELDS = ['key', 'title', 'device', 'width', 'parts'];
const LINK_FIELDS = ['from', 'to', 'label', 'key'];
const PART_FIELDS = ['type', 'key', 'label', 'items', 'parts', 'placeholder', 'value', 'primary', 'accent', 'checked', 'active', 'height', 'columns', 'rows', 'align'];
const MANUAL_FIELDS = ['op', 'key', 'title', 'steps', 'x', 'y'];
const STEP_FIELDS = ['key', 'title', 'text', 'caution', 'note', 'screen'];
const PART_TYPES = ['heading', 'text', 'input', 'textarea', 'select', 'checkbox', 'radio', 'button', 'link', 'image', 'list', 'table', 'tabs', 'nav', 'card', 'row', 'divider', 'space'] as const;
export type PartType = typeof PART_TYPES[number];
/** Other words for a part's type, as they are written elsewhere. */
const PART_WORDS: Readonly<Record<string, PartType>> = {
  title: 'heading', h1: 'heading', h2: 'heading', header: 'nav', navbar: 'nav', appbar: 'nav', menu: 'nav', footer: 'nav', toolbar: 'nav', paragraph: 'text', label: 'text', p: 'text',
  textbox: 'input', field: 'input', textfield: 'input', search: 'input', password: 'input', dropdown: 'select', combobox: 'select', check: 'checkbox', toggle: 'checkbox', switch: 'checkbox',
  btn: 'button', img: 'image', picture: 'image', photo: 'image', chart: 'image', map: 'image', video: 'image', avatar: 'image', banner: 'image', items: 'list', tab: 'tabs',
  section: 'card', box: 'card', panel: 'card', group: 'card', form: 'card', container: 'card', columns: 'row', hr: 'divider', line: 'divider', separator: 'divider', spacer: 'space', gap: 'space',
};
/** A screen's width by its device; the room round its parts and between them; its title's room. */
const WIDE: Readonly<Record<string, number>> = { desktop: 640, tablet: 480, phone: 300 };
const UI = { pad: 16, gap: 12, title: 40, apart: 150, heading: 22, words: 14, label: 13, field: 36, button: 38 } as const;
const hasJapanese = (v: unknown): boolean => /[\u3040-\u30ff\u4e00-\u9fff]/.test(JSON.stringify(v) ?? '');

export interface Part { type: PartType; key?: string; label: string; raw: Fields; path: string }
/** What a screen's drawing knows as it goes: the keys it made, its parts' boxes (by the name a link calls them), every box laid. */
interface Laid { host: KindHost; made: string[]; screen: string; count: number; named: Map<string, { key: string; box: Box }>; boxes: Box[]; japanese: boolean; seen: Set<string>; narrow?: boolean }

const wrapped = (host: KindHost, words: string, size: number, width: number): string => wrapText(words, Math.max(40, width), (l) => host.measure(l, size)).join('\n');
/** Words broken into as few lines as `width` takes, the lines about as long as each other (no line of a letter or two at the end). */
function balanced(host: KindHost, words: string, size: number, width: number): string {
  let best = wrapped(host, words, size, width);
  const lines = best.split('\n').length;
  if (lines < 2) return best;
  for (let w = width * 0.95; w > width * 0.45; w -= width * 0.05) {
    const narrower = wrapped(host, words, size, w);
    if (narrower.split('\n').length !== lines) break;
    best = narrower;
  }
  return best;
}
export const strings = (v: unknown, path: string): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new KindError(`${path} must be a list of texts`);
  return v.map((x: unknown, i) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : isFields(x) && typeof (x.label ?? x.text ?? x.title) === 'string' ? String(x.label ?? x.text ?? x.title) : (() => { throw new KindError(`${path}[${i}] must be a text`); })()));
};

/** A part as written: its words alone (a text), or {type, label?, …}; other words for its fields brought to one. */
export function readPart(v: unknown, path: string): Part {
  if (typeof v === 'string') return { type: 'text', label: v, raw: {}, path };
  if (!isFields(v)) throw new KindError(`${path} must be a text, or a part: {type:"button", label:"Save"}`);
  const { text: words, title, name, children, options, ...rest } = v;
  const raw: Record<string, unknown> = { ...rest };
  if (raw.label === undefined) { const l = words ?? title ?? name; if (l !== undefined) raw.label = l; }
  if (raw.parts === undefined && children !== undefined) raw.parts = children;
  if (raw.items === undefined && options !== undefined) raw.items = options;
  const said = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : raw.type === undefined ? (Array.isArray(raw.parts) ? 'card' : Array.isArray(raw.items) ? 'list' : 'text') : '';
  const type = PART_TYPES.find((t) => t === said) ?? (Object.hasOwn(PART_WORDS, said) ? PART_WORDS[said] : undefined);
  if (!type) throw new KindError(`${path}.type: no part ${JSON.stringify(raw.type)} (the parts: ${PART_TYPES.join(', ')})`);
  const bad = Object.keys(raw).find((k) => !PART_FIELDS.includes(k));
  if (bad !== undefined) throw new KindError(`${path}.${bad}: not a field of a part (${PART_FIELDS.join(', ')})`);
  if (raw.label !== undefined && typeof raw.label !== 'string') throw new KindError(`${path}.label must be a text`);
  return { type, ...(raw.key === undefined ? {} : { key: aKey(raw.key, `${path}.key`) }), label: typeof raw.label === 'string' ? raw.label : '', raw, path };
}

/** The element key of a part's piece: under its own key when it has one, else under its place in the screen. */
function nameFor(laid: Laid, part: Part): string {
  const k = part.key === undefined ? joinedKey(laid.screen, `p${++laid.count}`) : joinedKey(laid.screen, part.key);
  if (!k) throw new KindError(`${part.path}: give the screen a shorter key`);
  if (laid.seen.has(k)) throw new KindError(`${part.path}: key ${part.key ?? k} is written twice in this screen`);
  laid.seen.add(k);
  return k;
}
const sub = (base: string, piece: string, path: string): string => {
  const k = joinedKey(base, piece);
  if (!k) throw new KindError(`${path}: give it a shorter key`);
  return k;
};
/** What stands under `key` and is not of this type is taken away first, so that a part changed to another kind is made anew. */
function clear(host: KindHost, key: string, types: readonly string[], path: string): void {
  const was = host.keyed(key);
  if (was && !types.includes(was.type)) host.run({ op: 'delete', ids: [key] }, path);
}

/** One part laid at x, y in `width`: its elements made or brought there. Returns its height. */
function layPart(laid: Laid, part: Part, x: number, y: number, width: number): number {
  const { host, made } = laid, { raw, path } = part;
  // (A row and a space draw nothing of their own: they have no name, and no number of the screen's parts is theirs.)
  const key = part.type === 'row' || part.type === 'space' ? '' : nameFor(laid, part);
  const note = (box: Box): void => { laid.boxes.push(box); if (part.key !== undefined) laid.named.set(part.key, { key, box }); };
  const stress = raw.accent === true ? 'accent' : undefined;
  const words = (k: string, t: string, size: number, at: { x: number; y: number }, style?: unknown): { width: number; height: number } => {
    clear(host, k, ['text'], path);
    made.push(k);
    return putText(host, k, path, { ...at, text: t, fontSize: size, ...(style === undefined ? {} : { style }) });
  };
  const box = (k: string, b: Box, more: Parameters<typeof putBox>[3] extends infer T ? Partial<T> : never = {}): void => {
    clear(host, k, ['rectangle'], path);
    made.push(k);
    putBox(host, k, path, { ...b, ...more });
  };
  switch (part.type) {
    case 'heading':
    case 'text':
    case 'link': {
      const size = sizeOf(host, key, part.type === 'heading' ? UI.heading : UI.words);
      const got = words(key, wrapped(host, part.label || (part.type === 'link' ? 'link' : ' '), size, width), size, { x, y }, part.type === 'link' ? { strokeColor: 'skyBlue' } : stress ? { strokeColor: 'red' } : undefined);
      note({ x, y, width: got.width, height: got.height });
      return got.height;
    }
    case 'input':
    case 'textarea':
    case 'select': {
      let top = y;
      if (part.label) top += words(sub(key, 'label', path), wrapped(host, part.label, sizeOf(host, sub(key, 'label', path), UI.label), width), UI.label, { x, y }).height + 4;
      const inside = typeof raw.value === 'string' ? raw.value : typeof raw.placeholder === 'string' ? raw.placeholder : '';
      const height = part.type === 'textarea' ? Math.max(72, number(raw.height, `${path}.height`) ?? 72) : UI.field;
      const shown = inside && host.measure(inside, 13) > width - 48 ? '' : inside;
      const labels = { ...(shown ? { [part.type === 'textarea' ? 'topLeft' : 'left']: shown } : {}), ...(part.type === 'select' ? { right: '▼' } : {}) };
      box(key, { x, y: top, width, height }, { labels, labelSize: 18, cornerRadius: 4, ...(stress ? { style: stress } : { style: { strokeWidth: 1 } }) });
      note({ x, y: top, width, height });
      return top + height - y;
    }
    case 'checkbox':
    case 'radio': {
      const mark = 18;
      clear(host, key, [part.type === 'radio' ? 'ellipse' : 'rectangle'], path);
      made.push(key);
      putBox(host, key, path, { bare: true, x, y: y + 1, width: mark, height: mark, type: part.type === 'radio' ? 'ellipse' : 'rectangle', ...(part.type === 'radio' ? {} : { cornerRadius: 3 }), style: raw.checked === true ? { backgroundColor: 'skyBlue.4', fillStyle: 'solid', strokeWidth: 1 } : { strokeWidth: 1 } });
      const got = words(sub(key, 'label', path), wrapped(host, part.label || ' ', sizeOf(host, sub(key, 'label', path), UI.words), width - mark - 8), UI.words, { x: x + mark + 8, y });
      const height = Math.max(mark + 2, got.height);
      note({ x, y, width: mark + 8 + got.width, height });
      return height;
    }
    case 'button': {
      const natural = Math.round(Math.min(width, Math.max(96, widthOf(host, part.label, 16) + 40)));
      const w = raw.align === 'fill' || raw.align === 'stretch' || laid.narrow ? width : natural;
      const left = raw.align === 'right' ? x + width - w : raw.align === 'center' ? x + (width - w) / 2 : x;
      box(key, { x: left, y, width: w, height: UI.button }, { label: part.label || ' ', labelSize: 16, cornerRadius: 8, style: stress ?? (raw.primary === true ? { preset: 'badge', color: 'skyBlue' } : {}) });
      note({ x: left, y, width: w, height: UI.button });
      return UI.button;
    }
    case 'image': {
      const height = Math.max(40, number(raw.height, `${path}.height`) ?? 120);
      box(key, { x, y, width, height }, { label: part.label || (laid.japanese ? '画像' : 'image'), labelSize: 14, cornerRadius: 0, style: stress ?? { strokeColor: 'gray', strokeWidth: 1, backgroundColor: 'gray.1', fillStyle: 'hachure' } });
      note({ x, y, width, height });
      return height;
    }
    case 'list':
    case 'table': {
      const rows = part.type === 'list' ? strings(raw.items, `${path}.items`).map((t) => [t]) : (() => {
        const head = strings(raw.columns, `${path}.columns`);
        if (raw.rows !== undefined && !Array.isArray(raw.rows)) throw new KindError(`${path}.rows must be a list of rows`);
        const body = Array.isArray(raw.rows) ? raw.rows.map((r: unknown, i) => strings(r, `${path}.rows[${i}]`)) : [];
        const n = Math.max(head.length, ...body.map((r) => r.length), 1);
        const fit = (r: string[]): string[] => Array.from({ length: n }, (_, i) => r[i] ?? '');
        return [...(head.length ? [fit(head)] : []), ...body.map(fit)];
      })();
      if (!rows.length) throw new KindError(`${path} needs ${part.type === 'list' ? 'items: ["a", "b"]' : 'columns: ["Name", "Date"] (and rows: [["a", "b"]])'}`);
      clear(host, key, ['table'], path);
      made.push(key);
      putTable(host, key, path, rows, { header: part.type === 'table' && Array.isArray(raw.columns) && raw.columns.length > 0, labelSize: 14 });
      const made0 = host.keyed(key);
      if (made0 && Math.abs(made0.width - width) > 1) host.run({ op: 'update', id: key, set: { width: Math.round(width) } }, path);
      const dx = Math.round(x - (host.keyed(key)?.x ?? x)), dy = Math.round(y - (host.keyed(key)?.y ?? y));
      if (dx || dy) host.run({ op: 'move', ids: [key], dx, dy }, path);
      const now = host.keyed(key);
      note({ x, y, width: now?.width ?? width, height: now?.height ?? 40 });
      return now?.height ?? 40;
    }
    case 'tabs': {
      const items = strings(raw.items, `${path}.items`);
      if (!items.length) throw new KindError(`${path} needs items: ["All", "Mine"]`);
      const active = typeof raw.active === 'number' ? raw.active : typeof raw.active === 'string' ? Math.max(0, items.indexOf(raw.active)) : 0;
      const each = Math.floor(width / items.length);
      items.forEach((t, i) => box(i ? sub(key, `t${i + 1}`, path) : key, { x: x + i * each, y, width: each, height: 34 }, { label: t, labelSize: 14, cornerRadius: 0, style: i === active ? { preset: 'card', color: 'skyBlue' } : { strokeWidth: 1 } }));
      note({ x, y, width: each * items.length, height: 34 });
      return 34;
    }
    case 'nav': {
      const items = strings(raw.items, `${path}.items`);
      const height = 40;
      box(key, { x, y, width, height }, { ...(part.label && host.measure(part.label, 13) < width / 2 ? { labels: { left: part.label } } : {}), labelSize: 18, cornerRadius: 0, style: stress ?? { strokeColor: 'gray', strokeWidth: 1, backgroundColor: 'gray.1', fillStyle: 'solid' } });
      // Its items from the right when it has a name, else from the left.
      const sizes = items.map((t, i) => host.measure(t, sizeOf(host, sub(key, `i${i + 1}`, path), UI.label)));
      const total = sizes.reduce((a, b) => a + b, 0) + Math.max(0, items.length - 1) * 18;
      let at = part.label ? x + width - 12 - total : x + 12;
      items.forEach((t, i) => { words(sub(key, `i${i + 1}`, path), t, UI.label, { x: Math.round(at), y: y + 11 }); at += sizes[i] + 18; });
      note({ x, y, width, height });
      return height;
    }
    case 'card':
    case 'row': {
      if (!Array.isArray(raw.parts) || !raw.parts.length) throw new KindError(`${path} needs parts: [{type:"text", label:"…"}]`);
      const parts = raw.parts.map((p: unknown, i) => readPart(p, `${path}.parts[${i}]`));
      if (part.type === 'row') {
        const each = (width - UI.gap * (parts.length - 1)) / parts.length;
        if (each < 40) throw new KindError(`${path}: too many parts side by side for this width`);
        return Math.max(...parts.map((p, i) => layPart(laid, p, Math.round(x + i * (each + UI.gap)), y, Math.round(each))));
      }
      // A card: a frame made first (behind what it holds), then fitted to its parts.
      box(key, { x, y, width, height: 60 }, { bare: true, cornerRadius: 8, style: stress ?? { strokeWidth: 1 } });
      let top = y + 12;
      if (part.label) top += words(sub(key, 'title', path), wrapped(host, part.label, sizeOf(host, sub(key, 'title', path), 15), width - 24), 15, { x: x + 12, y: top }).height + 8;
      for (const p of parts) top += layPart(laid, p, x + 12, top, width - 24) + UI.gap;
      const height = top - UI.gap + 12 - y;
      host.run({ op: 'update', id: key, set: { height: Math.round(height) } }, path);
      if (part.key !== undefined) laid.named.set(part.key, { key, box: { x, y, width, height } });
      return height;
    }
    case 'divider': {
      const points = [[Math.round(x), Math.round(y + 6)], [Math.round(x + width), Math.round(y + 6)]];
      const was = host.keyed(key);
      if (was && isLinear(was)) host.run({ op: 'update', id: key, set: { points } }, path);
      else {
        if (was) host.run({ op: 'delete', ids: [key] }, path);
        host.run({ op: 'create', element: { type: 'line', key, points, style: { strokeColor: 'gray', strokeWidth: 1 } } }, path);
      }
      made.push(key);
      return 12;
    }
    case 'space':
      return Math.max(4, number(raw.height, `${path}.height`) ?? 16);
  }
}

export interface ScreenSpec { key: string; title: string; device: string; width: number; parts: Part[]; path: string }
/** A screen as written: {key?, title?, device?, width?, parts}. */
export function readScreen(v: unknown, path: string, fallbackKey: string, fallbackWidth?: (device: string) => number): ScreenSpec {
  if (!isFields(v)) throw new KindError(`${path} must be a screen: {title, parts:[…]}`);
  const { name, children, ...rest } = v;
  const raw: Record<string, unknown> = { ...rest };
  if (raw.title === undefined && name !== undefined) raw.title = name;
  if (raw.parts === undefined && children !== undefined) raw.parts = children;
  const bad = Object.keys(raw).find((k) => !SCREEN_FIELDS.includes(k));
  if (bad !== undefined) throw new KindError(`${path}.${bad}: not a field of a screen (${SCREEN_FIELDS.join(', ')})`);
  const said = raw.device === undefined ? 'desktop' : String(raw.device).toLowerCase();
  const device = said === 'mobile' || said === 'smartphone' || said === 'sp' ? 'phone' : said === 'pc' || said === 'web' || said === 'browser' ? 'desktop' : said;
  if (!Object.hasOwn(WIDE, device)) throw new KindError(`${path}.device must be desktop, tablet or phone`);
  const width = number(raw.width, `${path}.width`) ?? (fallbackWidth ? fallbackWidth(device) : WIDE[device]);
  if (width < 160 || width > 1600) throw new KindError(`${path}.width must be 160 to 1600`);
  if (!Array.isArray(raw.parts) || !raw.parts.length) throw new KindError(`${path} needs parts: [{type:"heading", label:"…"}, {type:"button", label:"…"}]`);
  return { key: raw.key === undefined ? fallbackKey : aKey(raw.key, `${path}.key`), title: text(raw.title, `${path}.title`) ?? '', device, width: Math.round(width), parts: raw.parts.map((p: unknown, i) => readPart(p, `${path}.parts[${i}]`)), path };
}

/** A screen drawn with its top left at x, y: its frame, its title, its parts. Returns its box and what a link may name in it. */
function layScreen(host: KindHost, made: string[], s: ScreenSpec, x: number, y: number, japanese: boolean): { box: Box; named: Map<string, { key: string; box: Box }>; boxes: Box[] } {
  const laid: Laid = { host, made, screen: s.key, count: 0, named: new Map(), boxes: [], japanese, seen: new Set([s.key]), narrow: s.device === 'phone' };
  const before = made.length;
  // The frame first (behind its parts), fitted to them afterwards.
  clear(host, s.key, ['rectangle'], s.path);
  putBox(host, s.key, s.path, { bare: true, x, y, width: s.width, height: 120, cornerRadius: s.device === 'phone' ? 24 : 6, style: { strokeWidth: 2 } });
  made.push(s.key);
  let top = y + UI.pad;
  if (s.title) {
    const title = sub(s.key, 'title', s.path), rule = sub(s.key, 'rule', s.path);
    clear(host, title, ['text'], s.path);
    const got = putText(host, title, s.path, { x: x + UI.pad + (s.device === 'phone' ? 6 : 0), y: y + 10, text: wrapped(host, s.title, sizeOf(host, title, 15), s.width - 2 * UI.pad - 12), fontSize: 15 });
    const at = y + 10 + got.height + 8;
    const points = [[x + 14, Math.round(at)], [x + s.width - 14, Math.round(at)]];
    const was = host.keyed(rule);
    if (was && isLinear(was)) host.run({ op: 'update', id: rule, set: { points } }, s.path);
    else {
      if (was) host.run({ op: 'delete', ids: [rule] }, s.path);
      host.run({ op: 'create', element: { type: 'line', key: rule, points, style: { strokeColor: 'gray', strokeWidth: 1 } } }, s.path);
    }
    made.push(title, rule);
    top = at + UI.pad;
  }
  for (const p of s.parts) top += layPart(laid, p, x + UI.pad, Math.round(top), s.width - 2 * UI.pad) + UI.gap;
  const height = Math.round(top - UI.gap + UI.pad - y);
  host.run({ op: 'update', id: s.key, set: { height } }, s.path);
  // One group: the screen is moved as a whole.
  const mine = made.slice(before);
  const frame = host.keyed(s.key), group = frame?.groupIds?.[0];
  const together = group !== undefined && mine.every((k) => host.keyed(k)?.groupIds?.includes(group));
  if (!together && mine.length > 1) {
    // (What a person put into the screen's group stays in it.)
    const more = group === undefined ? [] : host.all().filter((el) => el.groupIds?.includes(group) && !mine.some((k) => host.keyed(k) === el)).map((el) => el.id);
    if (group !== undefined) host.run({ op: 'ungroup', ids: [s.key] }, s.path);
    host.run({ op: 'group', ids: [...mine, ...more] }, s.path);
  }
  return { box: { x, y, width: s.width, height }, named: laid.named, boxes: laid.boxes };
}

interface LinkSpec { from: string; to: string; label: string; key?: string; path: string }
/** A wireframe as it is written, read: its screens, and its links as they are written. */
export function readWireframe(given: Fields): { raw: Fields; name: string; screens: ScreenSpec[]; links: LinkSpec[] } {
  // pages is another word for screens; transitions, flows, edges for links.
  const raw: Record<string, unknown> = { ...given };
  for (const [other, name] of [['pages', 'screens'], ['views', 'screens'], ['transitions', 'links'], ['flows', 'links'], ['edges', 'links'], ['children', 'parts'], ['name', 'title']] as const) {
    if (raw[other] !== undefined && raw[name] === undefined) { raw[name] = raw[other]; delete raw[other]; }
  }
  const extra = Object.keys(raw).find((k) => !WIREFRAME_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of wireframe (${WIREFRAME_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const name = raw.key === undefined ? 'wireframe' : aKey(raw.key, 'key');
  // One screen written flat (title, parts beside the operation) is that one screen.
  const flat = raw.screens === undefined && raw.parts !== undefined;
  if (!flat && (raw.parts !== undefined || raw.title !== undefined || raw.device !== undefined || raw.width !== undefined)) throw new KindError('title, device, width and parts are a screen\'s: write them in screens:[{…}]');
  const list: readonly unknown[] = flat ? [{ key: raw.key === undefined ? 'screen' : `${name}.screen`, title: raw.title, device: raw.device, width: raw.width, parts: raw.parts }] : Array.isArray(raw.screens) ? raw.screens : [];
  if (!list.length) throw new KindError(`wireframe needs screens: ${WIREFRAME_EXAMPLE}`);
  if (list.length > 12) throw new KindError('a wireframe has at most 12 screens');
  const screens = list.map((v, i) => readScreen(isFields(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) : v, `screens[${i}]`, `screen${i + 1}`));
  if (new Set(screens.map((s) => s.key)).size !== screens.length) throw new KindError('screens: a key is written twice');
  if (raw.links !== undefined && !Array.isArray(raw.links)) throw new KindError('links must be a list: [{from:"screen.part", to:"screen", label?}]');
  const links = (Array.isArray(raw.links) ? raw.links : []).map((l: unknown, i): LinkSpec => {
    if (!isFields(l)) throw new KindError(`links[${i}] must be {from, to, label?}`);
    const bad = Object.keys(l).find((k) => !LINK_FIELDS.includes(k));
    if (bad !== undefined) throw new KindError(`links[${i}].${bad}: not a field of a link (${LINK_FIELDS.join(', ')})`);
    return { from: text(l.from, `links[${i}].from`, true) ?? '', to: text(l.to, `links[${i}].to`, true) ?? '', label: text(l.label, `links[${i}].label`) ?? '', key: l.key === undefined ? undefined : aKey(l.key, `links[${i}].key`), path: `links[${i}]` };
  });
  return { raw, name, screens, links };
}

export function applyWireframe(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  const { raw, name, screens, links } = readWireframe(given);
  const japanese = hasJapanese(raw);
  const x0 = number(raw.x, 'x'), y0 = number(raw.y, 'y');
  // Between screens: room for the words of the arrows that run there.
  const apart = Math.max(UI.apart, ...links.map((l) => widthOf(host, l.label, 14) + 60));
  const first = host.keyed(screens[0].key);
  const free = first ? { x: first.x, y: first.y } : freeOrigin(host);
  let x = x0 ?? free.x;
  const top = y0 ?? free.y;
  const made: string[] = [];
  const drawn = screens.map((s) => {
    const got = layScreen(host, made, s, Math.round(x), Math.round(top), japanese);
    x += s.width + apart;
    return got;
  });
  // Screens of one width (one device) are as tall as the tallest of them: they stand as the same thing side by side.
  drawn.forEach((d, i) => {
    const tall = Math.max(...drawn.filter((_, j) => screens[j].width === screens[i].width).map((o) => o.box.height));
    if (d.box.height >= tall) return;
    host.run({ op: 'update', id: screens[i].key, set: { height: tall } }, `screens[${i}]`);
    d.box = { ...d.box, height: tall };
  });
  // The arrows from screen to screen: to the next one straight across the room between; to any other over the
  // top (back: under the bottom).
  const screenOf = (said: string): number => namedAt(screens, said, (s) => s.title);
  const low = Math.max(...drawn.map((d) => d.box.y + d.box.height));
  const usedKeys = new Set<string>();
  links.forEach((l, n) => {
    let a = screenOf(l.from), part: { key: string; box: Box } | undefined;
    if (a < 0) {
      // "screen.part", a part's key alone (when one screen has it), or a part's words.
      const [screen, name] = splitEnd(l.from, (k) => screens.some((s) => s.key === k), (k) => screenOf(k) >= 0), inScreen = name ? screenOf(screen) : -1;
      if (inScreen >= 0) { a = inScreen; part = drawn[a].named.get(name); }
      else {
        const holders = drawn.map((d, i) => ({ i, p: d.named.get(l.from) })).filter((h) => h.p);
        if (holders.length === 1) { a = holders[0].i; part = holders[0].p; }
      }
      if (a < 0 || !part) throw new KindError(`${l.path}.from: no screen or part ${l.from} — write "screen.part" with the part's key (the screens: ${screens.map((s) => s.key).join(', ')}${a >= 0 ? `; the parts of ${screens[a].key} that have a key: ${[...drawn[a].named.keys()].join(', ') || 'none'}` : ''})`);
    }
    const b = screenOf(l.to);
    if (b < 0) throw new KindError(`${l.path}.to: no screen ${l.to} (the screens: ${screens.map((s) => s.key).join(', ')})`);
    if (a === b) throw new KindError(`${l.path}: from and to are one screen`);
    let key = l.key ?? `${screens[a].key}>${screens[b].key}`;
    for (let i = 2; usedKeys.has(key); i++) key = `${screens[a].key}>${screens[b].key}#${i}`;
    usedKeys.add(key);
    const A = drawn[a].box, B = drawn[b].box;
    const look = { kind: 'arrow', ...(l.label ? { label: l.label } : {}) };
    const share = (v: number, from: number, size: number): number => Math.round(Math.min(0.96, Math.max(0.04, (v - from) / size)) * 1000) / 1000;
    // The arrow stays the element it is (its id, its look): only its ends and its way are told anew, by the screens as they now stand.
    if (b === a + 1) {
      // From the part itself when nothing of its screen stands between it and the edge; else from the frame at the part's height.
      const py = part ? part.box.y + part.box.height / 2 : A.y + Math.min(A.height, B.height) / 2;
      const clearWay = !!part && !drawn[a].boxes.some((o) => o !== part.box && o.x >= part.box.x + part.box.width - 1 && o.y < part.box.y + part.box.height && o.y + o.height > part.box.y);
      const by = Math.min(B.y + B.height - 24, Math.max(B.y + 24, py));
      const mid = Math.round(A.x + A.width + apart / 2 + (n % 3 - 1) * 14);
      const from = part && clearWay ? { from: part.key, fromSide: 'right' } : { from: screens[a].key, fromSide: 'right', fromAt: share(py, A.y, A.height) };
      putLine(host, key, l.path, { ...from, to: screens[b].key, toSide: 'left', toAt: share(by, B.y, B.height), via: Math.abs(by - py) > 2 ? [[mid, Math.round(py)], [mid, Math.round(by)]] : [] }, look);
    } else {
      const forward = b > a, side = forward ? 'top' : 'bottom';
      const level = Math.round(forward ? A.y - 34 - (n % 4) * 16 : low + 34 + (n % 4) * 16);
      const ax = A.x + A.width * (forward ? 0.7 : 0.3), bx = B.x + B.width * (forward ? 0.3 : 0.7);
      putLine(host, key, l.path, { from: screens[a].key, fromSide: side, fromAt: forward ? 0.7 : 0.3, to: screens[b].key, toSide: side, toAt: forward ? 0.3 : 0.7, via: [[Math.round(ax), level], [Math.round(bx), level]] }, look);
    }
    made.push(key);
  });
  dropStale(host, before, made, 'wireframe');
  const { op: _op, ...spec } = raw;
  return { key: name, kind: 'wireframe', spec, made };
}

/** A how-to's columns: the number's size, from the number to the words, the words' width, from the words to the screen; between steps. */
const HOW = { badge: 44, toWords: 64, words: 380, toScreen: 48, apart: 36, title: 28, step: 20, body: 15 } as const;

/** One step of a how-to, read; `raw`: as it is written, in the one word for each field. */
export interface ManualStep { key: string; path: string; title: string; words: string; caution: string; note: string; screen: ScreenSpec | null; raw: Fields }
/** A how-to as it is written, read: its steps by their keys. */
export function readManual(given: Fields): { raw: Fields; name: string; title: string; steps: ManualStep[] } {
  // procedure is another word for steps.
  const raw: Record<string, unknown> = { ...given };
  for (const [other, name] of [['procedure', 'steps'], ['items', 'steps'], ['name', 'title']] as const) {
    if (raw[other] !== undefined && raw[name] === undefined) { raw[name] = raw[other]; delete raw[other]; }
  }
  const extra = Object.keys(raw).find((k) => !MANUAL_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of manual (${MANUAL_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const name = raw.key === undefined ? 'manual' : aKey(raw.key, 'key');
  if (!Array.isArray(raw.steps) || !raw.steps.length) throw new KindError(`manual needs steps: ${MANUAL_EXAMPLE}`);
  if (raw.steps.length > 40) throw new KindError('a manual has at most 40 steps');
  const seen = new Set<string>();
  const steps = raw.steps.map((v: unknown, i): ManualStep => {
    const path = `steps[${i}]`;
    const s: Record<string, unknown> = typeof v === 'string' ? { title: v } : isFields(v) ? { ...v } : (() => { throw new KindError(`${path} must be a text, or {title, text?, caution?, note?, screen?}`); })();
    for (const [other, field] of [['label', 'title'], ['name', 'title'], ['body', 'text'], ['description', 'text'], ['detail', 'text'], ['warning', 'caution'], ['tip', 'note'], ['hint', 'note'], ['wireframe', 'screen']] as const) {
      if (s[other] !== undefined && s[field] === undefined) { s[field] = s[other]; delete s[other]; }
    }
    const bad = Object.keys(s).find((k) => !STEP_FIELDS.includes(k));
    if (bad !== undefined) throw new KindError(`${path}.${bad}: not a field of a step (${STEP_FIELDS.join(', ')})`);
    const key = s.key === undefined ? joinedKey(name, String(i + 1)) : aKey(s.key, `${path}.key`);
    if (!key || seen.has(key)) throw new KindError(`${path}: its key is ${key ? 'written twice' : 'too long'}`);
    seen.add(key);
    const screenKey = s.screen === undefined ? null : joinedKey(key, 'screen');
    if (s.screen !== undefined && !screenKey) throw new KindError(`${path}: give it a shorter key`);
    // A screen written as its parts alone is a screen with those parts.
    const screen = s.screen === undefined || !screenKey ? null : readScreen({ ...(Array.isArray(s.screen) ? { parts: s.screen } : isFields(s.screen) ? s.screen : {}), key: screenKey }, `${path}.screen`, screenKey, (device) => (device === 'phone' ? 240 : 400));
    return { key, path, title: text(s.title, `${path}.title`, true) ?? '', words: text(s.text, `${path}.text`) ?? '', caution: text(s.caution, `${path}.caution`) ?? '', note: text(s.note, `${path}.note`) ?? '', screen, raw: s };
  });
  return { raw, name, title: text(raw.title, 'title') ?? '', steps };
}

export function applyManual(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  const { raw, name, title, steps } = readManual(given);
  const japanese = hasJapanese(raw);
  const x0 = number(raw.x, 'x'), y0 = number(raw.y, 'y');
  const titleKey = joinedKey(name, 'title') ?? `${name}.t`;
  const anchor = host.keyed(title ? titleKey : steps[0].key);
  const free = anchor ? { x: anchor.x, y: anchor.y } : freeOrigin(host);
  const left = Math.round(x0 ?? free.x);
  let y = Math.round(y0 ?? free.y);
  const made: string[] = [];
  const piece = (base: string, part: string, path: string): string => {
    const k = joinedKey(base, part);
    if (!k) throw new KindError(`${path}: give it a shorter key`);
    return k;
  };
  if (title) {
    clear(host, titleKey, ['text'], 'title');
    y += putText(host, titleKey, 'title', { x: left, y, text: wrapped(host, title, sizeOf(host, titleKey, HOW.title), HOW.toWords + HOW.words), fontSize: HOW.title }).height + 28;
    made.push(titleKey);
  }
  const wordsLeft = left + HOW.toWords;
  for (const [i, s] of steps.entries()) {
    const top = y;
    clear(host, s.key, ['rectangle'], s.path);
    putBox(host, s.key, s.path, { x: left, y: top, width: HOW.badge, height: HOW.badge, label: String(i + 1), labelSize: 18, cornerRadius: HOW.badge / 2, style: { preset: 'badge', color: 'skyBlue' } });
    made.push(s.key);
    let at = top + 8;
    const say = (part: string, words: string, size: number): void => {
      const k = piece(s.key, part, s.path);
      clear(host, k, ['text'], s.path);
      at += putText(host, k, s.path, { x: wordsLeft, y: Math.round(at), text: balanced(host, words, sizeOf(host, k, size), HOW.words), fontSize: size }).height + 10;
      made.push(k);
    };
    say('title', s.title, HOW.step);
    if (s.words) say('text', s.words, HOW.body);
    // A caution and a note: boxes of their own colour, their words inside.
    for (const [part, words, colour, lead] of [['caution', s.caution, 'red', japanese ? '注意：' : 'Caution: '], ['note', s.note, 'skyBlue', japanese ? '補足：' : 'Note: ']] as const) {
      if (!words) continue;
      const k = piece(s.key, part, s.path);
      // (Broken a little short of the box's room: the letters as drawn may be wider than as measured here.)
      const label = balanced(host, `${lead}${words}`, 15, (HOW.words - 36) * 0.9);
      const height = label.split('\n').length * 21 + 22;
      clear(host, k, ['rectangle'], s.path);
      putBox(host, k, s.path, { x: wordsLeft, y: Math.round(at + 2), width: HOW.words, height, label, labelSize: 15, cornerRadius: 6, style: { preset: 'card', color: colour } });
      made.push(k);
      at += height + 12;
    }
    let bottom = Math.max(at - 10, top + HOW.badge);
    if (s.screen) {
      const got = layScreen(host, made, s.screen, wordsLeft + HOW.words + HOW.toScreen, top, japanese);
      bottom = Math.max(bottom, top + got.box.height);
    }
    y = Math.round(bottom + HOW.apart);
  }
  // From each number to the next: the order of the steps.
  steps.slice(1).forEach((s, i) => {
    const key = `${steps[i].key}>${s.key}`;
    putLine(host, key, s.path, { from: steps[i].key, fromSide: 'bottom', to: s.key, toSide: 'top' }, { kind: 'arrow', route: 'straight', style: { strokeColor: 'gray', strokeWidth: 1 }, arrowheadSize: 'small' });
    made.push(key);
  });
  dropStale(host, before, made, 'manual');
  const { op: _op, ...spec } = raw;
  return { key: name, kind: 'manual', spec, made };
}
