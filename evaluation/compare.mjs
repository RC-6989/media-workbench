import { readFileSync } from "node:fs";
const file = (name) => readFileSync(new URL("../dist/" + name, import.meta.url), "utf8");
const examples = JSON.parse(readFileSync(process.env.TRAJECTORY_FILE));
async function evaluate(label, script, names, extra = false) {
  const { network, lexicon, readMotion } = await import(script);
  const models = names.map((n) => network(JSON.parse(file(n + "-model.json"))));
  if (extra) models.geometry = network(JSON.parse(file("orientation-model.json")));
  const dict = lexicon(
    (file("words.txt") + (extra ? " " + file("additional.txt") : "")).trim().split(/\s+/),
  );
  const checks = {};
  const confidence = {};
  for (const [source, view, target, path] of examples) {
    const row = (checks[source + " " + view] ??= { correct: 0, wrong: 0, unread: 0, oov: 0 });
    const result = readMotion(models, dict, path, 30);
    const text = result.map((x) => x.words[0]).join(" ");
    if (text) {
      const key = text === target ? "correct" : "wrong";
      const c = (confidence[key] ??= { n: 0, exact: 0, consensus: 0 });
      c.n++;
      if (result[0].free) c.exact++;
      if ([7, 11, 13, 14, 15].includes(result[0].support)) c.consensus++;
    }
    if (!dict.rank.has(target)) row.oov++;
    if (!text) row.unread++;
    else if (text === target) row.correct++;
    else row.wrong++;
  }
  console.log("INFO agreement", label, JSON.stringify(confidence));
  console.log("RESULT diagnostic", label, JSON.stringify(checks));
}
await evaluate(
  "candidate",
  "../dist/recognition.js",
  ["motion", "print", "residual", "flight"],
  true,
);
