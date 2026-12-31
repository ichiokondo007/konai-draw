// What is said of a Mermaid text that cannot be drawn: to an agent (the mermaid operation's refusal, the warnings)
// in its words. Pure. Mermaid is to be read first (mermaidEngine.ts): until then nothing is said.
import { plainReason } from './kindBase.ts';
import { renderMermaid } from './mermaidEngine.ts';
import type { MermaidFailure } from './mermaidEngine.ts';
import type { Painted } from './mermaidPaint.ts';
import type { DrawElement } from './types.ts';

/** The first words of the texts that are drawn. */
export const MERMAID_HEADS = 'flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram, classDiagram';

/**
 * A text as an operation gives it → the text to load and to draw: the ``` or ~~~ lines round one copied from a
 * document (its first and its last line; one inside is a label's) are not part of it. They are left blank, so every
 * line keeps its number.
 */
export const mermaidCode = (given: string): string => given.replace(/^(\s*?)[^\S\r\n]*(?:```|~~~)[^\r\n]*/, '$1').replace(/(^|\n)[^\S\r\n]*(?:`{3,}|~{3,})(\s*)$/, '$1$2');

/** Why the text is not drawn: with its line and column where Mermaid says them. */
export function unreadable(f: MermaidFailure): string {
  if (f.code === 'unsupported') return f.type ? `${f.type} is not drawn yet (${MERMAID_HEADS} are)` : `the text begins with none of ${MERMAID_HEADS}`;
  const at = [f.line === undefined ? '' : `line ${f.line}`, f.column === undefined ? '' : `column ${f.column}`].filter(Boolean).join(', ');
  return `${at ? `${at}: ` : ''}${f.reason}`;
}

/** A warning for each Mermaid diagram among these whose text cannot be drawn: a frame with the reason stands in its place. */
export function undrawnMermaid(elements: Iterable<DrawElement>): string[] {
  const out: string[] = [];
  for (const el of elements) {
    if (el.type !== 'mermaid') continue;
    const drawn = renderMermaid(el.code);
    if (drawn.ok || drawn.code === 'not-loaded') continue;
    out.push(`mermaid not drawn: ${el.key ?? el.id}: ${unreadable(drawn)} — give its text again, mended: {op:"mermaid", key:"${el.key ?? el.id}", text}`);
  }
  return out;
}

const SAID_COLOURS = 4;
/** One line for the words that are not in the colour the text writes, since it could not be seen where they stand. Null: there are none. */
export function mendedWords(painted: readonly Painted[]): string | null {
  const was = [...new Set(painted.flatMap((p) => (p.type === 'text' && p.was ? [p.was] : [])))];
  return was.length ? `words in a colour of the text that cannot be seen on what is under them are drawn in one that can: ${was.slice(0, SAID_COLOURS).join(' ')}${was.length > SAID_COLOURS ? ' …' : ''}` : null;
}

/** Why the text is not drawn, to a person. */
export const unreadableWords = (f: MermaidFailure): string => (f.code === 'unsupported' && f.type ? `この種類（${f.type}）はまだ描けません` : `${f.line === undefined ? '' : `${f.line} 行目: `}${f.reason}`);

/** Why a diagram is not released, to a person: the reason alone, without how the operation is written. */
export const unreleasedWords = (why: MermaidFailure | string): string => (typeof why === 'string' ? `解除できませんでした: ${plainReason(why)}` : `解除できません。${plainReason(unreadableWords(why))}`);

