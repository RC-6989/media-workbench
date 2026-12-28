import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { geometry, network, lexicon, readMotion } from "./dist/recognition.js";

const load = (name) => readFileSync(new URL("./dist/" + name, import.meta.url), "utf8");
const model = (name) => network(JSON.parse(load(name + "-model.json")));
const models = ["motion", "print", "residual", "flight"].map(model);
models.geometry = model("orientation");
const dictionary = lexicon((load("words.txt") + " " + load("additional.txt")).trim().split(/\s+/));
const trace = Array.from({ length: 86 }, (_, i) => [
  i + 2 * Math.sin(i),
  12 * Math.cos(i / 4) + Math.sin(i / 2),
]);

test("reflection reverses the orientation score and preserves the length estimate", () => {
  const a = geometry(models.geometry, trace);
  const b = geometry(
    models.geometry,
    trace.map(([x, y]) => [x, -y]),
  );
  assert.ok(Number.isFinite(a.inversion) && Math.abs(a.inversion + b.inversion) < 1e-5);
  assert.equal(a.length.length, 9);
  assert.ok(a.length.every((v, i) => Number.isFinite(v) && Math.abs(v - b.length[i]) < 1e-5));
});
test("the candidate word models produce finite scores and reject flat or lost motion", () => {
  for (const model of models) {
    const out = model(trace);
    assert.equal(out.length, 27 * 64);
    assert.ok(out.every(Number.isFinite));
  }
  for (const path of [
    [],
    trace.map(() => [10, 10]),
    trace.map((p, i) => (i % 2 ? p : null)),
    trace.map((_, i) => [i, i]),
  ]) {
    assert.deepEqual(readMotion(models, dictionary, path, 30), []);
  }
});

function boundaries(path) {
  // Isolate the splitter by supplying deterministic character scores.
  const scores = new Float32Array(27 * 64);
  scores.fill(12, 0, 64);
  for (const [i, c] of Array.from("motion").entries()) {
    const t = 4 + i * 10;
    scores[t] = 0;
    scores[(c.charCodeAt(0) - 96) * 64 + t] = 16;
  }
  const result = readMotion([() => scores, () => scores], lexicon(["motion"]), path, 30);
  return result.map(({ a, b }) => [a, b]);
}
test("a wide letter needs a speed change to count as a word break", () => {
  const path = Array.from({ length: 64 }, (_, i) => [i * 3, 10 * Math.sin(i / 5)]);
  assert.deepEqual(boundaries(path), [[0, 63]]);
  const separated = path.map(([x, y], i) => [x + (i < 32 ? 0 : 100), y]);
  const parts = boundaries(separated);
  assert.equal(parts.length, 2);
  assert.ok(parts[0][1] < 32 && parts[1][0] >= 32);
});
