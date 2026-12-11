// The glyph atlas: every glyph at every tone, drawn once into one canvas, so a frame is just
// a few thousand drawImage copies from it instead of thousands of fillText calls.
//
//   columns: blank, the text's characters, 15 quadrant blocks, 3 dot screens
//   rows:    LEVELS tones of the ink (weight and alpha rise together), the accent, the soft accent

import { LEVELS } from "./compose.js";
import { inkCoverage, sortByInk, rampFromSorted } from "./ramp.js";

/** Font weight per tone level. A variable font shows all of them; a static one rounds to what it has. */
export const WEIGHTS = [200, 260, 330, 420, 520, 620, 720, 800];
/** Ink alpha per tone level. */
export const ALPHAS = [0.13, 0.3, 0.42, 0.55, 0.68, 0.8, 0.9, 1];

/**
 * @param {object} o
 * @param {number} o.cw cell width in device pixels
 * @param {number} o.ch cell height in device pixels
 * @param {import("./glyphs.js").GlyphTable} o.table
 * @param {string} o.ink
 * @param {string} o.accent
 * @param {string} o.font CSS font family list
 * @returns {HTMLCanvasElement}
 */
export function buildAtlas({ cw, ch, table, ink, accent, font }) {
  const c = document.createElement("canvas");
  c.width = cw * table.count;
  c.height = ch * (LEVELS + 2);
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d", { willReadFrequently: true }));
  const probe = 100;
  g.font = `400 ${probe}px ${font}`;
  const adv = g.measureText("0").width / probe;
  const fs = Math.max(4, Math.min(ch * 0.92, (cw / adv) * 1.04));
  g.textAlign = "center";
  g.textBaseline = "middle";
  const gap = Math.max(1, Math.round(cw * 0.1));
  const rows = [];
  for (let l = 0; l < LEVELS; l++) rows.push({ color: ink, alpha: ALPHAS[l], weight: WEIGHTS[l] });
  rows.push({ color: accent, alpha: 1, weight: 560 });
  rows.push({ color: accent, alpha: 0.6, weight: 620 });
  rows.forEach((r, ri) => {
    const y0 = ri * ch;
    g.globalAlpha = r.alpha;
    g.fillStyle = r.color;
    g.font = `${r.weight} ${fs}px ${font}`;
    table.charset.forEach((chr, i) => g.fillText(chr, (i + 1) * cw + cw / 2, y0 + ch / 2 + fs * 0.04));
    // Quadrant blocks are drawn as rectangles, not font glyphs, so they tile exactly.
    // Mask bits: 1 top left, 2 top right, 4 bottom left, 8 bottom right.
    const hw = Math.ceil(cw / 2), hh = Math.ceil(ch / 2);
    for (let m = 1; m < 16; m++) {
      const x0 = (table.qbase + m) * cw;
      if (m & 1) g.fillRect(x0, y0, hw, hh);
      if (m & 2) g.fillRect(x0 + hw, y0, cw - hw - gap, hh);
      if (m & 4) g.fillRect(x0, y0 + hh, hw, ch - hh - gap);
      if (m & 8) g.fillRect(x0 + hw, y0 + hh, cw - hw - gap, ch - hh - gap);
    }
    // Dot screens at one, two and three quarters coverage.
    const s = Math.max(1, Math.round(cw / 5));
    for (let k = 0; k < 3; k++) {
      const x0 = (table.sbase + k) * cw;
      for (let yy = 0; yy < ch - gap; yy += s) for (let xx = 0; xx < cw - gap; xx += s) {
        const a = ((xx / s) & 1) + 2 * ((yy / s) & 1);
        const on = k === 0 ? a === 0 : k === 1 ? a === 0 || a === 3 : a !== 3;
        if (on) g.fillRect(x0 + xx, y0 + yy, s, s);
      }
    }
  });
  g.globalAlpha = 1;
  return c;
}

/**
 * The "ink" ramp: the text's own letters sorted by how much ink each one actually lays down in
 * this font at full weight. One getImageData for the whole row, not one per letter.
 * @param {HTMLCanvasElement} atlas
 * @param {number} cw
 * @param {number} ch
 * @param {import("./glyphs.js").GlyphTable} table
 * @param {string} text
 * @returns {string}
 */
export function measureInkRamp(atlas, cw, ch, table, text) {
  const g = /** @type {CanvasRenderingContext2D} */ (atlas.getContext("2d", { willReadFrequently: true }));
  const row = (LEVELS - 1) * ch;
  const d = g.getImageData(0, row, atlas.width, ch).data;
  const cand = [...new Set([...text])].filter((x) => /[a-z0-9.,;:'?!]/i.test(x) && table.id.has(x));
  const sorted = sortByInk(cand, (x) => inkCoverage(d, atlas.width, /** @type {number} */ (table.id.get(x)) * cw, cw, ch));
  return rampFromSorted(sorted, 12);
}

/**
 * A small least recently used cache of atlases. A 2x DPR atlas can hold millions of pixels, so old
 * ones are released (width 0) rather than left for the garbage collector to find.
 * @param {number} [max=4]
 */
export function createAtlasCache(max = 4) {
  /** @type {Map<string, HTMLCanvasElement>} */
  const map = new Map();
  const release = (c) => { c.width = 0; c.height = 0; };
  return {
    /** @param {string} key @param {() => HTMLCanvasElement} make @param {HTMLCanvasElement | null} inUse */
    get(key, make, inUse) {
      const hit = map.get(key);
      if (hit) { map.delete(key); map.set(key, hit); return hit; }
      const c = make();
      while (map.size >= max) {
        const oldest = /** @type {string} */ (map.keys().next().value);
        const old = /** @type {HTMLCanvasElement} */ (map.get(oldest));
        map.delete(oldest);
        if (old !== inUse) release(old);
      }
      map.set(key, c);
      return c;
    },
    clear(keep) { for (const c of map.values()) if (c !== keep) release(c); map.clear(); },
    get size() { return map.size; },
  };
}
