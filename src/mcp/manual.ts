// The MCP server's manual: every operation in full, in parts. The guide tool gives it (a part, or all of it); the
// short form of each operation is in the instructions (guide.ts), of which a client may read the start only. Pure.
import { KIND_FORMS } from '../core/kindBase.ts';
import { SHAPE_HELP } from '../core/shapes.ts';

/** The parts, in the order they are read; each by the name guide takes. (themes, templates and setup come from the settings: guide.ts.) */
export const MANUAL = {
  basics: `Files: a path to a .konai file inside the working folder (made if missing).
apply_ops takes a list of operations applied all or nothing. Give every element you will name again a key (a lasting
name: "mcu", "db"): later operations — in this call and in every later one — name it by that key. (A "ref" does the same
when no key is written: it becomes the key.) Coordinates are in px, y down. Leave sizes out unless they matter: shapes size
themselves to their labels (rectangle 160×80 at least).`,
  diagram: `The easy way for boxes and arrows is one diagram operation, with no coordinates:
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
to connect them). A wiring sketch (parts with pins) is made with create and connect instead: see ports.`,
  mermaid: `A Mermaid text goes in as it is, drawn by Mermaid itself in the hand-drawn look, as ONE element:
{op:"mermaid", text:"flowchart LR\n  web[Web] --> db[(Orders)]", key?, x?, y?}
- For what is given as Mermaid, and for state and class diagrams. Boxes to be changed, styled or connected one by one:
  diagram instead.
- flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram and classDiagram are read; anything else, or a line
  that cannot be read, is refused with its line number. The text says the direction. Its colours
  show; update's style colours the rest. Its words are 20, its lines' 14; update's labelSize and labelFont lay it out again
  where it stands (a fontSize in the text wins).
- To change it: describe gives its text; give it all back, changed, with its key (or id).
- To make it boxes, lines and texts of the drawing's own: {op:"mermaid", key, release:true} (key alone; no way back but
  undo). They are called by the names of the text (a line: "from>to"; a name with a space or ">" is changed, and the
  warnings say to what). A diagram whose words or lines would be lost or lie on each other laid out anew (a
  sequence's notes, frames and numbers, a line to itself, many lines between the same two) is taken apart as it is seen: sequence, er… do not change that one. Nothing seen is dropped unsaid: what does not come along is in the warnings
  ("mermaid: released: …"). A line from outside stays, but is tied to nothing there: reconnect it.`,
  kinds: `These are one operation each — not boxes and lines made one by one: a sequence diagram, an ER diagram, swimlanes, a mind
map, a fishbone (cause and effect), the structure of a JSON, screens (wireframes), a manual (numbered steps).
Given again, only what differs changes; describe lists the kinds a drawing holds. list_templates has a worked example
of each (its "how": write your own contents into it).
${KIND_FORMS.sequence}
- messages run from the top (keys m1, m2… unless given); with before / after (a message's or an actor's key) it adds to what is drawn.
${KIND_FORMS.er}
- no columns: an overview, tables by name (relations from:"table", to:"table").
${KIND_FORMS.swimlane}
${KIND_FORMS.mindmap}
${KIND_FORMS.fishbone}: the effect at the right, a bone for each kind of cause.
${KIND_FORMS.json} (or text: the JSON as text): each object a table of keys and values, a line from a row to what it holds.
${KIND_FORMS.wireframe}
- parts, from the top: heading, text, input, textarea, select, checkbox, radio, button, link, image, list, table, tabs, nav,
  card, row (its parts side by side), divider. list, tabs, nav take items:["a", "b"]; table takes columns:["Name", "Date"] and
  rows:[["a", "b"]]; card and row take parts; input, textarea, select: placeholder, value; checkbox, radio: checked.
${KIND_FORMS.manual}: numbered steps, a screen beside its step.`,
  create: `- create: {op:"create", ref?, element:{type, x, y, width?, height?, labels?, style?, key?, ...}}
  types: the box shapes (see diagram); blockArrow, brace, text {text, fontSize?}, note {text}, line/arrow {points:[[x,y],...]},
  freeshape {points} (a smooth closed outline),
  image {icon, x, y} (icon id from list_icons),
  effect {kind, x, y, width?, height?}: a hand-drawn mark to point at something — exclaim (!! speech bubble), sparkle,
  burst (focus lines round a box: give it the box's size plus a margin), accent (three little strokes), bars (three
  bars), heart, check, swoosh (curling arrow), scribble (ring scribbled round a thing), puff.
  labels (shapes): {center|top|bottom|left|right|topLeft|topRight|bottomLeft|bottomRight: "text"}; "\\n" breaks lines.
  A frame round other elements: {type:"rectangle", contains:[ids or refs], labels:{topLeft:"APP"}} (no x/y/size;
  dashed light gray by default; sent to the back). type:"cloud" there draws a cloud round them
  (update set:{contains} puts it round them again).`,
  table: `  table {x, y, rows:[["Destination","Next Hop"],["10.0.0.0/16","eth1"]], header?:true, labelSize?, labelFont?}: a
  hand-drawn table; columns fit their text (long text wraps at 280 px), the first row is a bold header unless header:false.
  headerColumn?:true makes the first column a header too (bold, thick line on its right). headerTextColor?: the header
  cells' text colour (null: as the lines; strokeColor is the lines and the other text, backgroundColor is painted under the body).
  update set: {cells:[{row, col, text?, fill?, align?:"left"|"center"|"right", bold?, italic?}], header?, headerColumn?, headerTextColor?, columnWidths?:[...],
  rowMinHeights?:[...] (a row's least height, 0 = as its text needs), width?, height?}
  (fill: a colour or null; colour a header row by filling its cells). tableInsert/tableDelete: {op, id, row} or {op, id, col}
  (insert before that row/col; the count adds at the end).`,
  ports: `  ports — a part's pins: a box shape or a picture takes ports:{left:["VIN","GND"], right:["3V3","GPIO4","GND"]} (names by
  side: top, right, bottom, left; spread evenly along it, each drawn as a dot with its name inside; the box is sized
  to hold them). Never draw pins as little boxes or texts. One by one: ports:[{id?, name, side, at?:0..1}]. A name used
  again gets a numbered id (GND, GND#2).
  A wiring sketch is three things: (1) the parts with their ports; (2) one connect per wire from pin to pin; (3) for
  what many pins share (power, ground) one rail each — a LINE made with create, never a box — and one connect from each
  pin to that line: the wire drops onto the rail at its own height, with a joint dot. Wires may cross a rail.
  {op:"create", element:{type:"rectangle", key:"mcu", x:300, y:0, labels:{top:"MCU"}, ports:{left:["VIN","GND"], right:["GPIO4"]}}},
  {op:"connect", from:"mcu", fromPort:"GPIO4", to:"sensor", toPort:"DATA", kind:"line", route:"elbow"},
  {op:"create", element:{type:"line", key:"gnd", points:[[0,500],[900,500]], label:"GND"}},
  {op:"connect", from:"mcu", fromPort:"GND", to:"gnd", kind:"line", route:"elbow"}`,
  connect: `- connect ties a line or arrow to two shapes, so it follows them when they move — use it for every line between things. (A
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
  on that point of a shape (a share of its width and height; inside it too). Arrowheads: "arrow" (open), "triangle" (filled), "dot" (●) or null;
  arrowheadSize: "small"|"medium"|"large" (both ends; line/arrow create and update take them too). Sides: top, right, bottom, left (auto when left out); at: 0..1 along the
  side (left→right / top→bottom).
- reconnect: {op:"reconnect", id, from?, to?, fromPort?, toPort?, fromRow?, toRow?, fromSide?, fromAt?, toSide?, toAt?, fromAnchor?, toAnchor?}
  ("auto" removes a side, a port or an anchor). It also ties a loose end: {op:"reconnect", id:"line", to:"box"}.`,
  update: `- update: {op:"update", id, set:{x?, y?, width?, height?, angle?, strokeColor?, backgroundColor?, fillStyle?, strokeStyle?, strokeWidth?, ...,
  key? (a key, or null for none), icon? (a picture's, or an icon box's, picture anew), shape? (any box shape: the element made that shape in place, its id, text and lines kept),
  ports? (its ports anew, as in create; null: none — a line on a port that is gone keeps its place on that side),
  labels?:{center:"new text", top:…} (a shape's texts: the places written are set, null removes one, the others stay),
  text? (a text's or note's words; on a shape its centre text, on a line its label),
  smooth? (a pen stroke, type freedraw: true draws it smoothed, false as drawn; describe says smooth:true),
  points? (a line's or arrow's points anew, as in create: its ends let go of their shapes, and are tied again only
  where they now lie on a shape, a port or a line — reconnect ties an end anywhere)}}
  Style fields go in set itself; set:{style:{…}} is read the same.`,
  arrange: `- move {ids, dx, dy}, delete {ids}, duplicate {ids, dx?, dy?}, label {id, slot?, text} (slot left out: a shape's center, a line's own), reorder {ids, to:"front"|"back"|"forward"|"backward"},
  tableInsert / tableDelete (see table).
- paper: {op:"paper", color:"white"|"cream"|"gray"|"blue"|"#rrggbb"} the drawing's paper colour (kept with the file; a
  theme's own paper sets it too).
- group: {op:"group", ref?, ids} makes the things one group (moved and copied together; a group may hold groups). ungroup: {op:"ungroup", ids} takes a group apart (name the group, or any member for its outermost group).
  A group's id (or its ref) can stand in any "ids" list for all its members.
- align: {op:"align", ids, to:"left"|"center"|"right"|"top"|"middle"|"bottom"} lines things up.
  distribute: {op:"distribute", ids, direction:"horizontal"|"vertical"} equal gaps, the ends kept (3+ things).
  space: {op:"space", ids, direction, gap} one after another gap px apart from the first. For boxes and arrows, use layout.`,
  layout: `- layout: {op:"layout", ids, direction?:"TB"|"LR"|"BT"|"RL", nodesep?, ranksep?, x?, y?, edges?:[[from,to],...],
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
  curve is not: make such a line straight). x, y: the top-left of the whole (where it was when left out).`,
  style: `Style: {strokeColor?, backgroundColor?, fillStyle?: "solid"|"hachure"|"cross-hatch"|"pencil", fillDensity?: 1..5, fillAngle?, strokeStyle?: "solid"|"dashed"|"dotted",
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
drawing's theme's way of stressing (see themes).
Colours: #rrggbb, transparent, black, white, or red, skyBlue, yellow, green, purple, orange, indigo, gray with an optional
level .1 (lightest) … .5 (darkest); a bare name is level 4 for lines and text, 2 for backgrounds.
Presets with a colour: {preset:"card", color:"skyBlue"}; presets: single, container (very light), card (light fill,
dark line), badge (strong fill), icon, pencil (no line, a pencil fill: the area coloured in, as said; with x, y, width,
height instead of contains, send it behind with reorder to:"back"). Fields beside a preset go over it.`,
  export: `The export tool writes the drawing to a .png or .svg for people; render is for you to look.
- A PNG is the picture alone unless you give embed:true: then it carries its drawing, and konai-draw's 開く opens the
  picture as a drawing that can be changed. Give it when the user wants a picture to edit later (あとで直せる PNG,
  編集用の図を含める). Who gets such a picture gets the drawing too. The result's carriesDrawing says which it is.
- A drawing with a blur is never carried (what it hides would go with it), and an SVG carries none: the notes say so.
- Written over is only what konai-draw exported. Over a PNG that carries its drawing, embed has to be said: true puts the
  drawing of now in its place, false leaves the picture alone and the drawing in it is lost — ask the user first.`,
  checks: `The result lists warnings — what looks wrong and can be mended in one step, each with how: shapes on top of each other,
a thing half out of its frame, a label too big, a line across a shape or over a text, texts on each other, a text too
small, a line's loose end lying on a shape, pins drawn as boxes, a filled shape drawn over the things it holds. Fix every one of them before you render or finish: a drawing with warnings left is not done. otherWarnings: N says that N more
stand elsewhere in the drawing (in what this call did not touch): describe lists them — mend those too. It may also list hints — lines
that cross, a text hard to read on its ground, a crowded side, a very wide or lopsided drawing: mend what can be
mended without harm (some crossings cannot be avoided), and do not go round in circles over them. describe lists both
for the whole drawing.
Not sure which element in the picture is which? render with showIds:true (each element gets a tag: see render).
Pass expectedRevision (from describe or the last apply_ops) to refuse changes when the file changed meanwhile.`,
} as const;
