// A line of 設定 → AI とつなぐ run in the shell it is for, with a stand-in for the AI's command (claude, codex) that
// notes what it was given: what a person's paste comes to. No AI and none of its settings are touched.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** The shells of this system a line can be pasted into: [the program, the kind of line it takes]. */
export const SHELLS = process.platform === 'win32' ? [['powershell.exe', 'powershell'], ['pwsh.exe', 'powershell'], ['cmd.exe', 'cmd']] : [['sh', 'sh'], ['bash', 'sh'], ['zsh', 'sh'], ['fish', 'sh']];

/** The words `line` hands to the command it names (an array), or why not (a text); null: this system has no such shell. `dir`: a scratch folder. */
export function pasted(line, program, dir) {
  const bin = join(dir, 'bin'), told = join(dir, 'told.json');
  mkdirSync(bin, { recursive: true });
  rmSync(told, { force: true });
  writeFileSync(join(bin, 'told.cjs'), 'require("node:fs").writeFileSync(process.env.KONAI_TOLD, JSON.stringify(process.argv.slice(2)));');
  for (const name of ['claude', 'codex']) {
    // (As npm puts a command there: a script for each shell.)
    writeFileSync(join(bin, `${name}.cmd`), '@"%KONAI_NODE%" "%~dp0told.cjs" %*\r\n');
    writeFileSync(join(bin, `${name}.ps1`), '& $env:KONAI_NODE "$PSScriptRoot/told.cjs" $args\r\nexit $LASTEXITCODE\r\n');
    writeFileSync(join(bin, name), '#!/bin/sh\nexec "$KONAI_NODE" "$(dirname "$0")/told.cjs" "$@"\n');
    chmodSync(join(bin, name), 0o755);
  }
  const PATH = `${bin}${delimiter}${process.env.PATH ?? process.env.Path ?? ''}`;
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH')), PATH, KONAI_NODE: process.execPath, KONAI_TOLD: told };
  const args = program === 'cmd.exe' ? ['/d', '/s', '/c', `"${line}"`]
    : program.endsWith('.exe') ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(line, 'utf16le').toString('base64')] : ['-c', line];
  const ran = spawnSync(program, args, { env, cwd: dir, encoding: 'utf8', timeout: 60000, windowsHide: true, windowsVerbatimArguments: program === 'cmd.exe' });
  if (ran.error?.code === 'ENOENT') return null;
  return existsSync(told) ? JSON.parse(readFileSync(told, 'utf8')) : `${ran.status ?? ran.error?.message}: ${ran.stderr}`;
}
