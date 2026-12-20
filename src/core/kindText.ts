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
  er: { label: 'ER 図', how: '1 行に 1 つの表：「表: 列, 列, …」（* は主キー、列のあとに型も書ける）。関係は「表.列 > 表.列」', sample: '顧客: 顧客ID*, 名前, メール\n注文: 注文ID*, 顧客ID, 注文日 date\n注文.顧客ID > 顧客.顧客ID' },
  swimlane: { label: 'スイムレーン', how: '手順を「>」でつなぐ：「担当: 手順 > 担当: 手順」。？で終わる手順は判断。矢印の文字は「>[はい]」', sample: '営業: 見積を作る > 上長: 承認する？ >[はい] 経理: 請求書を出す\n上長: 承認する？ >[いいえ] 営業: 見積を直す > 上長: 承認する？' },
  mindmap: { label: 'マインドマップ', how: '字下げした箇条書き（2 文字で 1 段）。1 行目が中心', sample: '新サービス\n  市場\n    競合\n    利用者の声\n  機能\n    検索\n    通知\n  費用' },
};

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
      const rel = /^\s*(.+?)\.(.+?)\s*(>|→|-)\s*(.+?)\.(.+?)\s*$/.exec(l.raw);
      if (rel && !/[:：]/.test(l.raw)) { relations.push({ from: `${tableKey(rel[1].trim())}.${rel[2].trim()}`, to: `${tableKey(rel[4].trim())}.${rel[5].trim()}`, kind: 'n-1' }); continue; }
      const t = /^\s*(.+?)\s*[:：]\s*(.+)$/.exec(l.raw);
      if (!t) return at(l.n, '「表: 列, 列」か「表.列 > 表.列」の形で書いてください');
      const columns = t[2].split(/[,、，]/).map((c) => c.trim()).filter(Boolean).map((c) => {
        const pk = c.includes('*');
        const [name, ...type] = c.replace(/\*/g, '').trim().split(/\s+/);
        return { name, ...(pk ? { pk: true } : {}), ...(type.length ? { type: type.join(' ') } : {}) };
      });
      if (!columns.length) return at(l.n, '列がありません');
      tables.push({ key: known('tables', t[1].trim(), 'name'), name: t[1].trim(), columns });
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
  // A mind map: an outline. Two spaces (or a tab) a level.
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
    const rows = tables.map((t) => `${str(t.name) || str(t.key)}: ${list(t.columns).map((c) => `${str(c.name)}${c.pk === true || c.key === 'pk' ? '*' : ''}${str(c.type) ? ` ${str(c.type)}` : ''}`).join(', ')}`);
    const end = (v: unknown): string => { const [t, ...c] = str(v).split('.'); return c.length ? `${name(t)}.${c.join('.')}` : name(t); };
    const fks = tables.flatMap((t) => list(t.columns).filter((c) => typeof c.fk === 'string').map((c) => `${str(t.name) || str(t.key)}.${str(c.name)} > ${end(c.fk)}`));
    return [...rows, ...list(s.relations).map((r) => `${end(r.from)} > ${end(r.to)}`), ...fks].join('\n');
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
  const lines: string[] = [];
  const walk = (node: unknown, depth: number): void => {
    if (!isFields(node)) return;
    lines.push(`${'  '.repeat(depth)}${str(node.label)}`);
    list(node.children).forEach((c) => walk(c, depth + 1));
  };
  walk(s.root, 0);
  return lines.join('\n');
}
