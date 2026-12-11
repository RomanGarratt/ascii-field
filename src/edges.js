// Sobel edges on the cell grid, quantised to four line directions. Pure.

/**
 * @param {Float32Array} v luminance per cell
 * @param {number} cols
 * @param {number} rows
 * @param {number} cellAspect cell height over width; directions are measured in screen space
 * @param {Float32Array} mag out: edge strength 0..1
 * @param {Uint8Array} dir out: 0 "-", 1 "/", 2 "|", 3 "\\" (index into EDGE_CHARS)
 */
export function sobel(v, cols, rows, cellAspect, mag, dir) {
  const at = (x, y) => v[(y < 0 ? 0 : y >= rows ? rows - 1 : y) * cols + (x < 0 ? 0 : x >= cols ? cols - 1 : x)];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
    const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
    const i = y * cols + x;
    mag[i] = Math.min(1, Math.sqrt(gx * gx + gy * gy) * 0.5);
    // The line runs across the gradient. Rows grow downwards, so flip y to get a screen angle.
    let a = Math.atan2(-gy * cellAspect, gx) + Math.PI / 2;
    a = ((a % Math.PI) + Math.PI) % Math.PI;
    dir[i] = a < Math.PI / 8 || a >= (7 * Math.PI) / 8 ? 0 : a < (3 * Math.PI) / 8 ? 1 : a < (5 * Math.PI) / 8 ? 2 : 3;
  }
}
