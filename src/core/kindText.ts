// The diagram kinds written line by line, for the 型から作る window: a text read into the kind's operation
// (kinds.ts), and what a drawing holds of a kind put back into text, so that the window can open again with it.
// Pure, no DOM. The writing is konai-draw's own: one message, table, chain of steps or node a line.
// A text read beside what the drawing holds is that diagram written anew: each thing of it is found again (by its
// words, else by where it stands) and keeps its key, so that the same elements are changed and keep their look.
import { KindError, isFields, likeness, namedAt, pairUp, splitEnd } from './kindBase.ts';
import type { Fields } from './kindBase.ts';
import { fieldsOf as list, partsIn, str, told } from './kindHeld.ts';
import { relationKind } from './kinds.ts';
import type { KindName } from './kinds.ts';

type Spec = Record<string, unknown>;

/** What each kind is called, how it is written (shown under the box), and a sample to start from. */
export const KIND_TEXTS: Readonly<Record<KindName, { label: string; how: string; sample: string }>> = {
  sequence: { label: 'シーケンス図', how: '1 行に 1 つのやり取り：「A -> B: 文」。返事は「-->」。登場する順を決めたいときは、1 行目に「actors: A, B, C」', sample: '利用者 -> Web: ログイン画面を開く\nWeb -> API: 認証を依頼\nAPI --> Web: 結果\nWeb --> 利用者: ホーム画面' },
  er: { label: 'ER 図', how: '1 行に 1 つの表：「表: 列, 列, …」（* は主キー、列のあとに型も書ける）。関係は「表.列 > 表.列」。表の名前だけの行は、列なしの表（概要）：関係は「表 >[1-n] 表」。関係の文字は「>[n-1 所属]」', sample: '顧客: 顧客ID*, 名前, メール\n注文: 注文ID*, 顧客ID, 注文日 date\n注文.顧客ID > 顧客.顧客ID' },
  swimlane: { label: 'スイムレーン', how: '手順を「>」でつなぐ：「担当: 手順 > 担当: 手順」。？で終わる手順は判断。矢印の文字は「>[はい]」。矢印のない手順は「担当: 手順」だけの行', sample: '営業: 見積を作る > 上長: 承認する？ >[はい] 経理: 請求書を出す\n上長: 承認する？ >[いいえ] 営業: 見積を直す > 上長: 承認する？' },
  mindmap: { label: 'マインドマップ', how: '字下げした箇条書き（2 文字で 1 段）。1 行目が中心', sample: '新サービス\n  市場\n    競合\n    利用者の声\n  機能\n    検索\n    通知\n  費用' },
  fishbone: { label: '石川図', how: '字下げした箇条書き（2 文字で 1 段）。1 行目が結果、1 段目が分類、2 段目が要因', sample: '納期が遅れる\n  人\n    経験不足\n    引き継ぎがない\n  方法\n    レビューが遅い\n  道具\n    テスト環境が 1 つ\n  環境\n    仕様の変更が多い' },
  json: { label: 'JSON', how: 'JSON をそのまま貼る。1 行目に「title: 名前」を書くと、いちばん上の表の名前になる', sample: 'title: 注文\n{\n  "id": 1024,\n  "customer": { "name": "佐藤", "vip": true },\n  "items": [ { "sku": "A-1", "qty": 2 } ],\n  "tags": ["急ぎ", "贈答"]\n}' },
  wireframe: { label: '画面設計', how: '「# 画面名 (phone)」で画面、あとは 1 行に 1 部品：見出し・文・入力・選択・チェック・ボタン・主ボタン・リンク・画像・リスト・表・タブ・メニュー・カード（中身は字下げ）・線。横に並べるときは「|」で区切る。「-> 画面名」で遷移（矢印の文字は「->[文字] 画面名」）。表の行は「表: 列, 列 / 値, 値」', sample: '# ログイン (phone)\n見出し: ログイン\n入力: メールアドレス\n入力: パスワード\n主ボタン: ログイン -> ホーム\nリンク: パスワードを忘れた\n# ホーム (phone)\nタブ: 新着, お気に入り\nリスト: 記事 1, 記事 2, 記事 3' },
  manual: { label: '手順書', how: '1 行目が題。「1. 手順の題」、その下の行が説明。「注意: …」「補足: …」、画面の絵は「画面: 部品 | 部品」（部品の書き方は画面設計と同じ）', sample: '経費を申請する\n1. 申請画面を開く\n   メニューの「経費」から「新規申請」を押します。\n   画面: メニュー: ホーム, 経費, 勤怠 | 主ボタン: 新規申請\n2. 領収書を付ける\n   写真を選びます。\n   注意: 金額が読めない写真は差し戻されます。\n3. 申請する\n   補足: 承認は 3 営業日以内です。' },
};

// ---- words that would be read as the writing itself ----

/** Letters that part the writing, and the look-alikes they are shown as inside words (each its own, so that it comes back as it was). */
const LOOKALIKES: Readonly<Record<string, string>> = {
  '\n': '⏎', ':': '∶', '：': '︓', '>': '›', '→': '⟶', ',': '‚', '、': '︑', '，': '︐', '|': '∣', '｜': '￨', '/': '∕', '／': '⧸', '*': '∗', '[': '⁅', ']': '⁆', '(': '❨', ')': '❩', '（': '⦅', '）': '⦆', '.': '․', '-': '‐', ' ': '␣', '　': '⬚', '\t': '⇥', '\u00a0': '⍽',
};
const BACK: ReadonlyMap<string, string> = new Map(Object.entries(LOOKALIKES).map(([a, b]) => [b, a]));
/** Before a letter of the words themselves that the writing has a use for (a look-alike a person wrote). */
const ITSELF = '⦙';
/** Words as they stand in a text: `letters` and line breaks as look-alikes, spaces at either end too (they would be lost, or read as how far in the line is). */
function mask(words: string, letters: string): string {
  const all = [...words], first = all.findIndex((c) => c.trim() !== ''), last = all.findLastIndex((c) => c.trim() !== '');
  const shown = all.map((c, i) => (c === '\n' || letters.includes(c) || first < 0 || i < first || i > last ? LOOKALIKES[c] ?? c : BACK.has(c) || c === ITSELF || c === '⟨' ? ITSELF + c : c)).join('');
  return letters.includes('→') ? shown.replaceAll('->', '-›') : shown;
}
const unmask = (words: string): string => words.replace(new RegExp(`${ITSELF}([\\s\\S])|[${[...BACK.keys()].join('')}]`, 'g'), (c, own?: string) => own ?? BACK.get(c) ?? c);
/** The marks in a text that stand for spaces (␣ for one, ⬚ for a wide one…), in words for the person; '' where there is none. */
export function spaceMarks(text: string): string {
  const shown = text.replace(new RegExp(`${ITSELF}[\\s\\S]`, 'g'), ''), marks = [...BACK].filter(([mark, c]) => c !== '\n' && c.trim() === '' && shown.includes(mark)).map(([mark]) => mark);
  return marks.length ? `${marks.join(' ')} は空白です` : '';
}
const COMMAS = ',、，', COLONS = ':：', ARROWS = '>→', BARS = '|｜';
/** A name as it stands in a text: two things of one name are told apart by a number after it. */
function shownNames(things: readonly Fields[], field: string, letters: string): Map<string, string> {
  const out = new Map<string, string>(), used = new Set<string>();
  for (const t of things) {
    const plain = mask(str(t[field]) || str(t.key), letters);
    let name = plain;
    for (let n = 2; used.has(name); n++) name = `${plain}⟨${n}⟩`;
    used.add(name);
    out.set(str(t.key), name);
  }
  return out;
}
const named = (shown: string): string => unmask(shown.replace(/(?<!⦙)⟨\d+⟩$/, ''));
const NAME_LETTERS: Readonly<Partial<Record<KindName, string>>> = { sequence: ARROWS + COLONS + COMMAS, er: `${ARROWS}${COLONS}.[]`, swimlane: ARROWS + COLONS, wireframe: '()（）[]|｜→' };
/** A line that would be read as something else for how it begins has a \ before it. */
const guarded = (line: string, like: RegExp): string => (like.test(line) || line.startsWith('\\') ? `\\${line}` : line);
const unguarded = (line: string): string => (line.startsWith('\\') ? line.slice(1) : line);
const BULLET = /^[-・*]/, STEP = /^(?:\d+\s*[.．、)）]|[-・*])\s*/, STEP_WORD = /^(注意|caution|警告|補足|note|メモ|画面|screen)\s*(?:[(（]\s*([^)）]*?)\s*[)）])?\s*[:：]\s*(.*)$/i;

