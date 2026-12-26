import { paint } from "./art.js";
const icons = {
  Tools: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  Saved: "M6 3h12v18l-6-4-6 4z",
  Research: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
  Documents: "M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h5",
  Images: "M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M15 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  Video: "M2 5h14v14H2zM16 10l6-4v12l-6-4",
  Audio: "M3 10v4M7.5 5v14M12 2v20M16.5 7v10M21 10v4",
  shield: "M12 2l9 4v6q-1 7-9 10-8-3-9-10V6zM8 12l3 3 5-6",
  search: "M17 17l5 5M2 10a8 8 0 1 0 16 0 8 8 0 1 0-16 0",
};
const icon = (k) =>
  `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`;
const tools = [
  [
    "pen",
    "Pen motion tracer",
    "Trace the motion of a visible pen barrel, even when the tip is hidden.",
    "Video"
  ],
  [
    "strip",
    "Document reassembly",
    "Rebuild a shredded page by matching the edges of vertical strips.",
    "Documents"
  ],
  [
    "hum",
    "Grid hum analyzer",
    "Measure tiny shifts in electrical hum and compare them with a reference recording.",
    "Audio"
  ],
  [
    "clean",
    "Crowd removal",
    "Remove passing objects by combining frames from a fixed camera.",
    "Video"
  ],
  [
    "motion",
    "Motion trails",
    "Combine movement across video frames into a single image.",
    "Video"
  ],
  [
    "room",
    "Room acoustics",
    "Estimate reverberation from a clap and compare two spaces.",
    "Audio"
  ],
  [
    "cuts",
    "Scene detector",
    "Find cuts in a video and export a timestamped storyboard.",
    "Video"
  ],
  [
    "scan",
    "Document scanner",
    "Straighten a photographed page and clean up the contrast.",
    "Documents"
  ],
  [
    "stereo",
    "Stereo delay",
    "See which channel leads and spot shifts in timing or polarity.",
    "Audio"
  ],
  [
    "track",
    "Color tracker",
    "Trace a colored object through a video and export its coordinates.",
    "Video"
  ],
  [
    "light",
    "Light painting",
    "Blend the brightest parts of a clip into a long exposure.",
    "Video"
  ],
  [
    "finish",
    "Photo finish",
    "See when objects cross a line by mapping time across an image.",
    "Video"
  ],
  [
    "ink",
    "Ink extractor",
    "Separate handwriting or a signature from its background.",
    "Documents"
  ],
  [
    "diff",
    "Image comparison",
    "Highlight what changed between two versions of an image.",
    "Images"
  ],
  [
    "frames",
    "Frame extractor",
    "Save individual video frames or create a contact sheet.",
    "Video"
  ],
  [
    "palette",
    "Palette picker",
    "Sample pixels and extract the dominant colors in a photo.",
    "Images"
  ],
  [
    "redact",
    "Image redaction",
    "Permanently cover sensitive details in a copy of your image.",
    "Images"
  ],
  [
    "resize",
    "Batch converter",
    "Resize, compress and convert multiple images in one pass.",
    "Images"
  ]
];
const $ = (s) => document.querySelector(s),
  main = $("main");
$("#privacy").innerHTML = icon("shield") + "Files stay on device";
let saved = new Set(),
  cleanup,
  category = "Tools",
  query = "";
