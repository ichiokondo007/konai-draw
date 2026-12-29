// The chat in the app (docs/superpowers/specs/2026-12-22-chat-design.md): the page's requests go to the person's
// own Claude Code (chatSession.ts), started in the folder of the open drawing with this app's MCP server and no
// other; what it says comes back to the page as notes. Every window has its own conversation, about its own
// drawing — its own agent, its own files to start it with —, and they may run at the same time; a window's
// conversation ends with 新しい会話 there, or with the window. Only a drawing the person
// opened or saved through a dialog can be talked about: its folder is what the agent may read.
import { ipcMain } from 'electron';
import type { WebContents } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import os from 'node:os';
import { systemPrompt } from '../core/chat.ts';
import type { ChatNote } from '../core/chat.ts';
import { createChatSession } from './chatSession.ts';
import type { ChatSession } from './chatSession.ts';
import { claudeCandidates, mcpConfig, relativeDrawing, startCommand, workRoot } from './chatPaths.ts';
import type { ChatSent } from '../konai-api.ts';

/** Where the person is told how to get Claude Code. */
export const CLAUDE_CODE_URL = 'https://claude.com/claude-code';
/** A request longer than this is not sent (the page says so). */
export const MAX_REQUEST = 20000;

interface Deps {
  userFile: (name: string) => string;
  /** This app's data folder: the MCP server reads the settings and what is selected from it. */
  userData: () => string;
  /** The app's folder when it runs from the repository, '' when installed (the MCP server starts the app again for a picture). */
  appDir: () => string;
  /** out/mcp.cjs. */
  script: string;
  /** `file` is one the person opened or saved through a dialog. */
  approved: (file: string) => boolean;
  /** Tell the page `to`. */
  send: (to: WebContents, note: ChatNote) => void;
  openExternal: (url: string) => void;
}

/** The first of `files` that is there and may be run (a script is run by this program: it need only be there). */
async function firstThere(files: readonly string[]): Promise<string | null> {
  for (const file of files) {
    try {
      await fs.access(file, process.platform === 'win32' || startCommand(file, '').asNode ? constants.F_OK : constants.X_OK);
      if ((await fs.stat(file)).isFile()) return file;
    } catch {
      // Not here: the next place.
    }
  }
  return null;
}

/** A window's conversation: its agent, the folder it works in, the drawing it was last told of, and its two files. */
interface Talk { session: ChatSession; root: string; told: string; files: { mcpConfig: string; promptFile: string } }

