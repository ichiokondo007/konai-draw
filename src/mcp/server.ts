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
import { SHAPE_HELP } from '../core/shapes.ts';
import { BUILD, buildVersion } from '../core/buildInfo.ts';
import { createTools } from './tools.ts';
import type { ToolResult } from './tools.ts';
import { renderFile } from './render.ts';
import { settingsGuide, templatesGuide } from './guide.ts';

const INSTRUCTIONS = `konai-draw makes hand-drawn diagrams (.konai files) for documents: rough architecture sketches,
wiring sketches, flow sketches. Draw with apply_ops (for boxes and arrows: its diagram operation, or mermaid for a Mermaid text;
sequence, er, swimlane, mindmap, fishbone, json, wireframe, manual for those), then look with
render and fix what looks wrong; export writes the finished picture to a PNG or SVG.

Files: a path to a .konai file inside the working folder (made if missing).
apply_ops takes a list of operations applied all or nothing. Give every element you will name again a key (a lasting
name: "mcu", "db"): later operations — in this call and in every later one — name it by that key. (A "ref" does the same
when no key is written: it becomes the key.) Coordinates are in px, y down. Leave sizes out unless they matter: shapes size
themselves to their labels (rectangle 160×80 at least).

The easy way for boxes and arrows is one diagram operation, with no coordinates:
{op:"diagram", layout?:"TB"|"LR"|"BT"|"RL"|"keep", theme?, nodes:[{key, label?, shape?, style?, icon?}],
 edges:[{from, to, label?, style?:"dashed"|"dotted"|{…}, kind?:"arrow"|"line", route?, key?}], groups:[{key, label?, members:[keys], style?, shape?:"cloud"}]}
${SHAPE_HELP}
Say each thing's role by its shape, the same role always the same shape; when unsure, rectangle. (An icon goes only in a rectangle.)
key: 1–64 characters, no space (no ">" in a node's or group's); describe shows it, and every operation takes a key
where it takes an id. groups are
frames drawn round their members (a group may hold groups; shape:"cloud": a cloud round them, as a soft background). icon: an id from list_icons, drawn in the node's box (a word
that is a picture's tag or name is taken too — "database", "データベース" — when it names one picture, or one starred:
the result's icons says which; else the refusal lists the ids).
A later diagram changes only what it names: a new key is made; a known key is changed in what you write (label, style,
shape, icon; an edge is connected elsewhere; a group's members are those you list); everything else stays. Nothing is
deleted — use delete with keys. An edge's key is "from>to" unless you give one (give one for a second line between the
same two). Unless layout is "keep", every keyed box is laid out again: in the direction you write, else the one this
drawing was last given (it is saved with the file; TB at first). layout:"keep" moves nothing: new boxes go under what
they are joined to. nodesep, ranksep, x, y as in layout. Texts, notes and tables are made with create (give them a key
to connect them). A wiring sketch (parts with pins) is made with create and connect instead: see ports below.

A Mermaid text goes in as it is, drawn by Mermaid in the hand-drawn look, as ONE element:
{op:"mermaid", text:"flowchart LR\n  web[Web] --> db[(Orders)]", key?, x?, y?}
- For what is given as Mermaid, and for state and class diagrams. Boxes to change, style or connect one by one:
  diagram instead.
- flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram and classDiagram are read; anything else, or a line
  that cannot be read, is refused with its line number. The text says the direction. Of its colours only light fills
  show; the lines and words take update's strokeColor.
- To change it: all its text (see describe) again, changed, with its key or id. Into boxes: {key, release:true}.

These are one operation each — not boxes and lines made one by one: a sequence diagram, an ER diagram, swimlanes, a mind
map, a fishbone (cause and effect), the structure of a JSON, screens (wireframes), a manual (numbered steps).
Given again, only what differs changes; describe lists the kinds a drawing holds. list_templates has a worked example
of each (its "how": write your own contents into it).
{op:"sequence", actors?:[{key, label?, shape?, after?}], messages:[{from, to, label?, kind?:"reply"|"async", key?, before?, after?}]}
- messages run from the top (keys m1, m2… unless given); with before / after (a message's or an actor's key) it adds to what is drawn.
{op:"er", tables:[{key, name?, columns?:[{name, type?, pk?, fk?:"table.column"}]}], relations?:[{from:"table.column", to:"table.column", kind?:"1-n", label?}]}
- no columns: an overview, tables by name (relations from:"table", to:"table").
{op:"swimlane", lanes:[{key, label}], steps:[{key, lane, label, shape?}], edges:[{from, to, label?}], direction?:"LR"|"TB"}
{op:"mindmap", root:{label, children:[{label, key?, children?}]}, sides?:"both"|"right"}
{op:"fishbone", effect, causes:[{label, causes:["cause", …]}]}: the effect at the right, a bone for each kind of cause.
{op:"json", value (or text: the JSON as text), title?}: each object a table of keys and values, a line from a row to what it holds.
{op:"wireframe", screens:[{key, title, device?:"phone"|"tablet"|"desktop", parts:[{type, label?, items?, key?, primary?}]}], links?:[{from:"screen.partKey", to:"screen", label?}]}
- parts, from the top: heading, text, input, textarea, select, checkbox, radio, button, link, image, list, table, tabs, nav,
  card {parts}, row {parts} (side by side), divider.
{op:"manual", title?, steps:[{title, text?, caution?, note?, screen?:{title?, parts}}]}: numbered steps, a screen beside its step.

Operations:
- create: {op:"create", ref?, element:{type, x, y, width?, height?, labels?, style?, key?, ...}}
  types: the box shapes (see shape above); blockArrow, brace, text {text, fontSize?}, note {text}, line/arrow {points:[[x,y],...]},
  freeshape {points} (a smooth closed outline),
  image {icon, x, y} (icon id from list_icons),
  effect {kind, x, y, width?, height?}: a hand-drawn mark to point at something — exclaim (!! speech bubble), sparkle,
  burst (focus lines round a box: give it the box's size plus a margin), accent (three little strokes), bars (three
  bars), heart, check, swoosh (curling arrow), scribble (ring scribbled round a thing), puff.
  table {x, y, rows:[["Destination","Next Hop"],["10.0.0.0/16","eth1"]], header?:true, labelSize?, labelFont?}: a
  hand-drawn table; columns fit their text (long text wraps at 280 px), the first row is a bold header unless header:false.
  headerColumn?:true makes the first column a header too (bold, thick line on its right). headerTextColor?: the header
  cells' text colour (null: as the lines; strokeColor is the lines and the other text, backgroundColor is painted under the body).
  update set: {cells:[{row, col, text?, fill?, align?:"left"|"center"|"right", bold?, italic?}], header?, headerColumn?, headerTextColor?, columnWidths?:[...],
  rowMinHeights?:[...] (a row's least height, 0 = as its text needs), width?, height?}
  (fill: a colour or null; colour a header row by filling its cells). tableInsert/tableDelete: {op, id, row} or {op, id, col}
  (insert before that row/col; the count adds at the end).
  labels (shapes): {center|top|bottom|left|right|topLeft|topRight|bottomLeft|bottomRight: "text"}; "\\n" breaks lines.
  A frame round other elements: {type:"rectangle", contains:[ids or refs], labels:{topLeft:"APP"}} (no x/y/size;
  dashed light gray by default; sent to the back). type:"cloud" there draws a cloud round them
  (update set:{contains} puts it round them again).
  ports — a part's pins: a box shape or a picture takes ports:{left:["VIN","GND"], right:["3V3","GPIO4","GND"]} (names by
  side: top, right, bottom, left; spread evenly along it, each drawn as a dot with its name inside; the box is sized
  to hold them). Never draw pins as little boxes or texts. One by one: ports:[{id?, name, side, at?:0..1}]. A name used
  again gets a numbered id (GND, GND#2).
  A wiring sketch is three things: (1) the parts with their ports; (2) one connect per wire from pin to pin; (3) for
  what many pins share (power, ground) one rail each — a LINE made with create, never a box — and one connect from each
  pin to that line: the wire drops onto the rail at its own height, with a joint dot. Wires may cross a rail.
  {op:"create", element:{type:"rectangle", key:"mcu", x:300, y:0, labels:{top:"MCU"}, ports:{left:["VIN","GND"], right:["GPIO4"]}}},
  {op:"connect", from:"mcu", fromPort:"GPIO4", to:"sensor", toPort:"DATA", kind:"line", route:"elbow"},
  {op:"create", element:{type:"line", key:"gnd", points:[[0,500],[900,500]], label:"GND"}},
  {op:"connect", from:"mcu", fromPort:"GND", to:"gnd", kind:"line", route:"elbow"}
- connect ties a line or arrow to two shapes, so it follows them when they move — use it for every line between things. (A
  line or arrow made with create and points is tied only where an end lies on a shape's outline, a port or another line.)
  {op:"connect", ref?, key?, from, to, kind?:"arrow"|"line", fromPort?, toPort?, fromSide?, fromAt?, toSide?, toAt?,
  route?:"straight"|"elbow"|"curve", via?:[[x,y],…], label?, style?:"dashed"|"dotted"|{…}, startArrowhead?, endArrowhead?,
  arrowheadSize?}. via: points the line is led through, in order (to keep it clear of other things), still tied at both ends:
  straight from point to point, or with route:"curve" one smooth curve through them — never draw a tied line with create and points.
  fromPort / toPort: the end sits on that port of the shape (by its id or name; "mcu.GPIO4" in from / to says the same; of
  several ports with one name, the free one nearest the other end is taken).
  fromRow / toRow: the end sits on that row of a table (its number from 0, or its first cell's words; "order.customer_id"
  in from / to says the same) and stays on it.
  from or to may be a line or arrow (a rail, see ports): the end drops onto it at its nearest point (toAt: 0..1 puts it at
  that share of the way along the line) and follows the line and the part. fromAnchor / toAnchor:[0..1, 0..1] puts an end
  on that point of a shape (a share of its width and height; inside it too). Arrowheads: "arrow" (open), "triangle" (filled) or null;
  arrowheadSize: "small"|"medium"|"large" (both ends; line/arrow create and update take them too). Sides: top, right, bottom, left (auto when left out); at: 0..1 along the
  side (left→right / top→bottom).
- reconnect: {op:"reconnect", id, from?, to?, fromPort?, toPort?, fromRow?, toRow?, fromSide?, fromAt?, toSide?, toAt?, fromAnchor?, toAnchor?}
  ("auto" removes a side, a port or an anchor). It also ties a loose end: {op:"reconnect", id:"line", to:"box"}.
- update: {op:"update", id, set:{x?, y?, width?, height?, angle?, strokeColor?, backgroundColor?, fillStyle?, strokeStyle?, strokeWidth?, ...,
  key? (a key, or null for none), icon? (a picture's, or an icon box's, picture anew), shape? (any box shape: the element made that shape in place, its id, text and lines kept),
  ports? (its ports anew, as in create; null: none — a line on a port that is gone keeps its place on that side),
  labels?:{center:"new text", top:…} (a shape's texts: the places written are set, null removes one, the others stay),
  text? (a text's or note's words; on a shape its centre text, on a line its label),
  smooth? (a pen stroke, type freedraw: true draws it smoothed, false as drawn; describe says smooth:true),
  points? (a line's or arrow's points anew, as in create: its ends let go of their shapes, and are tied again only
  where they now lie on a shape, a port or a line — reconnect ties an end anywhere)}}
  Style fields go in set itself; set:{style:{…}} is read the same.
- move {ids, dx, dy}, delete {ids}, duplicate {ids, dx?, dy?}, label {id, slot?, text} (slot left out: a shape's center, a line's own), reorder {ids, to:"front"|"back"|"forward"|"backward"},
  tableInsert / tableDelete (see table).
- paper: {op:"paper", color:"white"|"cream"|"gray"|"blue"|"#rrggbb"} the drawing's paper colour (kept with the file; a
  theme's own paper sets it too).
- group: {op:"group", ref?, ids} makes the things one group (moved and copied together; a group may hold groups). ungroup: {op:"ungroup", ids} takes a group apart (name the group, or any member for its outermost group).
  A group's id (or its ref) can stand in any "ids" list for all its members.
- align: {op:"align", ids, to:"left"|"center"|"right"|"top"|"middle"|"bottom"} lines things up.
  distribute: {op:"distribute", ids, direction:"horizontal"|"vertical"} equal gaps, the ends kept (3+ things).
  space: {op:"space", ids, direction, gap} one after another gap px apart from the first. For boxes and arrows, use layout.
- layout: {op:"layout", ids, direction?:"TB"|"LR"|"BT"|"RL", nodesep?, ranksep?, x?, y?, edges?:[[from,to],...],
  frames?, sides?:"flow"|"keep"} places things in ranks from the lines that connect them (edges: relations to use
  instead). The easy way to draw: create everything at x:0, y:0, connect, then one layout as the last operation of
  the same list — no coordinates to work out. TB top to bottom (default), LR left to right; nodesep 40, ranksep 60 px.
  Frames: a frame made with contains earlier in the same list, named in ids with the things inside it, has its
  insides laid out and is fitted round them. For a frame made in an earlier call, say what it holds:
  frames:{frameId:[ids]}; or frames:"auto" to read frames from where things stand (only for a drawing already laid
  out, not for things still at 0,0). A frame named without frames moves as one box, with what lies inside it.
  Things laid over each other on purpose (an icon on a box) must be one group first: a group is one box.
  Lines keep their route, label and arrowheads; their sides follow the flow (sides:"keep" leaves sides and "at" as
  they are, for wiring sketches); a straight line over several ranks is led round the boxes between (an elbow or
  curve is not: make such a line straight). x, y: the top-left of the whole (where it was when left out).

Style: {strokeColor?, backgroundColor?, fillStyle?: "solid"|"hachure"|"cross-hatch"|"pencil", fillDensity?: 1..5, fillAngle?, strokeStyle?: "solid"|"dashed"|"dotted",
strokeWidth?, roughness?: 0|1|2, opacity?, cornerRadius?, preset?, color?}. cornerRadius: the radius in px of the corners of a
rectangle, a frame, a note or a table (0: sharp; left out: a roundness that fits the size). fillStyle "pencil": coloured in as
with a coloured pencil; fillDensity: how close the lines of a hachure, cross-hatch or pencil fill
lie (1 light … 5 dense); fillAngle: the way they run, in degrees (-90..90; 0 level, 90 upright). A style may also be just "dashed", "dotted" or "solid".
A soft, hand-coloured look (the request says 色鉛筆, coloured pencil, やわらかい): theme:"pencil" on the diagram — or
fillStyle:"pencil" with a backgroundColor on each box — not hachure. To colour an area in so that it stands out
(この辺を塗って目立たせる): {op:"create", element:{type:"rectangle", contains:[keys of the things], style:{preset:"pencil", color:"yellow"}}}:
it is laid behind them.
To stress one thing (the request says 強調, highlight, emphasize) write style:"accent" — in create, on a diagram node or
edge, or {op:"update", id, set:{style:"accent"}} for a thing that is there — and no colour of your own: it is the
drawing's theme's way of stressing (see Themes below).
Colours: #rrggbb, transparent, black, white, or red, skyBlue, yellow, green, purple, orange, indigo, gray with an optional
level .1 (lightest) … .5 (darkest); a bare name is level 4 for lines and text, 2 for backgrounds.
Presets with a colour: {preset:"card", color:"skyBlue"}; presets: single, container (very light), card (light fill,
dark line), badge (strong fill), icon, pencil (no line, a pencil fill: the area coloured in, above; with x, y, width,
height instead of contains, send it behind with reorder to:"back"). Fields beside a preset go over it.

The result lists warnings — what looks wrong and can be mended in one step, each with how: shapes on top of each other,
a thing half out of its frame, a label too big, a line across a shape or over a text, texts on each other, a text too
small, a line's loose end lying on a shape, pins drawn as boxes, a filled shape drawn over the things it holds. Fix every one of them before you render or finish: a drawing with warnings left is not done. otherWarnings: N says that N more
stand elsewhere in the drawing (in what this call did not touch): describe lists them — mend those too. It may also list hints — lines
that cross, a text hard to read on its ground, a crowded side, a very wide or lopsided drawing: mend what can be
mended without harm (some crossings cannot be avoided), and do not go round in circles over them. describe lists both
for the whole drawing.
Not sure which element in the picture is which? render with showIds:true (each element gets a tag: see render).
Pass expectedRevision (from describe or the last apply_ops) to refuse changes when the file changed meanwhile.`;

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
  const server = new McpServer({ name: 'konai-draw', version: buildVersion(BUILD) }, { instructions: `${INSTRUCTIONS}\n${settingsGuide(atStart.settings)}${templatesGuide(await tools.templates())}` });
  const file = z.string().describe('Path of the .konai file, inside the working folder');

  server.registerTool('describe', {
    description: 'The drawing in a .konai file: revision, bounds, and each element (id, key, type — a box is named by its shape: rectangle, cylinder, cloud… —, place, size, colours, texts, ports, connections), and what looks wrong in it (warnings, hints).',
    inputSchema: z.object({ file }),
  }, async ({ file }) => reply(await tools.describe(file)));

  server.registerTool('apply_ops', {
    description: 'Apply a list of drawing operations to a .konai file, all or nothing (see the server instructions for the operations). Returns the new revision, ids, refs, warnings (to mend) and hints (may be better mended). '
      + 'One operation each, not boxes and lines one by one (forms: the instructions; worked examples: list_templates): sequence, er, swimlane, mindmap, fishbone, json, wireframe (screens), manual (numbered steps). Looks by name: theme on a diagram (the instructions list the themes) — for a coloured-pencil look (色鉛筆) theme:"pencil", or fillStyle:"pencil" on each box (pencil, not hachure: hachure is plain hatching).',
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
      + 'Answers with the path and size, no image. Writing it again after a change replaces it.',
    inputSchema: z.object({
      file,
      path: z.string().describe('Where to write it: a .png or .svg inside the working folder, e.g. "docs/arch.png" (folders are made)'),
      scale: z.number().optional().describe('Pixels per px, 1 to 4 (2)'),
      padding: z.number().optional().describe('Room round the drawing in px (16)'),
      background: z.string().optional().describe('"transparent", or a colour; left out: the drawing\'s paper'),
      only: z.array(z.string()).optional().describe('Keys of the part to export; a frame brings what it holds. Left out: the whole drawing'),
      embed: z.boolean().optional().describe('false: the PNG does not carry its drawing (it does unless told, so konai-draw can open it again)'),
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

  await server.connect(new StdioServerTransport());
}

startServer().catch((err: unknown) => {
  process.stderr.write(`konai-draw MCP server failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
  process.exit(1);
});
