// The part of the MCP server's instructions that comes from the settings: the themes there are and how to name
// one, the defaults, the fonts, and the words the user added. Pure.
import { listedFonts } from '../core/settings.ts';
import type { Settings } from '../core/settings.ts';
import { allThemes } from '../core/theme.ts';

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
