import { test } from "node:test";
import assert from "node:assert/strict";
import { percentileLevels, createAutoLevels, applyLevels } from "../src/levels.js";

const ramp = (n, a = 0, b = 1) => Float32Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

test("a full ramp keeps nearly its full range", () => {
  const { lo, hi } = percentileLevels(ramp(5000));
  assert.ok(lo <= 0.03 && lo >= 0.01, `lo ${lo}`);
  assert.ok(hi >= 0.99, `hi ${hi}`);
});

test("a dim source is found where it actually sits", () => {
  const { lo, hi } = percentileLevels(ramp(5000, 0.1, 0.4));
  assert.ok(Math.abs(lo - 0.105) < 0.02, `lo ${lo}`);
  assert.ok(Math.abs(hi - 0.4) < 0.02, `hi ${hi}`);
});

test("a few hot pixels do not set the white point", () => {
  const lum = ramp(10000, 0, 0.5);
  for (let i = 0; i < 20; i++) lum[i * 500] = 1; // 0.2 percent outliers, under the 0.5 percent allowance
  const { hi } = percentileLevels(lum);
  assert.ok(hi < 0.55, `hi ${hi}`);
});

test("a flat source gives a valid, non empty range", () => {
  const { lo, hi } = percentileLevels(new Float32Array(1000).fill(0.5));
  assert.ok(hi > lo);
});

test("auto levels snap on the first update and ease afterwards", () => {
  const lv = createAutoLevels({ ease: 0.1 });
  const first = lv.update(ramp(4000, 0.2, 0.6));
  assert.ok(Math.abs(first.lo - 0.2) < 0.02);
  const second = lv.update(ramp(4000, 0, 1));
  // moved a tenth of the way from about 0.2 towards about 0.02
  assert.ok(second.lo < first.lo && second.lo > 0.15, `lo ${second.lo}`);
  const snapped = lv.update(ramp(4000, 0, 1), true);
  assert.ok(snapped.lo < 0.05);
});

test("the black point is capped and the span has a floor", () => {
  const lv = createAutoLevels({ maxBlack: 0.2, minSpan: 0.2 });
  const r = lv.update(new Float32Array(500).fill(0.9));
  assert.ok(r.lo <= 0.2);
  assert.ok(r.span >= 0.2);
});

test("applyLevels stretches and clamps", () => {
  const lum = Float32Array.from([0, 0.2, 0.4, 0.6, 1]);
  applyLevels(lum, { lo: 0.2, span: 0.4 });
  assert.deepEqual([...lum].map((v) => Math.round(v * 100) / 100), [0, 0, 0.5, 1, 1]);
});
