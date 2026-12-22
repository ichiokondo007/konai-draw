// The chat's words (src/core/chat.ts): Claude Code's arguments, its lines read into what the page is told, the
// lines sent to it, a tool's use and a question of permission said in a few words, an answer in parts.
// tests/fixtures/chat-lines.jsonl holds lines taken from Claude Code 2.1.353 itself (three cases).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHAT_ALLOWED, CHAT_TOOLS, answerLine, askWords, chatBlocks, claudeArgs, createReader, interruptLine, needsLogin, readChatPrefs, systemPrompt, toolLine, userLine } from '../src/core/chat.ts';
import type { ChatEvent } from '../src/core/chat.ts';

const lines = readFileSync(new URL('./fixtures/chat-lines.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { case: string; message: unknown });
const read = (name: string): ChatEvent[] => {
  const reader = createReader();
  return lines.filter((l) => l.case === name).flatMap((l) => reader(l.message));
};
const textOf = (events: ChatEvent[]): string => events.flatMap((e) => (e.kind === 'text' ? [e.text] : [])).join('');

test('the arguments: lines of JSON both ways, permission over them, no settings of the person, konai-draw the only MCP server', () => {
  const args = claudeArgs({ mcpConfig: '/u/chat/mcp.json', promptFile: '/u/chat/prompt.txt', resume: null, model: null });
  assert.deepEqual(args, [
    '-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-prompt-tool', 'stdio', '--strict-mcp-config', '--mcp-config', '/u/chat/mcp.json', '--setting-sources', '',
    '--tools', 'Read,Glob,Grep,Bash,Edit,Write,WebSearch,WebFetch', '--allowedTools', 'Read,Glob,Grep,mcp__konai-draw', '--append-system-prompt-file', '/u/chat/prompt.txt',
  ]);
  assert.deepEqual(CHAT_TOOLS.join(), 'Read,Glob,Grep,Bash,Edit,Write,WebSearch,WebFetch');
  assert.deepEqual(CHAT_ALLOWED.join(), 'Read,Glob,Grep,mcp__konai-draw');
});

test('a conversation gone on with, and a model named, are the last arguments', () => {
  const args = claudeArgs({ mcpConfig: 'm', promptFile: 'p', resume: 'abc-1', model: 'haiku' });
  assert.deepEqual(args.slice(-4), ['--model', 'haiku', '--resume', 'abc-1']);
});

test('the added instructions name the open drawing and what "this" means', () => {
  const said = systemPrompt('docs/arch.konai');
  assert.match(said, /"docs\/arch\.konai"/);
  assert.match(said, /selected/);
});

test('a drawing made: ready, the tool begun and done, the answer once, done', () => {
  const events = read('draw');
  assert.deepEqual(events.map((e) => e.kind).filter((k) => k !== 'text' && k !== 'state'), ['ready', 'tool', 'toolDone', 'done']);
  const ready = events.find((e) => e.kind === 'ready');
  assert.ok(ready && ready.kind === 'ready' && ready.model === 'claude-haiku-5-5' && /^[0-9a-f-]{36}$/.test(ready.sessionId));
  const tool = events.find((e) => e.kind === 'tool');
  assert.ok(tool && tool.kind === 'tool' && tool.line === '図を編集しています');
  const done = events.find((e) => e.kind === 'toolDone');
  assert.ok(done && done.kind === 'toolDone' && tool.kind === 'tool' && done.id === tool.id && !done.failed);
  // The answer is told letter by letter and not a second time when it comes whole.
  const whole = lines.filter((l) => l.case === 'draw').flatMap((l) => {
    const m = l.message as { type?: string; message?: { content?: { type: string; text?: string }[] } };
    return m.type === 'assistant' ? (m.message?.content ?? []).flatMap((b) => (b.type === 'text' ? [b.text ?? ''] : [])) : [];
  }).join('');
  assert.ok(whole.length > 10);
  assert.equal(textOf(events), whole);
  assert.deepEqual(events.at(-2), { kind: 'done', outcome: 'ok', text: '' });
  assert.deepEqual(events.at(-1), { kind: 'state', running: false });
});

test('an answer that came whole, with no stream before it, is told whole', () => {
  const reader = createReader();
  const got = reader({ type: 'assistant', message: { id: 'msg_1', content: [{ type: 'text', text: 'できました。' }] } });
  assert.deepEqual(got, [{ kind: 'text', text: 'できました。' }]);
});

test('a write asked about: the question, what would be written, and the tool failed when refused', () => {
  const events = read('deny');
  const ask = events.find((e) => e.kind === 'ask');
  assert.ok(ask && ask.kind === 'ask');
  assert.equal(ask.question, 'このファイルを書き換えてよいですか？');
  assert.equal(ask.detail, '/tmp/kd-chat-probe/work/note.txt');
  assert.deepEqual(ask.input, { file_path: '/tmp/kd-chat-probe/work/note.txt', content: 'hello' });
  assert.match(ask.requestId, /^[0-9a-f-]{36}$/);
  const done = events.find((e) => e.kind === 'toolDone');
  assert.ok(done && done.kind === 'toolDone' && done.failed);
});

test('a request stopped by the person ends as stopped, not as a failure', () => {
  const events = read('stopped');
  assert.deepEqual(events.filter((e) => e.kind === 'done'), [{ kind: 'done', outcome: 'stopped', text: '' }]);
  assert.ok(textOf(events).startsWith('Rivers'));
});

test('a failure says why: the result\'s text, else its errors', () => {
  const reader = createReader();
  assert.deepEqual(reader({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }), [{ kind: 'done', outcome: 'failed', text: 'Not logged in · Please run /login' }]);
  assert.deepEqual(reader({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom'] }), [{ kind: 'done', outcome: 'failed', text: 'boom' }]);
  assert.ok(needsLogin('Not logged in · Please run /login'));
  assert.ok(!needsLogin('the file is not a drawing'));
});

test('what is not a line of Claude Code\'s, or one not known, tells nothing', () => {
  const reader = createReader();
  for (const m of [null, 3, 'x', [], {}, { type: 'rate_limit_event' }, { type: 'stream_event' }, { type: 'assistant' }, { type: 'user', message: { content: 'hi' } }, { type: 'control_request', request: { subtype: 'other' } }, { type: 'system', subtype: 'status' }]) assert.deepEqual(reader(m), []);
});

test('a tool used twice in the stream is told once; one not worth a line, never', () => {
  const reader = createReader();
  const use = { type: 'assistant', message: { id: 'm', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/a/b/main.ts' } }, { type: 'tool_use', id: 't2', name: 'ToolSearch', input: {} }] } };
  assert.deepEqual(reader(use), [{ kind: 'tool', id: 't1', line: '読んでいます：main.ts' }]);
  assert.deepEqual(reader(use), []);
  assert.deepEqual(reader({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2' }, { type: 'tool_result', tool_use_id: 't1', is_error: false }] } }), [{ kind: 'toolDone', id: 't1', failed: false }]);
});

test('the lines sent: a request, a yes with what was asked, a no, a stop', () => {
  assert.deepEqual(JSON.parse(userLine('LB を足して')), { type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'LB を足して' }] } });
  assert.deepEqual(JSON.parse(answerLine('r1', true, { command: 'ls' })), { type: 'control_response', response: { subtype: 'success', request_id: 'r1', response: { behavior: 'allow', updatedInput: { command: 'ls' } } } });
  const no = JSON.parse(answerLine('r1', false, { command: 'ls' })) as { response: { response: { behavior: string; message: string } } };
  assert.equal(no.response.response.behavior, 'deny');
  assert.ok(no.response.response.message.length > 0);
  assert.deepEqual(JSON.parse(interruptLine('i1')), { type: 'control_request', request_id: 'i1', request: { subtype: 'interrupt' } });
  // One line each: a line break in what is said stays inside the JSON.
  assert.ok(!userLine('a\nb').includes('\n'));
});

test('a tool said in a few words', () => {
  assert.equal(toolLine('mcp__konai-draw__apply_ops', {}), '図を編集しています');
  assert.equal(toolLine('mcp__konai-draw__describe', {}), '図を読んでいます');
  assert.equal(toolLine('mcp__konai-draw__render', {}), '図を確かめています');
  assert.equal(toolLine('mcp__konai-draw__export', {}), 'PNG に書き出しています');
  assert.equal(toolLine('mcp__konai-draw__list_icons', {}), 'アイコンを探しています');
  assert.equal(toolLine('mcp__konai-draw__list_templates', {}), 'テンプレートを見ています');
  assert.equal(toolLine('mcp__konai-draw__undo', {}), '変更を戻しています');
  assert.equal(toolLine('mcp__konai-draw__new_one', {}), '図を扱っています');
  assert.equal(toolLine('Read', { file_path: 'C:\\repo\\src\\app.ts' }), '読んでいます：app.ts');
  assert.equal(toolLine('Grep', { pattern: 'createServer\n  x' }), '中身を探しています：createServer x');
  assert.equal(toolLine('Glob', { pattern: '**/*.ts' }), 'ファイルを探しています：**/*.ts');
  assert.equal(toolLine('Bash', { command: 'git log --oneline -5' }), 'コマンド：git log --oneline -5');
  assert.equal(toolLine('Edit', { file_path: '/r/README.md' }), '書き換えています：README.md');
  assert.equal(toolLine('ToolSearch', {}), null);
  assert.equal(toolLine('Other', null), 'Other を使っています');
  assert.ok((toolLine('Bash', { command: 'x'.repeat(500) }) ?? '').length <= 70);
});

test('a question of permission, and what would be done', () => {
  assert.deepEqual(askWords('Bash', { command: 'rm -rf build' }), { question: 'このコマンドを実行してよいですか？', detail: 'rm -rf build' });
  assert.deepEqual(askWords('Write', { file_path: '/r/a.md', content: 'x' }), { question: 'このファイルを書き換えてよいですか？', detail: '/r/a.md' });
  assert.deepEqual(askWords('Read', { file_path: '/etc/hosts' }), { question: 'フォルダの外を読んでよいですか？', detail: '/etc/hosts' });
  assert.deepEqual(askWords('WebFetch', { url: 'https://example.com' }), { question: 'このページを開いてよいですか？', detail: 'https://example.com' });
  assert.deepEqual(askWords('WebSearch', { query: 'nginx' }), { question: 'Web で調べてよいですか？', detail: 'nginx' });
  assert.deepEqual(askWords('Mystery', { a: 1 }), { question: 'Mystery を使ってよいですか？', detail: '{"a":1}' });
  assert.deepEqual(askWords('Mystery', undefined), { question: 'Mystery を使ってよいですか？', detail: '' });
  assert.ok(askWords('Bash', { command: 'y'.repeat(5000) }).detail.length <= 600);
});

test('an answer in parts: paragraphs, list items, code, bold and inline code', () => {
  assert.deepEqual(chatBlocks('LB を足しました。\n**web** の前です。\n\n- `lb` を作成\n- 線を 2 本\n1. 番号も\n\n```\nflowchart LR\n  a --> b\n```\n終わり'), [
    { type: 'p', spans: [{ text: 'LB を足しました。\n' }, { text: 'web', bold: true }, { text: ' の前です。' }] },
    { type: 'li', spans: [{ text: 'lb', code: true }, { text: ' を作成' }] },
    { type: 'li', spans: [{ text: '線を 2 本' }] },
    { type: 'li', spans: [{ text: '番号も' }] },
    { type: 'code', spans: [{ text: 'flowchart LR\n  a --> b' }] },
    { type: 'p', spans: [{ text: '終わり' }] },
  ]);
  assert.deepEqual(chatBlocks('## 変更点\n本文'), [{ type: 'p', spans: [{ text: '変更点', bold: true }] }, { type: 'p', spans: [{ text: '本文' }] }]);
  // An answer still coming: the fence is not closed yet.
  assert.deepEqual(chatBlocks('```js\nlet a'), [{ type: 'code', spans: [{ text: 'let a' }] }]);
  assert.deepEqual(chatBlocks(''), []);
  // What looks like markup of a page stays text.
  assert.deepEqual(chatBlocks('<b>x</b> & *y*'), [{ type: 'p', spans: [{ text: '<b>x</b> & *y*' }] }]);
});

test('the preferences: open only when they say so', () => {
  assert.deepEqual(readChatPrefs({ chatOpen: true }), { chatOpen: true });
  assert.deepEqual(readChatPrefs({ chatOpen: 'yes' }), { chatOpen: false });
  assert.deepEqual(readChatPrefs({}), { chatOpen: false });
});
