// A conversation with the person's Claude Code (docs/superpowers/specs/2026-12-22-chat-design.md §3.1): the
// program is started without a screen and kept for the conversation; requests, answers to its questions and a stop
// go to it as lines of JSON, and its lines come back read (core/chat.ts) as what the page is told. Node only, no
// Electron: the tests start a stand-in (tests/fixtures/fake-claude.mjs) the same way.
import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { answerLine, claudeArgs, createReader, interruptLine, userLine } from '../core/chat.ts';
import type { ChatEvent } from '../core/chat.ts';
import { cmdQuote, startCommand } from './chatPaths.ts';

/** Where and with what the agent is started (when it is not running yet). */
export interface ChatStart {
  /** The folder it works in. */
  cwd: string;
  /** The files of its MCP servers and of its added instructions. */
  mcpConfig: string;
  promptFile: string;
  model: string | null;
}

export interface ChatSession {
  /** A request. The agent is started for the first one, and again (going on with the same conversation) after it stopped. */
  send(text: string, start: ChatStart): void;
  /** Yes or no to the question `requestId`. One not asked, or asked of an agent that is gone, is nobody's. */
  answer(requestId: string, allow: boolean): void;
  /** Stop what is being done: every open question is answered no, the agent is told to stop, and is ended when it does not. */
  stop(): void;
  /**
   * The conversation is over: the agent is ended, nothing more is told. Settled once the process that was started
   * has ended (at once when there is none): until then its working folder is in use — Windows does not let it be
   * removed. (Started through a .cmd, that process is cmd.exe: Claude Code under it may end a moment later.) One
   * that does not end is told to, then killed; one that is there even then is waited for no more (END_GRACE_MS).
   */
  end(): Promise<void>;
  /** A request is under way. */
  running(): boolean;
  /** The conversation's id, once the agent said it. */
  sessionId(): string | null;
}

/** An agent told to stop that has not ended the request after this long (ms) is ended. */
const STOP_GRACE_MS = 3000;
/**
 * An agent whose input was closed and that has not ended after this long (ms) is told to end; after as long again
 * it is killed (one that does not hear the first: on Windows the first is a kill already); after as long again the
 * end is settled though it is still there.
 */
const END_GRACE_MS = 1500;
/** How much of what the agent wrote to stderr is kept, to say why it died. */
const STDERR_KEPT = 2000;

