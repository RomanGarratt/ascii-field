import { test } from "node:test";
import assert from "node:assert/strict";
import { bayerMatrix, BAYER8, bayerOn, atkinson } from "../src/dither.js";

test("bayerMatrix(2) is the classic 2 by 2 index matrix", () => {
  assert.deepEqual(bayerMatrix(2), [0, 2, 3, 1]);
});

test("bayerMatrix(8) matches the published 8 by 8 matrix", () => {
  // Bayer 1973, as tabulated in most dithering references.
  const known = [
    0, 32, 8, 40, 2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37,
    63, 31, 55, 23, 61, 29, 53, 21,
  ];
  assert.deepEqual(bayerMatrix(8), known);
});

test("bayerMatrix is a permutation and rejects sizes that are not powers of two", () => {
  const m = bayerMatrix(16);
  assert.equal(new Set(m).size, 256);
  assert.equal(Math.min(...m), 0);
  assert.equal(Math.max(...m), 255);
  assert.throws(() => bayerMatrix(6), RangeError);
});

test("BAYER8 thresholds are centred in (0, 1)", () => {
  assert.equal(BAYER8.length, 64);
  for (const v of BAYER8) assert.ok(v > 0 && v < 1);
  assert.ok(Math.abs(BAYER8[0] - 0.5 / 64) < 1e-7);
});

test("ordered dither turns on the expected share of cells for a flat grey", () => {
  for (const v of [0.25, 0.5, 0.75]) {
    let on = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) on += bayerOn(v, x, y) ? 1 : 0;
    assert.equal(on, v * 64, `grey ${v}`);
  }
});

test("atkinson outputs only the requested tones", () => {
  const cols = 9, rows = 7;
  const input = Float32Array.from({ length: cols * rows }, (_, i) => (i % cols) / (cols - 1));
  const out = atkinson(input, cols, rows, 4);
  const tones = new Set([0, 1 / 3, 2 / 3, 1].map((v) => Math.fround(v)));
  for (const v of out) assert.ok(tones.has(v), `unexpected tone ${v}`);
});

test("atkinson sends an eighth of the error one and two cells to the right", () => {
  // Two tones. 0.4 rounds to 0: 0.05 goes to each of the next two cells. The next cell then rounds
  // 0.05 to 0 and passes 0.00625 on, so the third cell holds 0.05625.
  const work = new Float32Array(3);
  const out = atkinson([0.4, 0, 0], 3, 1, 2, work);
  assert.deepEqual([...out], [0, 0, 0]);
  assert.deepEqual([...work].map((v) => +v.toFixed(6)), [0.4, 0.05, 0.05625]);
});

test("atkinson sends an eighth of the error one and two rows down", () => {
  const work = new Float32Array(3);
  atkinson([0.4, 0, 0], 1, 3, 2, work);
  assert.deepEqual([...work].map((v) => +v.toFixed(6)), [0.4, 0.05, 0.05625]);
});

test("atkinson reaches both diagonals below and nothing above or behind", () => {
  // 3 by 2, error starts top middle. Every cell on the second row gets at least the direct eighth.
  const work = new Float32Array(6);
  atkinson([0, 0.4, 0, 0, 0, 0], 3, 2, 2, work);
  assert.equal(work[0], 0, "behind");
  for (const i of [3, 4, 5]) assert.ok(work[i] >= 0.05 - 1e-7, `cell ${i}: ${work[i]}`);
});

test("atkinson on a flat grey keeps the mean close", () => {
  const cols = 32, rows = 32;
  const input = new Float32Array(cols * rows).fill(0.4);
  const out = atkinson(input, cols, rows, 2);
  const mean = out.reduce((a, b) => a + b, 0) / out.length;
  // Atkinson drops a quarter of the error, so it is not exact; it should still land near the input.
  assert.ok(Math.abs(mean - 0.4) < 0.12, `mean ${mean}`);
  assert.ok(out.some((v) => v === 1) && out.some((v) => v === 0), "a flat grey becomes a pattern");
});
