// What the app is started with: `konai-draw <drawing>` opens that drawing (another app — konai-note — starts it
// so; see docs/architecture.md §5.31). Pure, no Node.js.

/**
 * The drawing named on the command line, as it was written (not yet made a whole path), or null.
 * `argv` is the process's: the program first. Switches (`--…`, Chromium's and the launcher's among them) are no
 * files. `withAppPath`: the app runs as `electron <app folder or script> …` (not packaged), so the first word
 * that is no switch is the app itself.
 */
export function fileArgument(argv: readonly string[], withAppPath: boolean): string | null {
  const words = argv.slice(1).filter((a) => a !== '' && !a.startsWith('-'));
  return words[withAppPath ? 1 : 0] ?? null;
}
