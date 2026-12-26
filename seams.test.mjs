import test from "node:test";
import assert from "node:assert/strict";
import { solve, costs } from "./dist/seams.js";
test("orders shuffled strips from both edges", () => {
  const color = (v) => [v, v, v, 255];
  assert.deepEqual(
    solve(
      costs([2, 0, 3, 1].map((i) => ({ left: color(i), right: color(i + 1) }))),
    ),
    [1, 3, 0, 2],
  );
});
test("matches exhaustive search on asymmetric seams", () => {
  for (let n = 2; n <= 8; n++) {
    const ids = Array.from({ length: n }, (_, i) => i);
    const cost = ids.map((i) =>
      ids.map((j) => (i * 41 + j * 31 + i * j * 5) % 23),
    );
    function best(pool, last) {
      return pool.length
        ? Math.min(
            ...pool.map(
              (j) =>
                (cost[last]?.[j] ?? 0) +
                best(
                  pool.filter((k) => k !== j),
                  j,
                ),
            ),
          )
        : 0;
    }
    const path = solve(cost);
    assert.equal(new Set(path).size, n);
    assert.equal(
      path.slice(1).reduce((a, j, k) => a + cost[path[k]][j], 0),
      best(ids),
    );
  }
});
test("limits exponential work", () => assert.throws(() => solve(Array(16))));

import { bands, detectPaper } from "./dist/seams.js";
test("finds irregular strips, including edge strips, and ignores dust", () => {
  assert.deepEqual(bands([1,1,1,1,0,1,0,1,1,1,1,1]), [[0,4],[7,12]]);
  const data = new Uint8ClampedArray(12*4*3).fill(255);
  for (const i of [4,5,16,17,28,29,2]) data.fill(0,i*4,i*4+4);
  assert.deepEqual(detectPaper({width:12,height:3,data}), [[0,4],[6,12]]);
});
