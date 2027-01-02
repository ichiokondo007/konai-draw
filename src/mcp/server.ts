// The konai-draw MCP server: stdio, for Claude Code and other MCP clients. It edits .konai files in the folder
// it was started in (see tools.ts) and renders them to PNG with konai-draw itself (see render.ts).
// Run: node out/mcp.cjs, or konai-draw --mcp. stdout carries MCP messages only; anything else goes to stderr.
import { existsSync } from 'node:fs';
import { chooseWorkDir } from './workDir.ts';
import { sweepScratch } from './scratch.ts';
import os from 'node:os';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';
import { BUILD, buildVersion } from '../core/buildInfo.ts';
import { createTools } from './tools.ts';
import type { ToolResult } from './tools.ts';
import { renderFile } from './render.ts';
import { guideText, instructionsFor } from './guide.ts';

/** What a tool answers: text and pictures, and whether it is an error. */
type Reply = { content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]; isError?: boolean };

/** A tool's answer to the client: JSON text, or an error. */
function reply(r: ToolResult): Reply {
  return r.ok
    ? { content: [{ type: 'text', text: JSON.stringify(r.data) }] }
    : { content: [{ type: 'text', text: r.error }], isError: true };
}

/** Where konai-draw keeps its settings (the library's folder is read from there). */
function defaultUserData(): string {
  if (process.env.KONAI_USER_DATA) return process.env.KONAI_USER_DATA;
  if (process.platform === 'win32') return path.join(process.env.APPDATA ?? os.homedir(), 'konai-draw');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'konai-draw');
  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'), 'konai-draw');
}

