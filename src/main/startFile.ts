// A drawing named when konai-draw is started, as a path. A desktop hands a file on as a path or as a URL
// (`file:///home/me/%E5%9B%B3%201.konai`: a launcher made from the AppImage's .desktop file, whose Exec ends in
// %U; a double click in a file manager) — both are read. Node only, no Electron.
import { fileURLToPath } from 'node:url';

/**
 * `word` (an argument, as it was written) as a path — not yet a whole one: a path stays as it is; a `file:` URL is
 * the file it names (what is written with % is put back; `file:///C:/…` on Windows is `C:\…`, `file://server/…`
 * there `\\server\…`). Null: a URL that names no file of this computer (another kind — `smb://…`, `https://…` —,
 * a `file:` URL of another computer where those cannot be reached by a path, or one that cannot be read).
 */
export function pathOfArgument(word: string, windows: boolean = process.platform === 'win32'): string | null {
  if (/^file:/i.test(word)) {
    // (`file:a.konai`, with no place said at all, names nothing.)
    if (!/^file:\//i.test(word)) return null;
    try {
      return fileURLToPath(new URL(word), { windows });
    } catch {
      return null;
    }
  }
  // (Two letters at least before the "://": `C://…` is a path on Windows.)
  return /^[a-z][a-z0-9+.-]+:\/\//i.test(word) ? null : word;
}
