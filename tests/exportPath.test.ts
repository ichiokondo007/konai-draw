// Where the save dialog of an export starts (main/exportPath.ts), and that the app asks it: a saved drawing's
// PNG and SVG are offered in the drawing's folder under the drawing's name, not in the home folder as 無題.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { exportStart } from '../src/main/exportPath.ts';

const file = path.join(path.sep, 'work', 'figs', 'hand.konai');

test('a saved drawing is offered in its folder, under its name', () => {
  assert.equal(exportStart(file, true, null, 'png'), path.join(path.sep, 'work', 'figs', 'hand.png'));
  assert.equal(exportStart(file, true, null, 'svg'), path.join(path.sep, 'work', 'figs', 'hand.svg'));
  // Only the last extension is the drawing's; a name with none is taken whole.
  assert.equal(exportStart(path.join(path.sep, 'work', '設計.v2.konai'), true, null, 'png'), path.join(path.sep, 'work', '設計.v2.png'));
  assert.equal(exportStart(path.join(path.sep, 'work', 'plain'), true, null, 'svg'), path.join(path.sep, 'work', 'plain.svg'));
});

test('a drawing never saved starts as before: 無題, with no folder', () => {
  assert.equal(exportStart(null, false, null, 'png'), '無題.png');
  assert.equal(exportStart(null, false, null, 'svg'), '無題.svg');
  assert.equal(exportStart(null, false, '選択範囲.png', 'png'), '選択範囲.png');
});

test('a name the page gives is kept; only the folder is the drawing\'s', () => {
  assert.equal(exportStart(file, true, '選択範囲.png', 'png'), path.join(path.sep, 'work', 'figs', '選択範囲.png'));
});

test('a folder that is gone is not offered: the name alone, so the dialog still opens somewhere', () => {
  assert.equal(exportStart(file, false, null, 'png'), 'hand.png');
  assert.equal(exportStart(file, false, '選択範囲.png', 'png'), '選択範囲.png');
});

// The wiring, read from the source (main.ts runs only inside Electron; the smoke's usability step runs it).
test('the app starts both exports from a file it approved, and the page says which file its drawing is', () => {
  const main = readFileSync(new URL('../src/main/main.ts', import.meta.url), 'utf8');
  const handler = (channel: string): string => main.slice(main.indexOf(`ipcMain.handle('${channel}'`)).split('\n});')[0]!;
  for (const channel of ['export-png', 'export-svg']) assert.match(handler(channel), /await exportDialog\(of, /, channel);
  const dialog = main.slice(main.indexOf('async function exportDialog('), main.indexOf("ipcMain.handle('export-png'"));
  assert.match(dialog, /approvedPaths\.has\(of\) \? of : null/);
  assert.match(dialog, /exportStart\(file, folderThere, name, ext\)/);
  assert.match(dialog, /'showOverwriteConfirmation'/);
  const page = readFileSync(new URL('../src/editor/files.ts', import.meta.url), 'utf8');
  assert.equal(page.match(/api\.exportPng\([^)]*, state\.filePath\)/g)?.length, 2);
  assert.equal(page.match(/api\.exportSvg\([^)]*, state\.filePath\)/g)?.length, 1);
});
