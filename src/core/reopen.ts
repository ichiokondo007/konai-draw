// What comes back when the app is started again (docs/architecture.md §5.10): the autosaved drawing, with the
// file it was saved to when that is still safe. The autosave is the person's work as they left it; the file may
// have been changed, moved or taken away while the app was closed. Nothing of the person's is ever lost: when
// both sides changed, their drawing comes back with no file, so that saving asks where and writes over nothing.

/** The file the autosaved drawing belonged to, as it is found now (main/reopen.ts). */
export interface ReopenedFile {
  file: string;
  /** The autosaved drawing had changes not yet saved to the file. */
  dirty: boolean;
  /** The file now: as the app last saw it, changed since, no longer there (gone, moved), or not to be read (no access, no answer in time, no plain file, too long). */
  found: 'same' | 'changed' | 'gone' | 'unreadable';
  /** The file's content now; null when it is not there or not to be read. */
  text: string | null;
}

export interface ReopenPlan {
  /** Which drawing is shown: the autosaved one, or the file's (newer, and nothing was unsaved). */
  show: 'autosave' | 'file';
  /** The drawing's file from here on; null: it has none (無題). */
  file: string | null;
  /** Unsaved or not; 'ifAny': unsaved when there is anything drawn (a drawing with no file). */
  dirty: boolean | 'ifAny';
  /** What the person is told, or null. */
  say: string | null;
}

/**
 * Said when the start fails before the drawing of the time before is back: the autosave is then never begun (it
 * would write over that drawing), so what is drawn this time is kept only by saving it to a file.
 */
export const START_FAILED = '起動の途中で問題が起きました。今回描いたものは自動では保存されません。残すには、ファイルに保存してください（前回までの図は消えていません。次の起動で、下書きの一覧から選べます）';

/**
 * Said instead when what failed is the taking in of an older konai-draw's autosave (main/works.ts `importOld`: a
 * full disk, a data folder not to be written). It may fail again at the next start, so no coming back is promised:
 * what is true is that the drawing was not taken in, and that it is still where the older konai-draw left it.
 */
export const IMPORT_FAILED = '前回の図を取り込めませんでした。設定フォルダの空きと権限を確かめてください（前回の図は消えていません）。今回描いたものは自動では保存されません。残すには、ファイルに保存してください';

const nameOf = (file: string): string => file.split(/[\\/]/).pop() ?? file;

/**
 * `link`: the autosaved drawing's file as it is now (null: it had none). `fileIsDrawing`: its content now can be
 * read as a drawing. `writing`: a text being written in the Mermaid editor is kept with it — with nothing unsaved
 * beside, it goes over the file as it is now (the drawing kept with it may be of before the last save).
 */
export function reopenPlan(link: ReopenedFile | null, fileIsDrawing: boolean, writing = false): ReopenPlan {
  if (!link) return { show: 'autosave', file: null, dirty: 'ifAny', say: null };
  const name = nameOf(link.file);
  if (link.found === 'same' && link.text !== null) return { show: writing && !link.dirty && fileIsDrawing ? 'file' : 'autosave', file: link.file, dirty: link.dirty, say: null };
  if (link.found === 'changed' && link.text !== null && fileIsDrawing) {
    // Nothing was unsaved: the file is the newer drawing, as when it is opened.
    if (!link.dirty) return { show: 'file', file: link.file, dirty: false, say: `${name} は、閉じている間に変わっていました。今のファイルを開きました` };
    return { show: 'autosave', file: null, dirty: true, say: `${name} は、閉じている間に変わっていました。保存していない変更を残すため、下書きとして開きました（保存すると、保存先を選べます）` };
  }
  if (link.found === 'changed') return { show: 'autosave', file: null, dirty: true, say: `${name} を図として読めないので、下書きとして開きました` };
  if (link.found === 'gone') return { show: 'autosave', file: null, dirty: true, say: `${name} が見つからないので、下書きとして開きました` };
  return { show: 'autosave', file: null, dirty: true, say: `${name} を読めないので、下書きとして開きました` };
}