export async function startServer(): Promise<void> {
  // The folder to work in: said at the start, the client's project folder, or where this was started (workDir.ts).
  const chosen = chooseWorkDir({ argv: process.argv, env: process.env, cwd: process.cwd(), execPath: process.execPath, platform: process.platform });
  const missing = 'dir' in chosen && !existsSync(chosen.dir) ? `the working folder ${chosen.dir} (${chosen.from}) does not exist` : null;
  const noFolder = 'error' in chosen ? chosen.error : missing;
  if (noFolder) process.stderr.write(`konai-draw MCP server: ${noFolder}\n`);
  // (With no folder, nothing is read from where the server happens to stand either.)
  const tools = createTools({ cwd: 'dir' in chosen && !missing ? chosen.dir : path.join(os.tmpdir(), 'konai-draw-no-working-folder'), userDataDir: defaultUserData(), ...(noFolder ? { noFolder } : {}) });
  // Scratch folders a killed server or render left behind (a day old or more) are taken away.
  void sweepScratch(os.tmpdir(), Date.now());
  // The settings as they are when the server starts go into the instructions (themes, defaults, fonts, the user's
  // own words); the tools read them again at every call.
  const atStart = await tools.settings();
  for (const p of atStart.problems) process.stderr.write(`konai-draw MCP server: ${p}\n`);
  const server = new McpServer({ name: 'konai-draw', version: buildVersion(BUILD) }, { instructions: instructionsFor(atStart.settings, await tools.templates()) });
  const file = z.string().describe('Path of the .konai file, inside the working folder');

  server.registerTool('describe', {
    description: 'The drawing in a .konai file: revision, bounds, and each element (id, key, type — a box is named by its shape: rectangle, cylinder, cloud… —, place, size, colours, texts, ports, connections), and what looks wrong in it (warnings, hints).',
    inputSchema: z.object({ file }),
  }, async ({ file }) => reply(await tools.describe(file)));

  server.registerTool('apply_ops', {
    description: 'Apply a list of drawing operations to a .konai file, all or nothing (their short forms: the server instructions; in full: guide). Returns the new revision, ids, refs, warnings (to mend) and hints (may be better mended). '
      + 'One operation each, not boxes and lines one by one (worked examples: list_templates): sequence, er, swimlane, mindmap, fishbone, json, wireframe (screens), manual (numbered steps). Looks by name: theme on a diagram — for a coloured-pencil look (色鉛筆) theme:"pencil", or fillStyle:"pencil" on each box (pencil, not hachure: hachure is plain hatching).',
    inputSchema: z.object({
      file,
      ops: z.array(z.record(z.string(), z.unknown())).describe('Operations, e.g. {"op":"create","element":{"type":"rectangle","key":"api","x":0,"y":0,"labels":{"center":"API"}}}'),
      expectedRevision: z.string().optional(),
    }),
  }, async ({ file, ops, expectedRevision }) => reply(await tools.applyOps(file, ops, expectedRevision)));

  server.registerTool('undo', {
    description: 'Undo the last change this server made to the file (one step per call).',
    inputSchema: z.object({ file }),
  }, async ({ file }) => reply(await tools.undo(file)));

  server.registerTool('render', {
    description: 'Draw the file as konai-draw does and return it as a PNG image (long side at most 1600 px, or what the settings say). Optionally only a region. '
      + 'With showIds:true every element gets a small tag in the picture and a table (tag, use, type, text, group) comes with it: use it when you are not sure which element is which. '
      + 'A tag that is a key can be written in operations as it is. A tag that is the start of an id CANNOT: write the whole id, which is in the table\'s "use" column on that tag\'s row. '
      + 'The tags are only in this picture (not in the file); look at the finished drawing without showIds.',
    inputSchema: z.object({
      file,
      region: z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }).optional(),
      showIds: z.boolean().optional().describe('Tag every element, and return the table'),
    }),
  }, async ({ file, region, showIds }): Promise<Reply> => {
    const full = await tools.filePath(file);
    if (typeof full !== 'string') return reply({ ok: false, error: full.error });
    const table = showIds ? await tools.idTable(file, region ?? null) : null;
    if (table !== null && typeof table !== 'string') return reply({ ok: false, error: table.error });
    const png = await renderFile(full, region ?? null, showIds === true, (await tools.settings()).settings.mcp.renderMaxSide);
    if (typeof png === 'string') return reply({ ok: false, error: png });
    const picture: Reply['content'][number] = { type: 'image', data: png.toString('base64'), mimeType: 'image/png' };
    // A Mermaid diagram that could not be drawn is a frame in the picture: said beside it.
    const undrawn = await tools.undrawn(file, region ?? null);
    const said: Reply['content'] = undrawn.length ? [{ type: 'text', text: JSON.stringify({ warnings: undrawn }) }] : [];
    if (table === null) return { content: [picture, ...said] };
    const how = 'Tags in the picture, and what to write for each in operations ("use": a key as it is, or the whole id — the short start of an id shown in a tag is not accepted). Columns are tab-separated.';
    return { content: [picture, { type: 'text', text: `${how}\n${table}` }, ...said] };
  });

  server.registerTool('export', {
    description: 'Write the drawing to a PNG or SVG file: for a README, a document, a slide. render is for you to look; export is the finished picture, drawn as konai-draw draws it. '
      + 'Answers with the path, the size and whether the PNG carries its drawing (carriesDrawing), no image. Writing it again after a change replaces it. '
      + 'A PNG is the picture alone; asked for one that can be edited later (あとで直せる PNG), give embed:true.',
    inputSchema: z.object({
      file,
      path: z.string().describe('Where to write it: a .png or .svg inside the working folder, e.g. "docs/arch.png" (folders are made)'),
      scale: z.number().optional().describe('Pixels per px, 1 to 4 (2)'),
      padding: z.number().optional().describe('Room round the drawing in px (16)'),
      background: z.string().optional().describe('"transparent", or a colour; left out: the drawing\'s paper'),
      only: z.array(z.string()).optional().describe('Keys of the part to export; a frame brings what it holds. Left out: the whole drawing'),
      embed: z.boolean().optional().describe('true: the PNG carries its drawing, so konai-draw can open it and change it (not when it has a blur). Left out: the picture alone; over a PNG that carries one, say true or false'),
    }),
  }, async ({ file, path: to, scale, padding, background, only, embed }) => reply(await tools.exportTo(file, to, { scale, padding, background, only, embed })));

  server.registerTool('list_icons', {
    description: 'Find pictures in the konai-draw asset libraries (their folders are chosen in the app) by name, description or tag — in Japanese or English, as they were tagged. '
      + 'Best matches first: a tag that is the very word, then a name with it, then the starred (favorite). Use an id as {type:"image", icon:id} or as a diagram node\'s icon. '
      + 'With an empty query the answer also lists the tags in use and the libraries: look there for the words to ask with.',
    inputSchema: z.object({
      query: z.string().describe('Words to look for; empty for all (with the tags and libraries there are)'),
      tag: z.string().optional().describe('Only pictures with exactly this tag'),
      library: z.string().optional().describe('Only this library (its id or name); all libraries when left out'),
    }),
  }, async ({ query, tag, library }) => reply(await tools.listIcons(query, tag, library)));

  server.registerTool('list_templates', {
    description: 'The templates of this setup: drawings kept to start from (the working folder\'s konai-draw.templates/, the user\'s, and a few that come with konai-draw), found by name, description or tag. '
      + 'Each comes with its slots — the places meant to be written over: key, hint, present text. Place one with apply_ops: {op:"template", id, fill:{slotKey:"new text"}}. One made by a diagram kind has how, the operation that made it: for other contents (more steps, your JSON) give apply_ops that operation rewritten, not the template. No pictures are returned: render after placing.',
    inputSchema: z.object({
      query: z.string().describe('Words to look for; empty for all (with the tags there are)'),
      tag: z.string().optional().describe('Only templates with exactly this tag'),
      kind: z.string().optional().describe('Only templates made with this diagram kind: sequence, er, swimlane, mindmap, fishbone, json, wireframe, manual'),
    }),
  }, async ({ query, tag, kind }) => reply(await tools.listTemplates(query, tag, kind)));

  server.registerTool('guide', {
    description: 'The manual of apply_ops: every operation in full, with examples. Call it before using a field the server instructions do not show.',
    inputSchema: z.object({ topic: z.string().optional().describe('An operation (mindmap, connect…) or a part (ports, table, style…); left out: all of it, long') }),
  }, async ({ topic }): Promise<Reply> => {
    const said = guideText(topic, (await tools.settings()).settings, await tools.templates());
    return 'text' in said ? { content: [{ type: 'text', text: said.text }] } : reply({ ok: false, error: said.error });
  });

  await server.connect(new StdioServerTransport());
}

startServer().catch((err: unknown) => {
  process.stderr.write(`konai-draw MCP server failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
  process.exit(1);
});
