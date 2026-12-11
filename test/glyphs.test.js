import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGlyphTable, EDGE_CHARS } from "../src/glyphs.js";
import { RAMPS } from "../src/ramp.js";

test("column 0 is blank and every drawable character has its own column", () => {
  const t = buildGlyphTable("the quick fox");
  assert.equal(t.toGlyph(" "), 0);
  const ids = t.charset.map((c) => t.id.get(c));
  assert.deepEqual(ids, t.charset.map((_, i) => i + 1));
  assert.equal(new Set(t.charset).size, t.charset.length);
});

test("the charset holds the text, every ramp, the edge characters and the dot, but no whitespace", () => {
  const t = buildGlyphTable("ab\tc\nd e");
  for (const c of "abcde") assert.ok(t.id.has(c), c);
  for (const c of EDGE_CHARS) assert.ok(t.id.has(c), c);
  for (const r of Object.values(RAMPS)) for (const c of r.chars || "") if (c.trim() && !"░▒▓█".includes(c)) assert.ok(t.id.has(c), c);
  assert.equal(t.dot, t.id.get("·"));
  assert.ok(t.charset.every((c) => !/\s/.test(c)));
});

test("block characters are not font glyphs; shades map to the dot screens and the full block", () => {
  const t = buildGlyphTable("░▒▓█▀▄ x");
  assert.ok(!t.charset.some((c) => "░▒▓█▘▝▀▖▌▞▛▗▚▐▜▄▙▟".includes(c)));
  assert.equal(t.qbase, t.charset.length + 1);
  assert.equal(t.sbase, t.qbase + 16);
  assert.equal(t.count, t.sbase + 3);
  assert.equal(t.toGlyph("░"), t.sbase);
  assert.equal(t.toGlyph("▒"), t.sbase + 1);
  assert.equal(t.toGlyph("▓"), t.sbase + 2);
  assert.equal(t.toGlyph("█"), t.qbase + 15);
});

test("unknown characters fall back to blank", () => {
  const t = buildGlyphTable("abc");
  assert.equal(t.toGlyph("€"), 0);
});

test("textGlyphs lists each letter of the text once, without spaces", () => {
  const t = buildGlyphTable("aab b");
  assert.deepEqual(t.textGlyphs, [t.id.get("a"), t.id.get("b")]);
});