/** The words a part of a screen is called by in a text, and the part each makes ("主ボタン" a button that stands out). */
const PART_WORDS: readonly [string[], string][] = [
  [['見出し', 'heading'], 'heading'], [['文', '文字', 'テキスト', 'text'], 'text'], [['入力', 'input'], 'input'], [['複数行', 'textarea'], 'textarea'], [['選択', 'select'], 'select'],
  [['チェック', 'checkbox'], 'checkbox'], [['ラジオ', 'radio'], 'radio'], [['主ボタン', 'primary'], 'primary'], [['ボタン', 'button'], 'button'], [['リンク', 'link'], 'link'], [['画像', 'image'], 'image'],
  [['リスト', 'list'], 'list'], [['表', 'table'], 'table'], [['タブ', 'tabs'], 'tabs'], [['メニュー', 'ナビ', 'nav'], 'nav'], [['カード', 'card'], 'card'], [['線', 'divider', '---'], 'divider'], [['余白', 'space'], 'space'],
];
const DEVICE_WORDS: Readonly<Record<string, string>> = { phone: 'phone', 'スマホ': 'phone', mobile: 'phone', tablet: 'tablet', 'タブレット': 'tablet', desktop: 'desktop', pc: 'desktop' };
const commas = (t: string): string[] => t.split(/[,、，]/).map((x) => x.trim()).filter(Boolean);

