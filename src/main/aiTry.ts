// konai-draw tried as an AI's MCP server: started as the registration says, asked who it is and what tools it has,
// and ended again. It gets only the few variables an AI hands on (Codex and Claude Desktop leave the rest out), so
// that what works here works there. However it goes, nothing that was started is left running. Node only.
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { TryFailure } from '../core/aiConnect.ts';
import type { AiTried } from '../konai-api.ts';

const HANDED_ON: Readonly<Record<'win32' | 'other', readonly string[]>> = {
  win32: ['APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'PATH', 'PROCESSOR_ARCHITECTURE', 'PROGRAMFILES', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERNAME', 'USERPROFILE'],
  other: ['HOME', 'LANG', 'LOGNAME', 'PATH', 'SHELL', 'TERM', 'TMPDIR', 'USER'],
};
/** How long the answers are waited for (the first start of a program may be looked through by a virus scanner), and how long the end after them. */
const ANSWER_MS = 30000, END_MS = 4000;

export interface TryHow { command: string; args: readonly string[]; cwd: string; env: NodeJS.ProcessEnv; platform: string; answerMs?: number; endMs?: number }
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

/** The program and all it started, stopped at once. */
function stop(child: ChildProcess, platform: string): void {
  if (child.pid === undefined) return;
  if (platform === 'win32') {
    if (child.exitCode === null) spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  // (It was started as the head of a group of its own.)
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* all gone */ }
}

export async function tryServer(how: TryHow): Promise<AiTried> {
  const env: NodeJS.ProcessEnv = {};
  for (const name of [...HANDED_ON[how.platform === 'win32' ? 'win32' : 'other'], 'KONAI_APP_DATA']) if (how.env[name] !== undefined) env[name] = how.env[name];
  let child: ChildProcess;
  try {
    child = spawn(how.command, [...how.args], { cwd: how.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: how.platform !== 'win32' });
  } catch (err) {
    return { ok: false, why: 'refused', detail: String(err) };
  }
  const { stdin, stdout, stderr } = child;
  let said = '';
  const gone = new Promise<void>((r) => { child.once('exit', () => r()); child.once('error', () => r()); });
  // (The app ends meanwhile: so does this.)
  const atExit = (): void => stop(child, how.platform);
  process.on('exit', atExit);
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<AiTried>((resolve) => {
      const failed = (why: TryFailure, detail = ''): void => resolve({ ok: false, why, detail: detail || said.trim().split('\n').slice(-5).join('\n').slice(-600) });
      timer = setTimeout(() => failed('silent'), how.answerMs ?? ANSWER_MS);
      child.once('error', (err: NodeJS.ErrnoException) => failed(err.code === 'ENOENT' ? 'missing' : 'refused', err.message));
      // (Once its output is read to the end: the reason may be the last thing it says.)
      child.once('close', () => failed(/\bfuse|libfuse/i.test(said) ? 'fuse' : 'ended'));
      if (!stdin || !stdout || !stderr) return failed('refused');
      stdin.on('error', () => undefined);
      stderr.setEncoding('utf8').on('data', (text: string) => { said = (said + text).slice(-8000); });
      const ask = (message: object): void => { stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`); };
      let rest = '';
      stdout.setEncoding('utf8').on('data', (text: string) => {
        rest += text;
        for (let i; (i = rest.indexOf('\n')) >= 0;) {
          const line = rest.slice(0, i);
          rest = rest.slice(i + 1);
          let m: unknown;
          try { m = JSON.parse(line); } catch { continue; }
          if (!isRecord(m) || (m.id !== 1 && m.id !== 2)) continue;
          const result = isRecord(m.result) ? m.result : {};
          if (m.id === 1) {
            if (!isRecord(result.serverInfo) || result.serverInfo.name !== 'konai-draw') return failed('other', line.slice(0, 300));
            ask({ method: 'notifications/initialized' });
            ask({ id: 2, method: 'tools/list', params: {} });
          } else {
            const names = Array.isArray(result.tools) ? result.tools.map((t: unknown) => (isRecord(t) ? t.name : null)) : [];
            return names.includes('apply_ops') ? resolve({ ok: true, tools: names.length }) : failed('other', line.slice(0, 300));
          }
        }
        if (rest.length > 4_000_000) failed('other');
      });
      ask({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'konai-draw-try', version: '1' } } });
    });
  } finally {
    clearTimeout(timer);
    // Ended as an AI ends it — its input closed —, and stopped when it has not gone by then.
    stdin?.end();
    let late: NodeJS.Timeout | undefined;
    await Promise.race([gone, new Promise<void>((r) => { late = setTimeout(r, how.endMs ?? END_MS); })]);
    clearTimeout(late);
    stop(child, how.platform);
    process.off('exit', atExit);
  }
}