export function createChatSession(o: {
  /** Claude Code's program (see startCommand for a script and a .cmd). */
  claude: string;
  /** This program, to run a script with. */
  execPath: string;
  env: NodeJS.ProcessEnv;
  onEvent: (event: ChatEvent) => void;
  /** The agent could not be started, or died in the middle of a request: why. The request is over. */
  onError: (text: string) => void;
  stopGraceMs?: number;
  endGraceMs?: number;
}): ChatSession {
  let child: ChildProcessWithoutNullStreams | null = null;
  let read = createReader();
  let busy = false;
  let session: string | null = null;
  let ended = false;
  /** The agent's going, once the conversation is over. */
  let leaving: Promise<void> | null = null;
  /** The request under way was stopped by the person. */
  let stopping = false;
  let stopTimer: NodeJS.Timeout | undefined;
  let interrupts = 0;
  /** The questions not answered yet: what each would do (a yes hands it back). */
  const asked = new Map<string, unknown>();

  const write = (line: string): void => {
    if (child && !child.stdin.destroyed) child.stdin.write(`${line}\n`);
  };
  const over = (): void => {
    busy = false;
    stopping = false;
    clearTimeout(stopTimer);
    asked.clear();
  };

  function take(line: string): void {
    if (!line.trim()) return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    for (const event of read(message)) {
      if (event.kind === 'ready' && event.sessionId) session = event.sessionId;
      if (event.kind === 'ask') asked.set(event.requestId, event.input);
      if (event.kind === 'done') over();
      if (!ended) o.onEvent(event);
    }
  }

  function start(with_: ChatStart): boolean {
    const how = startCommand(o.claude, o.execPath);
    const args = [...how.prefix, ...claudeArgs({ mcpConfig: with_.mcpConfig, promptFile: with_.promptFile, resume: session, model: with_.model })];
    const env = { ...o.env };
    if (how.asNode) env.ELECTRON_RUN_AS_NODE = '1'; else delete env.ELECTRON_RUN_AS_NODE;
    let made: ChildProcessWithoutNullStreams;
    try {
      made = how.shell
        ? spawn(cmdQuote(how.command), args.map(cmdQuote), { cwd: with_.cwd, env, shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        : spawn(how.command, args, { cwd: with_.cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      o.onError(`Claude Code を起動できませんでした（${err instanceof Error ? err.message : String(err)}）`);
      return false;
    }
    child = made;
    read = createReader();
    let buffer = '', stderr = '';
    // As text: a letter of several bytes cut between two chunks comes whole.
    made.stdout.setEncoding('utf8');
    made.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        take(line);
      }
    });
    made.stderr.setEncoding('utf8');
    made.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-STDERR_KEPT); });
    // A line written to an agent that just died is nobody's.
    made.stdin.on('error', () => undefined);
    const gone = (why: string): void => {
      if (child !== made) return;
      child = null;
      const was = busy, byStop = stopping;
      over();
      if (ended || !was) return;
      if (byStop) o.onEvent({ kind: 'done', outcome: 'stopped', text: '' });
      else o.onError(why);
    };
    made.on('error', (err) => gone(`Claude Code を起動できませんでした（${err.message}）`));
    made.on('exit', (code, signal) => gone(`Claude Code が途中で終了しました（${signal ?? `状態 ${String(code)}`}）${stderr.trim() ? `\n${stderr.trim()}` : ''}`));
    return true;
  }

  /** The agent is ended; settled once its process has ended, or was waited for as long as is waited (END_GRACE_MS). */
  function kill(): Promise<void> {
    const going = child;
    if (!going || going.exitCode !== null || going.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      const grace = o.endGraceMs ?? END_GRACE_MS;
      const there = (): boolean => going.exitCode === null && going.signalCode === null;
      const done = (): void => { for (const timer of timers) clearTimeout(timer); resolve(); };
      // With its input closed Claude Code ends by itself (and its MCP server with it); if it does not, it is told
      // to end; one that does not hear that is killed; and one still there is left: nobody waits for ever.
      const timers = [
        setTimeout(() => { if (there()) going.kill(); }, grace),
        setTimeout(() => { if (there()) going.kill('SIGKILL'); }, 2 * grace),
        setTimeout(done, 3 * grace),
      ];
      // (The app does not wait for these to quit.)
      for (const timer of timers) timer.unref();
      going.once('exit', done);
      // One that could not be started has no exit.
      going.once('error', done);
      going.stdin.end();
    });
  }

  return {
    send(text, with_) {
      if (ended || busy) return;
      if (!child && !start(with_)) return;
      busy = true;
      write(userLine(text));
    },
    answer(requestId, allow) {
      if (!asked.has(requestId)) return;
      write(answerLine(requestId, allow, asked.get(requestId)));
      asked.delete(requestId);
    },
    stop() {
      if (!busy || !child || stopping) return;
      stopping = true;
      for (const [id, input] of asked) write(answerLine(id, false, input));
      asked.clear();
      write(interruptLine(`konai-stop-${++interrupts}`));
      const stuck = child;
      stopTimer = setTimeout(() => { if (child === stuck && busy) stuck.kill(); }, o.stopGraceMs ?? STOP_GRACE_MS);
    },
    end() {
      ended = true;
      over();
      // (Asked a second time: the same going.)
      leaving ??= kill();
      child = null;
      return leaving;
    },
    running: () => busy,
    sessionId: () => session,
  };
}
