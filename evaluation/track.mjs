import { followMotion } from "../dist/flow.js";
import { openSync, readSync, readFileSync } from "node:fs";
import { luminance, suggest, tip } from "../dist/barrel.js";
const [w, h, n, id] = process.argv.slice(2).map(Number);
const fd = openSync(process.argv[6], "r"),
  size = w * h * 4;
function read(i) {
  const b = Buffer.alloc(size);
  readSync(fd, b, 0, size, i * size);
  return b;
}
import { locate } from "../dist/locate.js";
const start = luminance(read(0)),
  seed =
    locate(
      [0, 5, 11, 18, 28].map((i) => read(Math.min(i, n - 1))),
      w,
      h,
    ) || suggest(start, w, h);
console.log("INFO detected", id, JSON.stringify(seed));
const points = [],
  path = [];
if (seed) {
  try {
    const track = followMotion(start, w, h, seed);
    for (let i = 0; i < n; i++) {
      const rgba = read(i),
        m = track(luminance(rgba), rgba);
      const p = tip(m.pose, 0.6);
      path.push(p ? [p.x, p.y] : null);
      points.push(
        m.pose ? [m.pose.a.x, m.pose.a.y, m.pose.b.x, m.pose.b.y].map((v) => +v.toFixed(4)) : null,
      );
    }
  } catch (e) {
    console.log("ERR", e.message);
    throw e;
  }
}

console.log("RESULT", id, n, points.filter(Boolean).length);
if (process.env.SAVE_POSES)
  for (let i = 0; i < n; i += 70)
    console.log("TRACK" + id + " " + JSON.stringify(points.slice(i, i + 70)));
import { readMotion, lexicon, network } from "../dist/recognition.js";
const file = (name) => readFileSync(new URL("../dist/" + name, import.meta.url), "utf8");
const dictionary = lexicon((file("words.txt") + " " + file("additional.txt")).trim().split(/\s+/));
const models = [
  "motion-model.json",
  "print-model.json",
  "residual-model.json",
  "flight-model.json",
].map((name) => network(JSON.parse(file(name))));
models.geometry = network(JSON.parse(file("orientation-model.json")));
const words = readMotion(models, dictionary, path, 30);
console.log("RESULT reading", id, JSON.stringify(words));
