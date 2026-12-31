// What the MCP server tells an agent about drawing. The instructions: the short form of every operation, and what
// comes from the settings (the user's own words, the themes, the templates), within a length no client cuts. The
// guide tool: all of it in full, in parts (manual.ts, and the parts here that come from the settings). Pure.
import { KIND_FORMS, KIND_NAMES } from '../core/kindBase.ts';
import { SHAPE_CATALOG } from '../core/shapes.ts';
import { MANUAL } from './manual.ts';
import { listedFonts } from '../core/settings.ts';
import type { Settings } from '../core/settings.ts';
import { allThemes } from '../core/theme.ts';
import { templateKind } from '../core/templates.ts';
import type { Template } from '../core/templates.ts';

export function settingsGuide(settings: Settings): string {
  const themes = allThemes(settings.themes);
  const d = settings.defaults;
  const lines = [
    '',
    'Themes: a theme gives the whole drawing one look (colours, lines, fills, font, paper) by a name, so that you write',
    'no colours. Name it once: theme:"spec" on a diagram operation, or {op:"theme", name:"spec"} before the',
    'others. What is made afterwards — in this call and later ones, the theme is kept with the file — takes the look of',
    'its role (box, frame, line, text, note) wherever you write no style. To stress one thing write style:"accent" (the',
    'theme\'s way of stressing; style:{role:"accent", strokeStyle:"dashed"} adds to it). A style you write goes over the',
    'theme. {op:"theme", name, restyle:true} (or theme with restyle:true on a diagram) lays the theme on what is already',
    'drawn. describe says the drawing\'s theme. When the user names a look or a theme, use it and write no colours of your own.',
    ...themes.map((t) => `- ${t.id} (${t.name})${t.description ? `: ${t.description}` : ''}`),
    ...(d.theme ? [`The default theme of this setup: a new drawing is in ${d.theme} unless you name another.`] : []),
    ...(d.direction ? [`A diagram that names no direction on a drawing that has none runs ${d.direction}.`] : []),
    `Fonts (labelFont on shapes, lines and tables; fontFamily on text and note): ${listedFonts(settings).map((f) => `${f.id} (${f.label})`).join(', ')}. Leave them out unless asked: the theme has its font.`,
    ...(settings.mcp.instructions.trim() ? ['', 'The user of this setup asks (follow it unless the request says otherwise):', settings.mcp.instructions.trim()] : []),
  ];
  return lines.join('\n');
}

/** At most this many templates are named in the instructions; list_templates has them all. */
const MAX_GUIDE_TEMPLATES = 12;

/**
 * The part of the instructions that comes from the templates there are when the server starts: nothing when
 * the setup has none of its own (so it reads no word of them), else how to use one and which there are.
 */
export function templatesGuide(all: readonly Template[]): string {
  // Those people put there (a folder's, the user's); konai-draw's own are found with list_templates.
  const templates = all.filter((t) => t.source !== 'builtin');
  if (!templates.length) return '';
  const line = (t: Template): string => {
    const kind = templateKind(t);
    return `- ${t.id}${t.name !== t.id ? ` (${t.name})` : ''}${t.description ? `: ${t.description}` : ''}${kind ? ` [${kind}]` : ''}${t.slots.length ? ` — slots: ${t.slots.map((s) => s.key).join(', ')}` : ''}`;
  };
  return [
    '',
    'Templates: this setup has drawings kept to start from — the shapes its people agreed on. When the request fits one',
    '(it names it, asks for what one describes, or for "the usual form"), start from it rather than drawing the same anew:',
    '{op:"template", id, fill?:{slotKey:"new text"}, x?, y?, prefix?, theme?}',
    '- fill writes over its slots (the places meant to be changed; list_templates({query}) gives each slot\'s hint and present',
    '  text). The rest stays as the template has it; afterwards it is an ordinary drawing: update, delete, connect by its keys.',
    '- in a drawing that holds things it goes beside them (or at x, y); to place one twice give a prefix (keys become prefix.key).',
    '- The shape comes from the template, the look from the theme.',
    ...templates.slice(0, MAX_GUIDE_TEMPLATES).map(line),
    ...(templates.length > MAX_GUIDE_TEMPLATES ? [`- … and ${templates.length - MAX_GUIDE_TEMPLATES} more: list_templates`] : []),
  ].join('\n');
}


