// Whether this konai-draw is the first one running over its data folder: a small file there holds the process id
// of the one that is. A second one is not turned away (two drawings can be open side by side that way); it only
// does not take the autosaved drawing's file (main.ts 'reopened-file'). Electron's own single-instance lock is not
// used: on macOS a second app that is refused it never becomes ready. A file left by an app that was killed names
// a process that is gone, and is taken over; should that id be another program's by then, this app counts as the
// second — the careful side (its drawing comes back with no file). Node only, no Electron.
import fs from 'node:fs';
import path from 'node:path';

export const INSTANCE_FILE = 'instance.lock';

const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // No right to signal it: it is there.
    return !!err && typeof err === 'object' && 'code' in err && err.code === 'EPERM';
  }
};

/** Claims the data folder for this process. `first`: no other konai-draw holds it. `release`: at the end (only the holder's file is taken away). */
export function claimInstance(userData: string, pid: number = process.pid, alive: (pid: number) => boolean = running): { first: boolean; release(): void } {
  const file = path.join(userData, INSTANCE_FILE);
  const mine = (): boolean => { try { return fs.readFileSync(file, 'utf8').trim() === String(pid); } catch { return false; } };
  const release = (): void => { try { if (mine()) fs.rmSync(file, { force: true }); } catch { /* left: taken over by the next one */ } };
  try {
    fs.mkdirSync(userData, { recursive: true });
    try {
      fs.writeFileSync(file, String(pid), { flag: 'wx' });
      return { first: true, release };
    } catch {
      const holder = Number(fs.readFileSync(file, 'utf8').trim());
      if (Number.isInteger(holder) && holder > 0 && holder !== pid && alive(holder)) return { first: false, release: () => undefined };
      // Left by an app that is gone (or unreadable): taken over.
      fs.writeFileSync(file, String(pid));
      return { first: true, release };
    }
  } catch {
    // The folder cannot be written: nothing else of this app's can be either. Counted as the second (the careful side).
    return { first: false, release: () => undefined };
  }
}
