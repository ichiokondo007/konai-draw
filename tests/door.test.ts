// A konai-draw started with a drawing hands it to one that runs (main/door.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { hasDoor, knock, knockToShow, openDoor } from '../src/main/door.ts';
import type { Knock } from '../src/main/door.ts';

const FILE = join(tmpdir(), 'a drawing 図.konai');
function sandbox(run: (top: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-door-'));
    try { await run(top); } finally { rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  };
}
const marks = (dir: string): string[] => readdirSync(dir).filter((name) => /^door\.[0-9a-f]{12}$/.test(name));
/** An app over `dir`: what was asked of it, and its door. `has`: it has that drawing open. */
async function appOver(dir: string, o: { has?: string; first?: boolean } = {}) {
  const asked: Knock[] = [];
  const door = await openDoor(dir, async (k) => {
    asked.push(k);
    return { has: k.file === o.has, first: o.first === true, taken: k.take && k.file !== o.has };
  });
  assert.ok(door, 'a door could be made');
  return { asked, door };
}

test('with no konai-draw running, nobody takes the drawing', sandbox(async (top) => {
  assert.equal(await knock(top, FILE), null);
  assert.equal(await knock(join(top, 'no such folder'), FILE), null);
}));

test('the app that runs is asked whether it has the drawing, then to take it — the path as it was given', sandbox(async (top) => {
  const app = await appOver(top, { first: true });
  assert.equal(marks(top).length, 1);
  assert.equal(await knock(top, FILE), 'taken');
  assert.deepEqual(app.asked, [{ file: FILE, take: false }, { file: FILE, take: true }]);
  app.door.close();
  assert.deepEqual(marks(top), []);
  assert.equal(await knock(top, FILE), null);
}));

test('the app that has the drawing open is not asked to take it, and no other is', sandbox(async (top) => {
  const first = await appOver(top, { first: true }), second = await appOver(top, { has: FILE });
  assert.equal(await knock(top, FILE), 'shown');
  assert.ok(!first.asked.some((k) => k.take) && !second.asked.some((k) => k.take));
  assert.deepEqual(second.asked, [{ file: FILE, take: false }]);
  first.door.close();
  second.door.close();
}));

test('of two apps, the first over the data folder takes a drawing neither has', sandbox(async (top) => {
  // (Whichever door is found first in the folder: tried a few times, the doors' names being random.)
  for (let i = 0; i < 4; i++) {
    const second = await appOver(top), first = await appOver(top, { first: true });
    assert.equal(await knock(top, FILE), 'taken');
    assert.ok(first.asked.some((k) => k.take), 'the first was asked to take it');
    assert.ok(!second.asked.some((k) => k.take), 'the second was not');
    first.door.close();
    second.door.close();
  }
}));

test('drawings named beside the one handed over: the app is told how many are not opened', sandbox(async (top) => {
  const app = await appOver(top, { first: true });
  assert.equal(await knock(top, FILE, 5000, 2), 'taken');
  assert.deepEqual(app.asked, [{ file: FILE, take: false, more: 2 }, { file: FILE, take: true, more: 2 }]);
  app.door.close();
  // The app that has the drawing open is told too (it is not asked to take it).
  const has = await appOver(top, { has: FILE });
  assert.equal(await knock(top, FILE, 5000, 1), 'shown');
  assert.deepEqual(has.asked, [{ file: FILE, take: false, more: 1 }]);
  has.door.close();
}));

test('started with no drawing: the app that runs is asked to come to the front, and for nothing else', sandbox(async (top) => {
  assert.equal(await knockToShow(top), null, 'no konai-draw runs');
  const asked: Knock[] = [];
  let closing = false;
  const door = await openDoor(top, async (k) => {
    asked.push(k);
    return k.show ? { has: false, first: true, taken: false, shown: !closing } : { has: false, first: true, taken: k.take };
  });
  assert.ok(door);
  assert.equal(await knockToShow(top), 'shown');
  // (Never to take anything: the data folder stands where a drawing's path would.)
  assert.deepEqual(asked, [{ file: resolve(top), take: false, show: true }]);
  // Its window is being closed: it does not come to the front, and the start is not told that it did.
  closing = true;
  assert.equal(await knockToShow(top), null);
  door.close();
  assert.equal(await knockToShow(top), null);
}));

test('an app of 0.9.6 knows no such knock: it answers as to a drawing it has not got open, and stays where it is', sandbox(async (top) => {
  // (As 0.9.6 answers: has, first, taken — nothing of `shown`.)
  const old = await appOver(top, { first: true });
  assert.equal(await knockToShow(top), 'old');
  assert.ok(!old.asked.some((k) => k.take), 'it is not asked to take anything');
  // Beside one that knows it, that one comes to the front.
  const door = await openDoor(top, async (k) => ({ has: false, first: false, taken: false, ...(k.show ? { shown: true } : {}) }));
  assert.ok(door);
  assert.equal(await knockToShow(top), 'shown');
  door.close();
  old.door.close();
}));

test('an app that never answers is not shown, and does not hold the start up for ever; a door left by an app that was killed is taken away', sandbox(async (top) => {
  const door = await openDoor(top, () => new Promise(() => undefined));
  assert.ok(door);
  const from = Date.now();
  assert.equal(await knockToShow(top, 300), null);
  assert.ok(Date.now() - from < 5000);
  assert.equal(marks(top).length, 1);
  door.close();
  writeFileSync(join(top, 'door.0123456789ab'), process.platform === 'win32' ? 'pipe' : 'data');
  assert.equal(await knockToShow(top), null);
  assert.deepEqual(marks(top), []);
}));

test('with the first gone, an app that still runs takes the drawing', sandbox(async (top) => {
  const second = await appOver(top);
  assert.equal(await knock(top, FILE), 'taken');
  second.door.close();
}));

test('a door left by an app that was killed is taken away, and the drawing goes to the one that runs', sandbox(async (top) => {
  // What a killed app leaves: its mark, and (where doors are socket files) the file nobody listens at.
  const where = process.platform === 'win32' ? 'pipe' : 'data';
  writeFileSync(join(top, 'door.0123456789ab'), where);
  if (where === 'data') {
    const dead = net.createServer();
    await new Promise<void>((r) => { dead.listen(join(top, 'door.0123456789ab.sock'), r); });
    // (Closed without the file being taken away, as a kill leaves it.)
    dead.unref();
    const file = join(top, 'door.0123456789ab.sock');
    await new Promise<void>((r) => { dead.close(() => r()); });
    writeFileSync(file, '');
  }
  assert.equal(await knock(top, FILE), null);
  assert.deepEqual(marks(top), []);
  assert.ok(!existsSync(join(top, 'door.0123456789ab.sock')));
  writeFileSync(join(top, 'door.0123456789ab'), where);
  const app = await appOver(top, { first: true });
  assert.equal(await knock(top, FILE), 'taken');
  assert.equal(marks(top).length, 1);
  app.door.close();
}));

test('an app that starts takes away the doors left by apps that were killed, and no door of an app that runs', sandbox(async (top) => {
  const where = process.platform === 'win32' ? 'pipe' : 'data';
  writeFileSync(join(top, 'door.0123456789ab'), where);
  if (where === 'data') writeFileSync(join(top, 'door.0123456789ab.sock'), '');
  const one = await appOver(top, { first: true });
  for (let i = 0; i < 50 && marks(top).length > 1; i++) await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(marks(top).length, 1);
  assert.ok(!existsSync(join(top, 'door.0123456789ab.sock')));
  const two = await appOver(top);
  await new Promise((r) => { setTimeout(r, 300); });
  assert.equal(marks(top).length, 2, 'the door of the app that runs is left');
  assert.equal(await knock(top, FILE), 'taken');
  one.door.close();
  two.door.close();
}));

test('an app that lets the knock in and never answers does not hold the start up for ever', sandbox(async (top) => {
  const door = await openDoor(top, () => new Promise(() => undefined));
  assert.ok(door);
  const from = Date.now();
  assert.equal(await knock(top, FILE, 300), null);
  assert.ok(Date.now() - from < 5000);
  // Its mark stays: the app is there.
  assert.equal(marks(top).length, 1);
  door.close();
}));

test('what is no request is not answered; a mark that says nothing known is passed by', sandbox(async (top) => {
  let asked = 0;
  const door = await openDoor(top, async () => { asked++; return { has: false, first: true, taken: true }; });
  assert.ok(door);
  writeFileSync(join(top, 'door.ffffffffffff'), '/somewhere/else');
  // A path that is not whole is no drawing to open.
  assert.equal(await knock(top, 'relative.konai', 500), null);
  assert.equal(asked, 0);
  assert.equal(await knock(top, FILE), 'taken');
  assert.ok(existsSync(join(top, 'door.ffffffffffff')), 'a mark that is not understood is left alone');
  door.close();
}));

test('a line that never ends is cut off, and not answered', sandbox(async (top) => {
  let asked = 0;
  const door = await openDoor(top, async () => { asked++; return { has: false, first: true, taken: true }; });
  assert.ok(door);
  const id = /^door\.([0-9a-f]{12})$/.exec(marks(top)[0])?.[1] ?? '';
  const tag = createHash('sha256').update(process.platform === 'win32' ? resolve(top).toLowerCase() : resolve(top)).digest('hex').slice(0, 16);
  const at = process.platform === 'win32' ? `\\\\.\\pipe\\konai-draw-door-${tag}-${id}` : join(top, `door.${id}.sock`);
  const cut = await new Promise<boolean>((done) => {
    const socket = net.connect(at);
    const timer = setTimeout(() => { socket.destroy(); done(false); }, 5000);
    socket.on('error', () => undefined);
    socket.on('close', () => { clearTimeout(timer); done(true); });
    // (No end of line, and the connection is kept open: only the door can end it.)
    socket.on('connect', () => { for (let i = 0; i < 4; i++) socket.write('x'.repeat(50000)); });
  });
  assert.ok(cut, 'the door ended the connection');
  assert.equal(asked, 0);
  assert.equal(await knock(top, FILE), 'taken');
  door.close();
}));

/** Where the one door over `top` is listened at (its mark lies in `top`). */
function addressIn(top: string): string {
  const id = /^door\.([0-9a-f]{12})$/.exec(marks(top)[0])?.[1] ?? '';
  const tag = createHash('sha256').update(process.platform === 'win32' ? resolve(top).toLowerCase() : resolve(top)).digest('hex').slice(0, 16);
  return process.platform === 'win32' ? `\\\\.\\pipe\\konai-draw-door-${tag}-${id}` : join(top, `door.${id}.sock`);
}
/** One line said at the door `at`, as it is: over when the door has answered (or ended the connection). */
const say = (at: string, line: string): Promise<void> => new Promise((done) => {
  const socket = net.connect(at);
  const timer = setTimeout(() => { socket.destroy(); done(); }, 5000);
  socket.on('error', () => undefined);
  socket.on('close', () => { clearTimeout(timer); done(); });
  socket.on('data', () => socket.destroy());
  socket.on('connect', () => { socket.write(`${line}\n`); });
});

test('how many more drawings were named is taken only as a count: a whole number above 0, and no more than 999', sandbox(async (top) => {
  const app = await appOver(top, { first: true });
  const at = addressIn(top);
  // What is no count says nothing: the app tells the person nothing of other drawings.
  for (const more of [-1, 0, 1.5, '3', null, true, [2], { n: 2 }]) {
    app.asked.length = 0;
    await say(at, JSON.stringify({ file: FILE, take: true, more }));
    assert.deepEqual(app.asked, [{ file: FILE, take: true }], `more: ${JSON.stringify(more)}`);
  }
  // (1e400 is no number in JSON's reading at all: Infinity.)
  app.asked.length = 0;
  await say(at, `{"file":${JSON.stringify(FILE)},"take":true,"more":1e400}`);
  assert.deepEqual(app.asked, [{ file: FILE, take: true }]);
  // A count is handed on; one beyond all sense is cut down.
  for (const [more, told] of [[1, 1], [3, 3], [999, 999], [1000, 999], [1e12, 999]]) {
    app.asked.length = 0;
    await say(at, JSON.stringify({ file: FILE, take: true, more }));
    assert.deepEqual(app.asked, [{ file: FILE, take: true, more: told }], `more: ${more}`);
  }
  // Asked to come to the front, nothing of drawings is taken at all.
  app.asked.length = 0;
  await say(at, JSON.stringify({ file: FILE, take: true, more: 4, show: true }));
  assert.deepEqual(app.asked, [{ file: FILE, take: false, show: true }]);
  app.door.close();
}));

/** `run` with `dir` (made here) for the temporary folder, as the system names it to this process. */
async function withTmp(dir: string, run: () => Promise<void>): Promise<void> {
  const before = process.env.TMPDIR;
  mkdirSync(dir, { recursive: true });
  process.env.TMPDIR = dir;
  try { await run(); } finally {
    if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
  }
}
/** A folder with a short path (a socket fits into a folder in it), removed after `run`. Not on Windows. */
function shortSandbox(run: (top: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync('/tmp/kd-');
    try { await run(top); } finally { rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  };
}
const besideOf = (tmp: string, userData: string): string => join(tmp, `konai-${createHash('sha256').update(resolve(userData)).digest('hex').slice(0, 12)}`);
/** (Whoever may write anywhere — root — is kept out by no folder's rights: nothing to check.) */
const NO_RIGHTS = process.platform === 'win32' || process.getuid?.() === 0;

test('a data folder that cannot be written: the app has a door all the same, marked beside the temporary files — it is not taken for an app without one', { skip: NO_RIGHTS }, shortSandbox(async (top) => {
  const data = join(top, 'data'), tmp = join(top, 't');
  mkdirSync(data);
  chmodSync(data, 0o555);
  try {
    await withTmp(tmp, async () => {
      assert.equal(hasDoor(data), false);
      const app = await appOver(data, { first: true });
      assert.deepEqual(readdirSync(data), [], 'nothing could be written into the data folder');
      assert.equal(marks(besideOf(tmp, data)).length, 1, 'its mark lies beside its socket');
      assert.equal(hasDoor(data), true);
      assert.equal(await knock(data, FILE), 'taken');
      assert.equal(await knockToShow(data), 'old', '(this app answers as one that knows no such knock: it was asked)');
      assert.ok(app.asked.some((k) => k.show));
      app.door.close();
      assert.equal(hasDoor(data), false);
      assert.equal(existsSync(besideOf(tmp, data)), false, 'the folder made for it is taken away');
      // The door of an app over that folder that was killed: taken away by whoever knocks.
      mkdirSync(besideOf(tmp, data), { mode: 0o700 });
      writeFileSync(join(besideOf(tmp, data), 'door.0123456789ab'), 'tmp');
      assert.equal(hasDoor(data), true);
      assert.equal(await knock(data, FILE), null);
      assert.equal(hasDoor(data), false);
    });
  } finally {
    chmodSync(data, 0o755);
  }
}));

test('a folder beside the temporary files that others can write into: no door is made there, and none that is marked there is knocked at', { skip: process.platform === 'win32' }, shortSandbox(async (top) => {
  // (A data folder whose path is too long for a socket: its door lies beside the temporary files.)
  const data = join(top, 'x'.repeat(60), 'y'.repeat(60)), tmp = join(top, 't');
  mkdirSync(data, { recursive: true });
  await withTmp(tmp, async () => {
    const beside = besideOf(tmp, data);
    mkdirSync(beside);
    chmodSync(beside, 0o777);
    assert.equal(await openDoor(data, async () => ({ has: false, first: true, taken: true })), null);
    assert.deepEqual(readdirSync(beside), []);
    // Somebody listens there, where a mark says a door is: not asked — what a start says is said to a konai-draw of this user's alone.
    let asked = 0;
    const other = net.createServer((socket) => { asked++; socket.on('error', () => undefined); socket.resume(); socket.end(`${JSON.stringify({ has: true, first: true, taken: true, shown: true })}\n`); });
    await new Promise<void>((r) => { other.listen(join(beside, 'door.0123456789ab.sock'), r); });
    try {
      for (const dir of [data, beside]) {
        writeFileSync(join(dir, 'door.0123456789ab'), 'tmp');
        assert.equal(hasDoor(data), false);
        assert.equal(await knock(data, FILE), null);
        assert.equal(await knockToShow(data), null);
      }
      assert.equal(asked, 0);
      // (The same, in a folder of this user's own: that is a door.)
      chmodSync(beside, 0o700);
      assert.equal(hasDoor(data), true);
      assert.equal(await knock(data, FILE), 'shown');
      assert.ok(asked > 0);
    } finally {
      await new Promise<void>((r) => { other.close(() => r()); });
    }
  });
}));

test('a data folder whose path is too long for a socket: the door is made beside the temporary files', { skip: process.platform === 'win32' }, sandbox(async (top) => {
  const deep = join(top, 'x'.repeat(60), 'y'.repeat(60));
  mkdirSync(deep, { recursive: true });
  const app = await appOver(deep, { first: true });
  assert.equal(await knock(deep, FILE), 'taken');
  app.door.close();
  assert.deepEqual(readdirSync(deep), []);
}));

test('whether any app says it listens over a data folder', sandbox(async (top) => {
  assert.equal(hasDoor(join(top, 'no such folder')), false);
  assert.equal(hasDoor(top), false);
  const app = await appOver(top);
  assert.equal(hasDoor(top), true);
  app.door.close();
  assert.equal(hasDoor(top), false);
  // What is no door's mark (the first app's own mark, any other file) is none.
  writeFileSync(join(top, 'instance.first'), 'instance.0123456789ab.sock');
  writeFileSync(join(top, 'door.txt'), 'data');
  assert.equal(hasDoor(top), false);
}));
