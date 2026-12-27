// For tests/reopen.test.ts: the autosave's file passes the look before the read and then does not answer (a pipe
// nobody writes to stands in for a folder on a network that went away in that moment). What is found is said;
// then nothing more is done — the process is to end by itself, with no read left behind.
import { constants, closeSync, mkdirSync, openSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { noteAutosaveFile, reopenedFile } from '../../src/main/reopen.ts';

const top = process.argv[2];
if (!top) throw new Error('give a folder');
const userData = join(top, 'userdata'), file = join(top, 'd.konai');
mkdirSync(userData, { recursive: true });
if (spawnSync('mkfifo', [file]).status !== 0) throw new Error('mkfifo failed');
await noteAutosaveFile(userData, 'autosave', { file, revision: 'x', dirty: false });
// "quit": the app ends while the file is still being read (the window closed in the first seconds): this process
// exits with the read under way, and the test then looks whether the program that reads is left.
if (process.argv[3] === 'quit') {
  void reopenedFile(userData, 'autosave', { timeoutMs: 60000, stat: async () => ({ isFile: () => true, size: 0 }) });
  await new Promise((r) => setTimeout(r, 1500));
  console.log('quit');
  process.exit(0);
}
const got = await reopenedFile(userData, 'autosave', { timeoutMs: 400, stat: async () => ({ isFile: () => true, size: 0 }) });
console.log(`found ${got?.found}`);
// "look": is somebody still reading the pipe? Opening it for writing, without waiting, is refused (ENXIO) only
// when nobody is. (The look itself lets a reader go on, so the test asks for it in a run of its own.)
if (process.argv[3] === 'look') {
  await new Promise((r) => setTimeout(r, 500));
  let reader = true;
  try { closeSync(openSync(file, constants.O_WRONLY | constants.O_NONBLOCK)); } catch { reader = false; }
  console.log(reader ? 'a reader is left' : 'no reader is left');
}
