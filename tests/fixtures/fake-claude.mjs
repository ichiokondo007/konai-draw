// A stand-in for Claude Code in the tests of the chat: it speaks the same lines of JSON (--input-format and
// --output-format stream-json) and does what the request's first word says:
//   ask …      asks leave to run a command, and says what it was answered
//   slow       answers little by little until it is stopped
//   deaf       the same, and does not hear a stop
//   crash      says a word and dies with status 3
//   draw <f>   adds a box to the drawing <f> (written as the MCP server writes), as a konai-draw tool's use
//   cwd, args, pid  answers with where it runs, with what it was started with, with its process id
//   anything else: says it heard it
// FAKE_CLAUDE_LOG: a file its arguments are added to, a line a start. FAKE_CLAUDE_PIDS: a file its process id is
// added to, a line a start. FAKE_CLAUDE_DRIBBLE: what it says comes three bytes at a time. FAKE_CLAUDE_STUBBORN: it
// does not end when its input is closed, nor when told to (SIGTERM): it has to be killed.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

const argv = process.argv.slice(2);
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify(argv)}\n`);
if (process.env.FAKE_CLAUDE_PIDS) appendFileSync(process.env.FAKE_CLAUDE_PIDS, `${process.pid}\n`);
const stubborn = !!process.env.FAKE_CLAUDE_STUBBORN;
if (stubborn) {
  process.on('SIGTERM', () => undefined);
  setInterval(() => undefined, 1000);
}
const resume = argv.includes('--resume') ? argv[argv.indexOf('--resume') + 1] : null;
const sessionId = resume ?? 'fake-session-1';

function out(message) {
  const bytes = Buffer.from(`${JSON.stringify(message)}\n`, 'utf8');
  if (!process.env.FAKE_CLAUDE_DRIBBLE) { process.stdout.write(bytes); return; }
  for (let i = 0; i < bytes.length; i += 3) process.stdout.write(bytes.subarray(i, i + 3));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let messages = 0;
const delta = (text) => out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
/** An answer: letter by letter, then whole (as Claude Code sends both). */
function say(text) {
  const id = `msg_${++messages}`;
  out({ type: 'stream_event', event: { type: 'message_start', message: { id } } });
  for (let i = 0; i < text.length; i += 4) delta(text.slice(i, i + 4));
  out({ type: 'assistant', message: { id, content: [{ type: 'text', text }] } });
}
const finish = (text) => {
  out({ type: 'result', subtype: 'success', is_error: false, terminal_reason: 'completed', result: text, session_id: sessionId });
  out({ type: 'system', subtype: 'session_state_changed', state: 'idle' });
};

/** What waits for a line from the host: a question's answer, a stop. */
let waiting = null;
let stopped = false;

async function turn(text) {
  out({ type: 'system', subtype: 'session_state_changed', state: 'running' });
  out({ type: 'system', subtype: 'init', session_id: sessionId, model: 'fake-model', cwd: process.cwd() });
  const [word, ...rest] = text.trim().split(/\s+/);
  if (word === 'ask') {
    const input = { command: 'echo hi', description: 'say hi' };
    out({ type: 'assistant', message: { id: `msg_${++messages}`, content: [{ type: 'tool_use', id: 'tool-ask', name: 'Bash', input }] } });
    out({ type: 'control_request', request_id: 'req-1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input, tool_use_id: 'tool-ask' } });
    const answer = await new Promise((resolve) => { waiting = resolve; });
    const allowed = answer?.behavior === 'allow';
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-ask', is_error: !allowed, content: allowed ? 'hi' : answer?.message ?? '' }] } });
    const said = allowed ? `許可されました: ${JSON.stringify(answer.updatedInput)}` : '断られました';
    say(said);
    return finish(said);
  }
  if (word === 'slow' || word === 'deaf') {
    out({ type: 'stream_event', event: { type: 'message_start', message: { id: `msg_${++messages}` } } });
    stopped = false;
    for (let i = 0; i < 400 && !(stopped && word === 'slow'); i++) { delta(`${i} `); await sleep(25); }
    if (stopped && word === 'slow') {
      out({ type: 'result', subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming', session_id: sessionId });
      out({ type: 'system', subtype: 'session_state_changed', state: 'idle' });
      return undefined;
    }
    return finish('done');
  }
  if (word === 'crash') {
    out({ type: 'stream_event', event: { type: 'message_start', message: { id: `msg_${++messages}` } } });
    delta('あ');
    process.stderr.write('fake claude: boom\n');
    await sleep(30);
    process.exit(3);
  }
  if (word === 'draw') {
    const file = path.resolve(rest[0] ?? 'a.konai');
    const id = `tool-${randomBytes(3).toString('hex')}`;
    out({ type: 'assistant', message: { id: `msg_${++messages}`, content: [{ type: 'tool_use', id, name: 'mcp__konai-draw__apply_ops', input: { file: rest[0], ops: [] } }] } });
    let failed = false;
    try {
      const drawing = JSON.parse(readFileSync(file, 'utf8'));
      drawing.elements.push({ id: randomBytes(8).toString('hex'), type: 'rectangle', x: 400 + drawing.elements.length * 30, y: 200, width: 120, height: 70, key: `fake${drawing.elements.length}` });
      writeFileSync(`${file}.tmp`, JSON.stringify(drawing));
      renameSync(`${file}.tmp`, file);
    } catch {
      failed = true;
    }
    await sleep(Number(process.env.FAKE_CLAUDE_DRAW_MS ?? 0));
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: failed, content: failed ? 'no' : 'ok' }] } });
    say(failed ? '描けませんでした。' : '箱を 1 つ足しました。');
    return finish('');
  }
  const said = word === 'cwd' ? process.cwd() : word === 'args' ? JSON.stringify(argv) : word === 'pid' ? String(process.pid) : `「${text}」と聞きました。`;
  say(said);
  return finish(said);
}

let buffer = '';
let chain = Promise.resolve();
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
    const line = buffer.slice(0, at);
    buffer = buffer.slice(at + 1);
    let message;
    try { message = JSON.parse(line); } catch { continue; }
    if (message.type === 'user') {
      const text = message.message?.content?.[0]?.text ?? '';
      chain = chain.then(() => turn(text));
    } else if (message.type === 'control_response' && waiting) {
      const resolve = waiting;
      waiting = null;
      resolve(message.response?.response);
    } else if (message.type === 'control_request' && message.request?.subtype === 'interrupt') {
      stopped = true;
      out({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: { still_queued: [] } } });
    }
  }
});
process.stdin.on('end', () => { if (stubborn) return; void chain.then(() => process.exit(0)); if (waiting) process.exit(0); });
