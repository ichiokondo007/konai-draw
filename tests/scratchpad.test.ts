import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement, createImageElement, sizeFromDrag } from '../src/core/elements.ts';
import { unionOuterBounds } from '../src/core/rotate.ts';
import type { DrawElement } from '../src/core/types.ts';
import {
  MAX_SCRATCHPAD_BYTES, MAX_SCRATCHPAD_ITEMS, MAX_SCRATCHPAD_THUMB_BYTES, SCRATCHPAD_DIR, isScratchpadId, readScratchpadItem, readScratchpadPrefs, scratchpadCopies, scratchpadErrorText,
  scratchpadId, scratchpadText,
} from '../src/core/scratchpad.ts';
import { addScratchpad, deleteScratchpad, listScratchpad, readScratchpad, setScratchpadThumb } from '../src/main/scratchpadFiles.ts';

const box = (x: number, y: number, more: Partial<DrawElement> = {}): DrawElement => ({ ...sizeFromDrag(createElement('rectangle', x, y), x, y, x + 100, y + 60), ...more } as DrawElement);
/** An arrow from `from` to `to`, tied to both. */
const arrow = (from: DrawElement, to: DrawElement): DrawElement => ({
  ...sizeFromDrag(createElement('arrow', from.x + 100, from.y + 30), from.x + 100, from.y + 30, to.x, to.y + 30),
  startBinding: { elementId: from.id }, endBinding: { elementId: to.id },
} as DrawElement);
const PNG = { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' } as const;

test('an item is a drawing of the chosen elements and only the pictures they use', () => {
  const a = box(0, 0), img = createImageElement('f1', 200, 0, 20, 20), other = box(500, 500);
  const text = scratchpadText([a, img], [a, img, other], { f1: PNG, f2: PNG })!;
  assert.equal(JSON.parse(text).type, 'konai-draw');
  const item = readScratchpadItem(text, 'x')!;
  assert.equal(item.id, 'x');
  assert.deepEqual(item.elements.map((el) => el.id), [a.id, img.id]);
  assert.deepEqual(Object.keys(item.files), ['f1']);
});

test('nothing chosen makes no item; broken or empty text reads as none', () => {
  assert.equal(scratchpadText([], [box(0, 0)], {}), null);
  for (const t of ['', '{', 'null', '42', '[]', '{"type":"konai-draw","elements":[]}', '{"type":"other","elements":[{"type":"rectangle"}]}', '{"type":"konai-draw","elements":[{"type":"blob"}]}']) {
    assert.equal(readScratchpadItem(t, 'x'), null, t);
  }
});

test('a group only partly chosen is left off the item; a whole one is kept', () => {
  const a = box(0, 0, { groupIds: ['g', 'outer'] }), b = box(200, 0, { groupIds: ['g', 'outer'] }), c = box(400, 0, { groupIds: ['outer'] });
  const item = readScratchpadItem(scratchpadText([a, b], [a, b, c], {})!, 'x')!;
  assert.deepEqual(item.elements.map((el) => el.groupIds), [['g'], ['g']]);
});

test('the copies of an item are centred on the point, new elements, tied to each other, in groups of their own', () => {
  const a = box(0, 0, { groupIds: ['g'], key: 'first' }), b = box(300, 0, { groupIds: ['g'] }), outside = box(0, 400);
  const ab = arrow(a, b), out = arrow(b, outside);
  const all = [a, b, ab, out, outside];
  const item = readScratchpadItem(scratchpadText([a, b, ab, out], all, {})!, 'x')!;
  const before = unionOuterBounds(item.elements)!;
  const copies = scratchpadCopies(item, [1000, 1000], ['entered']);
  const after = unionOuterBounds(copies)!;
  assert.deepEqual([Math.round(after.x + after.width / 2), Math.round(after.y + after.height / 2)], [1000, 1000]);
  assert.deepEqual([after.width, after.height], [before.width, before.height]);
  const [ca, cb, cab, cout] = copies;
  // New ids, none of the drawing's; no key comes along.
  assert.equal(new Set([...copies, ...all].map((el) => el.id)).size, copies.length + all.length);
  assert.equal(ca.key, undefined);
  // The arrow between the two is tied to their copies; the end tied to what was not kept comes loose.
  assert.ok(cab.type === 'arrow' && cout.type === 'arrow');
  assert.deepEqual([cab.startBinding?.elementId, cab.endBinding?.elementId], [ca.id, cb.id]);
  assert.deepEqual([cout.startBinding?.elementId, cout.endBinding ?? null], [cb.id, null]);
  // The group is a new one, the same for both, inside the group being edited.
  assert.equal(ca.groupIds?.length, 2);
  assert.notEqual(ca.groupIds?.[0], 'g');
  assert.deepEqual(ca.groupIds, cb.groupIds);
  assert.equal(ca.groupIds?.at(-1), 'entered');
  // Placed twice, two sets of elements.
  const again = scratchpadCopies(item, [0, 0]);
  assert.equal(new Set([...copies, ...again].map((el) => el.id)).size, copies.length * 2);
  // The item is as it was.
  assert.deepEqual(item.elements.map((el) => el.id), [a.id, b.id, ab.id, out.id]);
});

test('ids sort as the items were made, and are plain file names', () => {
  const ids = [scratchpadId(1_000), scratchpadId(2_000), scratchpadId(1_800_000_000_000), scratchpadId(1_800_000_000_001)];
  assert.deepEqual([...ids].sort(), ids);
  for (const id of ids) assert.ok(isScratchpadId(id), id);
  assert.notEqual(scratchpadId(5, () => 0.1), scratchpadId(5, () => 0.9));
  for (const bad of ['', '..', '../x', 'a/b', 'a\\b', 'A', 'a.konai', 'a b', '-a', 'a-', 'a--b', 'x'.repeat(41), 3, null, undefined]) assert.equal(isScratchpadId(bad), false, String(bad));
});

test('the list is shown unless it was folded away', () => {
  assert.deepEqual(readScratchpadPrefs({}), { scratchpadOpen: true });
  assert.deepEqual(readScratchpadPrefs({ scratchpadOpen: false }), { scratchpadOpen: false });
  assert.deepEqual(readScratchpadPrefs({ scratchpadOpen: 'no' }), { scratchpadOpen: true });
});

test('what is said when an item cannot be kept', () => {
  assert.match(scratchpadErrorText('full'), new RegExp(`${MAX_SCRATCHPAD_ITEMS} 個まで`));
  assert.match(scratchpadErrorText('too-large'), /大きすぎて/);
  assert.match(scratchpadErrorText('ENOSPC: no space'), /ENOSPC/);
});

// ---- the files ----

const folder = (): { dir: string; done: () => void } => {
  const root = mkdtempSync(join(tmpdir(), 'konai-scratchpad-'));
  return { dir: join(root, SCRATCHPAD_DIR), done: () => rmSync(root, { recursive: true, force: true }) };
};
const textOf = (x: number): string => scratchpadText([box(x, 0)], [box(x, 0)], {})!;
/** A small picture as the page gives it: a PNG's data URL (its first bytes are a PNG's). */
const thumbOf = (more = 0): string => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(more, 7)]).toString('base64')}`;
/** The x of the item's first element, read as it is when it is placed. */
const xOf = async (dir: string, id: string): Promise<number | null> => {
  const r = await readScratchpad(dir, id);
  return r.ok ? readScratchpadItem(r.text, id)!.elements[0].x : null;
};

test('items kept are listed again in the order they were made, with their pictures (the folder is made when the first is kept)', async () => {
  const { dir, done } = folder();
  try {
    assert.deepEqual(await listScratchpad(dir), []);
    const first = await addScratchpad(dir, textOf(1), thumbOf(1), 1000), second = await addScratchpad(dir, textOf(2), null, 2000), third = await addScratchpad(dir, textOf(3), thumbOf(3), 2000);
    assert.ok(first.ok && second.ok && third.ok);
    assert.notEqual(second.id, third.id);
    // As the app started again lists them: ids and pictures, no contents.
    const listed = await listScratchpad(dir);
    assert.equal(listed[0].id, first.id);
    assert.deepEqual(listed.map((c) => c.id).sort(), [first.id, second.id, third.id].sort());
    assert.deepEqual(listed.find((c) => c.id === first.id), { id: first.id, thumb: thumbOf(1) });
    assert.deepEqual(listed.find((c) => c.id === second.id), { id: second.id, thumb: null });
    assert.deepEqual(Object.keys(listed[0]).sort(), ['id', 'thumb']);
    // Each is read when it is placed.
    assert.deepEqual([await xOf(dir, first.id), await xOf(dir, second.id), await xOf(dir, third.id)], [1, 2, 3]);
    // No temporary file is left.
    assert.ok(readdirSync(dir).every((n) => n.endsWith('.konai') || n.endsWith('.png')));
  } finally {
    done();
  }
});

test('the list reads no item\'s contents: it is as long for large items as for small ones', async () => {
  const { dir, done } = folder();
  try {
    const kept = await addScratchpad(dir, textOf(1), thumbOf());
    assert.ok(kept.ok);
    // The item's file made unreadable as a drawing: the list does not look inside, and still has it.
    writeFileSync(join(dir, `${kept.id}.konai`), 'x'.repeat(1000));
    assert.deepEqual(await listScratchpad(dir), [{ id: kept.id, thumb: thumbOf() }]);
    assert.deepEqual(await readScratchpad(dir, kept.id), { ok: false, error: 'unreadable' });
  } finally {
    done();
  }
});

test('a file that is empty, too large, foreign or oddly named is passed over; one that is no drawing is not read; the others stand', async () => {
  const { dir, done } = folder();
  try {
    const good = await addScratchpad(dir, textOf(7), thumbOf(), 5000);
    assert.ok(good.ok);
    const broken = scratchpadId(1), noItems = scratchpadId(3), bytes = scratchpadId(4);
    writeFileSync(join(dir, `${broken}.konai`), '{ broken');
    writeFileSync(join(dir, `${scratchpadId(2)}.konai`), '');
    writeFileSync(join(dir, `${noItems}.konai`), '{"type":"konai-draw","elements":[]}');
    writeFileSync(join(dir, `${bytes}.konai`), Buffer.from([0xff, 0xfe, 0x00, 0x80]));
    writeFileSync(join(dir, 'Not An Id.konai'), textOf(1));
    writeFileSync(join(dir, 'notes.txt'), textOf(1));
    mkdirSync(join(dir, `${scratchpadId(6)}.konai`));
    // A picture that is none is not given to the page.
    writeFileSync(join(dir, `${broken}.png`), 'not a picture');
    const listed = await listScratchpad(dir);
    assert.deepEqual(listed.map((c) => c.id).sort(), [good.id, broken, noItems, bytes].sort());
    assert.ok(listed.filter((c) => c.id !== good.id).every((c) => c.thumb === null));
    // What is no drawing is not read (the page takes its card off the list).
    for (const id of [broken, noItems, bytes, scratchpadId(9)]) assert.deepEqual(await readScratchpad(dir, id), { ok: false, error: 'unreadable' });
    for (const bad of ['../x', `${good.id}.konai`, '', 3]) assert.deepEqual(await readScratchpad(dir, bad), { ok: false, error: 'invalid' });
    assert.equal(await xOf(dir, good.id), 7);
  } finally {
    done();
  }
});

test('a folder that is a file, or is not there, lists no items and stops nothing', async () => {
  const { dir, done } = folder();
  try {
    writeFileSync(dir, 'not a folder');
    assert.deepEqual(await listScratchpad(dir), []);
    const res = await addScratchpad(dir, textOf(1));
    assert.equal(res.ok, false);
    assert.deepEqual(await readScratchpad(dir, scratchpadId(1)), { ok: false, error: 'unreadable' });
  } finally {
    done();
  }
});

test('what is no drawing is not kept; an item is taken away by its id alone, with its picture', async () => {
  const { dir, done } = folder();
  try {
    for (const bad of ['', '{', '{"type":"konai-draw","elements":[]}', 42, null]) assert.equal((await addScratchpad(dir, bad)).ok, false, String(bad));
    const kept = await addScratchpad(dir, textOf(1), thumbOf());
    assert.ok(kept.ok);
    assert.ok(existsSync(join(dir, `${kept.id}.png`)));
    for (const bad of ['../x', `${kept.id}.konai`, '', 3]) assert.deepEqual(await deleteScratchpad(dir, bad), { ok: false, error: 'invalid' });
    assert.equal((await listScratchpad(dir)).length, 1);
    assert.deepEqual(await deleteScratchpad(dir, kept.id), { ok: true });
    assert.deepEqual(await deleteScratchpad(dir, kept.id), { ok: true });
    assert.deepEqual(await listScratchpad(dir), []);
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    done();
  }
});

test('a picture is kept for an item that is there, when it is a small PNG', async () => {
  const { dir, done } = folder();
  try {
    const kept = await addScratchpad(dir, textOf(1), 'data:text/html;base64,AAAA');
    assert.ok(kept.ok);
    assert.deepEqual(await listScratchpad(dir), [{ id: kept.id, thumb: null }]);
    for (const bad of [null, 3, '', 'data:image/png;base64,AAAA', 'data:image/jpeg;base64,AAAA', thumbOf(MAX_SCRATCHPAD_THUMB_BYTES)]) assert.deepEqual(await setScratchpadThumb(dir, kept.id, bad), { ok: false, error: 'invalid' }, String(bad).slice(0, 40));
    assert.deepEqual(await setScratchpadThumb(dir, '../x', thumbOf()), { ok: false, error: 'invalid' });
    assert.deepEqual(await setScratchpadThumb(dir, scratchpadId(1), thumbOf()), { ok: false, error: 'unreadable' });
    assert.deepEqual(await setScratchpadThumb(dir, kept.id, thumbOf(5)), { ok: true });
    assert.deepEqual(await listScratchpad(dir), [{ id: kept.id, thumb: thumbOf(5) }]);
    assert.equal(readdirSync(dir).length, 2);
  } finally {
    done();
  }
});

test('no more than the most items are kept', async () => {
  const { dir, done } = folder();
  try {
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < MAX_SCRATCHPAD_ITEMS; i++) writeFileSync(join(dir, `${scratchpadId(i)}.konai`), '{}');
    assert.deepEqual(await addScratchpad(dir, textOf(1)), { ok: false, error: 'full' });
  } finally {
    done();
  }
});

test('an item is measured in bytes when it is kept, as when it is listed: what is kept is listed again', async () => {
  const { dir, done } = folder();
  try {
    // Fewer letters than the most bytes, more bytes than the most: Japanese is three bytes a letter.
    const words = 'あ'.repeat(Math.ceil(MAX_SCRATCHPAD_BYTES / 3) + 10);
    const big = scratchpadText([{ ...createElement('text', 0, 0), text: words } as DrawElement], [], {})!;
    assert.ok(big.length < MAX_SCRATCHPAD_BYTES && Buffer.byteLength(big) > MAX_SCRATCHPAD_BYTES);
    assert.deepEqual(await addScratchpad(dir, big), { ok: false, error: 'too-large' });
    assert.deepEqual(await listScratchpad(dir), []);
    // One of Japanese words within the most bytes is kept, and listed.
    const fits = scratchpadText([{ ...createElement('text', 0, 0), text: 'あ'.repeat(1000) } as DrawElement], [], {})!;
    const kept = await addScratchpad(dir, fits);
    assert.ok(kept.ok);
    assert.deepEqual((await listScratchpad(dir)).map((c) => c.id), [kept.id]);
    assert.ok((await readScratchpad(dir, kept.id)).ok);
  } finally {
    done();
  }
});
