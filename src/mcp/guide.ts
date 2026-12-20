// The part of the MCP server's instructions that comes from the settings: the themes there are and how to name
// one, the defaults, the fonts, and the words the user added. Pure.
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
    'no colours. Name it once: theme:"spec" on a diagram or mermaid operation, or {op:"theme", name:"spec"} before the',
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