try {
  saved = new Set(JSON.parse(localStorage.mediaWorkbench || "[]"));
} catch {}
const groups = ["Tools", "Documents", "Images", "Video", "Audio"];
function grid(favorites) {
  $("#grid").replaceChildren();
  for (const [id, title, desc, group] of tools) {
    if (
      (favorites && !saved.has(id)) ||
      (category !== "Tools" && category !== group) ||
      ![title, desc, group, id]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
      continue;
    let el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `<a href="#${id}"><canvas width="900" height="450" aria-hidden="true"></canvas><div><h2>${title}</h2><p>${desc}</p></div></a><button aria-label="Save ${title}" aria-pressed="${saved.has(id)}" class="book ${saved.has(id) ? "active" : ""}">${icon("Saved")}</button>`;
    el.querySelector("button").onclick = (e) => {
      saved.has(id) ? saved.delete(id) : saved.add(id);
      try {
        localStorage.mediaWorkbench = JSON.stringify([...saved]);
      } catch {}
      if (favorites) grid(true);
      else {
        e.currentTarget.classList.toggle("active");
        e.currentTarget.setAttribute("aria-pressed", saved.has(id));
      }
    };
    $("#grid").append(el);
    paint(el.querySelector("canvas"), id);
  }
  if (!$("#grid").childElementCount)
    $("#grid").innerHTML =
      "<p>" +
      (favorites && !saved.size
        ? "Use the bookmark on a tool to save it here."
        : "No matches. Try another category or search term.") +
      "</p>";
}
async function render() {
  cleanup?.();
  cleanup = null;
  let id = ({"audio":"hum","trim":"stereo"})[location.hash.slice(1)] || location.hash.slice(1) || "tools",
    tool = tools.find((t) => t[0] === id),
    favorites = id === "saved";
  $("#tabs").innerHTML = ["Tools", "Saved", "Research"]
    .map(
      (k) =>
        `<a class="${k.toLowerCase() === id || (tool && k === "Tools") ? "active" : ""}" href="#${k.toLowerCase()}">${icon(k)}${k}</a>`,
    )
    .join("");
  scrollTo(0, 0);
  document.title =
    (tool?.[1] ||
      (favorites
        ? "Saved tools"
        : id === "research"
          ? "Research"
          : "Media toolkit")) + " · Media Workbench";
  if (tool) {
    main.innerHTML = `<section id=work><div class="crumb"><a href="#tools">All tools</a><span>/</span>${icon(tool[3])}${tool[3]}</div><div class="banner"><div><h1>${tool[1]}</h1><p>${tool[2]}</p></div><canvas aria-hidden="true" width="900" height="450"></canvas></div><section id=mount data-tool="${id}"></section><div class="foot">${icon("shield")} Files stay in this browser. Download your work before switching tools.</div></section>`;
    paint($(".banner canvas"), id);
    const root = $("#mount"),
      mod =
        tool[3]==="Audio" ? "labs" : id === "pen"
          ? "pen"
          : ["light", "finish", "clean", "cuts"].includes(id)
            ? "temporal"
            : id === "strip"
              ? "strip"
              : ["Video", "Audio"].includes(tool[3])
                ? "media"
                : "images";
    let nesting=0;
    root.addEventListener("dragenter",()=>{nesting++;root.classList.add("dragging");});
    root.addEventListener("dragleave",()=>{if(--nesting<=0){nesting=0;root.classList.remove("dragging");}});
    root.addEventListener("drop",()=>{nesting=0;root.classList.remove("dragging");});
    try {
      const fn = (await import("./" + mod + ".js"))[mod];
      if (root.isConnected) cleanup = mod === "strip" ? fn(root) : fn(id, root);
    } catch (e) {
      root.textContent = e.message;
    }
    return;
  }
  if (id === "research") {
    main.innerHTML =
      "<div id=notes><h1>Research notes</h1><p>What did GPT‑6.3 Astra perceive, and what did software compute?</p></div>";
    const notes = $("#notes");
    const data = await (
      await fetch(new URL("./research.json", import.meta.url))
    ).json();
    notes.innerHTML += data
      .map(
        ([a, b, c]) => `<article><h2>${a}</h2><p>${b}</p><p>${c}</p></article>`,
      )
      .join("");
    return;
  }
  main.innerHTML = `<div class=heading><div><h1>${favorites ? "Saved tools" : "Media toolkit"}</h1><p>${favorites ? "Your bookmarks in this browser." : "Explore motion, sound, images and documents. Your files stay on your device."}</p></div><label class=search>${icon("search")}<input aria-label="Search tools" type=search placeholder="Search tools"><kbd>/</kbd></label></div><div class=filters></div><section id=grid></section>`;
  const input = $(".search input");
  input.value = query;
  input.oninput = () => {
    query = input.value;
    grid(favorites);
  };
  for (let k of groups) {
    const b = document.createElement("button");
    b.innerHTML = icon(k) + (k === "Tools" ? "All tools" : k);
    b.className = k === category ? "active" : "";
    b.setAttribute("aria-pressed",k===category);
    b.onclick = () => {
      $(".filters .active").setAttribute("aria-pressed","false");
      b.setAttribute("aria-pressed","true");
      $(".filters .active").className = "";
      b.className = "active";
      category = k;
      grid(favorites);
    };
    $(".filters").append(b);
  }
  grid(favorites);
}
document.onkeydown = (e) => {
  if (e.key === "/" && $(".search input") && e.target.tagName !== "INPUT") {
    e.preventDefault();
    $(".search input").focus();
  }
};
window.onhashchange = () => {
  category = "Tools";
  query = "";
  render();
};
render();
