// A drawing named when konai-draw is started, as a path or as a file: URL (main/startFile.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathOfArgument } from '../src/main/startFile.ts';

test('a path stays as it was written', () => {
  for (const windows of [false, true]) {
    assert.equal(pathOfArgument('a.konai', windows), 'a.konai');
    assert.equal(pathOfArgument('図 1.konai', windows), '図 1.konai');
    assert.equal(pathOfArgument('/home/me/100%E5.konai', windows), '/home/me/100%E5.konai');
  }
  assert.equal(pathOfArgument('C:\\Users\\me\\図 1.konai', true), 'C:\\Users\\me\\図 1.konai');
  assert.equal(pathOfArgument('C:/Users/me/a.konai', true), 'C:/Users/me/a.konai');
  // (A drive and two slashes is a path, no URL.)
  assert.equal(pathOfArgument('C://Users/me/a.konai', true), 'C://Users/me/a.konai');
  assert.equal(pathOfArgument('\\\\server\\share\\a.konai', true), '\\\\server\\share\\a.konai');
});

test('a file: URL is the file it names: what is written with % is put back, spaces and Japanese too', () => {
  assert.equal(pathOfArgument('file:///home/me/%E5%9B%B3%201.konai', false), '/home/me/図 1.konai');
  assert.equal(pathOfArgument('file:///home/me/図 1.konai', false), '/home/me/図 1.konai');
  assert.equal(pathOfArgument('file:///home/me/a%20b%23c%25d.konai', false), '/home/me/a b#c%d.konai');
  assert.equal(pathOfArgument('FILE:///home/me/a.konai', false), '/home/me/a.konai');
  assert.equal(pathOfArgument('file://localhost/home/me/a.konai', false), '/home/me/a.konai');
  assert.equal(pathOfArgument('file:/home/me/a.konai', false), '/home/me/a.konai');
});

test('on Windows: file:///C:/… is a path on that drive, file://server/… a shared folder', () => {
  assert.equal(pathOfArgument('file:///C:/Users/me/%E5%9B%B3%201.konai', true), 'C:\\Users\\me\\図 1.konai');
  assert.equal(pathOfArgument('file:///c:/a%20b.konai', true), 'c:\\a b.konai');
  assert.equal(pathOfArgument('file://server/share/a.konai', true), '\\\\server\\share\\a.konai');
});

test('a URL that names no file of this computer is none (the person is told: not taken for a path)', () => {
  for (const windows of [false, true]) {
    assert.equal(pathOfArgument('smb://server/share/a.konai', windows), null);
    assert.equal(pathOfArgument('https://example.com/a.konai', windows), null);
    assert.equal(pathOfArgument('sftp://me@host/home/me/a.konai', windows), null);
    // (A slash written with %: no name of a file has one.)
    assert.equal(pathOfArgument('file:///home/me/a%2Fb.konai', windows), null);
    assert.equal(pathOfArgument('file:///home/me/a%zz.konai', windows), null);
    assert.equal(pathOfArgument('file:a.konai', windows), null);
  }
  // Another computer's file, where those are not reached by a path.
  assert.equal(pathOfArgument('file://server/share/a.konai', false), null);
  // No drive said.
  assert.equal(pathOfArgument('file:///Users/me/a.konai', true), null);
});
