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
test("the deployed word models produce finite scores and reject flat or lost motion", () => {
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
