// The diagram kinds written line by line, for the 型から作る window: a text read into the kind's operation
// (kinds.ts), and what a drawing holds of a kind put back into text, so that the window can open again with it.
// Pure, no DOM. The writing is konai-draw's own: one message, table, chain of steps or node a line.
import type { KindName } from './kinds.ts';

type Fields = Readonly<Record<string, unknown>>;
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Fields[] => (Array.isArray(v) ? v.filter(isFields) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** What each kind is called, how it is written (shown under the box), and a sample to start from. */
export const KIND_TEXTS: Readonly<Record<KindName, { label: string; how: string; sample: string }>> = {
  sequence: { label: 'シーケンス図', how: '1 行に 1 つのやり取り：「A -> B: 文」。返事は「-->」。登場する順を決めたいときは、1 行目に「actors: A, B, C」', sample: '利用者 -> Web: ログイン画面を開く\nWeb -> API: 認証を依頼\nAPI --> Web: 結果\nWeb --> 利用者: ホーム画面' },
  er: { label: 'ER 図', how: '1 行に 1 つの表：「表: 列, 列, …」（* は主キー、列のあとに型も書ける）。関係は「表.列 > 表.列」。表の名前だけの行は、列なしの表（概要）：関係は「表 >[1-n] 表」', sample: '顧客: 顧客ID*, 名前, メール\n注文: 注文ID*, 顧客ID, 注文日 date\n注文.顧客ID > 顧客.顧客ID' },
  swimlane: { label: 'スイムレーン', how: '手順を「>」でつなぐ：「担当: 手順 > 担当: 手順」。？で終わる手順は判断。矢印の文字は「>[はい]」', sample: '営業: 見積を作る > 上長: 承認する？ >[はい] 経理: 請求書を出す\n上長: 承認する？ >[いいえ] 営業: 見積を直す > 上長: 承認する？' },
  mindmap: { label: 'マインドマップ', how: '字下げした箇条書き（2 文字で 1 段）。1 行目が中心', sample: '新サービス\n  市場\n    競合\n    利用者の声\n  機能\n    検索\n    通知\n  費用' },
  fishbone: { label: '石川図', how: '字下げした箇条書き（2 文字で 1 段）。1 行目が結果、1 段目が分類、2 段目が要因', sample: '納期が遅れる\n  人\n    経験不足\n    引き継ぎがない\n  方法\n    レビューが遅い\n  道具\n    テスト環境が 1 つ\n  環境\n    仕様の変更が多い' },
  json: { label: 'JSON', how: 'JSON をそのまま貼る。1 行目に「title: 名前」を書くと、いちばん上の表の名前になる', sample: 'title: 注文\n{\n  "id": 1024,\n  "customer": { "name": "佐藤", "vip": true },\n  "items": [ { "sku": "A-1", "qty": 2 } ],\n  "tags": ["急ぎ", "贈答"]\n}' },
  wireframe: { label: '画面設計', how: '「# 画面名 (phone)」で画面、あとは 1 行に 1 部品：見出し・文・入力・選択・チェック・ボタン・主ボタン・リンク・画像・リスト・表・タブ・メニュー・カード（中身は字下げ）・線。横に並べるときは「|」で区切る。「-> 画面名」で遷移（矢印の文字は「->[文字] 画面名」）。表の行は「表: 列, 列 / 値, 値」', sample: '# ログイン (phone)\n見出し: ログイン\n入力: メールアドレス\n入力: パスワード\n主ボタン: ログイン -> ホーム\nリンク: パスワードを忘れた\n# ホーム (phone)\nタブ: 新着, お気に入り\nリスト: 記事 1, 記事 2, 記事 3' },
  manual: { label: '手順書', how: '1 行目が題。「1. 手順の題」、その下の行が説明。「注意: …」「補足: …」、画面の絵は「画面: 部品 | 部品」（部品の書き方は画面設計と同じ）', sample: '経費を申請する\n1. 申請画面を開く\n   メニューの「経費」から「新規申請」を押します。\n   画面: メニュー: ホーム, 経費, 勤怠 | 主ボタン: 新規申請\n2. 領収書を付ける\n   写真を選びます。\n   注意: 金額が読めない写真は差し戻されます。\n3. 申請する\n   補足: 承認は 3 営業日以内です。' },
};

/** The words a part of a screen is called by in a text, and the part each makes ("主ボタン" a button that stands out). */
const PART_WORDS: readonly [string[], string][] = [
  [['見出し', 'heading'], 'heading'], [['文', '文字', 'テキスト', 'text'], 'text'], [['入力', 'input'], 'input'], [['複数行', 'textarea'], 'textarea'], [['選択', 'select'], 'select'],
  [['チェック', 'checkbox'], 'checkbox'], [['ラジオ', 'radio'], 'radio'], [['主ボタン', 'primary'], 'primary'], [['ボタン', 'button'], 'button'], [['リンク', 'link'], 'link'], [['画像', 'image'], 'image'],
  [['リスト', 'list'], 'list'], [['表', 'table'], 'table'], [['タブ', 'tabs'], 'tabs'], [['メニュー', 'ナビ', 'nav'], 'nav'], [['カード', 'card'], 'card'], [['線', 'divider', '---'], 'divider'],
];
const DEVICE_WORDS: Readonly<Record<string, string>> = { phone: 'phone', 'スマホ': 'phone', mobile: 'phone', tablet: 'tablet', 'タブレット': 'tablet', desktop: 'desktop', pc: 'desktop' };
const commas = (t: string): string[] => t.split(/[,、，]/).map((x) => x.trim()).filter(Boolean);

/** One part written on a line ("ボタン: 保存 -> ホーム"; words alone are a text): the part, and the screen an arrow leads to from it. */
function readPartLine(line: string): { part: Record<string, unknown>; to?: string; says?: string } {
  const arrow = /^(.*?)\s*(?:->|→)\s*(?:\[\s*(.*?)\s*\]\s*)?(.+)$/.exec(line.trim());
  const body = (arrow ? arrow[1] : line).trim(), to = arrow ? arrow[3].trim() : undefined;
  const led = to ? { to, ...(arrow?.[2] ? { says: arrow[2] } : {}) } : {};
  // "メニュー(社内ポータル): ホーム, 経費": the name in brackets is the part's own words beside its items.
  const m = /^([^:：(（]+?)\s*(?:[(（]\s*(.*?)\s*[)）])?\s*[:：]\s*(.*)$/.exec(body);
  const said = m ? m[1].trim().toLowerCase() : body.toLowerCase();
  const word = PART_WORDS.find(([names]) => names.includes(said));
  if (!word) return { part: { type: 'text', label: body }, ...led };
  const rest = m ? m[3].trim() : '', named = m?.[2] ? { label: m[2] } : {};
  const type = word[1];
  // A table: its columns, then its rows, parted by " / ".
  const [columns, ...rows] = rest.split(/\s+[/／]\s+/).map(commas);
  const part: Record<string, unknown> = type === 'primary' ? { type: 'button', label: rest, primary: true }
    : type === 'list' || type === 'tabs' || type === 'nav' ? { type, ...named, items: commas(rest) }
    : type === 'table' ? { type, ...named, columns, ...(rows.length ? { rows } : {}) }
    : type === 'divider' ? { type } : { type, ...(rest ? { label: rest } : {}) };
  return { part, ...led };
}
/** A part as its line (see readPartLine); `to`: the screen an arrow leads to from it. */
function partLine(p: unknown, to?: string, says?: string): string {
  const part = typeof p === 'string' ? { type: 'text', label: p } : isFields(p) ? p : {};
  const type = str(part.type) || 'text', label = str(part.label ?? part.text ?? part.title);
  const name = (t: string): string => PART_WORDS.find(([, made]) => made === t)?.[0][0] ?? t;
  const items = (v: unknown): string => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : isFields(x) ? str(x.label) : String(x))).join(', ') : '');
  const line = type === 'button' && part.primary === true ? `${name('primary')}: ${label}`
    : type === 'list' || type === 'tabs' || type === 'nav' ? `${name(type)}${label ? `(${label})` : ''}: ${items(part.items)}`
    : type === 'table' ? `${name(type)}${label ? `(${label})` : ''}: ${[part.columns, ...(Array.isArray(part.rows) ? part.rows : [])].map(items).join(' / ')}`
    : type === 'divider' ? name(type) : type === 'text' && !/^[^:：]+[:：]/.test(label) && !label.includes('|') ? label : `${name(type)}: ${label}`;
  return to ? `${line} ->${says ? `[${says}]` : ''} ${to}` : line;
}