/**
 * The instructions are at most this long (UTF-16 units). Claude Code gives the model their first 4,096 characters
 * and drops the rest (2,048 before its 2.1.296): what is needed has to stand in here, or in the guide.
 */
export const MAX_GUIDE_START = 3800;

const TOPICS = [...Object.keys(MANUAL), 'themes', 'templates', 'setup'];
/** The part of the manual an operation is in, where the part is not called as the operation is. */
const PART_OF: Readonly<Record<string, string>> = {
  ...Object.fromEntries(KIND_NAMES.map((k) => [k, 'kinds'])),
  reconnect: 'connect', move: 'arrange', delete: 'arrange', duplicate: 'arrange', label: 'arrange', reorder: 'arrange', paper: 'arrange', group: 'arrange', ungroup: 'arrange',
  align: 'arrange', distribute: 'arrange', space: 'arrange', tableInsert: 'table', tableDelete: 'table', theme: 'themes', template: 'templates',
};

/** What a shape is for, where its name alone does not say it. */
const SHAPE_FOR: Readonly<Record<string, string>> = { diamond: 'diamond (decision)', cylinder: 'cylinder (database)', cloud: 'cloud (internet)', parallelogram: 'parallelogram (in/output)', pill: 'pill (start/end)' };
const START = `konai-draw makes hand-drawn diagrams (.konai). apply_ops draws (a list of operations, all or nothing); render shows it: look, mend; export writes a PNG or SVG.
Below: every operation's short form (?: may be left out). The guide tool has the whole manual: guide({topic}), an operation or ports, table, style, layout, checks…; no topic: all of it. Read a part before using what is not shown here.

file: a path in the working folder (made if missing). Give things a key (a lasting name, no space: "db"): it stands wherever an id does, in later calls too. px, y down; leave sizes out.

Whole drawings, one operation each, no coordinates — not box by box:
{op:"diagram", layout?:"TB"|"LR"|"keep", theme?, nodes:[{key, label?, shape?, icon?, style?}], edges:[{from, to, label?, style?:"dashed", kind?:"line"}], groups?:[{key, label?, members:[keys]}]}: a later one changes what it names and lays all out again
 shape: ${SHAPE_CATALOG.map((s) => SHAPE_FOR[s.name] ?? s.name).join(', ')}; icon: from list_icons
{op:"mermaid", text, key?}: Mermaid as given (flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram, classDiagram), one element; to change it give all its text (see describe) with its key
${KIND_NAMES.map((k) => KIND_FORMS[k]).join('\n')}
 parts' types: heading, text, input, select, checkbox, button, link, image, list, table, tabs, nav, card, row. To change a kind give it whole again.

Single things:
{op:"create", element:{type, key?, x, y, …}}: a shape {labels:{center}}, text {text}, note {text}, line|arrow {points}, table {rows:[["a","b"]]}, image {icon}, effect {kind}, blockArrow, brace, freeshape; a frame: {type:"rectangle", contains:[keys], labels:{topLeft}}
{op:"connect", from, to, label?, kind?:"line", route?:"elbow"|"curve", style?}; pins, wiring: guide ports
{op:"update", id, set:{labels?, text?, shape?, width?, style?, …}}
{op:"move", ids, dx, dy}; alike: reconnect {id, from?, to?}, delete {ids}, duplicate {ids}, label {id, text}, reorder {ids, to:"front"|"back"}, group {ids}, ungroup {ids}, align {ids, to}, distribute {ids, direction}, space {ids, direction, gap}, layout {ids, direction?}, tableInsert {id, row|col}, tableDelete {id, row|col}, paper {color}, theme {name}, template {id, fill?}
style: "accent" (to stress), "dashed", {strokeColor, backgroundColor, …}: #rrggbb, red, skyBlue, yellow, green…
Mend every warning of the result before you finish.`;

