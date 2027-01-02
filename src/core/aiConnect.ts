// What a person pastes to let an AI of theirs (Claude Code, Codex, Claude Desktop) draw with konai-draw: the line
// that registers this konai-draw as an MCP server, the one that takes it off, and the entry for Claude Desktop's
// settings file. Each is written for where it is pasted: a place with a space, Japanese or a quote in it must
// reach the program whole. Pure.

export type AiName = 'claude-code' | 'codex' | 'claude-desktop';
/** Where a line is pasted: a Linux or macOS terminal, PowerShell, or Windows' command prompt. */
export type Shell = 'sh' | 'powershell' | 'cmd';
/** How konai-draw is started as an MCP server: the program, and its arguments. */
export interface ServerStart { command: string; args: readonly string[] }

/** The name konai-draw is registered under. */
export const SERVER_NAME = 'konai-draw';

/** `word` as `shell` takes it whole; null: it cannot be written there so that it surely arrives. */
export function quoted(word: string, shell: Shell): string | null {
  if (/^[\w./:=-]+$/.test(word) && !(shell === 'powershell' && word === '--')) return word;
  if (shell === 'sh') return `'${word.replaceAll("'", `'\\''`)}'`;
  // (PowerShell takes the curly quotes for quotes as well. And a bare `--` it keeps to itself when the program is a
  // script, as Claude Code and Codex from npm are: they would not see it.)
  if (shell === 'powershell') return `'${word.replace(/['\u2018-\u201b]/g, '$&$&')}'`;
  // (%name% is put in even between quotes, and nothing typed at the prompt keeps it from that.)
  return word.includes('%') || word.includes('"') ? null : `"${word}"`;
}

/** The line that registers konai-draw; null: it cannot be written for that shell. */
export function addLine(ai: 'claude-code' | 'codex', start: ServerStart, shell: Shell): string | null {
  const words = [...(ai === 'claude-code' ? ['claude', 'mcp', 'add', '-s', 'user'] : ['codex', 'mcp', 'add']), SERVER_NAME, '--', start.command, ...start.args].map((w) => quoted(w, shell));
  return words.includes(null) ? null : words.join(' ');
}
/** The line that takes that registration off. */
export const removeLine = (ai: 'claude-code' | 'codex'): string => (ai === 'claude-code' ? `claude mcp remove -s user ${SERVER_NAME}` : `codex mcp remove ${SERVER_NAME}`);

/** The entry for Claude Desktop's settings file, which knows no project: `folder` is the one it draws in. `whole`: as a file of its own, for one that is empty. */
export function desktopEntry(start: ServerStart, folder: string, whole = false): string {
  const args = [...start.args, '--workdir', folder].map((a) => JSON.stringify(a)).join(', ');
  const entry = [`"${SERVER_NAME}": {`, `  "command": ${JSON.stringify(start.command)},`, `  "args": [${args}]`, '}'];
  // (By itself without outer braces: it goes between those of "mcpServers".)
  return (whole ? ['{', '  "mcpServers": {', ...entry.map((l) => `    ${l}`), '  }', '}'] : entry).join('\n');
}
/** Where Claude Desktop keeps that file. */
export const desktopFile = (platform: string): string => (platform === 'win32' ? '%APPDATA%\\Claude\\claude_desktop_config.json'
  : platform === 'darwin' ? '~/Library/Application Support/Claude/claude_desktop_config.json' : '~/.config/Claude/claude_desktop_config.json');

/** Why a try of the server came to nothing. */
export type TryFailure = 'missing' | 'refused' | 'fuse' | 'ended' | 'silent' | 'other' | 'folder' | 'gone';
/** What happened and what to do next, for the person. */
export const TRY_WORDS: Readonly<Record<TryFailure, string>> = {
  missing: 'konai-draw のファイルが見つかりません。場所や名前を変えたときは、今の konai-draw を開き直してから、もう一度試してください。',
  refused: 'konai-draw を起動できませんでした。ファイルに「実行してよい」の許可があるか、ウイルス対策ソフトが止めていないかを確かめてください。',
  fuse: 'AppImage を動かすための部品（FUSE）が、このパソコンにありません。FUSE を入れてから、もう一度試してください。',
  ended: 'konai-draw が起動してすぐに終わりました。konai-draw を開き直して、もう一度試してください。続くときは、最新の版を入れ直してください。',
  silent: '時間内に返事がありませんでした。パソコンが混んでいるだけのこともあるので、少し待ってもう一度試してください。続くときは、ウイルス対策ソフトが止めていないか確かめてください。',
  other: '起動はしましたが、返事が konai-draw のものではありませんでした。最新の版を入れ直してから、もう一度試してください。',
  gone: 'konai-draw のファイルが移されたか消されています。konai-draw を開き直してください。',
  folder: '選んだフォルダが見つかりません。フォルダを選び直してください。',
};
