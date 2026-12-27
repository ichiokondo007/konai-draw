// Where the save dialog of an export (PNG, SVG) starts: for a drawing saved to a file, in that file's folder,
// offering the drawing's name; for one never saved, wherever the system starts, offering 無題. Node only.
import path from 'node:path';

/**
 * The dialog's defaultPath. `file`: the drawing's file — one the main process knows the user chose (never the
 * page's word alone) — or null for a drawing with no file. `folderThere`: whether that file's folder still exists
 * (a path into a folder that is gone is not offered: the dialog then starts where the system says, with the name).
 * `name`: a file name the page gave for this export (選択範囲.png), used as it is; null: the drawing's own name.
 */
export function exportStart(file: string | null, folderThere: boolean, name: string | null, ext: 'png' | 'svg'): string {
  if (file === null) return name ?? `無題.${ext}`;
  const offered = name ?? `${path.basename(file, path.extname(file))}.${ext}`;
  return folderThere ? path.join(path.dirname(file), offered) : offered;
}
