import { test } from "node:test";
import assert from "node:assert/strict";
import { sobel } from "../src/edges.js";
import { EDGE_CHARS } from "../src/glyphs.js";

function grid(cols, rows, fn) {
  return Float32Array.from({ length: cols * rows }, (_, i) => fn(i % cols, Math.floor(i / cols)));
}
function run(v, cols, rows, aspect = 1) {
  const mag = new Float32Array(cols * rows), dir = new Uint8Array(cols * rows);
  sobel(v, cols, rows, aspect, mag, dir);
  return { mag, dir, at: (x, y) => ({ m: mag[y * cols + x], c: EDGE_CHARS[dir[y * cols + x]] }) };
}

test("a flat field has no edges anywhere", () => {
  const { mag } = run(new Float32Array(8 * 6).fill(0.6), 8, 6);
  assert.ok(mag.every((m) => m === 0));
});

test("a horizontal edge draws a horizontal line", () => {
  const { at } = run(grid(6, 6, (x, y) => (y >= 3 ? 1 : 0)), 6, 6);
  assert.equal(at(2, 3).c, "-");
  assert.ok(at(2, 3).m > 0.5);
  assert.equal(at(2, 0).m, 0);
});

test("diagonal gradients pick the matching slash", () => {
  // Brighter towards the bottom right: the lines of equal brightness run bottom left to top right.
  assert.equal(run(grid(7, 7, (x, y) => (x + y) / 12), 7, 7).at(3, 3).c, "/");
  // Brighter towards the bottom left: the lines run top left to bottom right.
  assert.equal(run(grid(7, 7, (x, y) => (6 - x + y) / 12), 7, 7).at(3, 3).c, "\\");
});

test("cell aspect is taken into account when quantising the direction", () => {
  const v = grid(7, 7, (x, y) => (x + y) / 12);
  assert.equal(run(v, 7, 7, 1).at(3, 3).c, "/");
  // Tall cells stretch the vertical gradient on screen, so the same data reads as a flatter line.
  assert.equal(run(v, 7, 7, 3).at(3, 3).c, "-");
});

test("magnitude stays in 0..1 and grows with contrast", () => {
  const soft = run(grid(6, 4, (x) => x * 0.01), 6, 4).at(2, 1).m;
  const hard = run(grid(6, 4, (x) => (x >= 3 ? 1 : 0)), 6, 4).at(3, 1).m;
  assert.ok(soft > 0 && soft < 0.1, `soft ${soft}`);
  assert.equal(hard, 1);
  const { mag } = run(grid(9, 9, () => Math.random()), 9, 9);
  assert.ok(mag.every((m) => m >= 0 && m <= 1));
});

test("borders are clamped, so a single cell grid reads no edge", () => {
  const { mag } = run(Float32Array.of(0.8), 1, 1);
  assert.equal(mag[0], 0);
});
