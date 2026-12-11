// Auto levels: stretch the source to its own range so a dim scene still uses every glyph. Pure.

/**
 * Finds the low and high percentiles of a luminance buffer with a coarse histogram.
 * Large buffers are strided so the cost stays flat (about `maxSamples` reads).
 * @param {ArrayLike<number>} lum values in 0..1
 * @param {{lo?: number, hi?: number, bins?: number, maxSamples?: number}} [opts]
 *   lo: fraction of samples allowed below the black point (default 0.02);
 *   hi: fraction allowed above the white point (default 0.005, that is the 99.5th percentile)
 * @returns {{lo: number, hi: number}} bin edges in 0..1, lo < hi
 */
export function percentileLevels(lum, opts = {}) {
  const { lo: loFrac = 0.02, hi: hiFrac = 0.005, bins = 128, maxSamples = 6000 } = opts;
  const hist = new Uint32Array(bins);
  const step = Math.max(1, Math.floor(lum.length / maxSamples));
  let n = 0;
  for (let i = 0; i < lum.length; i += step) {
    const v = lum[i];
    hist[v <= 0 ? 0 : v >= 1 ? bins - 1 : Math.floor(v * bins)]++;
    n++;
  }
  if (!n) return { lo: 0, hi: 1 };
  let acc = 0, lo = 0, hi = 1;
  for (let b = 0; b < bins; b++) { acc += hist[b]; if (acc > n * loFrac) { lo = b / bins; break; } }
  acc = 0;
  for (let b = bins - 1; b >= 0; b--) { acc += hist[b]; if (acc > n * hiFrac) { hi = (b + 1) / bins; break; } }
  if (hi <= lo) hi = Math.min(1, lo + 1 / bins);
  return { lo, hi };
}

/**
 * Eased auto levels. Each update measures the percentiles and moves part way towards them,
 * so a cut between sources does not make the picture pump. The black point is capped so a
 * mostly bright source is not crushed, and the span has a floor so a flat source is not
 * stretched into noise.
 * @param {{ease?: number, maxBlack?: number, minSpan?: number}} [opts]
 */
export function createAutoLevels(opts = {}) {
  const { ease = 0.06, maxBlack = 0.2, minSpan = 0.2 } = opts;
  const state = { lo: 0, hi: 1, primed: false };
  return {
    state,
    /** Forget the history: the next update snaps instead of easing. */
    reset() { state.primed = false; },
    /**
     * @param {ArrayLike<number>} lum
     * @param {boolean} [snap] jump straight to the measured levels
     * @returns {{lo: number, span: number}}
     */
    update(lum, snap = false) {
      const m = percentileLevels(lum);
      const lo = Math.min(m.lo, maxBlack);
      const k = state.primed && !snap ? ease : 1;
      state.lo += (lo - state.lo) * k;
      state.hi += (m.hi - state.hi) * k;
      state.primed = true;
      return { lo: state.lo, span: Math.max(minSpan, state.hi - state.lo) };
    },
  };
}

/**
 * Applies levels in place: v' = clamp((v - lo) / span).
 * @param {Float32Array} lum
 * @param {{lo: number, span: number}} lv
 */
export function applyLevels(lum, lv) {
  const { lo, span } = lv;
  for (let i = 0; i < lum.length; i++) {
    const v = (lum[i] - lo) / span;
    lum[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
}
