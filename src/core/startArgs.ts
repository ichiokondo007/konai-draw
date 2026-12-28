// What the app is started with: `konai-draw <drawing>` opens that drawing (another app — konai-note — starts it
// so; see docs/architecture.md §5.31). Pure, no Node.js.

/**
 * The drawings named on the command line, as they were written (not yet made whole paths; a `file://…` is still
 * one), in their order. `argv` is the process's: the program first. Switches (`--…`, Chromium's and the
 * launcher's among them) are no files. `withAppPath`: the app runs as `electron <app folder or script> …` (not
 * packaged), so the first word that is no switch is the app itself. One window shows one drawing: the first is
 * the one opened, and the person is told of the others (main.ts).
 */
export function fileArguments(argv: readonly string[], withAppPath: boolean): string[] {
  return argv.slice(1).filter((a) => a !== '' && !a.startsWith('-')).slice(withAppPath ? 1 : 0);
}

/** The first of them (the one that is opened), or null. */
export function fileArgument(argv: readonly string[], withAppPath: boolean): string | null {
  return fileArguments(argv, withAppPath)[0] ?? null;
}
