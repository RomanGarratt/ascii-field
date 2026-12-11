// Mode mapping: luminance at twice the grid resolution in, a glyph and a tone level per cell out.
// Pure (typed arrays only), so every mode can run and be tested without a canvas.

import { BAYER8, atkinson } from "./dither.js";
import { sobel } from "./edges.js";
import { EDGE_CHARS } from "./glyphs.js";

/** Tonal levels per glyph in the atlas. Level 0 means the cell is not drawn. */
export const LEVELS = 8;
/** Atlas row for the accent ink (the lens). */
export const ACCENT = LEVELS + 1;
/** Atlas row for the second, softer accent ink (two tone print). */
export const ACCENT_SOFT = LEVELS + 2;

/** @type {{id: string, label: string, note: string}[]} */
export const MODES = [
  { id: "text", label: "Text weight", note: "Each cell keeps its letter of the text; brightness picks the weight and ink." },
  { id: "ascii", label: "ASCII ramp", note: "Brightness picks a character from a ramp sorted by measured ink." },
  { id: "blocks", label: "Blocks and shades", note: "Quadrant blocks where a cell has detail, dot screens where it is flat." },
  { id: "bayer", label: "Ordered dither", note: "An 8 by 8 Bayer threshold; cells that pass keep their letter." },
  { id: "diffuse", label: "Error diffusion", note: "Atkinson diffusion to four tones." },
  { id: "edges", label: "Edge lines", note: "Sobel edges drawn as line characters over faint text." },
  { id: "print", label: "Two tone print", note: "Ink on paper with a second ink slightly out of register." },
];

/**
 * Buffers for one grid size. Make a new set when the grid changes.
 * @param {number} cols
 * @param {number} rows
 */
export function createBuffers(cols, rows) {
  const n = cols * rows;
  return {
    cols, rows,
    cellLum: new Float32Array(n),
    work: new Float32Array(n),
    glyph: new Uint16Array(n),
    level: new Uint8Array(n),
    edgeMag: new Float32Array(n),
    edgeDir: new Uint8Array(n),
  };
}

/**
 * @typedef {object} ComposeInput
 * @property {Float32Array} lum       luminance 0..1 at (2*cols) by (2*rows), levels already applied
 * @property {string} mode            one of MODES
 * @property {number} contrast        1 is neutral
 * @property {Uint16Array} layout     glyph id of the text per cell
 * @property {number[]} rampIds       glyph ids of the ramp, least ink first
 * @property {import("./glyphs.js").GlyphTable} table
 * @property {number} cellAspect      cell height over width
 */

/**
 * Fills `buf.glyph` and `buf.level` for one frame.
 * @param {ComposeInput} input
 * @param {ReturnType<typeof createBuffers>} buf
 */
export function compose(input, buf) {
  const { lum, mode, contrast: con, layout, rampIds, table, cellAspect } = input;
  const { cols, rows, cellLum, glyph, level, edgeMag, edgeDir } = buf;
  const sw = cols * 2;
  const { qbase, sbase, dot, toGlyph } = table;
  const q = (v) => Math.min(LEVELS, Math.round(v * LEVELS));

  // Down sample 2 by 2, apply contrast around the middle, and keep a black point so the void stays empty.
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
    const s = y * 2 * sw + x * 2;
    let v = (lum[s] + lum[s + 1] + lum[s + sw] + lum[s + sw + 1]) * 0.25;
    v = clamp01((v - 0.5) * con + 0.5);
    cellLum[i] = v < 0.05 ? 0 : v;
  }

  let diffused = null;
  if (mode === "edges") sobel(cellLum, cols, rows, cellAspect, edgeMag, edgeDir);
  if (mode === "diffuse") diffused = atkinson(cellLum, cols, rows, 4, buf.work);

  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
    const v = cellLum[i];
    const tg = layout[i];
    let g = 0, l = 0;
    switch (mode) {
      case "ascii": {
        g = rampIds[Math.min(rampIds.length - 1, Math.floor(v * rampIds.length))];
        l = Math.max(4, q(v));
        break;
      }
      case "blocks": {
        const s = y * 2 * sw + x * 2;
        const a = lum[s], b = lum[s + 1], c = lum[s + sw], d = lum[s + sw + 1];
        const mx = Math.max(a, b, c, d), mn = Math.min(a, b, c, d);
        if ((mx - mn) * con < 0.14) {
          g = v < 0.12 ? 0 : v < 0.32 ? sbase : v < 0.55 ? sbase + 1 : v < 0.78 ? sbase + 2 : qbase + 15;
          l = Math.max(3, q(v + 0.15));
        } else {
          const th = (mx + mn) / 2;
          g = qbase + ((a > th ? 1 : 0) | (b > th ? 2 : 0) | (c > th ? 4 : 0) | (d > th ? 8 : 0));
          l = q(clamp01((mx - 0.5) * con + 0.5));
        }
        break;
      }
      case "bayer": {
        if (v > BAYER8[(y & 7) * 8 + (x & 7)]) { g = tg || dot; l = 7; }
        break;
      }
      case "diffuse": {
        const nv = /** @type {Float32Array} */ (diffused)[i];
        if (nv > 0) { g = tg || dot; l = nv > 0.9 ? 8 : nv > 0.5 ? 5 : 2; }
        break;
      }
      case "edges": {
        const m = edgeMag[i];
        if (m > 0.16) { g = toGlyph(EDGE_CHARS[edgeDir[i]]); l = Math.min(LEVELS, 4 + Math.round(m * 6)); }
        else { l = Math.min(2, q(v * 0.4)); g = l ? tg : 0; }
        break;
      }
      case "print": {
        l = q(Math.pow(v, 0.8));
        g = tg;
        break;
      }
      default: { // "text"
        l = q(Math.pow(v, 0.85));
        g = tg;
      }
    }
    glyph[i] = g;
    level[i] = g ? l : 0;
  }
}

/**
 * Cross dissolve between two luminance buffers cell by cell, in a scattered order that
 * also falls from top to bottom.
 * @param {Float32Array} a outgoing
 * @param {Float32Array} b incoming
 * @param {number} k progress 0..1
 * @param {Float32Array} cellHash a stable random value per cell
 * @param {number} cols
 * @param {number} rows
 * @param {Float32Array} out
 */
export function dissolve(a, b, k, cellHash, cols, rows, out) {
  const sw = cols * 2, sh = rows * 2;
  for (let y = 0; y < sh; y++) {
    const cy = y >> 1;
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x;
      out[i] = cellHash[cy * cols + (x >> 1)] * 0.7 + (cy / rows) * 0.3 < k ? b[i] : a[i];
    }
  }
}

/** @param {number} v */
export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
