// Character ramps. A ramp runs from no ink to most ink; the "ink" ramp is measured from the
// font actually in use instead of trusting a hand typed order. Pure: the caller supplies the bitmap.

/** Built in ramps. `ink` is filled in at run time from the glyph atlas. */
export const RAMPS = {
  ink: { label: "Measured from the text", chars: null },
  classic: { label: "Classic", chars: " .:-=+*#%@" },
  dense: { label: "Dense", chars: " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$" },
  shade: { label: "Shade blocks", chars: " ░▒▓█" },
};

/**
 * Sums the alpha (ink) of one glyph cell inside a row of an RGBA bitmap.
 * @param {ArrayLike<number>} rgba row major RGBA bytes, `width` pixels wide
 * @param {number} width bitmap width in pixels
 * @param {number} x0 left edge of the cell
 * @param {number} cw cell width
 * @param {number} ch cell height (rows 0..ch-1 of the bitmap are read)
 * @returns {number} total alpha, 0 .. 255 * cw * ch
 */
export function inkCoverage(rgba, width, x0, cw, ch) {
  let s = 0;
  for (let y = 0; y < ch; y++) {
    for (let i = (y * width + x0) * 4 + 3, e = i + cw * 4; i < e; i += 4) s += rgba[i];
  }
  return s;
}

/**
 * Sorts characters from least to most ink. Ties keep their input order.
 * @param {string[]} chars
 * @param {(c: string) => number} coverage
 * @returns {string[]}
 */
export function sortByInk(chars, coverage) {
  return chars
    .map((c, i) => ({ c, i, s: coverage(c) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((e) => e.c);
}

/**
 * Builds a ramp of at most `n` steps from characters sorted by ink: a space for black,
 * then evenly spaced picks from lightest to heaviest. Duplicates are dropped.
 * @param {string[]} sorted characters from `sortByInk`
 * @param {number} [n=12]
 * @returns {string}
 */
export function rampFromSorted(sorted, n = 12) {
  const pool = sorted.filter((c) => c !== " ");
  if (!pool.length) return " ";
  const k = Math.min(n, pool.length);
  const pick = [];
  for (let i = 0; i < k; i++) pick.push(pool[k === 1 ? pool.length - 1 : Math.round((i / (k - 1)) * (pool.length - 1))]);
  return " " + [...new Set(pick)].join("");
}

/**
 * Index into a ramp for a luminance.
 * @param {number} v 0..1
 * @param {number} length ramp length
 */
export function rampIndex(v, length) {
  return Math.min(length - 1, Math.max(0, Math.floor(v * length)));
}
