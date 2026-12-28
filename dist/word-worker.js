import { network, lexicon, readMotion } from "./recognition.js";

let ready;
async function init() {
  const names = ["motion", "print", "residual", "flight", "orientation"];
  const files = [...names.map((name) => name + "-model.json"), "words.txt", "additional.txt"];
  const data = await Promise.all(
    files.map(async (file) => {
      const response = await fetch(new URL(file, import.meta.url));
      if (!response.ok) throw Error("Model unavailable");
      return response.text();
    }),
  );
  const models = data.slice(0, names.length).map((value) => network(JSON.parse(value)));
  models.geometry = models.pop();
  const words = data.slice(names.length).join(" ").trim().split(/\s+/);
  return [models, lexicon(words)];
}

self.onmessage = async ({ data: { path, fps, version } }) => {
  try {
    const [models, dict] = await (ready ??= init());
    self.postMessage({ version, result: readMotion(models, dict, path, fps) });
  } catch {
    ready = null;
    self.postMessage({ version, error: true });
  }
};