/** Registers the chat's calls; what it gives back ends a conversation (`of`: that page's — its window closes; null: all of them — the app quits). */
export function registerChatIpc(deps: Deps): { end: (of: WebContents | null) => void } {
  /** The conversations, by the page each is in: every window has its own, and they may run at the same time. */
  const talks = new Map<WebContents, Talk>();

  const findClaude = (): Promise<string | null> => firstThere(claudeCandidates({ platform: process.platform, env: process.env, home: os.homedir() }));
  /**
   * The files a conversation is started with (its MCP server's settings, its prompt): its own, under names no
   * other conversation has — another window's does not write over them, and the tidying after a conversation
   * that ended (新しい会話) does not take away those of the one begun right after it in the same window.
   */
  let made = 0;
  const filesFor = (page: WebContents): Talk['files'] => {
    const n = `${page.id}-${++made}`;
    return { mcpConfig: deps.userFile(path.join('chat', `mcp-${n}.json`)), promptFile: deps.userFile(path.join('chat', `prompt-${n}.txt`)) };
  };
  const end = (page: WebContents): void => {
    const talk = talks.get(page);
    if (!talk) return;
    talks.delete(page);
    // (Its files go once its agent is gone: an agent that is starting may still be reading them.)
    void Promise.resolve(talk.session.end()).catch(() => undefined).then(() => {
      for (const file of Object.values(talk.files)) void fs.rm(file, { force: true }).catch(() => undefined);
    });
  };

  ipcMain.handle('chat-status', async (): Promise<{ claude: boolean }> => ({ claude: (await findClaude()) !== null }));

  ipcMain.handle('chat-send', async (e, text: unknown, drawing: unknown): Promise<ChatSent> => {
    const page = e.sender;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_REQUEST) return { ok: false, error: 'failed' };
    if (typeof drawing !== 'string' || !deps.approved(drawing)) return { ok: false, error: 'not-saved' };
    if (talks.get(page)?.session.running()) return { ok: false, error: 'busy' };
    const claude = await findClaude();
    if (!claude) return { ok: false, error: 'no-claude' };
    const dir = workRoot(drawing, (d) => existsSync(path.join(d, '.git')));
    const name = relativeDrawing(dir, drawing);
    const before = talks.get(page);
    if (before && dir !== before.root) {
      // Another folder: the agent of the old one may not read it. A new conversation.
      end(page);
      deps.send(page, { kind: 'restarted' });
    }
    const files = talks.get(page)?.files ?? filesFor(page);
    try {
      await fs.mkdir(deps.userFile('chat'), { recursive: true });
      await fs.writeFile(files.mcpConfig, mcpConfig({ execPath: process.execPath, script: deps.script, appDir: deps.appDir(), workDir: dir, userData: deps.userData() }));
      await fs.writeFile(files.promptFile, systemPrompt(name));
    } catch {
      return { ok: false, error: 'failed' };
    }
    // (Asked twice in the same moment, or its window gone meanwhile: files written for a conversation that is not begun are taken away.)
    let talk = talks.get(page);
    if (talk?.session.running() || page.isDestroyed()) {
      if (talk?.files !== files) for (const file of Object.values(files)) void fs.rm(file, { force: true }).catch(() => undefined);
      return { ok: false, error: page.isDestroyed() ? 'failed' : 'busy' };
    }
    // (Begun meanwhile by a request of the same moment: that conversation's files are the ones.)
    if (talk && talk.files !== files) for (const file of Object.values(files)) void fs.rm(file, { force: true }).catch(() => undefined);
    const with_ = talk?.files ?? files;
    if (!talk) {
      // Claude Code installed with npm is a script that needs node: its own folder is looked in too.
      const env = { ...process.env, PATH: [process.env.PATH ?? process.env.Path ?? '', path.dirname(claude)].filter(Boolean).join(path.delimiter) };
      const begun: ChatSession = createChatSession({
        claude, execPath: process.execPath, env,
        // (An agent ended for a new conversation says nothing more; this is for what was already on its way.)
        // What it says goes to its own page, and to no other.
        onEvent: (event) => { if (talks.get(page)?.session === begun) deps.send(page, event); },
        onError: (why) => { if (talks.get(page)?.session === begun) deps.send(page, { kind: 'error', text: why }); },
      });
      talk = { session: begun, root: dir, told: name, files };
      talks.set(page, talk);
    }
    // The drawing open is another than the one the agent was told of (saved under a new name, another one opened).
    const said = name === talk.told ? text : `(The drawing open beside this chat is now ${JSON.stringify(name)}.)\n\n${text}`;
    talk.told = name;
    talk.session.send(said, { cwd: dir, ...with_, model: process.env.KONAI_CHAT_MODEL || null });
    return { ok: true };
  });

  ipcMain.on('chat-answer', (e, requestId: unknown, allow: unknown) => {
    if (typeof requestId === 'string') talks.get(e.sender)?.session.answer(requestId, allow === true);
  });
  ipcMain.on('chat-stop', (e) => { talks.get(e.sender)?.session.stop(); });
  ipcMain.on('chat-reset', (e) => { end(e.sender); });
  ipcMain.on('chat-help', () => { deps.openExternal(CLAUDE_CODE_URL); });

  return { end: (of) => { for (const page of of === null ? [...talks.keys()] : [of]) end(page); } };
}