/** What a part's line does not say (a placeholder, a value, whether it is checked, its height, its key…). */
const UNWRITTEN = ['key', 'placeholder', 'value', 'checked', 'active', 'height', 'align', 'accent'];
/**
 * Parts read from a text beside those the drawing was told before: a part that reads the same as one before (its
 * type, its words, its items) keeps what its line does not say; so a text shown and given back changes nothing.
 */
function carried(parts: readonly unknown[], before: unknown): void {
  const old = Array.isArray(before) ? before.filter(isFields) : [];
  const face = (p: Fields): string => JSON.stringify([p.type, p.label ?? '', p.items ?? '', p.columns ?? '', p.primary === true]);
  const used = new Set<Fields>();
  for (const p of parts) {
    if (!isFields(p)) continue;
    const same = old.find((o) => !used.has(o) && face(o) === face(p));
    if (!same) continue;
    used.add(same);
    const part = p as Record<string, unknown>;
    for (const k of UNWRITTEN) if (same[k] !== undefined && part[k] === undefined) part[k] = same[k];
    if (Array.isArray(part.parts)) carried(part.parts, same.parts);
  }
}
/** Parts written side by side on one line, parted by |. */
const readParts = (line: string): { part: Record<string, unknown>; to?: string; says?: string }[] => line.split(/\s*[|｜]\s*/).filter((x) => x.trim()).map(readPartLine);

