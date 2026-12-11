// createField: the browser side. Owns the canvas, the loop, the grid and the glyph atlas, and wires
// the pure parts (levels, compose, budget guard) together.
//
// One frame:
//   1. sample   the source renders or is drawn at twice the grid resolution and read back as luminance
//   2. levels   the luminance is stretched to its own 2nd to 99.5th percentile, eased over time
//   3. compose  each cell gets a glyph and a tone level from the current mode
//   4. lens     cells near the pointer resolve into the text they carry
//   5. draw     each visible cell is one drawImage from the glyph atlas

import { buildAtlas, measureInkRamp, createAtlasCache } from "./atlas.js";
import { createBudgetGuard } from "./budget.js";
import { ACCENT, ACCENT_SOFT, MODES, compose, createBuffers, dissolve } from "./compose.js";
import { buildGlyphTable } from "./glyphs.js";
import { layoutText } from "./layout.js";
import { applyLevels, createAutoLevels } from "./levels.js";
import { RAMPS } from "./ramp.js";
import { SCENES, createSceneRenderer, fallbackScene } from "./scenes.js";
import { createMediaSampler, sceneIndex } from "./sources.js";

/** Colour sets. Any {bg, fg, accent} object works too. */
export const PALETTES = {
  warm: { label: "Warm white", bg: "#0d0c0a", fg: "#ece4d3", accent: "#d9a35b" },
  phosphor: { label: "Phosphor", bg: "#0a0f0a", fg: "#9cf0a8", accent: "#f2fff0" },
  ash: { label: "Ash and signal", bg: "#16181a", fg: "#c9cdc8", accent: "#e8552f" },
};

const DEFAULT_TEXT = "Every cell of this picture is a character of running text. Brightness chooses how heavy each letter is set, so up close it reads and from a distance it draws.";

/**
 * @typedef {object} FieldOptions
 * @property {import("./sources.js").FieldSource} [source="cycle"]
 * @property {string} [mode="text"] one of MODES
 * @property {string} [ramp="ink"] one of RAMPS, or any string of characters from least to most ink
 * @property {number} [cell=10] cell width in CSS pixels; height is cell * 1.3
 * @property {string} [text] the text the picture is set in
 * @property {keyof typeof PALETTES | {bg: string, fg: string, accent: string}} [palette="warm"]
 * @property {number} [contrast=1.15]
 * @property {boolean} [lens=true] resolve cells near a fine pointer into their text
 * @property {"auto" | boolean} [reducedMotion="auto"] true draws one still frame and never animates
 * @property {string} [font] CSS font family list for the glyphs
 * @property {{budgetMs?: number, maxCell?: number}} [budget]
 * @property {number} [sceneSeconds=9.5] time on each scene when the source is "cycle"
 */

/**
 * Renders a moving source as live text on `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {FieldOptions} [options]
 */
