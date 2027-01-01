import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addLine, desktopEntry, quoted, removeLine } from '../src/core/aiConnect.ts';
import type { Shell } from '../src/core/aiConnect.ts';
// @ts-expect-error a script, with no types of its own
import { SHELLS, pasted } from '../scripts/pasted.mjs';

test('the lines are written for where they are pasted', () => {
  const at = { command: "C:\\Users\\山田 太郎's\\konai-draw.exe", args: ['--mcp'] };
  assert.equal(addLine('claude-code', { command: '/home/y/.config/konai-draw/konai-draw-app', args: ['--mcp'] }, 'sh'), 'claude mcp add -s user konai-draw -- /home/y/.config/konai-draw/konai-draw-app --mcp');
  assert.equal(addLine('codex', at, 'powershell'), "codex mcp add konai-draw '--' 'C:\\Users\\山田 太郎''s\\konai-draw.exe' --mcp");
  assert.equal(addLine('codex', at, 'cmd'), 'codex mcp add konai-draw -- "C:\\Users\\山田 太郎\'s\\konai-draw.exe" --mcp');
  assert.equal(quoted("a'b", 'sh'), "'a'\\''b'");
  // %name% is put in by the command prompt whatever is done: no line is given for it.
  assert.equal(addLine('codex', { command: 'C:\\100%\\k.exe', args: [] }, 'cmd'), null);
  assert.equal(removeLine('claude-code'), 'claude mcp remove -s user konai-draw');
  assert.equal(removeLine('codex'), 'codex mcp remove konai-draw');
});

test('a pasted line reaches the command whole, in the shells of this system', () => {
  const dir = mkdtempSync(join(tmpdir(), 'konai-pasted-'));
  const places = process.platform === 'win32'
    ? ['C:\\Program Files\\konai-draw\\konai-draw.exe', "C:\\Users\\山田 太郎's ‘図’ (1) & $HOME `x ^y;z\\konai-draw.exe"]
    : ['/home/y/konai-draw-app', '/home/山田 太郎\'s "図" ‘a’/$HOME `x` & (1);*!#\\/konai-draw-app'];
  let ran = 0;
  try {
    for (const [program, shell] of SHELLS as [string, Shell][]) {
      for (const command of places) {
        const got: unknown = pasted(addLine('claude-code', { command, args: ['--mcp'] }, shell), program, dir);
        if (got === null) continue;
        ran++;
        assert.deepEqual(got, ['mcp', 'add', '-s', 'user', 'konai-draw', '--', command, '--mcp'], program);
      }
    }
    assert.ok(ran >= 4, `only ${ran} ran`);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('the entry for Claude Desktop goes between the braces of mcpServers, or is a whole file', () => {
  const at = { command: 'C:\\Users\\山田 "太郎"\\konai-draw.exe', args: ['--mcp'] }, folder = 'C:\\図 1';
  const wanted = { 'konai-draw': { command: at.command, args: ['--mcp', '--workdir', folder] } };
  const entry = desktopEntry(at, folder);
  assert.ok(entry.startsWith('"konai-draw": {\n  "command"') && entry.endsWith('\n}'));
  assert.deepEqual(JSON.parse(`{"mcpServers":{${entry}}}`), { mcpServers: wanted });
  assert.deepEqual(JSON.parse(desktopEntry(at, folder, true)), { mcpServers: wanted });
});
