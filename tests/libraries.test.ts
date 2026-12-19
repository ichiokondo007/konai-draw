// Several asset libraries, the star, the order icons are listed in: the pure parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  changeItemMeta, cleanItemInput, emptyLibraryMeta, iconIdOf, inIconFolders, itemMeta, libraryIdFrom, namedIcons, rankIcons, splitIconId, updateLibraryItem,
} from '../src/core/library.ts';
import type { LibraryImage } from '../src/core/library.ts';
import { effectiveLibraries } from '../src/core/settings.ts';

const img = (path: string, tags: string[] = [], more: Partial<LibraryImage> = {}): LibraryImage => ({
  name: path.split('/').pop() ?? path, path, folder: path.split('/').slice(0, -1).join('/'), mimeType: 'image/png', size: 1, description: '', tags, ...more,
});

test('the star is kept in the folder\'s file beside the description and tags; other fields stay', () => {
  let meta = updateLibraryItem({ ...emptyLibraryMeta(), items: { 'a.png': { description: 'x', tags: ['t'], mine: 1 } } }, 'a.png', { description: 'x', tags: ['t'], favorite: true });
  assert.deepEqual(meta.items, { 'a.png': { mine: 1, description: 'x', tags: ['t'], favorite: true } });
  assert.deepEqual(itemMeta(meta, 'a.png'), { description: 'x', tags: ['t'], favorite: true });
  // An edit that says nothing of the star leaves it; false takes it away.
  meta = updateLibraryItem(meta, 'a.png', { description: 'y', tags: [] });
  assert.deepEqual(meta.items, { 'a.png': { mine: 1, favorite: true, description: 'y' } });
  meta = updateLibraryItem(meta, 'a.png', { description: 'y', tags: [], favorite: false });
  assert.deepEqual(meta.items, { 'a.png': { mine: 1, description: 'y' } });
  assert.equal(itemMeta(meta, 'a.png').favorite, undefined);
  assert.deepEqual(cleanItemInput({ description: ' d ', tags: ['a'], favorite: true }), { description: 'd', tags: ['a'], favorite: true });
  assert.deepEqual(cleanItemInput({ description: '', tags: [] }), { description: '', tags: [] });
  assert.equal(cleanItemInput({ description: '', tags: [], favorite: 'yes' }), null);
});

test('tags and the star changed on several pictures at once: each keeps what is its own', () => {
  const item = { description: 'd', tags: ['a', 'b'], favorite: false };
  assert.deepEqual(changeItemMeta(item, { addTags: ['b', 'c'] }), { description: 'd', tags: ['a', 'b', 'c'], favorite: false });
  assert.deepEqual(changeItemMeta(item, { removeTags: ['a'], favorite: true }), { description: 'd', tags: ['b'], favorite: true });
  assert.deepEqual(changeItemMeta(item, {}), item);
});

test('an icon\'s id names its library before a colon; without one it is the first library\'s', () => {
  const ids = ['main', 'team'];
  assert.deepEqual(splitIconId('team:network/router.png', ids), { library: 'team', path: 'network/router.png' });
  assert.deepEqual(splitIconId('aws/ec2.png', ids), { library: 'main', path: 'aws/ec2.png' });
  assert.deepEqual(splitIconId('main:aws/ec2.png', ids), { library: 'main', path: 'aws/ec2.png' });
  // A prefix that is no library is no id.
  assert.equal(splitIconId('other:a.png', ids), null);
  assert.equal(splitIconId('a.png', []), null);
  assert.equal(iconIdOf('main', 'aws/ec2.png', 'main'), 'aws/ec2.png');
  assert.equal(iconIdOf('team', 'network/router.png', 'main'), 'team:network/router.png');
});

test('a library\'s id is made from its name, and never one that is taken', () => {
  assert.equal(libraryIdFrom('AWS Icons', []), 'aws-icons');
  assert.equal(libraryIdFrom('社内の素材', []), 'library');
  assert.equal(libraryIdFrom('社内の素材', ['library']), 'library-2');
  assert.equal(libraryIdFrom('team', ['team', 'team-2']), 'team-3');
});

test('the single folder of before is the first library; libraries listed in the settings come as they are', () => {
  assert.deepEqual(effectiveLibraries([], '/home/me/icons'), [{ id: 'main', name: 'icons', path: '/home/me/icons' }]);
  assert.deepEqual(effectiveLibraries([], null), []);
  const listed = [{ id: 'team', name: 'チーム', path: '/t' }];
  assert.deepEqual(effectiveLibraries(listed, '/home/me/icons'), listed);
});

test('icons are listed: a tag that is the very word first, then a name with it, then starred ones, then the rest', () => {
  const images = [
    img('misc/note-about-database.png', [], { description: 'a database of notes' }),
    img('starred/db-cluster.png', ['storage'], { description: 'database cluster', favorite: true }),
    img('names/database.png'),
    img('tags/cylinder.png', ['database', 'データベース']),
    img('other/cat.png', ['animal']),
  ];
  assert.deepEqual(rankIcons(images, 'database').map((i) => i.path), ['tags/cylinder.png', 'names/database.png', 'misc/note-about-database.png', 'starred/db-cluster.png']);
  // Japanese words and width are folded; several words must all be there.
  assert.deepEqual(rankIcons(images, 'データベース').map((i) => i.path), ['tags/cylinder.png']);
  assert.deepEqual(rankIcons(images, 'ＤＡＴＡＢＡＳＥ cluster').map((i) => i.path), ['starred/db-cluster.png']);
  // Nothing asked: everything, the starred first.
  assert.deepEqual(rankIcons(images, '').map((i) => i.path)[0], 'starred/db-cluster.png');
  assert.equal(rankIcons(images, '', 'animal').length, 1);
});

test('an icon named by a tag or its name instead of an id: the one that is it; of several the starred one; else all, to be told apart', () => {
  const images = [img('a/server.png'), img('b/box.png', ['server', 'サーバー'], { favorite: true }), img('c/database.svg', ['db']), img('d/db.png'), img('e/queue.png', ['mq']), img('f/queue.png', ['mq'], { favorite: true }), img('g/bus.png', ['mq'], { favorite: true })];
  const paths = (word: string) => namedIcons(images, word).map((i) => i.path);
  assert.deepEqual(paths('サーバー'), ['b/box.png']);
  assert.deepEqual(paths('server'), ['b/box.png'], 'two are called server: the starred one');
  assert.deepEqual(paths('Database'), ['c/database.svg']);
  assert.deepEqual(paths('db'), ['c/database.svg', 'd/db.png'], 'two, none starred: both');
  assert.deepEqual(paths('mq'), ['e/queue.png', 'f/queue.png', 'g/bus.png'], 'two starred: all');
  assert.deepEqual(paths('serv'), []);
});

test('the folders an agent may take icons from: prefixes of ids; none listed means all', () => {
  assert.equal(inIconFolders('aws/ec2.png', [], 'main'), true);
  assert.equal(inIconFolders('aws/ec2.png', ['aws'], 'main'), true);
  assert.equal(inIconFolders('awsome/x.png', ['aws'], 'main'), false);
  assert.equal(inIconFolders('aws/ec2.png', ['main:aws/'], 'main'), true);
  assert.equal(inIconFolders('team:network/router.png', ['team:network'], 'main'), true);
  assert.equal(inIconFolders('team:other/router.png', ['team:network', 'aws'], 'main'), false);
  assert.equal(inIconFolders('team:other/router.png', ['team:'], 'main'), true);
  assert.equal(inIconFolders('team:other/router.png', ['team'], 'main'), true);
});