/** Where an arrow leads from a part, and its words. */
interface Led { to: string; says?: string }
/** One part written on a line ("ボタン: 保存 -> ホーム"; words alone are a text): the part (none: arrows alone, the screen's own), and where its arrows lead. */
function readPartLine(line: string): { part: Spec | null; led: Led[] } {
  const [first, ...arrows] = line.trim().split(/\s*(?:->|→)\s*/);
  const led = arrows.flatMap((a): Led[] => { const m = /^(?:\[\s*(.*?)\s*\]\s*)?(.+)$/.exec(a); return m ? [{ to: m[2].trim(), ...(m[1] ? { says: unmask(m[1]) } : {}) }] : []; });
  const body = first.trim();
  if (!body && led.length) return { part: null, led };
  // "メニュー(社内ポータル): ホーム, 経費": the name in brackets is the part's own words beside its items.
  const m = /^([^:：(（]+?)\s*(?:[(（]\s*(.*?)\s*[)）])?\s*[:：]\s*(.*)$/.exec(body);
  const said = m ? m[1].trim().toLowerCase() : body.toLowerCase();
  const word = PART_WORDS.find(([names]) => names.includes(said));
  if (!word) return { part: { type: 'text', label: unmask(unguarded(body)) }, led };
  const rest = m ? m[3].trim() : '', own = m?.[2] ? { label: unmask(m[2]) } : {};
  const type = word[1], items = (): string[] => commas(rest).map(unmask);
  // A table: its columns, then its rows, parted by " / " (a cell with nothing in it stays one).
  const [columns, ...rows] = rest.split(/\s+[/／](?=\s)/).map((r) => r.split(/[,、，]/).map((x) => unmask(x.trim())));
  const part: Spec = type === 'primary' ? { type: 'button', label: unmask(rest), primary: true }
    : type === 'list' || type === 'tabs' || type === 'nav' ? { type, ...own, items: items() }
    : type === 'table' ? { type, ...own, columns, ...(rows.length ? { rows } : {}) }
    : type === 'divider' || type === 'space' ? { type } : { type, ...(rest ? { label: unmask(rest) } : {}) };
  return { part, led };
}
/** A part as its line (see readPartLine); `led`: where arrows lead from it. */
function partLine(p: unknown, led: readonly Led[] = []): string {
  const part = typeof p === 'string' ? { type: 'text', label: p } : isFields(p) ? p : {};
  const type = str(part.type) || 'text', words = str(part.label ?? part.text ?? part.title), label = words.trim() === '' ? '' : mask(words, `${BARS}→`);
  const name = (t: string): string => PART_WORDS.find(([, made]) => made === t)?.[0][0] ?? t;
  const own = label ? `(${mask(words, `${BARS}→()（）`)})` : '';
  const cell = (x: unknown): string => { const w = typeof x === 'string' ? x : isFields(x) ? str(x.label) : String(x); return w.trim() === '' ? '' : mask(w, `${COMMAS}${BARS}→${type === 'table' && /(^|\s)[/／](\s|$)/.test(w) ? '/／' : ''}`); };
  const items = (v: unknown): string => (Array.isArray(v) ? v.map(cell).join(', ') : '');
  const row = (v: unknown): string => items(v).trim() || ',';
  const isPlain = type === 'text' && !/^[^:：]+[:：]/.test(label) && label.trim() !== '' && !/^[#\\]/.test(label) && !PART_WORDS.some(([names]) => names.includes(label.trim().toLowerCase()));
  const line = type === 'button' && part.primary === true ? `${name('primary')}: ${label}`
    : type === 'list' || type === 'tabs' || type === 'nav' ? `${name(type)}${own}: ${items(part.items)}`
    : type === 'table' ? `${name(type)}${own}: ${[part.columns ?? [], ...(Array.isArray(part.rows) ? part.rows : [])].map(row).join(' / ')}`
    : type === 'divider' || type === 'space' ? name(type) : isPlain ? label : `${name(type)}: ${label}`;
  return [line, ...led.map((l) => `->${l.says ? `[${mask(l.says, `[]${BARS}→`)}]` : ''} ${l.to}`)].filter(Boolean).join(' ');
}

/** What a part's line does not say (a placeholder, a value, whether it is checked, its height, its key…). */
const UNWRITTEN = ['key', 'placeholder', 'value', 'checked', 'active', 'height', 'align', 'accent'];
/** The same words, however their lines and spaces are. */
const alike = (a: unknown, b: unknown): boolean => str(a).replace(/\s+/g, '') === str(b).replace(/\s+/g, '');
/**
 * Parts read from a text beside those there were: each that is one of them (by what it says, else by where it
 * stands among its like) keeps what its line does not say, its key with it; a new one gets a key of its own.
 */
function carryParts(parts: readonly Spec[], before: readonly Fields[]): void {
  const flat = (of: readonly Fields[]): Spec[] => partsIn(of as Spec[]).filter((p) => p.type !== 'row' && p.type !== 'space');
  const olds = flat(before), news = flat(parts);
  const face = (p: Fields): string => JSON.stringify([p.type, str(p.label).trim(), p.items ?? '', p.columns ?? '', p.rows ?? '', p.primary === true]);
  const says = (p: Fields): string => [str(p.label), ...[p.items, p.columns].flatMap((v) => (Array.isArray(v) ? v.map(String) : []))].join(' ');
  const from = pairUp(olds, news, [(o, n) => face(o) === face(n), (o, n) => o.type === n.type && alike(o.label, n.label)], (o, n) => o.type === n.type, (o, n) => likeness(says(o), says(n)));
  const used = new Set<string>();
  news.forEach((n, i) => {
    const o = olds[from[i]];
    if (!o) return;
    for (const k of UNWRITTEN) if (o[k] !== undefined && n[k] === undefined) n[k] = o[k];
    if (o.label !== undefined && alike(o.label, n.label)) n.label = o.label;
    // (What a card holds is not written where the card stands beside other parts on one line.)
    if (n.type === 'card' && !list(n.parts).length && Array.isArray(o.parts)) { n.parts = o.parts; for (const p of partsIn(o.parts as Spec[])) used.add(str(p.key)); }
    used.add(str(n.key));
  });
  // (A space says only that it is one: as high as the one at its place among them was.)
  const spaces = partsIn(before as Spec[]).filter((p) => p.type === 'space');
  partsIn(parts).filter((p) => p.type === 'space').forEach((p, i) => { if (spaces[i]?.height !== undefined) p.height = spaces[i].height; });
  for (const o of olds) used.add(str(o.key));
  let n = 0;
  for (const p of news) if (p.key === undefined) { do n++; while (used.has(`p${n}`)); p.key = `p${n}`; }
}
/** A card with nothing in it holds a space (it cannot be drawn empty). */
function fillCards(parts: readonly Spec[]): void {
  for (const p of partsIn(parts)) if (p.type === 'card' && !list(p.parts).length) p.parts = [{ type: 'text', label: ' ', key: `${str(p.key)}-1` }];
}
/** Parts written side by side on one line, parted by |. */
const readParts = (line: string): { part: Spec | null; led: Led[] }[] => line.split(/\s*[|｜]\s*/).filter((x) => x.trim()).map(readPartLine);

/** A name as a key: itself when it can be one, else its spaces closed up. */
const keyOf = (name: string): string => name.trim().replace(/[\s>]+/g, '_').slice(0, 64) || 'x';
type Parsed = { ok: true; op: Spec } | { ok: false; error: string };
const at = (n: number, why: string): Parsed => ({ ok: false, error: `${n} 行目を読めません：${why}` });

/** Keys for what is new in a text: none of those there were, nor of `taken`. */
class Keys {
  private readonly used: Set<string>;
  constructor(taken: ReadonlySet<string>, before: readonly string[] = []) { this.used = new Set([...taken, ...before]); }
  fresh(base: string): string {
    let key = base;
    for (let n = 2; this.used.has(key); n++) key = `${base.slice(0, 60)}-${n}`;
    this.used.add(key);
    return key;
  }
}
/** The order of a text's things: as the text has them where a person changed the order it was shown in; else as it was kept, a new thing after the one it follows. */
function keptOrder<T>(things: readonly T[], from: readonly number[], shown: readonly number[]): T[] {
  const mine = from.filter((i) => i >= 0), was = shown.filter((i) => mine.includes(i));
  if (!mine.length || mine.join() !== was.join()) return [...things];
  const out = things.map((t, i) => ({ t, i: from[i] })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i).map((x) => x.t);
  things.forEach((t, i) => { if (from[i] < 0) out.splice(i ? out.indexOf(things[i - 1]) + 1 : 0, 0, t); });
  return out;
}
/** The names of a text's lines as elements: each keeps that of the line it was. `ends`: what the two lines lead between. */
function carryLines(lines: readonly Spec[], before: readonly Fields[], ends: (v: unknown) => string = str): void {
  const a = (l: Fields): string => ends(l.from), b = (l: Fields): string => ends(l.to);
  const from = pairUp(before, lines, [
    (o, n) => o.from === n.from && o.to === n.to && str(o.label) === str(n.label) && (o.kind ?? '') === (n.kind ?? ''), (o, n) => o.from === n.from && o.to === n.to && str(o.label) === str(n.label),
    (o, n) => o.from === n.from && o.to === n.to, (o, n) => a(o) === a(n) && b(o) === b(n), (o, n) => !!str(n.label) && str(o.label) === str(n.label) && (a(o) === a(n) || b(o) === b(n)),
  ], (o, n) => a(o) === a(n) || b(o) === b(n));
  lines.forEach((l, i) => { const o = before[from[i]]; if (o?.key !== undefined) { l.key = o.key; if (o.style !== undefined) l.style = o.style; } });
}
/** A tree read from an outline beside the one there was: each node by its words under the same one, else by them anywhere, else by where it stands. */
function carryTree(root: Spec, before: Fields, kids: string, keys: Keys, name: string, deepest = Infinity): void {
  const was = new Map<Fields, Fields>([[root, before]]), used = new Set<Fields>([before]);
  const under = (v: Fields): Fields[] => list(v[kids]);
  const all = (v: Fields, depth = 0): Fields[] => [v, ...(depth < deepest ? under(v).flatMap((c) => all(c, depth + 1)) : [])];
  const news = all(root), olds = all(before);
  const join = (n: Fields, o: Fields): void => { was.set(n, o); used.add(o); };
  /** How many of what hangs under two nodes is called alike (0..1). */
  const family = (a: Fields, b: Fields): number => { const p = under(a).map((c) => c.label), q = under(b).map((c) => c.label); return p.length && q.length ? (2 * p.filter((l) => q.includes(l)).length) / (p.length + q.length) : 0; };
  const inPlace = (gaps: boolean): boolean => {
    for (const p of news) {
      const o = was.get(p), mine = under(p).filter((c) => news.includes(c));
      if (!o || mine.every((c) => was.has(c))) continue;
      const old = under(o).filter((c) => olds.includes(c));
      const from = pairUp(old, mine, [(a, b) => was.get(b) === a, (a, b) => !used.has(a) && !was.has(b) && a.label === b.label], (a, b) => gaps && !used.has(a) && !was.has(b), (a, b) => Math.max(likeness(str(a.label), str(b.label)), family(a, b)));
      let done = false;
      mine.forEach((c, i) => { const a = old[from[i]]; if (a && !was.has(c) && !used.has(a)) { join(c, a); done = true; } });
      if (done) return true;
    }
    return false;
  };
  const anywhere = (): boolean => {
    for (const n of news) if (!was.has(n)) { const o = olds.find((x) => !used.has(x) && x.label === n.label); if (o) { join(n, o); return true; } }
    return false;
  };
  while (inPlace(false) || anywhere() || inPlace(true));
  const walk = (n: Spec, place: string, depth: number): void => {
    if (depth > deepest) return;
    const o = was.get(n);
    n.key = str(o?.key) || keys.fresh(place);
    if (o?.style !== undefined) n.style = o.style;
    under(n).forEach((c, i) => walk(c as Spec, `${str(n.key)}.${i + 1}`, depth + 1));
  };
  walk(root, name, 0);
}

/** What a text is read beside. */
export interface Beside {
  /** What the drawing holds of this diagram: every thing by its key (kindHeld.ts). */
  before?: Fields | undefined;
  /** Keys that are others': nothing new takes one. */
  taken?: ReadonlySet<string>;
  /** The diagram's own key, when it is not its kind's name. */
  key?: string | undefined;
}

/**
 * A kind's text as its operation, every thing in it by its key; a line that was there before by the name it has as an
 * element (see tidied for the operation as it is given).
 */
export function readKindText(kind: KindName, text: string, { before, taken = new Set(), key: called }: Beside = {}): Parsed {
  const lines = text.split('\n').map((l, i) => ({ n: i + 1, raw: l.replace(/\s+$/, '') })).filter((l) => l.raw.trim() !== '');
  if (!lines.length) return { ok: false, error: `何も書かれていません。${KIND_TEXTS[kind].how}（1 行に 1 つ）` };
  const was: Fields = before ?? {}, letters = NAME_LETTERS[kind] ?? '';
  const own = str(was.key) || called, name = own || kind, base: Spec = { op: kind, ...(own ? { key: own } : {}) };
  const keysIn = (field: string): string[] => list(was[field]).map((x) => str(x.key));
  /** Names in the order they came, each once, and which of `olds` each is. */
  const found = (shown: readonly string[], olds: readonly Fields[], field: string, more: (o: Fields, i: number) => boolean = () => true): number[] => {
    const names = shownNames(olds, field, letters);
    return pairUp(olds, shown.map((s, i) => ({ s, i })), [(o, n) => names.get(str(o.key)) === n.s && more(o, n.i), (o, n) => str(o[field]) === named(n.s) && more(o, n.i), (o, n) => str(o[field]) === named(n.s)], () => true, (o, n) => likeness(str(o[field]), named(n.s)));
  };
  if (kind === 'sequence') {
    const actors: string[] = [], messages: Spec[] = [];
    const actor = (shown: string): string => { if (!actors.includes(shown)) actors.push(shown); return shown; };
    for (const l of lines) {
      const first = /^\s*actors\s*[:：]\s*(.+)$/i.exec(l.raw);
      if (first) { first[1].split(/[,、，]/).map((s) => s.trim()).filter(Boolean).forEach(actor); continue; }
      const m = /^\s*(.+?)\s*(-->>|-->|->>|->|→)\s*(.+?)\s*(?:[:：]\s*(.*))?$/.exec(l.raw);
      if (!m) return at(l.n, '「A -> B: 文」の形で書いてください（返事は -->）');
      messages.push({ from: actor(m[1]), to: actor(m[3]), label: unmask((m[4] ?? '').trim()), kind: m[2].startsWith('--') ? 'reply' : m[2] === '->>' ? 'async' : 'call' });
    }
    if (!messages.length) return { ok: false, error: `やり取りがありません。${KIND_TEXTS.sequence.how}（1 行に 1 つ）` };
    const olds = list(was.actors), from = found(actors, olds, 'label'), keys = new Keys(taken, [...keysIn('actors'), ...keysIn('messages')]);
    const made = actors.map((shown, i): Spec => { const o = olds[from[i]], label = named(shown); return { ...o, key: str(o?.key) || keys.fresh(keyOf(label)), label }; });
    const keyed = (shown: unknown): unknown => made[actors.indexOf(str(shown))]?.key;
    for (const m of messages) { m.from = keyed(m.from); m.to = keyed(m.to); }
    carryLines(messages, list(was.messages));
    return { ok: true, op: { ...base, actors: made, messages } };
  }
  if (kind === 'er') {
    const tables: { shown: string; columns: Spec[] }[] = [], relations: { from: string; to: string; more: Spec }[] = [];
    for (const l of lines) {
      // A relation: "table.column > table.column", or "table > table"; in brackets how many of each (">[1-n]") and its words (">[n-1 所属]"), many to one when none is written.
      const rel = /^\s*(.+?)\s*(?:>|→|\s-)\s*(?:\[\s*(.*?)\s*\]\s*)?(.+?)\s*$/.exec(l.raw);
      if (rel && !/[:：]/.test(l.raw)) {
        const [, count, words] = /^(\S+)(?:\s+(.*))?$/.exec(rel[2] ?? 'n-1') ?? ['', '', ''], counted = relationKind(count) !== undefined;
        const label = unmask(counted ? words ?? '' : rel[2] ?? '');
        relations.push({ from: rel[1].trim(), to: rel[3].trim(), more: { ...(counted ? { kind: count } : {}), ...(label ? { label } : {}) } });
        continue;
      }
      const t = /^\s*(.+?)\s*[:：]\s*(.*)$/.exec(l.raw) ?? [l.raw, l.raw.trim(), ''];
      const columns = t[2].split(/[,、，]/).map((c) => c.trim()).filter(Boolean).map((c): Spec => {
        const pk = c.includes('*');
        const [col, ...type] = c.replace(/\*/g, '').trim().split(/\s+/);
        return { name: unmask(col), ...(pk ? { pk: true } : {}), ...(type.length ? { type: unmask(type.join(' ')) } : {}) };
      });
      tables.push({ shown: t[1].trim(), columns });
    }
    if (!tables.length) return at(lines[0].n, '表がありません（「表: 列, 列」）');
    const olds = list(was.tables), from = found(tables.map((t) => t.shown), olds, 'name'), keys = new Keys(taken, keysIn('tables'));
    // A table with no columns is drawn by its name alone (an overview). A column keeps that it refers elsewhere.
    const made = tables.map((t, i): Spec => {
      const o = olds[from[i]], label = named(t.shown), cols = list(o?.columns), at = pairUp(cols, t.columns, [(a, b) => a.name === b.name]);
      return { key: str(o?.key) || keys.fresh(keyOf(label)), name: label, ...(t.columns.length ? { columns: t.columns.map((c, j) => (cols[at[j]]?.fk === undefined ? c : { ...c, fk: cols[at[j]].fk })) } : {}) };
    });
    const tableKey = (shown: string): string => { const i = tables.findIndex((t) => t.shown === shown); return str((i >= 0 ? made[i] : made.find((t) => t.name === named(shown)))?.key) || keyOf(named(shown)); };
    const end = (v: string): string => { const dot = v.indexOf('.'); return dot > 0 ? `${tableKey(v.slice(0, dot).trim())}.${unmask(v.slice(dot + 1).trim())}` : tableKey(v); };
    const related = relations.map((r): Spec => ({ from: end(r.from), to: end(r.to), ...r.more }));
    carryLines(related, list(was.relations), (v) => splitEnd(str(v), (k) => made.some((t) => t.key === k), (k) => olds.some((t) => t.key === k))[0]);
    const more = Object.fromEntries(['layout', 'nodesep', 'ranksep'].flatMap((k) => (was[k] === undefined || was[k] === 'keep' ? [] : [[k, was[k]]])));
    return { ok: true, op: { ...base, ...more, tables: made, ...(related.length ? { relations: related } : {}) } };
  }
  if (kind === 'swimlane') {
    const lanes: string[] = [], steps: { lane: string; label: string }[] = [], edges: Spec[] = [];
    for (const l of lines) {
      // Split at > (with words for the arrow in [ ] after it).
      const parts = l.raw.split(/>(\[[^\]]*\])?/);
      let last = -1, words: string | undefined;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        // The odd places are the arrow's words (or nothing).
        if (i % 2 === 1) { words = part ? part.slice(1, -1).trim() : undefined; continue; }
        // A lane with nothing in it: its name and a colon.
        const bare = parts.length === 1 ? /^\s*(.+?)\s*[:：]$/.exec(part) : null;
        const m = bare ?? /^\s*(.+?)\s*[:：]\s*(.+?)\s*$/.exec(part ?? '');
        if (!m) return at(l.n, '「担当: 手順 > 担当: 手順」の形で書いてください');
        if (!lanes.includes(m[1])) lanes.push(m[1]);
        if (bare) continue;
        let step = steps.findIndex((x) => x.label === m[2] && x.lane === m[1]);
        if (step < 0) step = steps.push({ lane: m[1], label: m[2] }) - 1;
        if (last >= 0) edges.push({ from: String(last), to: String(step), ...(words ? { label: unmask(words) } : {}) });
        last = step;
        words = undefined;
      }
    }
    const oldLanes = list(was.lanes), oldSteps = list(was.steps), keys = new Keys(taken, [...keysIn('lanes'), ...keysIn('steps')]);
    const laneFrom = found(lanes, oldLanes, 'label');
    const madeLanes = lanes.map((shown, i): Spec => { const o = oldLanes[laneFrom[i]]; return { ...o, key: str(o?.key) || keys.fresh(keyOf(named(shown))), label: named(shown) }; });
    const laneKey = (shown: string): unknown => madeLanes[lanes.indexOf(shown)]?.key;
    // (Beside the steps in the order the text showed them: the way the chains run.)
    const order = swimlaneSteps(was), stepNames = swimlaneNames(was);
    const shownSteps = order.map((i) => oldSteps[i]);
    const stepAt = pairUp(shownSteps, steps, [
      (o, n) => stepNames.get(str(o.key)) === n.label && o.lane === laneKey(n.lane), (o, n) => str(o.label) === named(n.label) && o.lane === laneKey(n.lane), (o, n) => str(o.label) === named(n.label),
    ], () => true, (o, n) => likeness(str(o.label), named(n.label))).map((i) => (i < 0 ? -1 : order[i]));
    const madeSteps = steps.map((s, i): Spec => {
      const o = oldSteps[stepAt[i]], label = named(s.label);
      return { ...o, key: str(o?.key) || keys.fresh(keyOf(label)), lane: laneKey(s.lane), label, ...(!o && /[?？]$/.test(label) ? { shape: 'diamond' } : {}) };
    });
    const flow = edges.map((e): Spec => ({ ...e, from: madeSteps[Number(e.from)].key, to: madeSteps[Number(e.to)].key }));
    carryLines(flow, list(was.edges));
    const shownLanes = [...new Set([...shownSteps.map((s) => oldLanes.findIndex((l) => l.key === s.lane)), ...oldLanes.keys()])];
    return { ok: true, op: { ...base, ...(was.direction === 'TB' ? { direction: 'TB' } : {}), lanes: keptOrder(madeLanes, laneFrom, shownLanes), steps: keptOrder(madeSteps, stepAt, order), edges: flow } };
  }
  if (kind === 'json') {
    // The JSON as it is; a first line "title: name" names the first table.
    const first = /^\s*title\s*[:：]\s*(.+)$/i.exec(lines[0].raw);
    const body = (first ? lines.slice(1) : lines).map((l) => l.raw).join('\n');
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch (e) {
      return { ok: false, error: `JSON として読めません：${e instanceof Error ? e.message : String(e)}` };
    }
    if (value === null || typeof value !== 'object') return { ok: false, error: 'オブジェクト（{ … }）か配列（[ … ]）を書いてください' };
    const title = first ? unmask(first[1].trim()) : str(was.title);
    return { ok: true, op: { ...base, ...(title ? { title } : {}), ...(was.items === undefined ? {} : { items: was.items }), ...(was.depth === undefined ? {} : { depth: was.depth }), value } };
  }
  if (kind === 'wireframe') {
    interface Screen { shown: string; device?: string; parts: Spec[] }
    const screens: Screen[] = [], arrows: { screen: Screen; part: Spec | null; led: Led; n: number }[] = [];
    /** The cards open, each with how far in what it holds is. */
    let cards: { part: Spec; depth: number }[] = [];
    for (const l of lines) {
      const head = /^\s*#+\s*(.+?)\s*(?:[(（]\s*([^)）]+?)\s*[)）])?\s*$/.exec(l.raw);
      if (head) {
        const device = head[2] ? DEVICE_WORDS[head[2].toLowerCase()] : undefined;
        if (head[2] && !device) return at(l.n, '画面の種類は phone・tablet・desktop のどれかです');
        screens.push({ shown: head[1], ...(device ? { device } : {}), parts: [] });
        cards = [];
        continue;
      }
      if (!screens.length) screens.push({ shown: '画面', parts: [] });
      const screen = screens[screens.length - 1], depth = depthOf(l.raw);
      cards = cards.filter((c) => c.depth <= depth);
      const made = readParts(l.raw).flatMap((r) => {
        arrows.push(...r.led.map((led) => ({ screen, part: r.part, led, n: l.n })));
        return r.part ? [r.part] : [];
      });
      if (!made.length) continue;
      const part = made.length === 1 ? made[0] : { type: 'row', parts: made }, card = cards[cards.length - 1]?.part;
      (card ? card.parts as Spec[] : screen.parts).push(part);
      if (part.type === 'card') { part.parts = []; cards.push({ part, depth: depth + 1 }); }
    }
    const olds = list(was.screens), from = found(screens.map((s) => s.shown), olds, 'title'), keys = new Keys(taken, [...keysIn('screens')]);
    // What the lines do not say is as it was (a part's key, a placeholder…).
    const made = screens.map((s, i): Spec => {
      const o = olds[from[i]], device = s.device ?? (o?.device === 'desktop' ? 'desktop' : undefined);
      carryParts(s.parts, list(o?.parts));
      fillCards(s.parts);
      return { key: str(o?.key) || keys.fresh(keyOf(named(s.shown))), title: named(s.shown), ...(device ? { device } : {}), ...(o?.width !== undefined && (o.device ?? 'desktop') === (s.device ?? 'desktop') ? { width: o.width } : {}), parts: s.parts };
    });
    const empty = screens.find((s) => !s.parts.length);
    if (empty) return { ok: false, error: `画面「${named(empty.shown)}」に部品がありません。${KIND_TEXTS.wireframe.how}` };
    // An arrow: from its part (or its screen), to the screen found by its name.
    const links: Spec[] = [];
    for (const a of arrows) {
      const to = screens.findIndex((x) => x.shown === a.led.to), by = to >= 0 ? to : [made.findIndex((x) => x.title === named(a.led.to)), made.findIndex((x) => x.key === a.led.to)].find((i) => i >= 0) ?? -1, mine = screens.indexOf(a.screen);
      if (by < 0) return at(a.n, `「-> ${a.led.to}」の画面がありません（画面：${screens.map((x) => named(x.shown)).join('、')}）`);
      if (by === mine) return at(a.n, '同じ画面への矢印は描けません');
      // (A part new here that an arrow starts from: k1, k2…)
      if (a.part && /^p\d+$/.test(str(a.part.key)) && !partsIn(list(olds[from[mine]]?.parts) as Spec[]).some((p) => p.key === a.part?.key)) {
        const used = new Set(made.flatMap((s) => partsIn(s.parts as Spec[]).map((p) => p.key)).concat(olds.flatMap((s) => partsIn(list(s.parts) as Spec[]).map((p) => p.key))));
        let n = 1;
        while (used.has(`k${n}`)) n++;
        a.part.key = `k${n}`;
      }
      links.push({ from: a.part ? `${str(made[mine].key)}.${str(a.part.key)}` : made[mine].key, to: made[by].key, ...(a.led.says ? { label: a.led.says } : {}) });
    }
    // An arrow from inside what its line does not write is as it was.
    const all = new Set(made.flatMap((s) => partsIn(s.parts as Spec[]).map((p) => `${str(s.key)}.${str(p.key)}`))), written = new Set(writtenParts(was));
    for (const l of list(was.links)) if (all.has(str(l.from)) && !written.has(str(l.from)) && made.some((s) => s.key === l.to)) links.push({ ...l });
    carryLines(links, list(was.links), (v) => splitEnd(str(v), (k) => made.some((s) => s.key === k), (k) => olds.some((s) => s.key === k))[0]);
    return { ok: true, op: { ...base, screens: made, ...(links.length ? { links } : {}) } };
  }
  if (kind === 'manual') {
    const steps: Spec[] = [];
    let title = '';
    for (const l of lines) {
      const line = l.raw.trim(), step = STEP.exec(line);
      if (step && line.length > step[0].length) { steps.push({ title: unmask(line.slice(step[0].length)) }); continue; }
      const last = steps[steps.length - 1];
      if (!last) {
        if (title) return at(l.n, '題は 1 行です。手順は「1. 手順の題」の形で書いてください');
        title = unmask(unguarded(line));
        continue;
      }
      const m = STEP_WORD.exec(line), tag = m ? m[1].toLowerCase() : '';
      const add = (field: string, words: string): void => { last[field] = last[field] ? `${str(last[field])}\n${words}` : words; };
      if (m && (tag === '注意' || tag === 'caution' || tag === '警告')) add('caution', m[3]);
      else if (m && (tag === '補足' || tag === 'note' || tag === 'メモ')) add('note', m[3]);
      else if (m) {
        const screen: Spec = isFields(last.screen) ? last.screen : { parts: [] };
        if (m[2]) screen.title = unmask(m[2]);
        (screen.parts as Spec[]).push(...readParts(m[3]).flatMap((r) => (r.part ? [r.part] : [])));
        if (!(screen.parts as Spec[]).length) return at(l.n, '画面の部品がありません（「画面: ボタン: 保存 | 入力: 金額」）');
        last.screen = screen;
      } else add('text', unguarded(line));
    }
    if (!steps.length) return { ok: false, error: `手順がありません。${KIND_TEXTS.manual.how}` };
    const olds = list(was.steps), from = pairUp(olds, steps, [(o, n) => str(o.title) === n.title, (o, n) => alike(o.title, n.title)], () => true, (o, n) => likeness(str(o.title), str(n.title))), keys = new Keys(taken, keysIn('steps'));
    steps.forEach((st, i) => {
      const o = olds[from[i]], before = isFields(o?.screen) ? o.screen : {};
      st.key = str(o?.key) || keys.fresh(`${name}.${i + 1}`);
      for (const f of ['title', 'text', 'caution', 'note']) if (o?.[f] !== undefined && st[f] !== undefined && alike(o[f], st[f]) && (f === 'title' || str(o[f]).split('\n').map((x) => x.trim()).filter(Boolean).join('\n') === st[f])) st[f] = o[f];
      if (!isFields(st.screen)) return;
      const parts = st.screen.parts as Spec[];
      carryParts(parts, list(before.parts));
      fillCards(parts);
      st.screen = { ...(before.device === undefined ? {} : { device: before.device }), ...(before.width === undefined ? {} : { width: before.width }), ...st.screen };
    });
    return { ok: true, op: { ...base, ...(title ? { title } : {}), steps } };
  }
  // A mind map, and a fishbone: an outline. Two spaces (or a tab) a level.
  const kids = kind === 'fishbone' ? 'causes' : 'children';
  if (depthOf(lines[0].raw) !== 0) return at(lines[0].n, '1 行目（中心）は字下げしないでください');
  const clean = (raw: string): string => { const t = raw.trim(); return unmask(t.startsWith('\\') ? t.slice(1) : t.replace(/^[-・*]\s*/, '')); };
  const root: Spec = { label: clean(lines[0].raw) };
  const stack: Spec[] = [root];
  for (const l of lines.slice(1)) {
    const depth = depthOf(l.raw);
    if (depth < 1) return at(l.n, '中心は 1 つです。枝は字下げしてください');
    if (depth > stack.length) return at(l.n, '字下げが 1 段より深く飛んでいます（2 文字で 1 段）');
    const node: Spec = { label: clean(l.raw) };
    stack.length = depth;
    const parent = stack[depth - 1];
    parent[kids] = [...list(parent[kids]), node];
    stack.push(node);
  }
  const treeKeys = (v: Fields): string[] => [str(v.key), ...list(v[kids]).flatMap(treeKeys)];
  if (kind === 'fishbone') {
    // The first line the effect, under it the kinds of causes, under those the causes.
    if (!list(root.causes).length) return at(lines[0].n, '要因がありません。結果の下に、字下げして分類と要因を書いてください');
    const old: Fields = { key: name, label: was.effect, causes: list(was.causes) };
    carryTree(root, old, kids, new Keys(taken, treeKeys(old)), name, 2);
    return { ok: true, op: { ...base, effect: root.label, causes: root.causes } };
  }
  const old: Fields = isFields(was.root) ? was.root : { key: name };
  carryTree(root, old, kids, new Keys(taken, treeKeys(old)), name);
  return { ok: true, op: { ...base, ...(was.sides === 'right' ? { sides: 'right' } : {}), root } };
}
/** How far in a line is: two spaces (or a tab, or a wide space) a level. */
const depthOf = (raw: string): number => { const lead = /^[ \t　]*/.exec(raw)?.[0] ?? ''; return Math.floor(lead.replace(/\t/g, '  ').replace(/　/g, '  ').length / 2); };