/** What the warnings of a release begin with (ops.ts). */
export const RELEASED = 'mermaid: released: ';
/** The words the release of a diagram begins its notes with (mermaidRelease.ts), by what they are of. */
export const RELEASE_NOTES = { words: 'words left out: ', gone: 'lines left out: ', looks: 'not kept: ', keys: 'names changed to be keys: ', lines: 'lines tied to the diagram now end where they are' } as const;
/** What a note of a release is about (its words: mermaid.ts, mermaidKinds.ts, mermaidTakeApart.ts), to a person. */
const SAID: readonly (readonly [RegExp, string])[] = [
  [/lines with no head/, '矢じりの無い線や × の線（矢印になりました）'], [/round (or|and) crossed/, '丸や × の線の端（矢じりになりました）'],
  [/open triangles/, '白抜きの三角とひし形（塗った三角になりました）'], [/dashes of relations/, '関係の点線'], [/may be none/, '「0 か 1」「1 以上」の区別'],
  [/shapes of the nodes|is drawn as|shape .*(left out|not known)/, '箱の形'], [/icons and classes/, 'アイコンやクラス'], [/static members/, 'static の下線'], [/abstract members/, 'abstract の斜体'],
  [/in another colour than the line/, '文字と線の色の違い（1 色になりました）'], [/bold, slanted/, '太字・斜体・下線'], [/\bclick\b/, 'クリックの動き'], [/unseen link/, '見えない線'], [/\bdirection\b/, '囲みの中の向き'], [/\btitle\b/, '題'],
  [/linkStyle|classDef|\bclass\b|\bstyle\b|only fill and stroke|colour|stroke:none/, '色や線の指定'], [/could not be read|is not drawn|transform/, '読めなかった形'],
];
/**
 * The notes of a text read for konai's own drawing of it (mermaidShapes.ts), without what they say of colours, widths and
 * dashes: those are the picture's, laid on the shapes afterwards (mermaidRelease.ts).
 */
export function unlooked(notes: readonly string[]): string[] {
  return notes.flatMap((given) => {
    const n = given.replace(/^mermaid: /, ''), list = /^left out: (.*)$/.exec(n);
    if (/(^|: )(color|stroke-width|stroke-dasharray) is left out|(fill|stroke):.* is not a colour read here|stroke:none is left out|linkStyle is left out/.test(n)) return [];
    if (!list) return [n];
    const left = list[1].split(', ').filter((w) => !['style', 'classDef', 'class', 'the dashes of relations'].includes(w));
    return left.length ? [`left out: ${left.join(', ')}`] : [];
  });
}
const MOST_SAID = 4;
/**
 * A release said to a person, shortly, from its warnings: what did not come along, by name. `outside`: the lines tied
 * to the diagram, as a person knows them.
 */
export function releasedWords(warnings: readonly string[], outside: readonly string[] = []): string {
  const notes = warnings.filter((w) => w.startsWith(RELEASED)).map((w) => w.slice(RELEASED.length));
  const of = (start: string): string => notes.find((w) => w.startsWith(start))?.slice(start.length) ?? '';
  const words = of(RELEASE_NOTES.words), quoted = [...words.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(([w]) => `「${String(JSON.parse(w))}」`), more = / and (\d+) more$/.exec(words)?.[1];
  const others = notes.filter((w) => ![RELEASE_NOTES.words, RELEASE_NOTES.gone, RELEASE_NOTES.keys, RELEASE_NOTES.lines].some((start) => w.startsWith(start)));
  const looks = new Set(others.flatMap((w) => { const names = SAID.filter(([about]) => about.test(w)).map(([, name]) => name); return names.length ? names : ['ほかの書き方']; }));
  const said = [
    ...(quoted.length ? [`落ちた文字: ${quoted.join('')}${more ? `ほか ${more} 件` : ''}`] : []), ...(of(RELEASE_NOTES.gone) ? [`落ちた線: ${of(RELEASE_NOTES.gone)} 本`] : []),
    ...(looks.size ? [`引き継げないもの: ${[...looks].slice(0, MOST_SAID).join('、')}${looks.size > MOST_SAID ? `、ほか ${looks.size - MOST_SAID} 件` : ''}`] : []),
    ...(outside.length ? [`外からの線の結びが外れました: ${outside.length > 2 || outside.includes('') ? `${outside.length} 本` : outside.join('、')}`] : []),
  ];
  return `図形にしました${said.length ? `（${said.join('。')}）` : ''}`;
}
