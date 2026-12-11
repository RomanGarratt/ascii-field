// Lays the text into the grid, word wrapped in reading order and repeated to fill it,
// so any patch of the picture reads as running text. Pure.

/**
 * @param {string} text
 * @param {number} cols
 * @param {number} rows
 * @param {(c: string) => number} [toGlyph] maps a character to a glyph id (default: char code)
 * @returns {Uint16Array} glyph id per cell, 0 for a space
 */
export function layoutText(text, cols, rows, toGlyph = (c) => c.charCodeAt(0)) {
  const out = new Uint16Array(cols * rows);
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length || cols < 1) return out;
  let wi = 0;
  for (let r = 0; r < rows; r++) {
    let c = 0;
    for (;;) {
      let w = words[wi % words.length];
      if (c > 0 && c + w.length > cols) break;
      if (w.length > cols) w = w.slice(0, cols);
      for (let k = 0; k < w.length; k++) out[r * cols + c + k] = toGlyph(w[k]);
      c += w.length + 1;
      wi++;
      if (c >= cols) break;
    }
  }
  return out;
}
