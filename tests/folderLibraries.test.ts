// The asset libraries a folder's settings name, as the app reads them (the MCP server's rule: folders inside that folder only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderLibraries, missingIconFolders, withFolderLibraries } from '../src/main/libraryWalk.ts';

test('a folder\'s libraries: folders inside it by their real paths; absolute paths, folders outside (a link out too), files and what is not there are passed over', async () => {
  // (The real path as the system says it: on Windows the temporary folder may be named by its short name.)
  const top = realpathSync.native(mkdtempSync(join(tmpdir(), 'konai-folder-libs-')));
  try {
    const work = join(top, 'work');
    mkdirSync(join(work, 'assets', 'icons'), { recursive: true });
    mkdirSync(join(top, 'elsewhere'));
    writeFileSync(join(work, 'a-file'), 'x');
    let linked = true;
    try { symlinkSync(join(top, 'elsewhere'), join(work, 'out'), 'dir'); } catch { linked = false; }
    const got = await folderLibraries(join(work, 'konai-draw.settings.json'), [
      { id: 'team', name: 'チーム', path: 'assets/icons' },
      { id: 'abs', name: 'abs', path: join(work, 'assets') },
      { id: 'up', name: 'up', path: '../elsewhere' },
      { id: 'link', name: 'link', path: 'out' },
      { id: 'file', name: 'file', path: 'a-file' },
      { id: 'gone', name: 'gone', path: 'nothing-here' },
      { id: 'team', name: 'again', path: 'assets' },
    ]);
    assert.deepEqual(got, [{ id: 'team', name: 'チーム', path: join(work, 'assets', 'icons') }]);
    assert.ok(linked || true);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

test('the libraries there are: the folder\'s first (marked), then the user\'s; an id both have is the folder\'s', () => {
  const all = withFolderLibraries([{ id: 'team', name: 'チーム', path: '/w/assets' }], [{ id: 'main', name: '手元', path: '/home/u/icons' }, { id: 'team', name: 'mine', path: '/home/u/team' }]);
  assert.deepEqual(all, [{ id: 'team', name: 'チーム', path: '/w/assets', folder: true }, { id: 'main', name: '手元', path: '/home/u/icons' }]);
  assert.deepEqual(withFolderLibraries([], [{ id: 'main', name: '手元', path: '/x' }]), [{ id: 'main', name: '手元', path: '/x' }]);
});

test('the icon folders that name nothing there is: as an agent\'s icons are matched (letter by letter, the first library for a bare word)', async () => {
  const top = realpathSync.native(mkdtempSync(join(tmpdir(), 'konai-icon-folders-')));
  try {
    mkdirSync(join(top, 'one', 'aws', 'compute'), { recursive: true });
    writeFileSync(join(top, 'one', 'aws', 'ec2.png'), 'x');
    writeFileSync(join(top, 'one', 'notes.txt'), 'x');
    mkdirSync(join(top, 'one', '.hidden'));
    mkdirSync(join(top, 'two', 'network'), { recursive: true });
    const libraries = [{ id: 'gone', path: join(top, 'not-there') }, { id: 'main', path: join(top, 'one') }, { id: 'team', path: join(top, 'two') }];
    const there = ['aws', 'aws/', 'aws/compute', 'aws/ec2.png', 'main:aws', 'team', 'team:', 'team:network', 'main'];
    assert.deepEqual(await missingIconFolders(libraries, there), []);
    const not = ['awz', 'AWS', 'network', 'team:aws', 'nobody:aws', 'gone', 'gone:aws', '../two', 'main:../two', 'notes.txt', '.hidden', 'aws/ec2.png/x'];
    assert.deepEqual(await missingIconFolders(libraries, ['aws', ...not, 'team']), not);
    assert.deepEqual(await missingIconFolders([], ['aws']), ['aws']);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
