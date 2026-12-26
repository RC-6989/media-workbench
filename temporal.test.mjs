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

import { observedMedian, peakLight, isFlash, sampleTime, spatialHistogram } from "./dist/temporal.js";

test("Observed median never invents a color absent from the stack", () => {
  const out = new Uint8Array(4);
  median([red, blue, green], out);
  assert.deepEqual([...out], [0, 0, 0, 255]);
  observedMedian([red, blue, green], out);
  assert.ok([red, blue, green].some(pixel => pixel.every((v, i) => v === out[i])));
});

test("Brightest pixel blending rejects dim noise and preserves the winning hue", () => {
  const out = new Uint8Array([0, 0, 20, 255]);
  peakLight(out, [150, 150, 150, 255], 200);
  assert.deepEqual([...out], [0, 0, 20, 255]);
  peakLight(out, red, 200);
  peakLight(out, blue, 200);
  assert.deepEqual([...out], red);
  peakLight(out, green, 200);
  assert.deepEqual([...out], green);
});

test("Spatial histogram notices layout changes in shots with matching palettes", () => {
  const a = spatialHistogram([...red, ...blue], 2);
  const b = spatialHistogram([...blue, ...red], 2);
  assert.equal(distance(a,b), 1);
  assert.equal(isFlash(a,b,a,.5), true);
  assert.equal(isFlash(a,b,b,.5), false);
});

test("Photo finish times snap to sample starts and stay in the selected range", () => {
  assert.equal(sampleTime(2,6,8,-.01), 2);
  assert.equal(sampleTime(2,6,8,.6), 4);
  assert.equal(sampleTime(2,6,8,1), 5.5);
});
