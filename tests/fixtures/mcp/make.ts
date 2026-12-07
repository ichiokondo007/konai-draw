// Builds the MCP sample drawings from their operation lists, as the MCP server would: wiring.konai and
// docker.konai (modelled on the owner's two reference figures; see the MCP server design). The icons come from
// a throwaway library of plain coloured squares made here. Run: node tests/fixtures/mcp/make.ts
// (the result has random ids, so it is made once and committed; tests/mcp.test.ts builds the lists again).
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { createTools } from '../../../src/mcp/tools.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SAMPLES = ['wiring', 'docker'];

/** A w×h PNG of one colour. */
export function solidPng(w: number, h: number, rgb: readonly [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const ICONS: readonly [string, readonly [number, number, number]][] = [['person', [110, 60, 240]], ['browser', [80, 200, 240]], ['db', [210, 20, 110]], ['docker', [30, 100, 160]]];

/** A working folder and user data with a library of the sample icons. */
export function sampleWorkspace(): { work: string; userData: string; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'konai-mcp-samples-'));
  const work = join(dir, 'work'), lib = join(dir, 'lib'), userData = join(dir, 'userdata');
  for (const d of [work, lib, userData]) mkdirSync(d);
  for (const [name, rgb] of ICONS) writeFileSync(join(lib, `${name}.png`), solidPng(32, 32, rgb));
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ root: lib }));
  return { work, userData, done: () => rmSync(dir, { recursive: true, force: true }) };
}

/** The operation list of a sample. */
export const sampleOps = (name: string): unknown => JSON.parse(readFileSync(join(HERE, `${name}.json`), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ws = sampleWorkspace();
  try {
    const tools = createTools({ cwd: ws.work, userDataDir: ws.userData });
    for (const name of SAMPLES) {
      const r = await tools.applyOps(`${name}.konai`, sampleOps(name));
      if (!r.ok) throw new Error(`${name}: ${r.error}`);
      copyFileSync(join(ws.work, `${name}.konai`), join(HERE, `${name}.konai`));
      console.log(`wrote ${join(HERE, `${name}.konai`)} ${JSON.stringify(r.data)}`);
    }
  } finally {
    ws.done();
  }
}
