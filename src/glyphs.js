// The glyph table: every character the field can draw gets a column in the atlas.
// Column 0 is blank. Characters follow, then 15 quadrant block patterns, then 3 dot screens.
// Pure, so the mode mapping can be tested without a canvas.

import { RAMPS } from "./ramp.js";

export const EDGE_CHARS = "-/|\\";
const BLOCK_CHARS = "░▒▓█▘▝▀▖▌▞▛▗▚▐▜▄▙▟";

/**
 * @typedef {object} GlyphTable
 * @property {string[]} charset   drawable text characters, column = index + 1
 * @property {Map<string, number>} id  character to column
 * @property {number} qbase      column of quadrant mask 0 (masks 1..15 follow)
 * @property {number} sbase      column of the first of three dot screens
 * @property {number} count      total columns
 * @property {number} dot        column of the middle dot used by the dither modes
 * @property {(c: string) => number} toGlyph  any character, including block shades, to a column
 * @property {number[]} textGlyphs columns of the characters in the text, for scramble effects
 */

/**
 * @param {string} text the text the picture is set in
 * @returns {GlyphTable}
 */
export function buildGlyphTable(text) {
  const extra = Object.values(RAMPS).map((r) => r.chars || "").join("");
  const charset = [...new Set([...text, ...extra, ...EDGE_CHARS, "·"])].filter((c) => c !== " " && !BLOCK_CHARS.includes(c) && !/\s/.test(c));
  const id = new Map(charset.map((c, i) => [c, i + 1]));
  const qbase = charset.length + 1;
  const sbase = qbase + 16;
  const shades = { "░": sbase, "▒": sbase + 1, "▓": sbase + 2, "█": qbase + 15 };
  const toGlyph = (c) => (c === " " ? 0 : shades[c] ?? id.get(c) ?? 0);
  const textGlyphs = [...new Set([...text])].filter((c) => id.has(c)).map((c) => /** @type {number} */ (id.get(c)));
  return { charset, id, qbase, sbase, count: sbase + 3, dot: /** @type {number} */ (id.get("·")), toGlyph, textGlyphs };
}
