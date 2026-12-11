import { test } from "node:test";
import assert from "node:assert/strict";
import { inkCoverage, sortByInk, rampFromSorted, rampIndex } from "../src/ramp.js";

// A synthetic atlas row: each glyph is a cw by ch cell, painted with a filled rectangle whose
// area stands in for the ink of a real letter. Alpha 255 where painted.
function syntheticRow(glyphs, cw, ch) {
  const width = cw * glyphs.length;
  const rgba = new Uint8ClampedArray(width * ch * 4);
  glyphs.forEach(({ w, h }, gi) => {
    const x0 = gi * cw + Math.floor((cw - w) / 2), y0 = Math.floor((ch - h) / 2);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) rgba[(y * width + x) * 4 + 3] = 255;
  });
  return { rgba, width };
}

test("inkCoverage counts only its own cell", () => {
  const cw = 8, ch = 10;
  const { rgba, width } = syntheticRow([{ w: 8, h: 10 }, { w: 2, h: 3 }, { w: 0, h: 0 }], cw, ch);
  assert.equal(inkCoverage(rgba, width, 0, cw, ch), 255 * 80);
  assert.equal(inkCoverage(rgba, width, cw, cw, ch), 255 * 6);
  assert.equal(inkCoverage(rgba, width, 2 * cw, cw, ch), 0);
});

test("characters sort from least to most ink, as measured", () => {
  const chars = ["@", ".", "o", ":", "#"];
  const areas = { "@": 40, ".": 2, o: 16, ":": 4, "#": 30 };
  const cw = 8, ch = 10;
  const glyphs = chars.map((c) => ({ w: Math.min(cw, areas[c]), h: Math.ceil(areas[c] / Math.min(cw, areas[c])) }));
  const { rgba, width } = syntheticRow(glyphs, cw, ch);
  const sorted = sortByInk(chars, (c) => inkCoverage(rgba, width, chars.indexOf(c) * cw, cw, ch));
  assert.deepEqual(sorted, [".", ":", "o", "#", "@"]);
});

test("ties keep their input order", () => {
  assert.deepEqual(sortByInk(["b", "a", "c"], () => 1), ["b", "a", "c"]);
});

test("rampFromSorted starts with a space and spans lightest to heaviest", () => {
  const sorted = [..."abcdefghijklmnopqrstuvwxyz"];
  const r = rampFromSorted(sorted, 6);
  assert.equal(r[0], " ");
  assert.equal(r.length, 7);
  assert.equal(r[1], "a");
  assert.equal(r[r.length - 1], "z");
});

test("rampFromSorted handles short and empty input", () => {
  assert.equal(rampFromSorted([]), " ");
  assert.equal(rampFromSorted(["x"]), " x");
  assert.equal(rampFromSorted(["a", "a", "b"], 12), " ab");
});

test("rampIndex covers the ramp end to end", () => {
  assert.equal(rampIndex(0, 10), 0);
  assert.equal(rampIndex(0.999, 10), 9);
  assert.equal(rampIndex(1, 10), 9);
  assert.equal(rampIndex(-1, 10), 0);
});
