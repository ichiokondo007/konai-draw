// Drawing a .konai file to PNG with konai-draw itself: it is started headless with --konai-render (see
// src/main/main.ts), so the picture is what the app's PNG export draws, fonts and all.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tidy } from './scratch.ts';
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

/** What an exported picture is (written beside it by konai-draw, see main.ts). */
export interface ExportInfo { width: number; height: number; bytes: number; scale: number; lowered: boolean; elements: number; carried: boolean; notCarried?: 'blur' }

/**
 * The drawing in `file` (or the part the options name) as a PNG to hand on, at `output`'s place: drawn by
 * konai-draw itself as its PNG export draws, marked as its export and carrying the drawing when it may. The
 * picture's bytes and what it is, or why it could not be made. `options`: see core/exportOptions.ts.
 */
export async function exportFile(file: string, options: unknown): Promise<{ png: Buffer; info: ExportInfo } | string> {
  const env = currentEnv();
  if (!env.inElectron && !env.electronPath) return 'export needs konai-draw: run this server as konai-draw --mcp, or from the repository with its packages installed';
  const dir = await mkdtemp(path.join(os.tmpdir(), 'konai-mcp-export-'));
  const output = path.join(dir, 'drawing.png');
  try {
    // (The file's name says nothing: an SVG is written there too, when the options ask for one.)
    const { cmd, args } = renderCommand(env, file, output, null, 8000, path.join(dir, 'profile'));
    const why = await run(cmd, [...args, `--konai-export=${Buffer.from(JSON.stringify(options ?? {}), 'utf8').toString('base64')}`], 'export');
    if (why) return why;
    const info: unknown = JSON.parse(await readFile(`${output}.json`, 'utf8'));
    return { png: await readFile(output), info: info as ExportInfo };
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    // (Never at the cost of the picture: on Windows the app that just ended may still hold a file here.)
    await tidy(dir);
  }
}

/** konai-draw started for one picture: null when it made it, else why not. */
function run(cmd: string, args: string[], what: 'render' | 'export'): Promise<string | null> {
  const childEnv = { ...process.env };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  return new Promise<string | null>((resolve) => {
    const child = spawn(cmd, args, { env: childEnv, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += String(d); });
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(`${what} took longer than ${RENDER_TIMEOUT / 1000} s and was stopped`); }, RENDER_TIMEOUT);
    child.on('error', (err) => { clearTimeout(timer); resolve(`could not start konai-draw: ${err.message}`); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      const said = stderr.split('\n').filter((l) => l.startsWith('konai-draw render:')).map((l) => l.slice('konai-draw render:'.length).trim()).join(' ');
      resolve(code === 0 ? null : said || `konai-draw stopped with status ${String(code)}`);
    });
  });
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
    // (Never at the cost of the picture: on Windows the app that just ended may still hold a file here.)
    await tidy(dir);
  }
}
