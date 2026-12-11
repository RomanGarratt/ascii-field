// Frame budget guard: coarsen the grid before the page drops frames. Pure state machine.
//
// Work per frame is measured (sample + compose + draw, not the idle time between frames).
// Every window (about one second of frames) the average is compared with the budget:
//   over budget        -> the cell grows by one pixel (fewer cells, less work), up to maxCell
//   well under budget  -> after `recoverWindows` calm windows in a row, the cell shrinks by one,
//                         but never below the size the caller asked for
// The window after any change is discarded: the grid and glyph atlas are rebuilt then, which
// would otherwise read as a slow frame and trigger a second step.

/**
 * @typedef {object} BudgetOptions
 * @property {number} cell          the requested cell size in CSS pixels (the floor for recovery)
 * @property {number} [budgetMs=11] average work per frame that triggers coarsening
 * @property {number} [windowMs=1000] length of one measuring window, in elapsed frame time
 * @property {number} [maxCell=18]  the cell never grows past this
 * @property {number} [recoverMs]   average below which a window counts as calm (default budget / 2)
 * @property {number} [recoverWindows=5] calm windows in a row before the cell shrinks again
 */

/**
 * @typedef {object} BudgetDecision
 * @property {"coarsen"|"refine"} action
 * @property {number} cell the new cell size
 * @property {number} avgMs the average work that led to it
 */

/**
 * @param {BudgetOptions} opts
 */
export function createBudgetGuard(opts) {
  const budgetMs = opts.budgetMs ?? 11;
  const windowMs = opts.windowMs ?? 1000;
  const maxCell = opts.maxCell ?? 18;
  const recoverMs = opts.recoverMs ?? budgetMs / 2;
  const recoverWindows = opts.recoverWindows ?? 5;
  let floor = opts.cell;
  let cell = opts.cell;
  let elapsed = 0, workSum = 0, frames = 0, calm = 0, settling = false;
  const stats = { avgMs: 0, fps: 0, cell, coarsened: 0, refined: 0 };

  return {
    stats,
    get cell() { return cell; },
    /** The caller changed the cell size: it becomes the new floor and the current size. */
    setCell(c) { floor = cell = c; calm = 0; settling = true; resetWindow(); stats.cell = cell; },
    /**
     * Records one frame.
     * @param {number} workMs time spent producing the frame
     * @param {number} dtMs time since the previous frame
     * @returns {BudgetDecision | null}
     */
    record(workMs, dtMs) {
      elapsed += dtMs; workSum += workMs; frames++;
      if (elapsed < windowMs) return null;
      const avg = workSum / frames;
      stats.avgMs = Math.round(avg * 10) / 10;
      stats.fps = Math.round((frames * 1000) / elapsed);
      resetWindow();
      if (settling) { settling = false; return null; }
      if (avg > budgetMs) {
        calm = 0;
        if (cell >= maxCell) return null;
        cell += 1; settling = true; stats.coarsened++; stats.cell = cell;
        return { action: "coarsen", cell, avgMs: avg };
      }
      if (avg < recoverMs && cell > floor) {
        if (++calm < recoverWindows) return null;
        calm = 0; cell -= 1; settling = true; stats.refined++; stats.cell = cell;
        return { action: "refine", cell, avgMs: avg };
      }
      calm = 0;
      return null;
    },
  };

  function resetWindow() { elapsed = 0; workSum = 0; frames = 0; }
}
