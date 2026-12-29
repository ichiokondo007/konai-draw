// Where the save dialog of an export starts (main/exportPath.ts): a saved drawing's PNG and SVG are offered in the
// drawing's folder under the drawing's name, not in the home folder as 無題. (That the app asks it: the smoke's
// usability step.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { FOLDER_ANSWER_MS, createFolderProbe, exportStart, saveAsStart, settleTarget, withExtension } from '../src/main/exportPath.ts';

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

test('the drawing\'s own file is never the name offered: a drawing saved as x.png or x.svg', () => {
  assert.equal(exportStart(path.join(path.sep, 'work', 'x.png'), true, null, 'png'), path.join(path.sep, 'work', 'x.png.png'));
  assert.equal(exportStart(path.join(path.sep, 'work', 'X.PNG'), true, null, 'png'), path.join(path.sep, 'work', 'X.PNG.png'));
  assert.equal(exportStart(path.join(path.sep, 'work', 'hand.svg'), true, null, 'svg'), path.join(path.sep, 'work', 'hand.svg.svg'));
  assert.equal(exportStart(path.join(path.sep, 'work', '選択範囲.png'), false, '選択範囲.png', 'png'), '選択範囲.png.png');
  // The other kind's name is another file: offered as it is.
  assert.equal(exportStart(path.join(path.sep, 'work', 'x.png'), true, null, 'svg'), path.join(path.sep, 'work', 'x.svg'));
});

// 名前を付けて保存 (saveAsStart): the same start, offering the drawing's own file.
test('save as: a saved drawing is offered as its own file — its folder, its name', () => {
  assert.equal(saveAsStart(file, true), file);
  // The name is the file's as it is, whatever its extension (or none).
  assert.equal(saveAsStart(path.join(path.sep, 'work', '設計.v2.konai'), true), path.join(path.sep, 'work', '設計.v2.konai'));
  assert.equal(saveAsStart(path.join(path.sep, 'work', 'plain'), true), path.join(path.sep, 'work', 'plain'));
});

test('save as: a drawing never saved starts as before: 無題.konai, with no folder', () => {
  assert.equal(saveAsStart(null, false), '無題.konai');
  assert.equal(saveAsStart(null, true), '無題.konai');
  // A draft is offered under its own name (the one its card has in the list of drafts).
  assert.equal(saveAsStart(null, false, '無題 2'), '無題 2.konai');
  assert.equal(saveAsStart(null, true, 'a（保存されなかった変更）'), 'a（保存されなかった変更）.konai');
  // (A file's drawing is offered as its file, whatever name is given beside.)
  assert.equal(saveAsStart(path.join(path.sep, 'work', 'hand.konai'), true, '無題 2'), path.join(path.sep, 'work', 'hand.konai'));
});

test('save as: a folder that is gone is not offered: the drawing\'s name alone', () => {
  assert.equal(saveAsStart(file, false), 'hand.konai');
});

// The folder asked whether it is there (createFolderProbe). `never` is a folder that gives no answer, ever.
const never = (): Promise<boolean> => new Promise(() => undefined);

test('a folder that answers is taken at its word; one that cannot be looked at is not there', async () => {
  const asked: string[] = [];
  const probe = createFolderProbe(async (dir) => { asked.push(dir); if (dir === 'broken') throw new Error('EACCES'); return dir === 'there'; }, 200);
  assert.equal(await probe('there'), true);
  assert.equal(await probe('gone'), false);
  assert.equal(await probe('broken'), false);
  assert.equal(await probe('there'), true);
  assert.deepEqual(asked, ['there', 'gone', 'broken', 'there']);
});

test('a folder that never answers counts as not there after the wait — the dialog is not held up', async () => {
  const probe = createFolderProbe(never, 50);
  const from = Date.now();
  assert.equal(await probe('quiet'), false);
  assert.ok(Date.now() - from < 1000, `${Date.now() - from} ms`);
  assert.ok(FOLDER_ANSWER_MS <= 1000);
});

test('while one question is unanswered no other is put, however often and of whatever folder', async () => {
  let questions = 0;
  let answer: (there: boolean) => void = () => undefined;
  const probe = createFolderProbe((dir) => { questions++; return dir === 'quiet' ? new Promise((done) => { answer = done; }) : Promise.resolve(true); }, 30);
  for (let i = 0; i < 5; i++) assert.equal(await probe('quiet'), false);
  // Another folder, a good one: not asked either (one thread lost at most), so not offered.
  assert.equal(await probe('good'), false);
  assert.equal(questions, 1);
  // Two at once of the quiet folder share the one question.
  assert.deepEqual(await Promise.all([probe('quiet'), probe('quiet')]), [false, false]);
  assert.equal(questions, 1);
  // The answer comes at last: questions are put again.
  answer(true);
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(await probe('good'), true);
  assert.equal(await probe('quiet'), false);
  assert.equal(questions, 3);
});

// The dialog asks before a file is written over — about the name it gave. The app adds the extension to a name
// without one: that file was never asked about (0.9.5 and before wrote over it in silence).
const settle = async (picked: string, there: readonly string[], yes: boolean, own: string | null = null) => {
  const asked: string[] = [];
  const target = await settleTarget(picked, 'konai', own, async (f) => there.includes(f), async (f) => { asked.push(f); return yes; });
  return { target, asked };
};
const a = path.join(path.sep, 'work', 'a');

test('a name without an extension gets one; a name with one is kept', () => {
  assert.equal(withExtension(a, 'konai'), `${a}.konai`);
  assert.equal(withExtension(`${a}.konai`, 'konai'), `${a}.konai`);
  assert.equal(withExtension(`${a}.v2`, 'konai'), `${a}.v2`);
});

test('the extension added, a file of that name there: asked; yes writes it, no does not', async () => {
  assert.deepEqual(await settle(a, [`${a}.konai`], true), { target: `${a}.konai`, asked: [`${a}.konai`] });
  assert.deepEqual(await settle(a, [`${a}.konai`], false), { target: null, asked: [`${a}.konai`] });
});

test('the extension added, no file of that name: written without a question', async () => {
  assert.deepEqual(await settle(a, [], false), { target: `${a}.konai`, asked: [] });
  // (The file of the name as given is not the one written: it does not matter.)
  assert.deepEqual(await settle(a, [a], false), { target: `${a}.konai`, asked: [] });
});

test('the name as the dialog gave it is the dialog\'s to ask about: never asked twice', async () => {
  assert.deepEqual(await settle(`${a}.konai`, [`${a}.konai`], false), { target: `${a}.konai`, asked: [] });
  assert.deepEqual(await settle(`${a}.png`, [`${a}.png`], false), { target: `${a}.png`, asked: [] });
});

test('the open drawing\'s own file, named without its extension, is written without a question', async () => {
  assert.deepEqual(await settle(a, [`${a}.konai`], false, `${a}.konai`), { target: `${a}.konai`, asked: [] });
  // Another drawing's file is asked about all the same.
  assert.deepEqual(await settle(a, [`${a}.konai`], false, path.join(path.sep, 'work', 'b.konai')), { target: null, asked: [`${a}.konai`] });
});