/** A swimlane's steps in the order its text shows them (by their place in the list). */
function swimlaneSteps(spec: Fields): number[] {
  const keys = list(spec.steps).map((s) => s.key);
  return [...new Set([...chains(spec).flat().flatMap((e) => [keys.indexOf(e.from), keys.indexOf(e.to)]), ...keys.keys()])].filter((i) => i >= 0);
}
/** A swimlane's edges as its text's lines have them: an edge goes on the line that ends in the step it starts from. */
function chains(spec: Fields): Fields[][] {
  const out: Fields[][] = [];
  for (const e of list(spec.edges)) {
    const line = out.find((o) => o[o.length - 1].to === e.from);
    if (line) line.push(e); else out.push([e]);
  }
  return out;
}
/** A swimlane's steps' names: two of one lane that say the same are told apart. */
const swimlaneNames = (spec: Fields): Map<string, string> => new Map(list(spec.lanes).flatMap((l) => [...shownNames(list(spec.steps).filter((s) => s.lane === l.key), 'label', '>')]));
/** The parts of a wireframe its text writes (screen.part): what a card beside other parts holds is not. */
function writtenParts(spec: Fields): string[] {
  const walk = (parts: readonly Fields[]): Fields[] => parts.flatMap((p) => (p.type === 'row' ? list(p.parts) : [p, ...(p.type === 'card' ? walk(list(p.parts)) : [])]));
  return list(spec.screens).flatMap((s) => walk(list(s.parts)).map((p) => `${str(s.key)}.${str(p.key)}`));
}

