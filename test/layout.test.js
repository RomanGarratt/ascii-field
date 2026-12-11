import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutText } from "../src/layout.js";

function rows(ids, cols) {
  const out = [];
  for (let r = 0; r * cols < ids.length; r++) out.push(String.fromCharCode(...[...ids.slice(r * cols, r * cols + cols)].map((c) => c || 32)));
  return out;
}

test("returns one id per cell", () => {
  const ids = layoutText("hello world", 7, 3);
  assert.ok(ids instanceof Uint16Array);
  assert.equal(ids.length, 21);
});

test("empty or blank text leaves every cell blank", () => {
  assert.ok(layoutText("", 4, 2).every((c) => c === 0));
  assert.ok(layoutText(" \n\t ", 4, 2).every((c) => c === 0));
  assert.equal(layoutText("abc", 0, 3).length, 0);
});

test("runs of whitespace count as one space", () => {
  assert.deepEqual(layoutText("  ab \n\t cd ", 5, 2), layoutText("ab cd", 5, 2));
});

test("a word that fills the row exactly ends it", () => {
  assert.deepEqual(rows(layoutText("abc de", 3, 2), 3), ["abc", "de "]);
});

test("a word longer than the row is cut to fit", () => {
  assert.deepEqual(rows(layoutText("abcdefgh xy", 4, 2), 4), ["abcd", "xy  "]);
});

test("the text continues in reading order and repeats to fill the grid", () => {
  const words = rows(layoutText("one two three four", 9, 4), 9).join(" ").split(/\s+/).filter(Boolean);
  assert.deepEqual(words, ["one", "two", "three", "four", "one", "two", "three"]);
});

test("the glyph mapper is applied to every letter", () => {
  const ids = layoutText("ab", 3, 1, (c) => (c === "a" ? 7 : 9));
  assert.deepEqual([...ids], [7, 9, 0]);
});
