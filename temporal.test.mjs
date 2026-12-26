import test from "node:test";
import assert from "node:assert/strict";
import { median, lighten, histogram, distance, slit } from "./dist/temporal.js";

const red = [255, 0, 0, 255],
  blue = [0, 0, 255, 255],
  green = [0, 255, 0, 255];
test("Temporal median removes isolated foregrounds at different positions", () => {
  const out = new Uint8Array(8);
  const frames = [
    [...red, ...green],
    [...blue, ...red],
    [...blue, ...green],
  ];
  median(frames, out, 0, 4);
  median(frames, out, 4, 8);
  assert.deepEqual([...out], [...blue, ...green]);
  assert.throws(() => median(frames.slice(0, 2), out));
});
test("Repeated scratch-buffer reuse agrees with independent numeric sorting", () => {
  const stack = Array.from({ length: 21 }, (_, i) =>
    Array.from({ length: 320 }, (_, j) => (7 * i * j + 71 * i + 23 * j) % 256),
  );
  const out = new Uint8Array(320);
  median(stack, out);
  for (let j = 0; j < out.length; j++) {
    assert.equal(
      out[j],
      j % 4 === 3 ? 255 : stack.map((f) => f[j]).sort((a, b) => a - b)[10],
    );
  }
});
test("Light painting accumulates each color channel independently", () => {
  const out = new Uint8Array(8);
  lighten(out, [...red, ...green]);
  lighten(out, [...blue, ...red]);
  assert.deepEqual([...out], [255, 0, 255, 255, 255, 255, 0, 255]);
});
test("Color distance ignores rearrangement and measures fraction of a new palette", () => {
  const a = histogram([...red, ...blue]);
  assert.equal(distance(a, histogram([...blue, ...red])), 0);
  assert.equal(distance(a, histogram([...green, ...red])), 0.5);
  assert.equal(distance(a, histogram(green)), 1);
});
test("Photo finish preserves rows and repeats columns from both image boundaries", () => {
  const out = new Uint8Array(32);
  const frame = [...red, ...blue, ...green, ...red];
  slit(frame, 2, 1, out, 4, 0, 2);
  slit(frame, 2, 0, out, 4, 1, 2);
  assert.deepEqual(
    [...out],
    [...blue, ...blue, ...red, ...red, ...red, ...red, ...green, ...green],
  );
});
