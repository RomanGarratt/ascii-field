# ascii-field

[![test](https://github.com/RomanGarratt/ascii-field/actions/workflows/test.yml/badge.svg)](https://github.com/RomanGarratt/ascii-field/actions/workflows/test.yml)

Any canvas, image, video or GPU shader, drawn as live text.

![A raymarched torus and sphere drawn in running text, the brightest letters set in the heaviest weight](docs/hero.png)

`ascii-field` is a small ES module library with no dependencies and no build step. Point it at a canvas and a source, and every frame it samples the source, maps brightness to characters with one of seven modes, and draws the result from a prebuilt glyph atlas. In the default mode the picture is set in a paragraph of your own text: each cell keeps its letter, and brightness only picks how heavy that letter is. Up close you read the text; from across the room you see the picture.

![Six modes side by side: text weight, ASCII ramp, blocks and shades, edge lines, error diffusion, two tone print](docs/modes.png)

## Quick start

```sh
git clone https://github.com/RomanGarratt/ascii-field && cd ascii-field
python3 -m http.server 8080      # any static server works
# open http://localhost:8080/demo/
node --test                      # 58 tests for the pure parts, Node 20 or later
```

In your own page:

```html
<canvas id="field" style="width:100vw;height:100vh" aria-hidden="true"></canvas>
<script type="module">
  import { createField } from "./src/index.js";

  const field = createField(document.getElementById("field"), {
    source: "cycle",          // "clouds" | "cloth" | "sea" | "forms" | an <img>, <video>, <canvas> | a function
    mode: "text",             // see the modes table
    ramp: "ink",              // "ink" | "classic" | "dense" | "shade" | any string, lightest first
    cell: 10,                 // cell width in CSS pixels; height is 1.3 times that
    text: "The words the picture is set in.",
  });

  field.set("mode", "edges");
  field.pause();               // also field.play(), field.toggle(), field.next(), field.destroy()
</script>
```

A source can also be your own function that writes luminance into a buffer:

```js
createField(canvas, {
  source: (t, w, h, aspect, out) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      out[y * w + x] = 0.5 + 0.5 * Math.sin(x * 0.2 + t * 2) * Math.cos(y * 0.15 - t);
  },
});
```

## Modes

| Mode | id | What a cell becomes |
|---|---|---|
| Text weight | `text` | Its own letter of the text, in one of eight weights and inks chosen by brightness |
| ASCII ramp | `ascii` | A character from a ramp; the default ramp is the text's own letters sorted by measured ink |
| Blocks and shades | `blocks` | One of 15 quadrant blocks where the cell has detail, one of three dot screens where it is flat |
| Ordered dither | `bayer` | Its letter or nothing, by an 8 by 8 Bayer threshold |
| Error diffusion | `diffuse` | Its letter at one of four tones, by Atkinson error diffusion |
| Edge lines | `edges` | A line character (`-` `/` `|` `\`) along Sobel edges, faint text elsewhere |
| Two tone print | `print` | Dark ink on paper, with a second ink slightly out of register under the mid tones |

## How it works

```
source ──> luminance at 2x grid ──> auto levels ──> mode mapping ──> glyph atlas ──> canvas
 shader      (readPixels or            (2nd to 99.5th     (glyph + tone      (one drawImage
 image       getImageData,              percentile,        per cell)          per visible cell)
 video       Rec. 709 luma)             eased)
 function
```

1. **Source to luminance at twice the grid resolution.** For a grid of `cols` by `rows` cells the source is rendered or drawn at `2*cols` by `2*rows` samples, so each cell has four. Procedural scenes are fragment shaders in one WebGL program that output luminance only; at a typical 128 by 59 cell grid that is a 256 by 118 render, about 30 thousand pixels, so the GPU cost is negligible. Images and video are cover fitted into a small 2D canvas with the cell aspect taken into account.
2. **Read back.** The shader output comes back with `readPixels` (flipped from GL's bottom up rows), media with `getImageData`. Both are a few hundred kilobytes at most per frame. Rec. 709 weights turn RGB into luma.
3. **Levels.** A 128 bin histogram over at most 6000 strided samples finds the 2nd and 99.5th percentiles. The range is stretched to fill 0 to 1 and eased over time (6 percent a frame) so a cut between scenes does not make the picture pump. The black point is capped and the span has a floor, so a flat or bright source is not stretched into noise. A black point after contrast keeps empty space empty.
4. **Mode mapping.** The four samples of each cell are averaged (blocks mode also uses them individually to pick a quadrant pattern). Each mode turns the cell value into a glyph id and a tone level from 1 to 8. This step is pure: typed arrays in, typed arrays out, no DOM, which is why it can be tested in Node.
5. **Glyph atlas.** Every glyph is drawn once at every tone into one canvas: columns are glyphs, rows are tones (weight and alpha rise together), plus two accent rows. Drawing a frame is then a `drawImage` copy per visible cell, which is far cheaper than thousands of `fillText` calls. Quadrant blocks and dot screens are drawn as rectangles rather than font glyphs so they tile without seams. Atlases are cached by cell size and colour, at most four, and released explicitly when evicted because a 2x atlas can be several megapixels.

The `ink` ramp is measured, not typed. After the atlas is built, one `getImageData` over the heaviest row sums the alpha under each letter of your text, the letters are sorted by that coverage, and twelve evenly spaced picks become the ramp. A different font or a different text gives a different, correct ramp.

The cursor lens works on the composed frame: cells within 130 px of a fine pointer switch to the letter of the text they carry, in the accent colour, with a short scramble while the lens fades in.

## Performance

Measured in headless Chrome with software WebGL (SwiftShader) in a cloud container, which is slower than any real GPU: a 1280 by 760 viewport at 10 px cells (128 by 59 cells) ran at 53 to 60 frames a second with 5 to 10 ms of work per frame. On a laptop GPU the work per frame is lower; the guard below handles the cases where it is not.

**Frame budget guard** (`src/budget.js`). Work per frame (sample, levels, compose, draw, not the idle time between frames) is averaged over one second windows:

- If a window averages over **11 ms**, the cell grows by one pixel, up to 18 px. Fewer, larger cells means less work, so the picture coarsens before it drops frames.
- The window after any change is thrown away, because the grid and atlas are rebuilt in it and that one slow frame should not trigger a second step.
- If five windows in a row average under half the budget, the cell shrinks by one pixel again, never below the size you asked for.

The guard is a small state machine with no timers and no DOM; `test/budget.test.js` drives it with synthetic frame times. Each decision is also dispatched as a `fieldbudget` event on the canvas, so a page can say what happened (the demo does).

Other things that keep it cheap: the loop stops when the tab is hidden (`visibilitychange`) or the canvas is off screen (`IntersectionObserver`); while paused, nothing is drawn unless the lens is moving; device pixel ratio is capped at 2; all buffers are typed arrays allocated once per grid size.

## Accessibility

- The canvas should be `aria-hidden`. The picture is decoration; put the text it carries in the DOM if it matters.
- **Reduced motion.** With `prefers-reduced-motion: reduce` (or `reducedMotion: true`) the field draws one composed still and never starts the loop. It redraws when settings change, when the window resizes, or when an image or video source finishes loading, and it follows the media query if the preference changes.
- **Pause.** Motion that runs longer than five seconds needs a way to stop it (WCAG 2.2.2). `pause()`, `play()` and `toggle()` freeze the source; the demo exposes them as a real button with `aria-pressed` and the P key.
- The demo's controls are native radios, selects and buttons with visible focus, and status messages go through a `role="status"` region.
- The demo page runs under a strict Content Security Policy (`script-src 'self'`, no inline script or style), which the library supports because it never injects either.

## Project layout

```
src/
  index.js      public exports
  field.js      createField: canvas, loop, grid, lens, events (browser)
  scenes.js     the four procedural scenes as one fragment shader, plus a CPU fallback
  sources.js    images, video, canvas to luminance (browser)
  atlas.js      glyph atlas, measured ink ramp, atlas cache (browser)
  compose.js    mode mapping and cross dissolve (pure)
  levels.js     percentile auto levels (pure)
  dither.js     Bayer matrix and Atkinson diffusion (pure)
  edges.js      Sobel edges on the cell grid (pure)
  budget.js     frame budget guard (pure)
  ramp.js       ink coverage and ramp building (pure)
  glyphs.js     glyph table (pure)
  layout.js     word wrapping the text into the grid (pure)
test/           node:test suites for every pure module (compose, levels, dither, edges, budget, ramp, glyphs, layout)
demo/           static demo page
```

About 57 KB of commented source. Measured with `gzip -9`: about 19.6 KB for `src/*.js` concatenated into one file, about 23.5 KB if each file is gzipped on its own. The demo font is Martian Mono (variable weight, SIL Open Font License, see `demo/fonts/OFL.txt`); without it the library falls back to the system monospace, where weight steps collapse to what the system font has and alpha carries the tone.

## API

`createField(canvas, options)` returns:

| Member | |
|---|---|
| `ready` | Promise, resolves when the font is loaded (or after 0.9 s) and drawing has started |
| `set(key, value)` | `source`, `mode`, `ramp`, `cell`, `text`, `palette`, `contrast`, `lens` |
| `pause()`, `play()`, `toggle()` | freeze or resume the source |
| `next()` | in `cycle`, go to the next scene |
| `state` | a copy of the current settings |
| `stats` | `fps`, `workMs`, `cell`, `cols`, `rows`, `coarsened`, `refined` |
| `reducedMotion` | whether the field is drawing stills |
| `destroy()` | stop and remove every listener |

Events on the canvas: `fieldchange` (a setting changed) and `fieldbudget` (the guard coarsened or refined the grid).

The pure pieces are exported too (`compose`, `atkinson`, `bayerMatrix`, `percentileLevels`, `createBudgetGuard`, `sortByInk` and others) if you want to drive a different renderer, such as a terminal.

## How this was built

Roman Garratt designed and directed this project. It began as the entrance of his portfolio site, where the picture is set in the text of a short manifesto; this repository extracts that engine into a standalone library. He chose the approach (shader sources rendered small and read back, a measured ink ramp, a glyph atlas, a frame budget that trades resolution for frame rate), the modes and how each should look, and the accessibility behaviour. AI coding agents wrote much of the code and the tests under his review.

## License

MIT, see `LICENSE`. The bundled demo font is under the SIL Open Font License 1.1.
