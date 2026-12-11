// Sources: anything that can be turned into a luminance buffer at sample resolution.
//
//   a scene id ("clouds", "cloth", "sea", "forms")  rendered by the shared WebGL program
//   "cycle"                                         every scene in turn, cross dissolved
//   an image, video, canvas or ImageBitmap          drawn cover fit into a small canvas and read back
//   a function (t, w, h, aspect, out) => void       your own luminance, written into out

import { SCENES } from "./scenes.js";

/**
 * @typedef {HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas} DrawableSource
 * @typedef {(t: number, w: number, h: number, aspect: number, out: Float32Array) => void} LuminanceFn
 * @typedef {string | DrawableSource | LuminanceFn} FieldSource
 */

/**
 * Natural size of a drawable, or null while it is not ready to draw.
 * @param {DrawableSource} el
 * @returns {{w: number, h: number} | null}
 */
export function drawableSize(el) {
  if (typeof HTMLVideoElement !== "undefined" && el instanceof HTMLVideoElement) {
    return el.readyState >= 2 && el.videoWidth ? { w: el.videoWidth, h: el.videoHeight } : null;
  }
  if (typeof HTMLImageElement !== "undefined" && el instanceof HTMLImageElement) {
    return el.complete && el.naturalWidth ? { w: el.naturalWidth, h: el.naturalHeight } : null;
  }
  return el.width ? { w: el.width, h: el.height } : null;
}

/** @param {unknown} s */
export function sceneIndex(s) {
  return typeof s === "string" ? SCENES.findIndex((x) => x.id === s) : -1;
}

/**
 * Samples drawables into luminance. One small 2D canvas, reused.
 */
export function createMediaSampler() {
  const c = document.createElement("canvas");
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d", { willReadFrequently: true }));
  let warned = false;
  return {
    /**
     * Cover fits the drawable into a w by h sample grid whose cells are `cellAspect` times taller
     * than wide on screen, and writes Rec. 709 luma into out.
     * @param {DrawableSource} el
     * @param {number} w
     * @param {number} h
     * @param {number} cellAspect
     * @param {Float32Array} out
     * @returns {boolean} false if the source is not ready or cannot be read (cross origin)
     */
    sample(el, w, h, cellAspect, out) {
      const size = drawableSize(el);
      if (!size) return false;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      // Screen space: a sample is 1 wide and cellAspect tall.
      const s = Math.max(w / size.w, (h * cellAspect) / size.h);
      const dw = size.w * s, dh = (size.h * s) / cellAspect;
      g.fillStyle = "#000";
      g.fillRect(0, 0, w, h);
      g.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
      let d;
      try { d = g.getImageData(0, 0, w, h).data; }
      catch (e) {
        if (!warned) { console.warn("ascii-field: source cannot be read (cross origin without CORS?)", e); warned = true; }
        return false;
      }
      for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]) / 255;
      return true;
    },
  };
}
