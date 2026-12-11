// Ordered dither and error diffusion. Pure functions: no DOM, safe to test in Node.

/**
 * Builds an n by n Bayer index matrix (n a power of two) by the usual recursion:
 * M(2n) = [[4M, 4M + 2], [4M + 3, 4M + 1]].
 * @param {number} n side length, a power of two
 * @returns {number[]} row major indices 0 .. n*n-1
 */
export function bayerMatrix(n) {
  if (n < 1 || (n & (n - 1)) !== 0) throw new RangeError("bayerMatrix: n must be a power of two");
  let m = [0];
  for (let size = 1; size < n; size *= 2) {
    const next = new Array(size * 2 * size * 2);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = 4 * m[y * size + x];
      const w = size * 2;
      next[y * w + x] = v;
      next[y * w + x + size] = v + 2;
      next[(y + size) * w + x] = v + 3;
      next[(y + size) * w + x + size] = v + 1;
    }
    m = next;
  }
  return m;
}

/**
 * The 8 by 8 Bayer matrix as thresholds in (0, 1), centred in each step: (index + 0.5) / 64.
 * @type {Float32Array}
 */
export const BAYER8 = Float32Array.from(bayerMatrix(8), (v) => (v + 0.5) / 64);

/**
 * Ordered dither test for one cell.
 * @param {number} v luminance 0..1
 * @param {number} x cell column
 * @param {number} y cell row
 * @returns {boolean} whether the cell is on
 */
export function bayerOn(v, x, y) {
  return v > BAYER8[(y & 7) * 8 + (x & 7)];
}

/**
 * Atkinson error diffusion, quantising to `tones` evenly spaced levels in 0..1.
 * Atkinson passes on only six eighths of the error (one eighth to each of six neighbours),
 * which keeps highlights and shadows clean at the cost of some lost mid tone detail.
 *
 *         .   *   1   1
 *         1   1   1
 *             1          (each 1 receives error / 8)
 *
 * @param {ArrayLike<number>} input luminance per cell, row major
 * @param {number} cols
 * @param {number} rows
 * @param {number} [tones=4] output levels, at least 2
 * @param {Float32Array} [work] scratch buffer of length cols*rows, reused if given
 * @returns {Float32Array} quantised values, each one of k/(tones-1)
 */
export function atkinson(input, cols, rows, tones = 4, work) {
  const n = cols * rows;
  const w = work && work.length === n ? work : new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = input[i];
  const out = new Float32Array(n);
  const steps = Math.max(1, tones - 1);
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
    const old = w[i];
    const nv = Math.round(clamp01(old) * steps) / steps;
    out[i] = nv;
    const err = (old - nv) / 8;
    if (x + 1 < cols) w[i + 1] += err;
    if (x + 2 < cols) w[i + 2] += err;
    if (y + 1 < rows) {
      if (x > 0) w[i + cols - 1] += err;
      w[i + cols] += err;
      if (x + 1 < cols) w[i + cols + 1] += err;
    }
    if (y + 2 < rows) w[i + 2 * cols] += err;
  }
  return out;
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
