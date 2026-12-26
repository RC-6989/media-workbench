import fs from "node:fs";
const lines = fs.readFileSync("RESEARCH.md", "utf8").split("\n");
const link = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(
      /\[([^\]]+)\]\((https:\/\/[^)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener">$1</a>',
    );
const rows = lines
  .filter((s) => s.startsWith("| ["))
  .map((s) => s.split("|").slice(1, 4).map(link));
rows.unshift([
  "Direct perception and tool use",
  link(lines.find((s) => s.startsWith("These are selected"))),
  'Astra accepts audio and video directly. A model can also write a program to measure movement or rank possible matches. Media Workbench runs those kinds of calculations locally, without sending files to a model. <a href="https://github.com/RC-6989/media-workbench/blob/main/RESEARCH.md">Read the methodology</a>.',
]);
fs.writeFileSync("dist/research.json", JSON.stringify(rows, null, 2));
