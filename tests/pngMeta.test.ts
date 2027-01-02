// A PNG's chunks: read, a text added, the mark of a konai-draw export, a drawing carried inside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import { EXPORT_MARK, crc32, isExportOfOurs, isPng, pngChunks, pngSize, readCarried, withCarried, withMark } from '../src/core/pngMeta.ts';

/** A 2 × 1 PNG, put together by hand (the chunks' CRCs by Node's zlib, not by the code under test). */
import { crc32 as zcrc } from 'node:zlib';
const chunk = (type: string, data: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(zcrc(typed));
  return Buffer.concat([len, typed, crc]);
};
const PNG = new Uint8Array(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from('00000002000000010806000000', 'hex')),
  chunk('IDAT', deflateSync(Buffer.alloc(9))), chunk('IEND', Buffer.alloc(0))]));

test('crc32 is the PNG one; a PNG is known by its first bytes, its size read from its header', () => {
  assert.equal(crc32(new TextEncoder().encode('IEND')), 0xae426082);
  assert.equal(isPng(PNG), true);
  assert.equal(isPng(new Uint8Array([1, 2, 3])), false);
  assert.deepEqual(pngSize(PNG), { width: 2, height: 1 });
  assert.deepEqual(pngChunks(PNG)?.map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
  assert.equal(pngChunks(new Uint8Array(40)), null);
});

test('a text of somebody else\'s in a PNG, however long, neither stops the reading nor makes the file ours', () => {
  const long = Buffer.alloc(500000, 'A');
  for (const text of [long, Buffer.concat([Buffer.from('Software\0', 'latin1'), long])]) {
    const png = new Uint8Array(Buffer.concat([PNG.subarray(0, 33), chunk('tEXt', text), PNG.subarray(33)]));
    assert.equal(pngChunks(png)?.[1].data.length, text.length);
    assert.equal(isExportOfOurs(png), false);
    assert.equal(readCarried(png), null);
  }
});

test('the mark of an export: written after the header, read back; a PNG without it is not ours', () => {
  assert.equal(isExportOfOurs(PNG), false);
  const marked = withMark(PNG);
  assert.equal(isExportOfOurs(marked), true);
  assert.deepEqual(pngChunks(marked)?.map((c) => c.type), ['IHDR', 'tEXt', 'IDAT', 'IEND']);
  assert.deepEqual(pngSize(marked), { width: 2, height: 1 });
  assert.equal(new TextDecoder().decode(pngChunks(marked)?.[1].data).includes(EXPORT_MARK), true);
  // Marked twice it carries one mark.
  assert.equal(pngChunks(withMark(marked))?.filter((c) => c.type === 'tEXt').length, 1);
  // A broken file is not ours (and is not read past its end).
  assert.equal(isExportOfOurs(marked.slice(0, 50)), false);
});

test('a drawing carried in the PNG: put in compressed, read back whole; put in again it is replaced', () => {
  const text = JSON.stringify({ type: 'konai-draw', elements: [{ id: 'a', text: '日本語の文字 '.repeat(200) }] });
  const carried = withCarried(withMark(PNG), deflateSync(Buffer.from(text, 'utf8')));
  assert.ok(carried.length < PNG.length + text.length / 2, 'compressed');
  const back = readCarried(carried);
  assert.ok(back);
  assert.equal(inflateSync(back).toString('utf8'), text);
  assert.equal(readCarried(PNG), null);
  const again = withCarried(carried, deflateSync(Buffer.from('{}', 'utf8')));
  assert.equal(pngChunks(again)?.filter((c) => c.type === 'iTXt').length, 1);
  assert.equal(inflateSync(readCarried(again) ?? new Uint8Array()).toString('utf8'), '{}');
  assert.equal(isExportOfOurs(again), true);
});
