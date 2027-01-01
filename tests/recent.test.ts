import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isRecentFile, readRecent, recentLabels, recentText, withRecent } from '../src/core/recent.ts';
import type { RecentFile } from '../src/core/recent.ts';
import { createLook, createRecent } from '../src/main/recent.ts';

const f = (p: string, key = p): RecentFile => ({ path: p, key });
const paths = (list: readonly RecentFile[]): string => list.map((x) => x.path).join(' ');

test('the newest first, five at most, a file once however it is named', () => {
  let list: RecentFile[] = [];
  for (const n of ['a', 'b', 'c', 'd', 'e', 'f']) list = withRecent(list, f(`/${n}.konai`));
  assert.equal(paths(list), '/f.konai /e.konai /d.konai /c.konai /b.konai');
  list = withRecent(list, f('/link.konai', '/d.konai'));
  assert.equal(paths(list), '/link.konai /f.konai /e.konai /c.konai /b.konai');
});

test('only a .konai is listed', () => {
  assert.deepEqual(['/a.konai', '/A.KONAI', '/a.json', '/a.png', '/konai'].map(isRecentFile), [true, true, false, false, false]);
});

test('a damaged list is none; what is wrong in one is passed over', () => {
  for (const text of ['', '{', '[]', 'null', '{"files":{}}']) assert.equal(readRecent(text), null);
  const text = JSON.stringify({ files: [1, null, {}, { path: 'a.konai' }, { path: '/a.json' }, { path: '/a.konai', key: 3 }, { path: 'C:\\x\\b.konai', key: 'c:\\x\\b.konai' }, { path: '\\\\nas\\s\\c.konai' }, { path: '/a.konai' }] });
  assert.equal(paths(readRecent(text) ?? []), '/a.konai C:\\x\\b.konai \\\\nas\\s\\c.konai');
  assert.equal(readRecent(JSON.stringify({ files: 'abcdefg'.split('').map((n) => f(`/${n}.konai`)) }))?.length, 5);
});

test('files of one name are told apart by as much of the folder as it takes', () => {
  assert.deepEqual(recentLabels(['/w/a.konai', '/w/b.konai']), ['a.konai', 'b.konai']);
  assert.deepEqual(recentLabels(['/w/x/図.konai', '/w/y/図.konai', '/w/b.konai']), ['図.konai — x', '図.konai — y', 'b.konai']);
  assert.deepEqual(recentLabels(['/p/1/x/a.konai', '/p/2/x/a.konai']), ['a.konai — 1/x', 'a.konai — 2/x']);
  assert.deepEqual(recentLabels(['C:\\w\\x\\a.konai', 'C:\\w\\y\\A.konai']), ['a.konai — x', 'A.konai — y']);
  assert.deepEqual(recentLabels(['/a.konai', '/x/a.konai']), ['a.konai — /', 'a.konai — x']);
});

test('long names are shortened, and still differ', () => {
  const [one] = recentLabels([`/w/${'長'.repeat(80)}.konai`]);
  assert.equal([...one].length, 40);
  assert.match(one, /^長+…長+\.konai$/);
  const long = (n: string): string => `/w/${'あ'.repeat(35)}${n}${'い'.repeat(35)}.konai`;
  const [a, b] = recentLabels([long('1'), long('2')]);
  assert.notEqual(a, b);
  const deep = (n: string): string => `/${'お'.repeat(50)}${n}${'お'.repeat(50)}/a.konai`;
  const [c, d] = recentLabels([deep('1'), deep('2')]);
  assert.notEqual(c, d);
  assert.equal(recentLabels(['/w/a\nb\u202e.konai'])[0], 'a b .konai');
});