/** A name as a key: itself when it can be one, else its spaces closed up. */
const keyOf = (name: string): string => name.trim().replace(/[\s>]+/g, '_').slice(0, 64) || 'x';
type Parsed = { ok: true; op: Record<string, unknown> } | { ok: false; error: string };
const at = (n: number, why: string): Parsed => ({ ok: false, error: `${n} 行目を読めません：${why}` });

/**
 * A kind's text as its operation. `before`: what the drawing holds of this kind (a record's spec): a name that
 * was there keeps its key, so the same elements are changed and not made anew.
 */
export function parseKindText(kind: KindName, text: string, before?: unknown): Parsed {
  const lines = text.split('\n').map((l, i) => ({ n: i + 1, raw: l.replace(/\s+$/, '') })).filter((l) => l.raw.trim() !== '');
  if (!lines.length) return { ok: false, error: `何も書かれていません。${KIND_TEXTS[kind].how}（1 行に 1 つ）` };
  const was = isFields(before) ? before : {};
  /** The key a name had in what was written before (by the name it shows), else one made from it. */
  const known = (field: string, label: string, nameField = 'label'): string => str(list(was[field]).find((x) => str(x[nameField]) === label)?.key) || keyOf(label);
  if (kind === 'sequence') {
    const actors: { key: string; label: string }[] = [];
    const actor = (label: string): string => {
      const found = actors.find((a) => a.label === label);
      if (found) return found.key;
      const key = known('actors', label);
      actors.push({ key, label });
      return key;
    };
    const messages: Record<string, unknown>[] = [];
    for (const l of lines) {
      const first = /^\s*actors\s*[:：]\s*(.+)$/i.exec(l.raw);
      if (first) { first[1].split(/[,、，]/).map((s) => s.trim()).filter(Boolean).forEach(actor); continue; }
      const m = /^\s*(.+?)\s*(-->>|-->|->>|->|→)\s*(.+?)\s*(?:[:：]\s*(.*))?$/.exec(l.raw);
      if (!m) return at(l.n, '「A -> B: 文」の形で書いてください（返事は -->）');
      const [from, to] = [actor(m[1]), actor(m[3])];
      messages.push({ from, to, label: (m[4] ?? '').trim(), kind: m[2].startsWith('--') ? 'reply' : m[2] === '->>' ? 'async' : 'call' });
    }
    if (!messages.length) return { ok: false, error: `やり取りがありません。${KIND_TEXTS.sequence.how}（1 行に 1 つ）` };
    // A message keeps the key it had when the same one (from, to, words) was written before.
    const old = list(was.messages);
    for (const m of messages) {
      const same = old.find((o) => o.from === m.from && o.to === m.to && o.label === m.label && !messages.some((x) => x.key === o.key));
      if (same && typeof same.key === 'string') m.key = same.key;
    }
    return { ok: true, op: { op: 'sequence', ...(typeof was.key === 'string' ? { key: was.key } : {}), actors, messages } };
  }
  if (kind === 'er') {
    const tables: Record<string, unknown>[] = [], relations: Record<string, unknown>[] = [];
    const tableKey = (name: string): string => str(tables.find((t) => t.name === name)?.key) || known('tables', name, 'name');
    for (const l of lines) {
      // A relation: "table.column > table.column", or "table > table"; its kind in brackets (">[1-n]"), many to one when none is written.
      const rel = /^\s*(.+?)\s*(?:>|→|\s-)\s*(?:\[\s*(.+?)\s*\]\s*)?(.+?)\s*$/.exec(l.raw);
      if (rel && !/[:：]/.test(l.raw)) {
        const end = (v: string): string => { const dot = v.indexOf('.'); return dot > 0 ? `${tableKey(v.slice(0, dot).trim())}.${v.slice(dot + 1).trim()}` : tableKey(v.trim()); };
        relations.push({ from: end(rel[1]), to: end(rel[3]), kind: rel[2] ?? 'n-1' });
        continue;
      }
      const t = /^\s*(.+?)\s*[:：]\s*(.*)$/.exec(l.raw) ?? [l.raw, l.raw.trim(), ''];
      const columns = t[2].split(/[,、，]/).map((c) => c.trim()).filter(Boolean).map((c) => {
        const pk = c.includes('*');
        const [name, ...type] = c.replace(/\*/g, '').trim().split(/\s+/);
        return { name, ...(pk ? { pk: true } : {}), ...(type.length ? { type: type.join(' ') } : {}) };
      });
      // A table with no columns is drawn by its name alone (an overview).
      tables.push({ key: known('tables', t[1].trim(), 'name'), name: t[1].trim(), ...(columns.length ? { columns } : {}) });
    }
    if (!tables.length) return at(lines[0].n, '表がありません（「表: 列, 列」）');
    return { ok: true, op: { op: 'er', ...(typeof was.key === 'string' ? { key: was.key } : {}), tables, ...(relations.length ? { relations } : {}) } };
  }
  if (kind === 'swimlane') {
    const lanes: { key: string; label: string }[] = [], steps: Record<string, unknown>[] = [], edges: Record<string, unknown>[] = [];
    for (const l of lines) {
      // Split at > (with words for the arrow in [ ] after it).
      const parts = l.raw.split(/\s*>\s*(?=\[|[^\]]*$|[^[]*[:：])/).length ? l.raw.split(/>(\[[^\]]*\])?/) : [];
      let last: string | null = null, words: string | undefined;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        // The odd places are the arrow's words (or nothing).
        if (i % 2 === 1) { words = part ? part.slice(1, -1).trim() : undefined; continue; }
        const m = /^\s*(.+?)\s*[:：]\s*(.+?)\s*$/.exec(part ?? '');
        if (!m) return at(l.n, '「担当: 手順 > 担当: 手順」の形で書いてください');
        let lane = lanes.find((x) => x.label === m[1]);
        if (!lane) { lane = { key: known('lanes', m[1]), label: m[1] }; lanes.push(lane); }
        let step = steps.find((x) => x.label === m[2] && x.lane === lane.key);
        if (!step) {
          const had = list(was.steps).find((x) => str(x.label) === m[2]);
          let key = str(had?.key) || keyOf(m[2]);
          for (let n = 2; steps.some((x) => x.key === key) || lanes.some((x) => x.key === key); n++) key = `${keyOf(m[2])}-${n}`;
          step = { key, lane: lane.key, label: m[2], ...(/[?？]$/.test(m[2]) ? { shape: 'diamond' } : {}) };
          steps.push(step);
        }
        if (last !== null) edges.push({ from: last, to: step.key, ...(words ? { label: words } : {}) });
        last = str(step.key);
        words = undefined;
      }
    }
    return { ok: true, op: { op: 'swimlane', ...(typeof was.key === 'string' ? { key: was.key } : {}), ...(was.direction === 'TB' ? { direction: 'TB' } : {}), lanes, steps, edges } };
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
    const title = first ? first[1].trim() : str(was.title);
    return { ok: true, op: { op: 'json', ...(typeof was.key === 'string' ? { key: was.key } : {}), ...(title ? { title } : {}), value } };
  }
  if (kind === 'wireframe') {
    interface Screen { key: string; title: string; device?: string; parts: Record<string, unknown>[] }
    const screens: Screen[] = [], links: Record<string, unknown>[] = [], arrows: { screen: Screen; part: Record<string, unknown>; to: string; says?: string; n: number }[] = [];
    let card: Record<string, unknown> | null = null;
    for (const l of lines) {
      const head = /^\s*#+\s*(.+?)\s*(?:[(（]\s*([^)）]+?)\s*[)）])?\s*$/.exec(l.raw);
      if (head) {
        const device = head[2] ? DEVICE_WORDS[head[2].toLowerCase()] : undefined;
        if (head[2] && !device) return at(l.n, '画面の種類は phone・tablet・desktop のどれかです');
        let key = known('screens', head[1], 'title');
        for (let n = 2; screens.some((x) => x.key === key); n++) key = `${keyOf(head[1])}-${n}`;
        screens.push({ key, title: head[1], ...(device ? { device } : {}), parts: [] });
        card = null;
        continue;
      }
      if (!screens.length) screens.push({ key: known('screens', '画面', 'title'), title: '画面', parts: [] });
      const screen = screens[screens.length - 1];
      const inside = /^[ \t　]{2,}/.test(l.raw) && card !== null;
      const read = readParts(l.raw);
      const made = read.map((r) => {
        if (r.to) arrows.push({ screen, part: r.part, to: r.to, ...(r.says ? { says: r.says } : {}), n: l.n });
        return r.part;
      });
      const part = made.length === 1 ? made[0] : { type: 'row', parts: made };
      if (inside && card) (card.parts as Record<string, unknown>[]).push(part);
      else {
        screen.parts.push(part);
        card = part.type === 'card' ? part : null;
        if (card) card.parts = [];
      }
    }
    for (const s of screens) for (const p of s.parts) if (p.type === 'card' && Array.isArray(p.parts) && !p.parts.length) p.parts = [{ type: 'text', label: ' ' }];
    const empty = screens.find((s) => !s.parts.length);
    if (empty) return { ok: false, error: `画面「${empty.title}」に部品がありません。${KIND_TEXTS.wireframe.how}` };
    // What the lines do not say is as it was (a part's key, a placeholder…).
    const wasScreens = Array.isArray(was.screens) ? list(was.screens) : [{ key: 'screen', parts: was.parts }];
    for (const sc of screens) carried(sc.parts, wasScreens.find((o) => o.key === sc.key)?.parts);
    // An arrow: its part has a key (its own, else one made here), and the screen it leads to is found by its name.
    const taken = new Set<string>();
    const note = (parts: readonly unknown[]): void => { for (const p of parts) if (isFields(p)) { if (typeof p.key === 'string') taken.add(p.key); if (Array.isArray(p.parts)) note(p.parts); } };
    for (const sc of screens) note(sc.parts);
    let n = 0;
    for (const a of arrows) {
      const to = screens.find((x) => x.title === a.to || x.key === a.to);
      if (!to) return at(a.n, `「-> ${a.to}」の画面がありません（画面：${screens.map((x) => x.title).join('、')}）`);
      if (to === a.screen) return at(a.n, '同じ画面への矢印は描けません');
      if (typeof a.part.key !== 'string') {
        do n++; while (taken.has(`k${n}`));
        a.part.key = `k${n}`;
        taken.add(`k${n}`);
      }
      links.push({ from: `${a.screen.key}.${str(a.part.key)}`, to: to.key, ...(a.says ? { label: a.says } : {}) });
    }
    return { ok: true, op: { op: 'wireframe', ...(typeof was.key === 'string' ? { key: was.key } : {}), screens, ...(links.length ? { links } : {}) } };
  }
  if (kind === 'manual') {
    const steps: Record<string, unknown>[] = [];
    let title = '';
    for (const l of lines) {
      const step = /^\s*(?:\d+\s*[.．、)）]|[-・*])\s*(.+)$/.exec(l.raw);
      if (step) { steps.push({ title: step[1].trim() }); continue; }
      const words = l.raw.trim();
      const last = steps[steps.length - 1];
      if (!last) {
        if (title) return at(l.n, '題は 1 行です。手順は「1. 手順の題」の形で書いてください');
        title = words;
        continue;
      }
      const m = /^(注意|caution|警告|補足|note|メモ|画面|screen)\s*(?:[(（]\s*([^)）]*?)\s*[)）])?\s*[:：]\s*(.*)$/i.exec(words);
      const tag = m ? m[1].toLowerCase() : '';
      if (m && (tag === '注意' || tag === 'caution' || tag === '警告')) last.caution = last.caution ? `${str(last.caution)}\n${m[3]}` : m[3];
      else if (m && (tag === '補足' || tag === 'note' || tag === 'メモ')) last.note = last.note ? `${str(last.note)}\n${m[3]}` : m[3];
      else if (m) {
        const screen = isFields(last.screen) ? last.screen as { parts: unknown[]; title?: string } : { parts: [] as unknown[] };
        if (m[2]) screen.title = m[2];
        screen.parts.push(...readParts(m[3]).map((r) => r.part));
        if (!screen.parts.length) return at(l.n, '画面の部品がありません（「画面: ボタン: 保存 | 入力: 金額」）');
        last.screen = screen;
      } else last.text = last.text ? `${str(last.text)}\n${words}` : words;
    }
    if (!steps.length) return { ok: false, error: `手順がありません。${KIND_TEXTS.manual.how}` };
    // A step keeps the key it had when one with the same title was written before.
    const old = list(was.steps);
    for (const st of steps) {
      const same = old.find((o) => str(o.title) === st.title && !steps.some((x) => x !== st && x.key !== undefined && x.key === o.key));
      if (same && typeof same.key === 'string') st.key = same.key;
      if (same && isFields(st.screen) && Array.isArray(st.screen.parts)) carried(st.screen.parts, isFields(same.screen) ? same.screen.parts : same.screen);
    }
    return { ok: true, op: { op: 'manual', ...(typeof was.key === 'string' ? { key: was.key } : {}), ...(title ? { title } : {}), steps } };
  }
  // A mind map, and a fishbone: an outline. Two spaces (or a tab) a level.
  interface Node { label: string; children?: Node[]; key?: string }
  const depthOf = (raw: string): number => { const lead = /^[ \t　]*/.exec(raw)?.[0] ?? ''; return Math.floor(lead.replace(/\t/g, '  ').replace(/　/g, '  ').length / 2); };
  if (depthOf(lines[0].raw) !== 0) return at(lines[0].n, '1 行目（中心）は字下げしないでください');
  const clean = (raw: string): string => raw.trim().replace(/^[-・*]\s*/, '');
  const root: Node = { label: clean(lines[0].raw) };
  const stack: Node[] = [root];
  for (const l of lines.slice(1)) {
    const depth = depthOf(l.raw);
    if (depth < 1) return at(l.n, '中心は 1 つです。枝は字下げしてください');
    if (depth > stack.length) return at(l.n, '字下げが 1 段より深く飛んでいます（2 文字で 1 段）');
    const node: Node = { label: clean(l.raw) };
    stack.length = depth;
    const parent = stack[depth - 1];
    (parent.children ??= []).push(node);
    stack.push(node);
  }
  // A node keeps a key of its own when the one at its place before had one and the same words.
  const keep = (node: Node, old: unknown): void => {
    if (isFields(old) && typeof old.key === 'string' && old.label === node.label) node.key = old.key;
    const kids = isFields(old) ? list(old.children) : [];
    node.children?.forEach((c, i) => keep(c, kids[i]));
  };
  if (kind === 'fishbone') {
    // The first line the effect, under it the kinds of causes, under those the causes.
    if (!root.children?.length) return at(lines[0].n, '要因がありません。結果の下に、字下げして分類と要因を書いてください');
    const bone = (node: Node, old: unknown): Record<string, unknown> => {
      const before = isFields(old) ? old : {}, kids = list(before.causes);
      return { label: node.label, ...(typeof before.key === 'string' && before.label === node.label ? { key: before.key } : {}), ...(node.children?.length ? { causes: node.children.map((c, i) => bone(c, kids[i])) } : {}) };
    };
    return { ok: true, op: { op: 'fishbone', ...(typeof was.key === 'string' ? { key: was.key } : {}), effect: root.label, causes: root.children.map((c, i) => bone(c, list(was.causes)[i])) } };
  }
  keep(root, was.root);
  return { ok: true, op: { op: 'mindmap', ...(typeof was.key === 'string' ? { key: was.key } : {}), ...(was.sides === 'right' ? { sides: 'right' } : {}), root } };
}

