// What conversations of a run before left in the data folder's chat/ is taken away at the start (main/chatPaths.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHAT_FILE, tidyChatFiles } from '../src/main/chatPaths.ts';

test('the files of conversations before are taken away from chat/, and nothing else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'konai-chat-tidy-'));
  try {
    const chat = join(dir, 'chat');
    mkdirSync(join(chat, 'mcp-1-1.json.d'), { recursive: true });
    for (const name of ['mcp-1-1.json', 'prompt-1-1.txt', 'mcp-12-345.json', 'prompt-12-345.txt', 'mcp.json', 'prompt.txt', 'notes.txt', 'mcp-1.json.bak', 'xmcp-1-1.json']) writeFileSync(join(chat, name), 'x');
    await tidyChatFiles(chat, fs);
    assert.deepEqual(readdirSync(chat).sort(), ['mcp-1-1.json.d', 'mcp-1.json.bak', 'notes.txt', 'xmcp-1-1.json']);
    // No such folder (the chat was never used): nothing happens.
    await tidyChatFiles(join(dir, 'none'), fs);
    assert.equal(CHAT_FILE.test('mcp-3-7.json'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
