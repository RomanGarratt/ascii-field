// Demo page wiring. Everything here uses the public API in ../src/index.js.
import { createField, MODES, RAMPS, SCENES, PALETTES } from "../src/index.js";

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const canvas = /** @type {HTMLCanvasElement} */ ($("field"));

const field = createField(canvas, {
  source: "cycle",
  mode: "text",
  font: '"Martian Mono", ui-monospace, monospace',
  text: "ascii-field draws any moving source as live text. Every cell is a character; brightness picks its weight and ink, so up close the picture reads and from across the room it draws. Sources are shaders, images, video or your own function. Modes are text weight, an ASCII ramp sorted by measured ink, quadrant blocks, ordered dither, error diffusion, edge lines and two tone print.",
});

// ---------- mode buttons ----------
const modesEl = $("modes");
const note = $("mode-note");
MODES.forEach((m, i) => {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "mode";
  input.value = m.id;
  input.checked = m.id === field.state.mode;
  input.addEventListener("change", () => setMode(m.id));
  label.append(input, `${i + 1} ${m.label}`);
  modesEl.append(label);
});
function setMode(id) {
  field.set("mode", id);
  const m = MODES.find((x) => x.id === id);
  note.textContent = m ? m.note : "";
  for (const input of modesEl.querySelectorAll("input")) /** @type {HTMLInputElement} */ (input).checked = input.value === id;
  $("ramp").toggleAttribute("disabled", id !== "ascii");
}

// ---------- selects ----------
function fill(select, entries, value) {
  for (const [v, label] of entries) select.append(new Option(label, v, false, v === value));
}
const sourceSel = /** @type {HTMLSelectElement} */ ($("source"));
fill(sourceSel, [["cycle", "Cycle the scenes"], ...SCENES.map((s) => [s.id, s.label]), ["file", "Your image or video"], ["camera", "Camera"]], "cycle");
const rampSel = /** @type {HTMLSelectElement} */ ($("ramp"));
fill(rampSel, Object.entries(RAMPS).map(([k, r]) => [k, r.label]), "ink");
const paletteSel = /** @type {HTMLSelectElement} */ ($("palette"));
fill(paletteSel, Object.entries(PALETTES).map(([k, p]) => [k, p.label]), "warm");

const status = $("status");
let stream = /** @type {MediaStream | null} */ (null);
let objectUrl = "";
function stopCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }

sourceSel.addEventListener("change", async () => {
  const v = sourceSel.value;
  $("file-row").hidden = v !== "file";
  $("next").toggleAttribute("disabled", v !== "cycle");
  status.textContent = "";
  if (v !== "camera") stopCamera();
  if (v === "file") { /** @type {HTMLInputElement} */ ($("file")).click(); return; }
  if (v === "camera") {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
      const video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.srcObject = stream;
      await video.play();
      field.set("source", video);
      status.textContent = "Camera on. The picture stays on this device.";
    } catch {
      status.textContent = "The camera is not available here.";
      sourceSel.value = "cycle";
      field.set("source", "cycle");
    }
    return;
  }
  field.set("source", v);
});

$("file").addEventListener("change", (e) => {
  const file = /** @type {HTMLInputElement} */ (e.target).files?.[0];
  if (!file) return;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  let el;
  if (file.type.startsWith("video/")) {
    const v = document.createElement("video");
    v.muted = true; v.loop = true; v.playsInline = true; v.src = objectUrl;
    v.play().catch(() => {});
    el = v;
  } else {
    el = new Image();
    el.src = objectUrl;
  }
  field.set("source", el);
  status.textContent = `Showing ${file.name}. It is read locally and never uploaded.`;
});

rampSel.addEventListener("change", () => field.set("ramp", rampSel.value));
paletteSel.addEventListener("change", () => field.set("palette", paletteSel.value));
const cell = /** @type {HTMLInputElement} */ ($("cell"));
cell.addEventListener("input", () => { field.set("cell", +cell.value); $("cell-out").textContent = cell.value; });

// ---------- pause, next, panel ----------
const pauseBtn = $("pause");
function syncPause() {
  const paused = field.state.paused;
  pauseBtn.setAttribute("aria-pressed", String(paused));
  pauseBtn.textContent = paused ? "Play" : "Pause";
}
pauseBtn.addEventListener("click", () => { field.toggle(); syncPause(); });
$("next").addEventListener("click", () => field.next());
$("hide").addEventListener("click", () => { $("panel").hidden = true; $("show").hidden = false; $("show").focus(); });
$("show").addEventListener("click", () => { $("panel").hidden = false; $("show").hidden = true; $("hide").focus(); });

addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = /** @type {HTMLElement} */ (e.target);
  if (t.matches("input[type=range], select, input[type=file]")) return;
  const n = Number(e.key);
  if (n >= 1 && n <= MODES.length) setMode(MODES[n - 1].id);
  else if (e.key === "p" || e.key === "P") { field.toggle(); syncPause(); }
});

// ---------- stats ----------
const statsEl = $("stats");
canvas.addEventListener("fieldbudget", (e) => {
  const d = /** @type {CustomEvent} */ (e).detail;
  status.textContent = d.action === "coarsen"
    ? `Frames ran ${d.avgMs.toFixed(1)} ms on average, so the cell grew to ${d.cell} px.`
    : `There is headroom again, so the cell is back to ${d.cell} px.`;
});
setInterval(() => {
  const s = field.stats;
  if (field.reducedMotion) { statsEl.textContent = `Reduced motion: one still frame. ${s.cols} x ${s.rows} cells.`; return; }
  statsEl.textContent = `${s.fps || "..."} fps · ${s.workMs || "..."} ms work · ${s.cols} x ${s.rows} cells · cell ${s.cell} px`;
}, 500);

setMode(field.state.mode);
syncPause();
if (field.reducedMotion) { pauseBtn.hidden = true; status.textContent = "Reduced motion is on, so this is a still. Changes redraw it."; }
