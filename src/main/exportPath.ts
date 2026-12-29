// Where the save dialog of an export (PNG, SVG) and of 名前を付けて保存 starts: for a drawing saved to a file, in
// that file's folder, offering the drawing's name; for one never saved, wherever the system starts, offering 無題.
// And whether that folder is there, asked with a limit on the wait. Node only.
import path from 'node:path';

/**
 * The dialog's defaultPath. `file`: the drawing's file — one the main process knows the user chose (never the
 * page's word alone) — or null for a drawing with no file. `folderThere`: whether that file's folder still exists
 * (a path into a folder that is gone is not offered: the dialog then starts where the system says, with the name).
 * `name`: a file name the page gave for this export (選択範囲.png), used as it is; null: the drawing's own name.
 */
export function exportStart(file: string | null, folderThere: boolean, name: string | null, ext: 'png' | 'svg'): string {
  if (file === null) return name ?? `無題.${ext}`;
  const own = path.basename(file);
  let offered = name ?? `${path.basename(own, path.extname(own))}.${ext}`;
  // The drawing's file itself is never offered (a drawing saved as x.png: x.png.png) — where names have no case, either.
  if (offered.toLowerCase() === own.toLowerCase()) offered = `${own}.${ext}`;
  return folderThere ? path.join(path.dirname(file), offered) : offered;
}

/**
 * The defaultPath of the dialog that asks where to save the drawing itself (名前を付けて保存, and 保存 of a drawing
 * with no file). `file` and `folderThere` as exportStart's: the drawing's own file is offered — its folder, its
 * name as it is — or, the folder gone, the name alone; with no file, the draft's name (`draft`: 無題 2 →
 * `無題 2.konai`), 無題.konai when it has none.
 */
export function saveAsStart(file: string | null, folderThere: boolean, draft = ''): string {
  if (file === null) return `${draft || '無題'}.konai`;
  return folderThere ? file : path.basename(file);
}

/** Linux save dialogs do not add the extension; without one the file would not show up in Open. */
export const withExtension = (file: string, ext: string): string => (path.extname(file) ? file : `${file}.${ext}`);

/**
 * The file to write for the name a save dialog gave (`picked`), or null: not that one — the dialog is asked again.
 * The dialog asks before a file is written over, but only about the name it was given. A name with no extension
 * gets one here (withExtension), and the file of that longer name is one the dialog never looked at: when it is
 * there, the app asks (`ask`, with the file) before it is written over. A name written as the dialog gave it is
 * the dialog's to ask about, and is not asked about twice (Windows and macOS add the extension themselves and ask
 * then). `own`: the file the open drawing is saved to — writing it is what 保存 does, and loses nothing: not asked.
 * `isThere`: whether there is anything of that name (a link that leads nowhere too).
 */
export async function settleTarget(
  picked: string,
  ext: string,
  own: string | null,
  isThere: (file: string) => Promise<boolean>,
  ask: (file: string) => Promise<boolean>,
): Promise<string | null> {
  const target = withExtension(picked, ext);
  if (target === picked || target === own) return target;
  if (!(await isThere(target))) return target;
  return (await ask(target)) ? target : null;
}

/** How long a folder is given to say that it is there. */
export const FOLDER_ANSWER_MS = 700;

/**
 * Whether a folder is there, asked so that a folder that never answers (a network folder gone quiet) costs little:
 * no answer within `ms` counts as not there, and while a question is unanswered no other is put — to that folder
 * or any other (they count as not there, or share the wait when it is the same folder's). A question that never
 * answers holds one of the few threads Node does its file work on, for good, and cannot be taken back: one more
 * with every export would stop all file work, the autosave with it. So at most one is ever lost.
 * `isFolder` puts the question (for the tests; main.ts gives fs.stat).
 */
export function createFolderProbe(isFolder: (dir: string) => Promise<boolean>, ms: number = FOLDER_ANSWER_MS): (dir: string) => Promise<boolean> {
  let asked: { dir: string; answer: Promise<boolean> } | null = null;
  return (dir) => {
    if (asked && asked.dir !== dir) return Promise.resolve(false);
    if (!asked) {
      const mine = { dir, answer: isFolder(dir).catch(() => false) };
      asked = mine;
      void mine.answer.then(() => { if (asked === mine) asked = null; });
    }
    const { answer } = asked;
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), ms);
      void answer.then((there) => { clearTimeout(timer); resolve(there); });
    });
  };
}