/** The operation as it is given: what goes by its place has no key written, nor has a line that is called by its ends. */
export function tidied(op: Spec): Spec {
  const kind = op.op, name = str(op.key) || str(op.op);
  const bare = (v: Spec, place: string): Spec => { const { key, ...rest } = v; return key === place ? rest : v; };
  const lines = (v: unknown): Spec[] => list(v).map((l) => { const { key, ...rest } = l; return str(key).includes('>') ? rest : { ...l }; });
  const tree = (v: Spec, place: string, kids: string): Spec => ({ ...bare(v, place), ...(list(v[kids]).length ? { [kids]: list(v[kids]).map((c, i) => tree(c as Spec, `${str(v.key)}.${i + 1}`, kids)) } : {}) });
  const parts = (given: unknown, linked: ReadonlySet<string>, count = { n: 0 }): Spec[] => list(given).map((p) => {
    const out: Spec = linked.has(str(p.key)) || p.key !== `p${count.n + 1}` ? { ...p } : (() => { count.n++; const { key: _key, ...rest } = p; return rest; })();
    return p.parts === undefined ? out : { ...out, parts: parts(p.parts, linked, count) };
  });
  if (kind === 'er') return { ...op, ...(op.relations === undefined ? {} : { relations: lines(op.relations) }) };
  if (kind === 'swimlane') return { ...op, edges: lines(op.edges) };
  if (kind === 'mindmap') return { ...op, root: tree(op.root as Spec, name, 'children') };
  if (kind === 'fishbone') return { ...op, causes: list(op.causes).map((c, i) => tree(c as Spec, `${name}.${i + 1}`, 'causes')) };
  if (kind === 'manual') return { ...op, steps: list(op.steps).map((s, i) => ({ ...bare(s as Spec, `${name}.${i + 1}`), ...(isFields(s.screen) ? { screen: { ...s.screen, parts: parts(s.screen.parts, new Set()) } } : {}) })) };
  if (kind !== 'wireframe') return op;
  const from = list(op.links).map((l) => str(l.from));
  return {
    ...op, screens: list(op.screens).map((s) => ({ ...s, parts: parts(s.parts, new Set(from.filter((f) => f.startsWith(`${str(s.key)}.`)).map((f) => f.slice(str(s.key).length + 1)))) })),
    ...(op.links === undefined ? {} : { links: lines(op.links) }),
  };
}