export function createField(canvas, options = {}) {
  const CELL_ASPECT = 1.3;
  const TRANSITION = 1.6;
  const STILL_T = 6.5;
  const font = options.font || 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
  const sceneSeconds = options.sceneSeconds ?? 9.5;
  const mq = (q) => (typeof matchMedia === "function" ? matchMedia(q) : null);
  const reducedQuery = mq("(prefers-reduced-motion: reduce)");
  const finePointer = !!mq("(hover: hover) and (pointer: fine)")?.matches;

  const state = {
    source: options.source ?? "cycle",
    mode: options.mode || "text",
    ramp: options.ramp || "ink",
    cell: options.cell || 10,
    text: (options.text || DEFAULT_TEXT).replace(/\s+/g, " ").trim(),
    palette: options.palette || "warm",
    contrast: options.contrast ?? 1.15,
    lens: options.lens ?? true,
    paused: false,
  };
  const reducedOpt = options.reducedMotion ?? "auto";
  const isReduced = () => (reducedOpt === "auto" ? !!reducedQuery?.matches : !!reducedOpt);

  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d", { alpha: false }));
  const scenes = createSceneRenderer();
  const sampler = createMediaSampler();
  const levels = createAutoLevels();
  const atlases = createAtlasCache(4);
  let guard = createBudgetGuard({ cell: state.cell, ...options.budget });

  let table = buildGlyphTable(state.text);
  /** @type {HTMLCanvasElement | null} */ let atlas = null;
  /** @type {string | null} */ let inkRamp = null;
  let dpr = 1, cw = 0, ch = 0, cols = 0, rows = 0, ox = 0, oy = 0, gridKey = "";
  let buf = createBuffers(0, 0);
  // lum: this frame's samples. lumA, lumB: the two scenes of a cross dissolve. lumHold: the last raw
  // samples, reused while paused so the lens can still run without advancing the source.
  let lum = new Float32Array(0), lumA = lum, lumB = lum, lumHold = lum, cellHash = lum, holdValid = false;
  let layout = new Uint16Array(0);

  let t = 0, last = 0, raf = 0, running = false, visible = true, inView = true, destroyed = false;
  let cycleIndex = 0, cycleStart = 0;
  const lens = { x: -1e4, y: -1e4, cx: /** @type {number | undefined} */ (undefined), cy: 0, amt: 0 };
  const stats = { fps: 0, workMs: 0, cell: state.cell, cols: 0, rows: 0, coarsened: 0, refined: 0 };

  // ---------- grid ----------
  const palette = () => (typeof state.palette === "string" ? PALETTES[state.palette] || PALETTES.warm : state.palette);
  function ensureGrid() {
    const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
    dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cellCss = guard.cell;
    const pal = palette();
    const print = state.mode === "print";
    const key = `${w}x${h}@${dpr}:${cellCss}:${pal.fg}${pal.bg}${pal.accent}:${print}`;
    if (key === gridKey) return;
    gridKey = key;
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    cw = Math.max(3, Math.round(cellCss * dpr));
    ch = Math.max(4, Math.round(cellCss * CELL_ASPECT * dpr));
    cols = Math.ceil(W / cw);
    rows = Math.ceil(H / ch);
    ox = Math.floor((W - cols * cw) / 2);
    oy = Math.floor((H - rows * ch) / 2);
    const n = cols * rows, ns = n * 4;
    if (buf.cols !== cols || buf.rows !== rows) {
      buf = createBuffers(cols, rows);
      lum = new Float32Array(ns); lumA = new Float32Array(ns); lumB = new Float32Array(ns); lumHold = new Float32Array(ns); holdValid = false;
      cellHash = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = i % cols, y = (i / cols) | 0; cellHash[i] = fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453); }
      layout = layoutText(state.text, cols, rows, table.toGlyph);
    }
    const ink = print ? pal.bg : pal.fg; // print mode: dark ink on paper
    const aKey = `${cw}x${ch}:${ink}:${pal.accent}:${font}`;
    atlas = atlases.get(aKey, () => buildAtlas({ cw, ch, table, ink, accent: pal.accent, font }), atlas);
    if (!inkRamp) inkRamp = measureInkRamp(atlas, cw, ch, table, state.text);
    Object.assign(stats, { cell: cellCss, cols, rows });
  }

  // ---------- sources ----------
  function renderSource(src, localT, out) {
    const aspect = (cols * cw) / (rows * ch);
    const sw = cols * 2, sh = rows * 2;
    const si = sceneIndex(src);
    if (si >= 0) {
      if (scenes) scenes.render(si, localT, sw, sh, aspect, out);
      else fallbackScene(localT, sw, sh, aspect, out);
    } else if (typeof src === "function") {
      src(localT, sw, sh, aspect, out);
    } else if (src && typeof src === "object") {
      if (!sampler.sample(src, sw, sh, CELL_ASPECT, out)) out.fill(0);
    } else out.fill(0);
  }

  function sample() {
    if (state.source !== "cycle") { renderSource(state.source, t, lum); return; }
    let local = t - cycleStart;
    if (local > sceneSeconds) { cycleIndex = (cycleIndex + 1) % SCENES.length; cycleStart = t; local = 0; }
    renderSource(SCENES[cycleIndex].id, local + 2, lumA);
    const into = local - (sceneSeconds - TRANSITION);
    if (into > 0) {
      renderSource(SCENES[(cycleIndex + 1) % SCENES.length].id, into, lumB);
      dissolve(lumA, lumB, into / TRANSITION, cellHash, cols, rows, lum);
    } else lum.set(lumA);
  }

  // ---------- compose ----------
  function rampChars() {
    if (state.ramp === "ink") return inkRamp || /** @type {string} */ (RAMPS.classic.chars);
    return RAMPS[state.ramp]?.chars || state.ramp || " .:-=+*#%@";
  }

  function composeFrame(snapLevels) {
    applyLevels(lum, levels.update(lum, snapLevels || state.paused));
    compose({ lum, mode: state.mode, contrast: state.contrast, layout, rampIds: [...rampChars()].map(table.toGlyph), table, cellAspect: CELL_ASPECT }, buf);
    if (lens.amt > 0.01) applyLens();
  }

  function applyLens() {
    const { glyph, level } = buf;
    const tg = table.textGlyphs;
    const R = 130 * dpr;
    const px = lens.x * dpr - ox, py = lens.y * dpr - oy;
    const x0 = Math.max(0, Math.floor((px - R) / cw)), x1 = Math.min(cols - 1, Math.ceil((px + R) / cw));
    const y0 = Math.max(0, Math.floor((py - R) / ch)), y1 = Math.min(rows - 1, Math.ceil((py + R) / ch));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * cols + x;
      const dx = (x + 0.5) * cw - px, dy = (y + 0.5) * ch - py;
      const d = Math.sqrt(dx * dx + dy * dy) / R;
      if (d > 1.1) continue;
      const k = lens.amt * (1 - smooth(0.45, 1.0, d + (cellHash[i] - 0.5) * 0.3));
      if (k > 0.62) { glyph[i] = layout[i]; level[i] = layout[i] ? ACCENT : 0; }
      else if (k > 0.3) {
        // a brief scramble while the lens is still resolving
        const resolving = lens.amt < 0.93 && tg.length;
        glyph[i] = layout[i] && resolving ? tg[((cellHash[i] * 97 + t * 23) % tg.length) | 0] : layout[i];
        level[i] = glyph[i] ? Math.max(level[i], resolving ? 3 : 5) : 0;
      }
    }
  }

  // ---------- draw ----------
  function draw() {
    const pal = palette();
    const print = state.mode === "print";
    const { glyph, level } = buf;
    const n = cols * rows;
    const a = /** @type {HTMLCanvasElement} */ (atlas);
    ctx.fillStyle = print ? pal.fg : pal.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (print) {
      // the second ink, a little out of register, under the mid tones
      const off = Math.max(1, Math.round(dpr * 1.2));
      for (let i = 0; i < n; i++) {
        const l = level[i];
        if (l < 3 || l > 6) continue;
        ctx.drawImage(a, glyph[i] * cw, (ACCENT_SOFT - 1) * ch, cw, ch, ox + (i % cols) * cw + off, oy + ((i / cols) | 0) * ch + off, cw, ch);
      }
    }
    for (let i = 0; i < n; i++) {
      const l = level[i];
      if (!l) continue;
      ctx.drawImage(a, glyph[i] * cw, (l - 1) * ch, cw, ch, ox + (i % cols) * cw, oy + ((i / cols) | 0) * ch, cw, ch);
    }
  }

  // ---------- loop ----------
  function frame(now) {
    raf = 0;
    if (!running) return;
    const dtMs = last ? Math.min(80, now - last) : 16;
    last = now;
    if (!state.paused) t += dtMs / 1000;
    updateLens(dtMs / 1000);
    const t0 = performance.now();
    ensureGrid();
    if (state.paused && holdValid) lum.set(lumHold);
    else { sample(); lumHold.set(lum); holdValid = true; }
    composeFrame(false);
    draw();
    const decision = guard.record(performance.now() - t0, dtMs);
    Object.assign(stats, { fps: guard.stats.fps, workMs: guard.stats.avgMs, coarsened: guard.stats.coarsened, refined: guard.stats.refined });
    if (decision) { gridKey = ""; emit("fieldbudget", decision); }
    // Paused and the lens at rest: nothing changes, so stop drawing until something does.
    if (state.paused && lens.cx === undefined && lens.amt < 0.01) { running = false; return; }
    raf = requestAnimationFrame(frame);
  }
  function updateLens(dt) {
    let on = false;
    if (state.lens && finePointer && lens.cx !== undefined) {
      const r = canvas.getBoundingClientRect();
      lens.x = lens.cx - r.left; lens.y = lens.cy - r.top;
      on = lens.x >= 0 && lens.y >= 0 && lens.x <= r.width && lens.y <= r.height;
    }
    lens.amt += ((on ? 1 : 0) - lens.amt) * (1 - Math.exp(-dt * (on ? 9 : 6)));
  }

  function start() {
    if (running || destroyed || !ready) return;
    if (isReduced()) { still(); return; }
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  function sync() { if (visible && inView) start(); else stop(); }

  /** One composed frame, no loop: reduced motion, or a redraw while stopped. */
  function still() {
    if (destroyed || !ready) return;
    ensureGrid();
    const keep = t;
    if (isReduced()) t = STILL_T;
    if (state.source === "cycle") renderSource(SCENES[cycleIndex].id, t, lum);
    else renderSource(state.source, t, lum);
    t = keep;
    composeFrame(true);
    draw();
  }

  // ---------- events ----------
  const onPointer = (e) => { lens.cx = e.clientX; lens.cy = e.clientY; if (!running && visible && inView && !isReduced()) start(); };
  const onLeave = () => { lens.cx = undefined; };
  const onVisibility = () => { visible = !document.hidden; sync(); };
  const onResize = () => { gridKey = ""; atlases.clear(atlas); if (isReduced() || !running) still(); };
  const onReducedChange = () => { stop(); sync(); };
  if (finePointer) {
    canvas.addEventListener("pointermove", onPointer, { passive: true });
    canvas.addEventListener("pointerleave", onLeave);
  }
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("resize", onResize);
  reducedQuery?.addEventListener?.("change", onReducedChange);
  const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; sync(); }) : null;
  io?.observe(canvas);

  // A drawable source that is still loading: redraw the still once it arrives.
  function watchSource(src) {
    if (!src || typeof src !== "object") return;
    const el = /** @type {any} */ (src);
    const redraw = () => { if (!running) still(); };
    if (el instanceof HTMLImageElement && !el.complete) el.addEventListener("load", redraw, { once: true });
    if (el instanceof HTMLVideoElement) el.addEventListener("loadeddata", redraw, { once: true });
  }
  watchSource(state.source);

  function emit(type, detail) { canvas.dispatchEvent(new CustomEvent(type, { detail })); }

  let ready = false;
  const fontLoad = typeof document !== "undefined" && document.fonts
    ? Promise.race([document.fonts.load(`400 16px ${font}`).catch(() => {}), new Promise((r) => setTimeout(r, 900))])
    : Promise.resolve();
  const whenReady = fontLoad.then(() => { ready = true; if (!destroyed) { if (isReduced()) still(); else sync(); } });

  const api = {
    /** Resolves once the font is loaded (or after 0.9 s) and the first frame is scheduled. */
    ready: whenReady,
    /** Live readout: fps, workMs (average per frame), cell, cols, rows, coarsened, refined. */
    stats,
    /** Current settings (read only; use set). */
    get state() { return { ...state }; },
    get running() { return running; },
    get reducedMotion() { return isReduced(); },
    /**
     * Change one setting: source, mode, ramp, cell, text, palette, contrast, lens.
     * @param {keyof typeof state} key
     * @param {any} value
     */
    set(key, value) {
      if (!(key in state) || key === "paused") throw new Error(`ascii-field: unknown setting "${String(key)}"`);
      if (key === "mode" && !MODES.some((m) => m.id === value)) throw new Error(`ascii-field: unknown mode "${value}"`);
      /** @type {any} */ (state)[key] = value;
      if (key === "cell") { guard = createBudgetGuard({ cell: +value, ...options.budget }); }
      if (key === "text") { state.text = String(value).replace(/\s+/g, " ").trim(); table = buildGlyphTable(state.text); inkRamp = null; atlases.clear(null); atlas = null; buf = createBuffers(0, 0); }
      if (key === "source") { cycleStart = t; levels.reset(); watchSource(value); }
      gridKey = "";
      if (!running) still();
      emit("fieldchange", { key, value });
    },
    pause() { if (state.paused) return; state.paused = true; emit("fieldchange", { key: "paused", value: true }); },
    play() {
      if (!state.paused) return;
      state.paused = false;
      sync();
      emit("fieldchange", { key: "paused", value: false });
    },
    toggle() { state.paused ? api.play() : api.pause(); return state.paused; },
    /** In "cycle", skip to the next scene. */
    next() { cycleIndex = (cycleIndex + 1) % SCENES.length; cycleStart = t; levels.reset(); if (!running) still(); },
    /** Stop the loop and remove every listener. */
    destroy() {
      destroyed = true; stop();
      canvas.removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      removeEventListener("resize", onResize);
      reducedQuery?.removeEventListener?.("change", onReducedChange);
      io?.disconnect();
      atlases.clear(null);
      scenes?.dispose();
    },
  };
  return api;
}

function smooth(a, b, v) { const x = Math.min(1, Math.max(0, (v - a) / (b - a))); return x * x * (3 - 2 * x); }
function fract(v) { return v - Math.floor(v); }