async function folder(t: { after(fn: () => Promise<void>): void }): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'konai-recent-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('notes made at once are all kept, in their order, and are there at the next start', async (t) => {
  const file = path.join(await folder(t), 'recent.json');
  let changed = 0;
  const recent = createRecent(file, () => { changed++; });
  void recent.add(f('/a.konai')); void recent.add(f('/b.konai')); void recent.add(f('/c.konai')); void recent.remove('/b.konai');
  await recent.settled();
  assert.equal(paths(recent.list()), '/c.konai /a.konai');
  const before = (await fs.stat(file)).mtimeMs, told = changed;
  await recent.add(f('/c.konai'));
  assert.equal((await fs.stat(file)).mtimeMs, before);
  assert.equal(changed, told);
  assert.deepEqual([recent.knows('/b.konai'), recent.knows('/etc/passwd')], [true, false]);
  const next = createRecent(file, () => undefined);
  await next.load();
  assert.equal(paths(next.list()), '/c.konai /a.konai');
  assert.deepEqual(await fs.readdir(path.dirname(file)), ['recent.json']);
});

test('what another konai-draw wrote meanwhile is kept', async (t) => {
  const file = path.join(await folder(t), 'recent.json');
  const one = createRecent(file, () => undefined), two = createRecent(file, () => undefined);
  await one.add(f('/a.konai'));
  await two.add(f('/b.konai'));
  await one.add(f('/c.konai'));
  assert.equal(paths(one.list()), '/c.konai /b.konai /a.konai');
});

test('a damaged file is no list, and is written anew', async (t) => {
  const file = path.join(await folder(t), 'recent.json');
  await fs.writeFile(file, '{"files":[{"pa');
  const recent = createRecent(file, () => undefined);
  await recent.load();
  assert.equal(recent.list().length, 0);
  await recent.add(f('/a.konai'));
  assert.equal(await fs.readFile(file, 'utf8'), recentText([f('/a.konai')]));
});

test('a list that cannot be written throws nothing, and is written once it can be', async (t) => {
  const dir = await folder(t), file = path.join(dir, 'recent.json');
  await fs.mkdir(file);
  const recent = createRecent(file, () => undefined);
  await recent.load();
  await recent.add(f('/a.konai'));
  await recent.add(f('/b.konai'));
  assert.equal(paths(recent.list()), '/b.konai /a.konai');
  assert.deepEqual(await fs.readdir(dir), ['recent.json']);
  await fs.rmdir(file);
  await recent.add(f('/c.konai'));
  assert.equal(paths(readRecent(await fs.readFile(file, 'utf8')) ?? []), '/c.konai /b.konai /a.konai');
});

test('a list that is there and cannot be read is not written over; what was added is put to it once it can be', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async (t) => {
  const file = path.join(await folder(t), 'recent.json'), text = recentText([f('/old.konai')]);
  await fs.writeFile(file, text);
  await fs.chmod(file, 0);
  const recent = createRecent(file, () => undefined);
  await recent.load();
  await recent.add(f('/a.konai'));
  assert.equal(paths(recent.list()), '/a.konai');
  await fs.chmod(file, 0o600);
  assert.equal(await fs.readFile(file, 'utf8'), text);
  await recent.add(f('/b.konai'));
  assert.equal(paths(readRecent(await fs.readFile(file, 'utf8')) ?? []), '/b.konai /a.konai /old.konai');
});

test('a chosen file: there, gone, or its place does not answer — and few such questions are ever put', async () => {
  const fails = (code: string) => (): Promise<never> => Promise.reject(Object.assign(new Error(code), { code }));
  assert.deepEqual(await createLook(async () => '/real/a')('/a'), { look: 'there', real: '/real/a' });
  assert.deepEqual(await createLook(fails('ENOENT'))('/a'), { look: 'gone', real: null });
  assert.deepEqual(await createLook(fails('EACCES'))('/a'), { look: 'there', real: null });
  let put = 0;
  const look = createLook(() => { put++; return new Promise(() => undefined); }, 20);
  assert.deepEqual((await Promise.all(['/a', '/a', '/b', '/c'].map(look))).map((l) => l.look), ['silent', 'silent', 'silent', 'silent']);
  assert.equal(put, 2);
});
