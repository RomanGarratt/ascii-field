import { test } from "node:test";
import assert from "node:assert/strict";
import { createBudgetGuard } from "../src/budget.js";

// Feeds `seconds` of 17 ms frames (59 frames close one 1000 ms window), each taking `work` ms.
function run(guard, seconds, work) {
  const out = [];
  for (let i = 0; i < Math.ceil((seconds * 1000) / 17); i++) {
    const d = guard.record(work, 17);
    if (d) out.push(d);
  }
  return out;
}

test("no decision inside the first window", () => {
  const g = createBudgetGuard({ cell: 10 });
  assert.deepEqual(run(g, 0.9, 30), []);
  assert.equal(g.cell, 10);
});

test("a second over budget grows the cell by exactly one pixel", () => {
  const g = createBudgetGuard({ cell: 10 });
  const d = run(g, 1.01, 14);
  assert.equal(d.length, 1);
  assert.equal(d[0].action, "coarsen");
  assert.equal(d[0].cell, 11);
  assert.equal(g.stats.coarsened, 1);
});

test("the window after a change is discarded while the grid rebuilds", () => {
  const g = createBudgetGuard({ cell: 10 });
  run(g, 1.01, 14);
  assert.deepEqual(run(g, 1.0, 14), [], "settling window ignored");
  assert.equal(run(g, 1.0, 14).length, 1, "the next one counts again");
  assert.equal(g.cell, 12);
});

test("sustained overload stops at maxCell", () => {
  const g = createBudgetGuard({ cell: 10, maxCell: 13 });
  run(g, 30, 25);
  assert.equal(g.cell, 13);
});

test("work under budget leaves the cell alone", () => {
  const g = createBudgetGuard({ cell: 10 });
  assert.deepEqual(run(g, 10, 8), []);
  assert.equal(g.cell, 10);
});

test("recovery needs several calm windows in a row and never goes below the requested cell", () => {
  const g = createBudgetGuard({ cell: 10, recoverWindows: 3 });
  run(g, 1.01, 20); // coarsen to 11
  run(g, 1.0, 2);   // settling window
  assert.deepEqual(run(g, 2.0, 2), [], "two calm windows are not enough");
  const d = run(g, 1.0, 2);
  assert.equal(d.length, 1);
  assert.equal(d[0].action, "refine");
  assert.equal(g.cell, 10);
  run(g, 20, 1);
  assert.equal(g.cell, 10, "floor holds");
});

test("a busy window resets the calm count", () => {
  const g = createBudgetGuard({ cell: 10, recoverWindows: 3 });
  run(g, 1.01, 20); run(g, 1.0, 2);
  run(g, 2.0, 2);   // two calm
  run(g, 1.0, 8);   // neither calm nor over budget
  assert.deepEqual(run(g, 2.0, 2), [], "count started again");
  assert.equal(g.cell, 11);
});

test("setCell moves the floor and the current size", () => {
  const g = createBudgetGuard({ cell: 10 });
  g.setCell(6);
  assert.equal(g.cell, 6);
  run(g, 1.0, 2); // settling
  assert.equal(run(g, 1.01, 15)[0].cell, 7);
});