/**
 * A kind's text as its operation. `before`: what the drawing holds of this kind (a record's spec): a thing that
 * was there keeps its key, so the same elements are changed and not made anew.
 */
export function parseKindText(kind: KindName, text: string, before?: unknown): Parsed {
  let was: Spec | undefined;
  if (isFields(before)) {
    try { was = told(kind, before); } catch (e) { if (!(e instanceof KindError)) throw e; }
  }
  const read = readKindText(kind, text, { before: was });
  return read.ok ? { ok: true, op: tidied(read.op) } : read;
}

/** What a drawing holds of a kind (a record's spec), as the text the window shows. */
export function kindText(kind: KindName, spec: unknown): string {
  const s = isFields(spec) ? spec : {}, letters = NAME_LETTERS[kind] ?? '';
  if (kind === 'sequence') {
    const actors = list(s.actors), names = shownNames(actors, 'label', letters), name = (key: unknown): string => names.get(str(key)) ?? str(key);
    const messages = list(s.messages).map((m) => `${name(m.from)} ${m.kind === 'reply' ? '-->' : m.kind === 'async' ? '->>' : '->'} ${name(m.to)}${str(m.label) ? `: ${mask(str(m.label), '')}` : ''}`);
    // The order of the actors is said when it is not the order the messages name them in.
    const seen: string[] = [];
    for (const m of list(s.messages)) for (const end of [m.from, m.to]) if (typeof end === 'string' && !seen.includes(end)) seen.push(end);
    const order = actors.map((a) => str(a.key));
    const first = order.length && order.join('\n') !== seen.join('\n') ? [`actors: ${actors.map((a) => name(a.key)).join(', ')}`] : [];
    return [...first, ...messages].join('\n');
  }
  if (kind === 'er') {
    const tables = list(s.tables), names = shownNames(tables, 'name', letters), dashed = (t: string): string => t.replace(/(\s)-/g, '$1‐');
    const name = (key: string): string => dashed(names.get(key) ?? key), column = (v: unknown): string => dashed(mask(str(v), `${COMMAS}${ARROWS}${COLONS}* 　`));
    const rows = tables.map((t) => (!list(t.columns).length ? name(str(t.key)) : `${name(str(t.key))}: ${list(t.columns).map((c) => `${column(c.name)}${c.pk === true || c.key === 'pk' ? '*' : ''}${str(c.type) ? ` ${mask(str(c.type), `${COMMAS}*`)}` : ''}`).join(', ')}`));
    const end = (v: unknown): string => { const [t, c] = splitEnd(str(v), (k) => tables.some((x) => x.key === k)); return c ? `${name(t)}.${column(c)}` : name(t); };
    const fks = tables.flatMap((t) => list(t.columns).filter((c) => typeof c.fk === 'string').map((c) => `${name(str(t.key))}.${column(c.name)} > ${end(c.fk)}`));
    /** How many of each, and the relation's words: nothing for many to one alone. */
    const says = (r: Fields): string => { const said = [str(r.kind), mask(str(r.label), `[]${ARROWS}${COLONS}`)].filter(Boolean).join(' '); return said === 'n-1' ? '' : `[${said}]`; };
    return [...rows, ...list(s.relations).map((r) => `${end(r.from)} >${says(r)} ${end(r.to)}`), ...fks].join('\n');
  }
  if (kind === 'swimlane') {
    const steps = list(s.steps), lanes = shownNames(list(s.lanes), 'label', letters), names = swimlaneNames(s);
    const say = (key: unknown): string => `${lanes.get(str(steps.find((x) => x.key === key)?.lane)) ?? ''}: ${names.get(str(key)) ?? ''}`;
    const told = chains(s).map((line) => `${say(line[0].from)}${line.map((e) => ` >${str(e.label) ? `[${mask(str(e.label), '[]>')}]` : ''} ${say(e.to)}`).join('')}`);
    // A step no arrow comes to or leaves, and a lane with no step in it: a line of its own.
    const joined = new Set(list(s.edges).flatMap((e) => [e.from, e.to]));
    const alone = steps.filter((st) => !joined.has(st.key)).map((st) => say(st.key));
    return [...told, ...alone, ...list(s.lanes).filter((l) => !steps.some((st) => st.lane === l.key)).map((l) => `${lanes.get(str(l.key)) ?? ''}:`)].join('\n');
  }
  if (kind === 'fishbone') {
    const out: string[] = [guarded(mask(str(s.effect), ''), BULLET)];
    const walk = (v: unknown, depth: number): void => {
      if (typeof v === 'string') { out.push(`${'  '.repeat(depth)}${guarded(mask(v, ''), BULLET)}`); return; }
      if (!isFields(v)) return;
      out.push(`${'  '.repeat(depth)}${guarded(mask(str(v.label), ''), BULLET)}`);
      if (Array.isArray(v.causes)) v.causes.forEach((c: unknown) => walk(c, depth + 1));
    };
    if (Array.isArray(s.causes)) s.causes.forEach((c: unknown) => walk(c, 1));
    return out.join('\n');
  }
  if (kind === 'json') {
    let value: unknown = s.value;
    if (value === undefined && typeof s.text === 'string') { try { value = JSON.parse(s.text); } catch { return s.text; } }
    return `${str(s.title) ? `title: ${mask(str(s.title), '')}\n` : ''}${JSON.stringify(value, null, 2) ?? ''}`;
  }
  if (kind === 'wireframe') {
    const screens = Array.isArray(s.screens) ? list(s.screens) : [{ title: s.title, device: s.device, parts: s.parts, key: 'screen' }];
    const out: string[] = [], names = shownNames(screens, 'title', letters);
    for (const sc of screens) {
      out.push(`# ${names.get(str(sc.key)) ?? ''}${str(sc.device) && sc.device !== 'desktop' ? ` (${str(sc.device)})` : ''}`);
      /** Where arrows lead from this part (from the screen itself: none given). */
      const own = (from: unknown): boolean => screens[namedAt(screens, from, (x) => x.title)] === sc;
      const leads = (p?: unknown): Led[] => {
        const key = isFields(p) ? str(p.key) : '';
        if (p !== undefined && !key) return [];
        return list(s.links).filter((l) => (key ? l.from === `${str(sc.key)}.${key}` || (l.from === key && namedAt(screens, key, (x) => x.title) < 0) : own(l.from))).flatMap((l) => {
          const to = screens[namedAt(screens, l.to, (x) => x.title)];
          return to ? [{ to: names.get(str(to.key)) ?? '', ...(str(l.label) ? { says: str(l.label) } : {}) }] : [];
        });
      };
      const write = (p: unknown, indent: string): void => {
        if (isFields(p) && p.type === 'row' && Array.isArray(p.parts)) { out.push(`${indent}${p.parts.map((x: unknown) => partLine(x, leads(x))).join(' | ')}`); return; }
        out.push(`${indent}${partLine(p, leads(p))}`);
        if (isFields(p) && p.type === 'card' && Array.isArray(p.parts)) p.parts.forEach((x: unknown) => write(x, `${indent}  `));
      };
      if (Array.isArray(sc.parts)) sc.parts.forEach((p: unknown) => write(p, ''));
      for (const l of leads()) out.push(`->${l.says ? `[${mask(l.says, `[]${BARS}→`)}]` : ''} ${l.to}`);
    }
    return out.join('\n');
  }
  if (kind === 'manual') {
    const out: string[] = str(s.title) ? [guarded(mask(str(s.title), ''), STEP)] : [];
    (Array.isArray(s.steps) ? s.steps : []).forEach((v: unknown, i: number) => {
      const st = typeof v === 'string' ? { title: v } : isFields(v) ? v : {};
      out.push(`${i + 1}. ${mask(str(st.title), '')}`);
      for (const line of str(st.text).split('\n')) if (line) out.push(`   ${STEP_WORD.test(line.trim()) ? `\\${line.trim()}` : guarded(line.trim(), STEP)}`);
      for (const line of str(st.caution).split('\n')) if (line) out.push(`   注意: ${line}`);
      for (const line of str(st.note).split('\n')) if (line) out.push(`   補足: ${line}`);
      const screen = Array.isArray(st.screen) ? { parts: st.screen } : isFields(st.screen) ? st.screen : null;
      if (screen && Array.isArray(screen.parts)) out.push(`   画面${str(screen.title) ? `(${mask(str(screen.title), '()（）')})` : ''}: ${screen.parts.map((p: unknown) => partLine(p)).join(' | ')}`);
    });
    return out.join('\n');
  }
  const lines: string[] = [];
  const walk = (node: unknown, depth: number): void => {
    if (!isFields(node)) return;
    lines.push(`${'  '.repeat(depth)}${guarded(mask(str(node.label), ''), BULLET)}`);
    list(node.children).forEach((c) => walk(c, depth + 1));
  };
  walk(s.root, 0);
  return lines.join('\n');
}
