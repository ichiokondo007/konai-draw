// For the smoke test: a drawing as the MCP server would write it (its texts measured without a canvas), printed
// as the file's text. `--estimate`: measured by the estimate the server used before it had the table of widths
// (for the samples that show the difference). The operations are printed with it, for the app to apply itself.
import { applyOps } from '../../src/core/ops.ts';
import { serialize } from '../../src/core/scene.ts';
import { DEFAULT_STYLE } from '../../src/core/elements.ts';
import { estimateMeasure, tableMeasure } from '../../src/core/textWidth.ts';

const text = (key: string, y: number, words: string, font: string, size = 20) => ({ op: 'create', element: { type: 'text', key, x: 0, y, text: words, fontSize: size, fontFamily: font } });
export const OPS: unknown[] = [
  { op: 'diagram', layout: 'LR', nodes: [{ key: 'browser', label: 'Browser' }, { key: 'cdn', label: 'CDN' }, { key: 'gw', label: 'API GATEWAY' }, { key: 'auth', label: 'AUTH SERVICE (OAuth 2.0)' }, { key: 'order', label: 'ORDER SERVICE' },
    { key: 'db', label: 'PostgreSQL', shape: 'cylinder' }, { key: 'mq', label: 'MESSAGE QUEUE' }, { key: 'worker', label: 'illicit traffic filter' }],
    edges: [{ from: 'browser', to: 'cdn' }, { from: 'cdn', to: 'gw' }, { from: 'gw', to: 'auth', label: 'verify JWT' }, { from: 'gw', to: 'order' }, { from: 'order', to: 'db' }, { from: 'order', to: 'mq', label: 'publish order event' }, { from: 'mq', to: 'worker' }] },
  text('title', -110, 'SYSTEM OVERVIEW — WWW to PostgreSQL', 'konai-font', 28),
  text('t-klee', 420, 'Load Balancer と Web サーバー x 3 (nginx)', 'klee-one'),
  text('t-yusei', 460, 'ユーザーからのリクエスト: GET /api/v1/orders', 'yusei-magic'),
  text('t-yomogi', 500, 'HTTP/2 200 OK → キャッシュ ① ■', 'yomogi'),
  text('t-zen', 540, 'Order data pipeline（注文データの流れ）', 'zen-kurenaido', 24),
];

const r = applyOps([], OPS, { measure: process.argv.includes('--estimate') ? estimateMeasure : tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' });
if (!r.ok) throw new Error(r.error);
process.stdout.write(JSON.stringify({ ops: OPS, file: serialize(r.elements, {}, r.files) }));
