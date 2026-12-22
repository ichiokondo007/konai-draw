// What a drawing holds of a diagram kind — a sequence diagram, an ER diagram, a mind map (kinds.ts) — written as
// the Mermaid text of that kind, for the Mermaid で編集 pane: the text goes to the drawing (the kind is given
// again, mermaidKinds.ts reads it), not the drawing to the text. What the Mermaid text cannot say of the kind is
// listed in `lost` (the pane says it). Pure, no DOM.
import type { KindName } from './kinds.ts';

type Fields = Readonly<Record<string, unknown>>;
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Fields[] => (Array.isArray(v) ? v.filter(isFields) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const oneLine = (t: string): string => t.replace(/\r?\n/g, '<br>');

/** The kinds a Mermaid text is written for. */
export const MERMAID_KINDS: readonly KindName[] = ['sequence', 'er', 'mindmap'];
export const MERMAID_KIND_HEADS: Readonly<Record<string, KindName>> = { sequenceDiagram: 'sequence', erDiagram: 'er', mindmap: 'mindmap' };
/** A text to start from, shown faint in the empty pane. */
export const MERMAID_SAMPLES: Readonly<Record<'flow' | 'sequence' | 'er' | 'mindmap', string>> = {
  flow: 'flowchart LR\n  web[Web] --> api[API]\n  api --> db[(DB)]',
  sequence: 'sequenceDiagram\n  actor U as 利用者\n  participant W as Web\n  U->>W: ログイン\n  W-->>U: ホーム画面',
  er: 'erDiagram\n  CUSTOMER {\n    int id PK\n    string name\n  }\n  ORDER {\n    int id PK\n    int customer_id\n  }\n  CUSTOMER ||--o{ ORDER : places',
  mindmap: 'mindmap\n  新サービス\n    市場\n      競合\n    機能\n      検索',
};

/** The Mermaid kind a text's first line names (flow: a flowchart or anything else). */
export function mermaidKindOf(text: string): 'flow' | 'sequence' | 'er' | 'mindmap' {
  let front = false;
  for (const raw of text.split('\n')) {
    const t = raw.trim();
    if (t === '---') { front = !front; continue; }
    if (front || t === '' || t.startsWith('```') || t.startsWith('%%')) continue;
    const kind = MERMAID_KIND_HEADS[t];
    return kind === 'sequence' || kind === 'er' || kind === 'mindmap' ? kind : 'flow';
  }
  return 'flow';
}

export function kindMermaid(kind: KindName, spec: unknown): { text: string; lost: string[] } | null {
  const s = isFields(spec) ? spec : {};
  const lost: string[] = [];
  if (kind === 'sequence') {
    const out = ['sequenceDiagram'];
    for (const a of list(s.actors)) {
      const key = str(a.key), label = str(a.label) || key;
      out.push(`  ${a.shape === 'person' ? 'actor' : 'participant'} ${key}${label === key ? '' : ` as ${oneLine(label)}`}`);
      if (a.shape !== undefined && a.shape !== 'person' && a.shape !== 'rectangle') lost.push('登場するものの形');
      if (a.style !== undefined) lost.push('登場するものの色');
    }
    for (const m of list(s.messages)) out.push(`  ${str(m.from)}${m.kind === 'reply' ? '-->>' : m.kind === 'async' ? '-)' : '->>'}${str(m.to)}: ${oneLine(str(m.label))}`);
    return { text: `${out.join('\n')}\n`, lost: [...new Set(lost)] };
  }
  if (kind === 'er') {
    const tables = list(s.tables);
    const name = (t: Fields): string => { const n = str(t.name) || str(t.key); return /^[^\s"{}]+$/.test(n) ? n : `"${n.replace(/"/g, '')}"`; };
    const called = (v: unknown): string => { const key = str(v).split('.')[0]; const t = tables.find((x) => x.key === key || x.name === key); return t ? name(t) : key; };
    const out = ['erDiagram'];
    for (const t of tables) {
      const columns = list(t.columns);
      if (!columns.length) { out.push(`  ${name(t)}`); continue; }
      out.push(`  ${name(t)} {`);
      for (const c of columns) {
        const type = str(c.type).replace(/\s+/g, '_'), col = str(c.name).replace(/\s+/g, '_');
        out.push(`    ${type ? `${type} ` : ''}${col}${c.pk === true || c.key === 'pk' ? ' PK' : ''}`);
        if (typeof c.fk === 'string') lost.push('列どうしの関係（列の FK は、表どうしの線になります）');
      }
      out.push('  }');
    }
    const ends: Readonly<Record<string, string>> = { '1-n': '||--o{', 'n-1': '}o--||', '1-1': '||--||', 'n-n': '}o--o{' };
    for (const r of list(s.relations)) {
      if (str(r.from).includes('.') || str(r.to).includes('.')) lost.push('列どうしの関係（列の FK は、表どうしの線になります）');
      out.push(`  ${called(r.from)} ${ends[str(r.kind)] ?? ends['n-1']} ${called(r.to)}${str(r.label) ? ` : ${oneLine(str(r.label))}` : ''}`);
    }
    // A column that names what it refers to is a line from its table to that one.
    for (const t of tables) for (const c of list(t.columns)) if (typeof c.fk === 'string') out.push(`  ${name(t)} }o--|| ${called(c.fk)}`);
    return { text: `${out.join('\n')}\n`, lost: [...new Set(lost)] };
  }
  if (kind === 'mindmap') {
    const out = ['mindmap'];
    let n = 0;
    const walk = (v: unknown, depth: number): void => {
      const label = typeof v === 'string' ? v : isFields(v) ? str(v.label) : '';
      n++;
      // Words with brackets, colons or line ends are written in a box of their own, so that they are read as words.
      const plain = /^[^()[\]{}:"`<>]+$/.test(label) && label.trim() === label;
      out.push(`${'  '.repeat(depth)}${plain ? label : `n${n}["${oneLine(label).replace(/"/g, "'")}"]`}`);
      if (isFields(v) && Array.isArray(v.children)) v.children.forEach((c: unknown) => walk(c, depth + 1));
    };
    walk(s.root, 1);
    return { text: `${out.join('\n')}\n`, lost };
  }
  return null;
}
