// The chat in the app (docs/superpowers/specs/2026-12-22-chat-design.md): the page's requests go to the person's
// own Claude Code (chatSession.ts), started in the folder of the open drawing with this app's MCP server and no
// other; what it says comes back to the page as notes. One conversation at a time, in one window: the window
// that began it has it until it ends (新しい会話 there, the window closed); another window is told so meanwhile. Only a drawing the person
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

/** Registers the chat's calls; what it gives back ends the conversation (`of`: only when it is that page's — its window closes; null: the app quits). */
export function registerChatIpc(deps: Deps): { end: (of: WebContents | null) => void } {
  let session: ChatSession | null = null;
  /** The page the conversation is in. */
  let owner: WebContents | null = null;
  const mine = (page: WebContents): boolean => owner === page;
  /** The folder the conversation's agent works in, and the drawing it was last told of. */
  let root = '';
  let told = '';

  const findClaude = (): Promise<string | null> => firstThere(claudeCandidates({ platform: process.platform, env: process.env, home: os.homedir() }));
  const end = (): void => {
    void session?.end();
    session = null;
    owner = null;
    root = '';
    told = '';
  };

  ipcMain.handle('chat-status', async (): Promise<{ claude: boolean }> => ({ claude: (await findClaude()) !== null }));

  ipcMain.handle('chat-send', async (e, text: unknown, drawing: unknown): Promise<ChatSent> => {
    const page = e.sender;
    // (The conversation is another window's: not this one's to go on with, and its agent is not told of this drawing.)
    if (session && owner && owner !== page && !owner.isDestroyed()) return { ok: false, error: 'elsewhere' };
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_REQUEST) return { ok: false, error: 'failed' };
    if (typeof drawing !== 'string' || !deps.approved(drawing)) return { ok: false, error: 'not-saved' };
    if (session?.running()) return { ok: false, error: 'busy' };
    const claude = await findClaude();
    if (!claude) return { ok: false, error: 'no-claude' };
    const dir = workRoot(drawing, (d) => existsSync(path.join(d, '.git')));
    const name = relativeDrawing(dir, drawing);
    if (session && dir !== root) {
      // Another folder: the agent of the old one may not read it. A new conversation.
      end();
      deps.send(page, { kind: 'restarted' });
    }
    const files = { mcpConfig: deps.userFile(path.join('chat', 'mcp.json')), promptFile: deps.userFile(path.join('chat', 'prompt.txt')) };
    try {
      await fs.mkdir(deps.userFile('chat'), { recursive: true });
      await fs.writeFile(files.mcpConfig, mcpConfig({ execPath: process.execPath, script: deps.script, appDir: deps.appDir(), workDir: dir, userData: deps.userData() }));
      await fs.writeFile(files.promptFile, systemPrompt(name));
    } catch {
      return { ok: false, error: 'failed' };
    }
    if (!session) {
      // Claude Code installed with npm is a script that needs node: its own folder is looked in too.
      const env = { ...process.env, PATH: [process.env.PATH ?? process.env.Path ?? '', path.dirname(claude)].filter(Boolean).join(path.delimiter) };
      const begun: ChatSession = createChatSession({
        claude, execPath: process.execPath, env,
        // (An agent ended for a new conversation says nothing more; this is for what was already on its way.)
        onEvent: (event) => { if (session === begun) deps.send(page, event); },
        onError: (why) => { if (session === begun) deps.send(page, { kind: 'error', text: why }); },
      });
      session = begun;
      owner = page;
      root = dir;
      told = name;
    }
    // The drawing open is another than the one the agent was told of (saved under a new name, another one opened).
    const said = name === told ? text : `(The drawing open beside this chat is now ${JSON.stringify(name)}.)\n\n${text}`;
    told = name;
    session.send(said, { cwd: dir, ...files, model: process.env.KONAI_CHAT_MODEL || null });
    return { ok: true };
  });

  ipcMain.on('chat-answer', (e, requestId: unknown, allow: unknown) => {
    if (mine(e.sender) && typeof requestId === 'string') session?.answer(requestId, allow === true);
  });
  ipcMain.on('chat-stop', (e) => { if (mine(e.sender)) session?.stop(); });
  ipcMain.on('chat-reset', (e) => { if (mine(e.sender)) end(); });
  ipcMain.on('chat-help', () => { deps.openExternal(CLAUDE_CODE_URL); });

  return { end: (of) => { if (of === null || mine(of)) end(); } };
}