/** The first `max` characters of a text (half of a pair is left out). */
const firstOf = (t: string, max: number): string => t.slice(0, Math.max(0, max)).replace(/[\uD800-\uDBFF]$/, '');
/** Names one after another while they fit in `max`; how many were left out is said. */
function namesIn(names: readonly string[], max: number, topic: string): string {
  let out = '';
  for (const [i, n] of names.entries()) {
    const more = ` … ${names.length - i} more: guide ${topic}`, next = `${out}${i ? ', ' : ''}${n}`;
    if (next.length + (i < names.length - 1 ? more.length : 0) > max) return `${out}${more}`;
    out = next;
  }
  return out;
}

/** The server's instructions: never longer than MAX_GUIDE_START, whatever the setup holds. */
export function instructionsFor(settings: Settings, templates: readonly Template[]): string {
  const d = settings.defaults;
  const own = templates.filter((t) => t.source !== 'builtin').map((t) => `${t.id}${t.name === t.id ? '' : ` (${firstOf(t.name, 40)})`}${t.description ? `: ${firstOf(t.description, 80)}` : ''}`);
  const words = settings.mcp.instructions.trim();
  /** All but the user's words, within `max`; the names of the themes in so much room, and of the templates in what is left or `kept`. */
  const start = (max: number, themes: number, kept = max): string => {
    const said = `${START}\nThemes: ${namesIn(allThemes(settings.themes).map((t) => `${t.id} (${t.name})`), themes, 'themes')}${d.theme ? `; new drawings: ${d.theme}` : ''}${d.direction ? `; direction ${d.direction}` : ''}`;
    const head = '\nThis setup\'s templates (start from one that fits): ';
    return own.length ? `${said}${head}${namesIn(own, Math.min(kept, max - said.length - head.length), 'templates')}` : said;
  };
  if (!words) return start(MAX_GUIDE_START, 200);
  // The user's own words come first: the names make room for them, and only what is still too long is cut.
  const head = '\n\nThe user of this setup asks (follow it unless the request says otherwise):\n', rest = '… [the rest: guide({topic:"setup"}), before you draw]';
  const left = MAX_GUIDE_START - head.length - words.length, wide = start(left, 200, 200);
  if (wide.length <= left) return `${wide}${head}${words}`;
  const least = start(MAX_GUIDE_START, 70, 70), room = MAX_GUIDE_START - least.length - head.length;
  return `${least}${head}${words.length <= room ? words : `${firstOf(words, room - rest.length)}${rest}`}`;
}

/** The manual, or the part a topic (a part's name, or an operation's) is in; or why there is none such. */
export function guideText(topic: string | undefined, settings: Settings, templates: readonly Template[]): { text: string } | { error: string } {
  const words = settings.mcp.instructions.trim();
  const parts: Record<string, string> = {
    ...MANUAL,
    themes: settingsGuide({ ...settings, mcp: { ...settings.mcp, instructions: '' } }).trim(),
    templates: templatesGuide(templates).trim() || `{op:"template", id, fill?:{slotKey:"new text"}, x?, y?, prefix?, theme?} places a drawing kept to start from: list_templates finds them, with their slots. This setup has none of its own.`,
    setup: words ? `The user of this setup asks (follow it unless the request says otherwise):\n${words}` : 'The user of this setup asks nothing more.',
  };
  if (topic === undefined || topic === '' || topic === 'all') return { text: TOPICS.map((t) => parts[t]).join('\n\n') };
  const name = Object.hasOwn(PART_OF, topic) ? PART_OF[topic] : topic;
  if (!Object.hasOwn(parts, name)) return { error: `no topic ${topic}: give an operation's name, or ${TOPICS.join(', ')}; left out: all of it` };
  return { text: parts[name] };
}