/** What a drawing holds of a kind (a record's spec), as the text the window shows. */
export function kindText(kind: KindName, spec: unknown): string {
  const s = isFields(spec) ? spec : {};
  if (kind === 'sequence') {
    const actors = list(s.actors), name = (key: unknown): string => str(actors.find((a) => a.key === key)?.label) || str(key);
    const messages = list(s.messages).map((m) => `${name(m.from)} ${m.kind === 'reply' ? '-->' : m.kind === 'async' ? '->>' : '->'} ${name(m.to)}${str(m.label) ? `: ${str(m.label)}` : ''}`);
    // The order of the actors is said when it is not the order the messages name them in.
    const seen: string[] = [];
    for (const m of list(s.messages)) for (const end of [m.from, m.to]) if (typeof end === 'string' && !seen.includes(end)) seen.push(end);
    const order = actors.map((a) => str(a.key));
    const first = order.length && order.join('\n') !== seen.join('\n') ? [`actors: ${actors.map((a) => str(a.label)).join(', ')}`] : [];
    return [...first, ...messages].join('\n');
  }
  if (kind === 'er') {
    const tables = list(s.tables), name = (key: string): string => str(tables.find((t) => t.key === key)?.name) || key;
    const rows = tables.map((t) => (!list(t.columns).length ? str(t.name) || str(t.key) : `${str(t.name) || str(t.key)}: ${list(t.columns).map((c) => `${str(c.name)}${c.pk === true || c.key === 'pk' ? '*' : ''}${str(c.type) ? ` ${str(c.type)}` : ''}`).join(', ')}`));
    const end = (v: unknown): string => { const [t, ...c] = str(v).split('.'); return c.length ? `${name(t)}.${c.join('.')}` : name(t); };
    const fks = tables.flatMap((t) => list(t.columns).filter((c) => typeof c.fk === 'string').map((c) => `${str(t.name) || str(t.key)}.${str(c.name)} > ${end(c.fk)}`));
    return [...rows, ...list(s.relations).map((r) => `${end(r.from)} >${str(r.kind) && r.kind !== 'n-1' ? `[${str(r.kind)}]` : ''} ${end(r.to)}`), ...fks].join('\n');
  }
  if (kind === 'swimlane') {
    const lanes = list(s.lanes), steps = list(s.steps);
    const say = (key: unknown): string => { const st = steps.find((x) => x.key === key); return `${str(lanes.find((l) => l.key === st?.lane)?.label)}: ${str(st?.label)}`; };
    // Chains: an edge goes on the line of the edge that led to its start, while that is the line's last step.
    const out: { last: unknown; text: string }[] = [];
    for (const e of list(s.edges)) {
      const arrow = ` >${str(e.label) ? `[${str(e.label)}]` : ''} `;
      const line = out.find((o) => o.last === e.from);
      if (line) { line.text += `${arrow}${say(e.to)}`; line.last = e.to; } else out.push({ last: e.to, text: `${say(e.from)}${arrow}${say(e.to)}` });
    }
    return out.map((o) => o.text).join('\n');
  }
  if (kind === 'fishbone') {
    const out: string[] = [str(s.effect)];
    const walk = (v: unknown, depth: number): void => {
      if (typeof v === 'string') { out.push(`${'  '.repeat(depth)}${v}`); return; }
      if (!isFields(v)) return;
      out.push(`${'  '.repeat(depth)}${str(v.label)}`);
      if (Array.isArray(v.causes)) v.causes.forEach((c: unknown) => walk(c, depth + 1));
    };
    if (Array.isArray(s.causes)) s.causes.forEach((c: unknown) => walk(c, 1));
    return out.join('\n');
  }
  if (kind === 'json') {
    let value: unknown = s.value;
    if (value === undefined && typeof s.text === 'string') { try { value = JSON.parse(s.text); } catch { return s.text; } }
    return `${str(s.title) ? `title: ${str(s.title)}\n` : ''}${JSON.stringify(value, null, 2) ?? ''}`;
  }
  if (kind === 'wireframe') {
    const screens = Array.isArray(s.screens) ? list(s.screens) : [{ title: s.title, device: s.device, parts: s.parts, key: 'screen' }];
    const out: string[] = [];
    for (const sc of screens) {
      const title = str(sc.title) || str(sc.key);
      out.push(`# ${title}${str(sc.device) && sc.device !== 'desktop' ? ` (${str(sc.device)})` : ''}`);
      /** The screen an arrow leads to from this part. */
      const leads = (p: unknown): [string | undefined, string | undefined] => {
        const key = isFields(p) ? str(p.key) : '';
        const link = key ? list(s.links).find((l) => l.from === `${str(sc.key)}.${key}` || l.from === key) : undefined;
        const to = link ? screens.find((x) => x.key === link.to || x.title === link.to) : undefined;
        return to ? [str(to.title) || str(to.key), str(link?.label) || undefined] : [undefined, undefined];
      };
      const write = (p: unknown, indent: string): void => {
        if (isFields(p) && p.type === 'row' && Array.isArray(p.parts)) { out.push(`${indent}${p.parts.map((x: unknown) => partLine(x, ...leads(x))).join(' | ')}`); return; }
        out.push(`${indent}${partLine(p, ...leads(p))}`);
        if (isFields(p) && p.type === 'card' && Array.isArray(p.parts)) p.parts.forEach((x: unknown) => write(x, `${indent}  `));
      };
      if (Array.isArray(sc.parts)) sc.parts.forEach((p: unknown) => write(p, ''));
    }
    return out.join('\n');
  }
  if (kind === 'manual') {
    const out: string[] = str(s.title) ? [str(s.title)] : [];
    (Array.isArray(s.steps) ? s.steps : []).forEach((v: unknown, i: number) => {
      const st = typeof v === 'string' ? { title: v } : isFields(v) ? v : {};
      out.push(`${i + 1}. ${str(st.title)}`);
      for (const line of str(st.text).split('\n')) if (line) out.push(`   ${line}`);
      for (const line of str(st.caution).split('\n')) if (line) out.push(`   注意: ${line}`);
      for (const line of str(st.note).split('\n')) if (line) out.push(`   補足: ${line}`);
      const screen = Array.isArray(st.screen) ? { parts: st.screen } : isFields(st.screen) ? st.screen : null;
      if (screen && Array.isArray(screen.parts)) out.push(`   画面${str(screen.title) ? `(${str(screen.title)})` : ''}: ${screen.parts.map((p: unknown) => partLine(p)).join(' | ')}`);
    });
    return out.join('\n');
  }
  const lines: string[] = [];
  const walk = (node: unknown, depth: number): void => {
    if (!isFields(node)) return;
    lines.push(`${'  '.repeat(depth)}${str(node.label)}`);
    list(node.children).forEach((c) => walk(c, depth + 1));
  };
  walk(s.root, 0);
  return lines.join('\n');
}
