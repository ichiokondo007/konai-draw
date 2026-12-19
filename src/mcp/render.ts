// Drawing a .konai file to PNG with konai-draw itself: it is started headless with --konai-render (see
// src/main/main.ts), so the picture is what the app's PNG export draws, fonts and all.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RENDER_SIDE } from '../core/settings.ts';
import type { Box } from '../core/types.ts';

/** A render that takes longer than this is stopped. */
const RENDER_TIMEOUT = 30000;

/** Where this server runs: inside Electron (konai-draw --mcp) or Node.js, and the paths it needs to start the app. */
export interface RenderEnv {
  inElectron: boolean;
  execPath: string;
  /** The repository's electron binary (Node.js only). */
  electronPath: string | null;
  /** The app's folder when it is not packaged ('' for an installed konai-draw). */
  appDir: string;
}

/** The command that renders `input` to `output`. */
export function renderCommand(env: RenderEnv, input: string, output: string, region: Box | null, maxSide: number, profile: string, ids = false): { cmd: string; args: string[] } {
  const cmd = env.inElectron ? env.execPath : env.electronPath ?? 'electron';
  const args = [
    ...(env.appDir ? [env.appDir] : []),
    '--ozone-platform=headless', '--konai-render', input, output, `--konai-max=${maxSide}`, `--konai-profile=${profile}`,
    ...(region ? [`--konai-region=${region.x},${region.y},${region.width},${region.height}`] : []),
    // A tag at every element, saying its key or the start of its id (see core/idTags.ts).
    ...(ids ? ['--konai-ids'] : []),
  ];
  return { cmd, args };
}

/** This process's render environment. */
function currentEnv(): RenderEnv {
  const inElectron = !!process.versions.electron;
  let electronPath: string | null = null;
  if (!inElectron) {
    // The electron package (a development dependency) gives its binary's path to Node.js.
    try {
      const p: unknown = require('electron');
      if (typeof p === 'string') electronPath = p;
    } catch {
      electronPath = null;
    }
  }
  // out/mcp.cjs lives in out/, one below the app's folder.
  const appDir = inElectron ? process.env.KONAI_APP_DIR ?? '' : path.resolve(__dirname, '..');
  return { inElectron, execPath: process.execPath, electronPath, appDir };
}

/** The PNG of the drawing (its long side at most `maxSide` px: pictures sent to an AI are kept small) in `file` (or of `region` of it), with id tags over it when `ids`, or why it could not be made. */
export async function renderFile(file: string, region: Box | null, ids = false, maxSide: number = RENDER_SIDE.usual): Promise<Buffer | string> {
  const env = currentEnv();
  if (!env.inElectron && !env.electronPath) return 'render needs konai-draw: run this server as konai-draw --mcp, or from the repository with its packages installed';
  const dir = await mkdtemp(path.join(os.tmpdir(), 'konai-mcp-render-'));
  const output = path.join(dir, 'drawing.png');
  try {
    // konai-draw's throwaway profile goes in this folder too, so it is removed even when the render is stopped.
    const { cmd, args } = renderCommand(env, file, output, region, maxSide, path.join(dir, 'profile'), ids);
    const childEnv = { ...process.env };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const why = await new Promise<string | null>((resolve) => {
      const child = spawn(cmd, args, { env: childEnv, stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (d) => { stderr += String(d); });
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(`render took longer than ${RENDER_TIMEOUT / 1000} s and was stopped`); }, RENDER_TIMEOUT);
      child.on('error', (err) => { clearTimeout(timer); resolve(`could not start konai-draw: ${err.message}`); });
      child.on('exit', (code) => {
        clearTimeout(timer);
        const said = stderr.split('\n').filter((l) => l.startsWith('konai-draw render:')).join(' ');
        resolve(code === 0 ? null : said || `konai-draw stopped with status ${String(code)}`);
      });
    });
    if (why) return why;
    return await readFile(output);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
