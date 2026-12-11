import { test } from "node:test";
import assert from "node:assert/strict";
import { compose, createBuffers, dissolve, MODES, LEVELS } from "../src/compose.js";
import { buildGlyphTable, EDGE_CHARS } from "../src/glyphs.js";
import { layoutText } from "../src/layout.js";
import { sobel } from "../src/edges.js";

const text = "light falls on the words";
const table = buildGlyphTable(text);

function frame(cols, rows, fn) {
  const sw = cols * 2, sh = rows * 2;
  return Float32Array.from({ length: sw * sh }, (_, i) => fn((i % sw) / sw, Math.floor(i / sw) / sh));
}
function run(mode, lum, cols, rows, ramp = " .:-=+*#%@") {
  const buf = createBuffers(cols, rows);
  const layout = layoutText(text, cols, rows, table.toGlyph);
  compose({ lum, mode, contrast: 1, layout, rampIds: [...ramp].map(table.toGlyph), table, cellAspect: 1.3 }, buf);
  return { buf, layout };
}

test("every mode runs and leaves black cells empty", () => {
  for (const { id } of MODES) {
    const { buf } = run(id, new Float32Array(16 * 10 * 4), 16, 10);
    assert.ok(buf.level.every((l) => l === 0), id);
  }
});

test("text weight: brighter cells get heavier levels and keep their letter", () => {
  const { buf, layout } = run("text", frame(24, 4, (x) => x), 24, 4);
  for (let i = 0; i < buf.glyph.length; i++) if (buf.level[i]) assert.equal(buf.glyph[i], layout[i]);
  const row = [...buf.level.slice(0, 24)];
  for (let x = 1; x < row.length; x++) if (layout[x] && layout[x - 1]) assert.ok(row[x] >= row[x - 1] || row[x] === 0);
  assert.ok(Math.max(...buf.level) <= LEVELS);
});

test("ascii: full white picks the last ramp character", () => {
  const { buf } = run("ascii", new Float32Array(8 * 4 * 4).fill(1), 8, 4);
  assert.ok(buf.glyph.every((g) => g === table.toGlyph("@")));
});

test("blocks: a hard vertical split inside a cell becomes a half block", () => {
  // each cell's left sample column dark, right column bright
  const cols = 4, rows = 2, sw = cols * 2;
  const lum = Float32Array.from({ length: sw * rows * 2 }, (_, i) => (i % sw) % 2);
  const { buf } = run("blocks", lum, cols, rows);
  assert.ok(buf.glyph.every((g) => g === table.qbase + (2 | 8)), "right half: top right and bottom right");
});

test("edges: a diagonal boundary draws slash characters", () => {
  const cols = 20, rows = 20;
  const lum = frame(cols, rows, (x, y) => (x + y > 1 ? 1 : 0)); // the boundary runs bottom left to top right
  const { buf } = run("edges", lum, cols, rows);
  const slash = table.toGlyph("/");
  assert.ok(buf.glyph.filter((g) => g === slash).length > 10);
  assert.equal(buf.glyph.filter((g) => g === table.toGlyph("\\")).length, 0);
});

test("sobel picks a vertical line for a vertical edge", () => {
  const cols = 6, rows = 6;
  const v = Float32Array.from({ length: 36 }, (_, i) => (i % cols >= 3 ? 1 : 0));
  const mag = new Float32Array(36), dir = new Uint8Array(36);
  sobel(v, cols, rows, 1, mag, dir);
  assert.equal(EDGE_CHARS[dir[2 * cols + 3]], "|");
  assert.ok(mag[2 * cols + 3] > 0.5 && mag[2 * cols] === 0);
});

test("dissolve goes from all a to all b", () => {
  const cols = 5, rows = 4, n = cols * rows * 4;
  const a = new Float32Array(n).fill(0), b = new Float32Array(n).fill(1), out = new Float32Array(n);
  const hash = Float32Array.from({ length: cols * rows }, (_, i) => (i * 0.37) % 1);
  dissolve(a, b, 0, hash, cols, rows, out);
  assert.ok(out.every((v) => v === 0));
  dissolve(a, b, 1.01, hash, cols, rows, out);
  assert.ok(out.every((v) => v === 1));
});

test("layoutText wraps whole words and repeats the text", () => {
  const ids = layoutText("ab cd efg", 5, 3);
  const rows = [0, 1, 2].map((r) => String.fromCharCode(...[...ids.slice(r * 5, r * 5 + 5)].map((c) => c || 32)));
  assert.deepEqual(rows, ["ab cd", "efg  ", "ab cd"]);
});

test("the glyph table maps shade blocks to the dot screens", () => {
  assert.equal(table.toGlyph(" "), 0);
  assert.equal(table.toGlyph("░"), table.sbase);
  assert.equal(table.toGlyph("█"), table.qbase + 15);
  assert.equal(table.count, table.sbase + 3);
});
