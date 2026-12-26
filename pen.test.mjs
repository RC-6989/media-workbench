import test from "node:test";
import assert from "node:assert/strict";
import { segmenter, tracker, strokes } from "./dist/pen.js";

test("Connected components preserve separate targets across row boundaries", () => {
  const find = segmenter(20, 20);
  const pixels = new Uint8ClampedArray(20 * 20 * 4);
  for (const i of [18, 19, 20, 21, 22, 50])
    pixels.set([236, 50, 80, 255], i * 4);
  assert.deepEqual(find(pixels, [240, 50, 80], 5, 2), [
    { x: 18.5, y: 0, area: 2 },
    { x: 1, y: 1, area: 3 },
  ]);
  assert.deepEqual(find(pixels, [240, 50, 80], 3, 2), []);
  assert.deepEqual(find(pixels, [0, 0, 0], 1, 2), []);
});

test("Tracker reports ambiguous colors, rejects jumps and reacquires after loss", () => {
  const follow = tracker(100),
    a = { x: 4, y: 5, area: 20 },
    b = { x: 20, y: 5, area: 20 };
  assert.equal(follow([a, b]).reason, "ambiguous");
  assert.equal(follow([a]).point, a);
  assert.equal(follow([a, b]).point, a);
  assert.equal(follow([b]).reason, "jump");
  assert.equal(follow([]).reason, "missing");
  assert.equal(follow([]).reason, "missing");
  assert.equal(follow([b]).point, b);
});

test("Visible marker remains continuous through a distractor and an occlusion creates two segments", () => {
  const follow = tracker(800);
  const samples = Array.from({ length: 100 }, (_, i) => {
    if (i === 30) return follow([]);
    const candidates = [{ x: i * 3, y: 95, area: 80 }];
    if (i > 0) candidates.push({ x: 512, y: 95, area: 210 });
    return follow(candidates);
  });
  const groups = strokes(samples, 3);
  assert.deepEqual(
    groups.map((g) => g.length),
    [30, 69],
  );
  assert.deepEqual(groups[1][0], [93, 95]);
});

test("Smoothing never bridges a gap or moves endpoints and supports both flips", () => {
  const samples = [1, 9, 1, null, 8, 7, null, 6].map((x) => ({
    point: x ? { x, y: 10 } : null,
  }));
  assert.deepEqual(strokes(samples, 1, true, true), [
    [
      [-1, -10],
      [-5, -10],
      [-1, -10],
    ],
    [
      [-8, -10],
      [-7, -10],
    ],
  ]);
  assert.deepEqual(strokes(samples, 0)[0][1], [9, 10]);
});
