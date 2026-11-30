import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imagePixelSize, fitsDecodeLimit, MAX_DECODE_SIDE, MAX_DECODE_PIXELS } from '../src/core/imageHeader.ts';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
/** A PNG's first bytes: the signature and an IHDR claiming `w` × `h` (the CRC is not checked). */
const pngHead = (w: number, h: number) => new Uint8Array([...PNG_SIG, ...u32(13), 0x49, 0x48, 0x44, 0x52, ...u32(w), ...u32(h), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
/** A JPEG: SOI, the given segments, then SOF0 claiming `w` × `h`. */
const jpeg = (w: number, h: number, before: number[] = [], sof = 0xc0) =>
  new Uint8Array([0xff, 0xd8, ...before, 0xff, sof, 0, 17, 8, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const app = (marker: number, payload: number) => [0xff, marker, ((payload + 2) >> 8) & 255, (payload + 2) & 255, ...new Array<number>(payload).fill(0x41)];

test('real PNG and JPEG files give their size', () => {
  assert.deepEqual(imagePixelSize(fixture('header-7x3.png')), { width: 7, height: 3 });
  assert.deepEqual(imagePixelSize(fixture('header-5x9.jpg')), { width: 5, height: 9 });
  assert.deepEqual(imagePixelSize(fixture('header-11x6-progressive.jpg')), { width: 11, height: 6 });
});

test('a PNG header alone is enough', () => {
  assert.deepEqual(imagePixelSize(pngHead(40000, 40000)), { width: 40000, height: 40000 });
  assert.deepEqual(imagePixelSize(pngHead(0xffffffff, 1)), { width: 0xffffffff, height: 1 });
});

test('JPEG: APPn, COM and fill bytes are skipped; every SOF kind but DHT/JPG/DAC counts', () => {
  assert.deepEqual(imagePixelSize(jpeg(640, 480, [...app(0xe0, 14), ...app(0xe1, 3000), ...app(0xfe, 5)])), { width: 640, height: 480 });
  assert.deepEqual(imagePixelSize(jpeg(3, 4, [0xff, 0xff, 0xff, ...app(0xe0, 4)])), { width: 3, height: 4 });
  for (const sof of [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]) {
    assert.deepEqual(imagePixelSize(jpeg(9, 8, [], sof)), { width: 9, height: 8 }, sof.toString(16));
  }
  // DHT (C4), JPG (C8) and DAC (CC) are not frames: with nothing after them there is no size.
  for (const marker of [0xc4, 0xc8, 0xcc]) assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, ...app(marker, 4), 0xff, 0xd9])), null, marker.toString(16));
  assert.deepEqual(imagePixelSize(jpeg(65535, 65535)), { width: 65535, height: 65535 });
});

test('truncated data gives null', () => {
  const png = fixture('header-7x3.png');
  for (let n = 0; n < 24; n++) assert.equal(imagePixelSize(png.subarray(0, n)), null, `png ${n}`);
  const jpg = jpeg(5, 6, app(0xe1, 100));
  const sofEnd = 2 + 104 + 9;
  for (let n = 0; n < sofEnd; n++) assert.equal(imagePixelSize(jpg.subarray(0, n)), null, `jpeg ${n}`);
  assert.deepEqual(imagePixelSize(jpg.subarray(0, sofEnd)), { width: 5, height: 6 });
});

test('malformed headers give null', () => {
  assert.equal(imagePixelSize(new Uint8Array(0)), null);
  assert.equal(imagePixelSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.equal(imagePixelSize(new TextEncoder().encode('GIF89a\x01\x00\x01\x00')), null);
  // A PNG whose first chunk is not IHDR, or is the wrong length.
  const notIhdr = pngHead(5, 5); notIhdr[12] = 0x49 + 1;
  assert.equal(imagePixelSize(notIhdr), null);
  const shortIhdr = pngHead(5, 5); shortIhdr[11] = 12;
  assert.equal(imagePixelSize(shortIhdr), null);
  // Zero sizes.
  assert.equal(imagePixelSize(pngHead(0, 5)), null);
  assert.equal(imagePixelSize(jpeg(5, 0)), null);
  assert.equal(imagePixelSize(jpeg(0, 5)), null);
  // JPEG: a byte other than 0xFF where a marker should be; a segment length below 2; a segment running past the end;
  // the scan or the end of the image before any frame; a frame segment too short to hold the size.
  assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, 0x00, 0xc0, 0, 17, 8, 0, 5, 0, 5])), null);
  assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0xff, 0xc0, 0, 17, 8, 0, 5, 0, 5])), null);
  assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 1, 2, 3])), null);
  assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xc0, 0, 17, 8, 0, 5, 0, 5])), null);
  assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0xff, 0xc0, 0, 17, 8, 0, 5, 0, 5])), null);
  assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 4, 8, 0, 5, 0, 5])), null);
  // Only fill bytes after SOI.
  assert.equal(imagePixelSize(new Uint8Array([0xff, 0xd8, ...new Array<number>(100).fill(0xff)])), null);
});

test('standalone JPEG markers (RSTn, TEM) carry no length and are stepped over', () => {
  assert.deepEqual(imagePixelSize(jpeg(7, 2, [0xff, 0x01, 0xff, 0xd0, 0xff, 0xd7])), { width: 7, height: 2 });
});

test('fitsDecodeLimit: each side at most 16384 and at most 100 million pixels', () => {
  assert.equal(MAX_DECODE_SIDE, 16384);
  assert.equal(MAX_DECODE_PIXELS, 100_000_000);
  assert.equal(fitsDecodeLimit({ width: 16384, height: 6000 }), true);
  assert.equal(fitsDecodeLimit({ width: 10000, height: 10000 }), true);
  assert.equal(fitsDecodeLimit({ width: 16385, height: 1 }), false);
  assert.equal(fitsDecodeLimit({ width: 1, height: 16385 }), false);
  assert.equal(fitsDecodeLimit({ width: 16384, height: 16384 }), false);
  assert.equal(fitsDecodeLimit({ width: 10001, height: 10000 }), false);
  assert.equal(fitsDecodeLimit({ width: 40000, height: 40000 }), false);
});
