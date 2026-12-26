// Pixel operations have no DOM dependencies so the same code can run in Node tests.
const clamp = (n, maximum = 255) => Math.max(0, Math.min(n, maximum));
const gray = (p, i) => p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722;
const hex = (rgb) =>
  "#" +
  rgb
    .slice(0, 3)
    .map((c) => Math.round(c).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

export function isolate(p, cutoff, softness, rgb) {
  for (let i = 0; i < p.length; i += 4) {
    p[i + 3] *= clamp((cutoff - gray(p, i)) / softness, 1);
    if (rgb) p.set(rgb, i);
  }
}

export function compare(a, b, threshold, context) {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2]),
    );
    if (d > threshold) {
      count++;
      a[i] = 255;
      a[i + 1] = clamp(195 - d);
      a[i + 2] = 60;
    } else {
      const l = context ? 48 + 0.56 * gray(a, i) : 0;
      a[i] = a[i + 1] = a[i + 2] = l;
    }
  }
  return count;
}

// Project the unit square onto the selected quadrilateral, then sample backwards.
export function projection([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const ax = x1 - x2,
    bx = x3 - x2,
    cx = x0 - x1 + x2 - x3;
  const ay = y1 - y2,
    by = y3 - y2,
    cy = y0 - y1 + y2 - y3;
  const det = ax * by - bx * ay;
  const g = (cx * by - bx * cy) / det,
    h = (ax * cy - cx * ay) / det;
  if (
    ![1, 1 + g, 1 + h, 1 + g + h].every((n) => Number.isFinite(n) && n > 0) ||
    Math.abs(det) < 1
  )
    throw Error(
      "Keep the corners in order around the page, without crossing any edges.",
    );
  return [
    x1 - x0 + g * x1,
    x3 - x0 + h * x3,
    x0,
    y1 - y0 + g * y1,
    y3 - y0 + h * y3,
    y0,
    g,
    h,
  ];
}

export function rectify(src, dest, points, mode, threshold) {
  const [a, b, c, d, e, f, g, h] = projection(points);
  const { width: w, height: t, data: p } = src,
    { width: W, height: H, data: q } = dest;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1),
        z = 1 + g * u + h * v;
      const sx = clamp((a * u + b * v + c) / z, w - 1),
        sy = clamp((d * u + e * v + f) / z, t - 1);
      const ix = Math.floor(sx),
        iy = Math.floor(sy),
        fx = sx - ix,
        fy = sy - iy;
      const i = (iy * w + ix) * 4,
        j = (y * W + x) * 4;
      const rx = ix < w - 1 ? 4 : 0,
        ry = iy < t - 1 ? 4 * w : 0;
      for (let k = 0; k < 3; k++) {
        const s = i + k;
        q[j + k] =
          (p[s] * (1 - fx) + p[s + rx] * fx) * (1 - fy) +
          (p[s + ry] * (1 - fx) + p[s + ry + rx] * fx) * fy;
      }
      if (mode !== "Color") {
        const l = gray(q, j);
        q[j] =
          q[j + 1] =
          q[j + 2] =
            mode === "Grayscale" ? l : l >= threshold ? 255 : 0;
      }
      q[j + 3] = 255;
    }
  }
}

// Deterministic farthest-point seeds, followed by up to 12 Lloyd iterations.
export function palette(p, n) {
  const samples = [];
  for (let i = 0; i < p.length; i += 4 * Math.ceil(p.length / 240000))
    if (p[i + 3] > 127) samples.push([p[i], p[i + 1], p[i + 2]]);
  if (!samples.length) throw Error("No opaque pixels found.");
  const distance = (a, b) =>
    (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centers = [samples[0]];
  const distances = new Float64Array(samples.length).fill(Infinity);
  while (centers.length < n) {
    let far = 0;
    samples.forEach((s, i) => {
      distances[i] = Math.min(distances[i], distance(s, centers.at(-1)));
      if (distances[i] > distances[far]) far = i;
    });
    if (!distances[far]) break;
    centers.push(samples[far]);
  }
  let totals;
  for (let step = 0; step < 12; step++) {
    totals = centers.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let min = Infinity,
        k = 0;
      for (let i = 0; i < centers.length; i++) {
        const d = distance(s, centers[i]);
        if (d < min) {
          min = d;
          k = i;
        }
      }
      const t = totals[k];
      t[0] += s[0];
      t[1] += s[1];
      t[2] += s[2];
      t[3]++;
    }
    let changed = false;
    totals.forEach((t, i) => {
      if (!t[3]) return;
      const avg = t.slice(0, 3).map((x) => x / t[3]);
      if (distance(avg, centers[i]) > 0.01) changed = true;
      centers[i] = avg;
    });
    if (!changed) break;
  }
  return centers
    .map((c, i) => ({ hex: hex(c), share: totals[i][3] / samples.length }))
    .filter((c) => c.share)
    .sort((a, b) => b.share - a.share);
}

const canvas = (w, h) =>
  Object.assign(document.createElement("canvas"), { width: w, height: h });
const pixels = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height);
const png = (c, type = "image/png", q = 0.9) =>
  new Promise((resolve, reject) =>
    c.toBlob(
      (blob) =>
        blob && blob.type === type
          ? resolve(blob)
          : reject(Error("Export failed. Try PNG or a smaller size.")),
      type,
      q,
    ),
  );

async function decode(file, limit = 4096, white = true) {
  if (!file || /svg/i.test(file.type) || /\.svgz?$/i.test(file.name))
    throw Error("Choose a PNG, JPEG or WebP image.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error("Could not open this file. Try PNG, JPEG or WebP.");
  });
  try {
    const ratio = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
    const c = canvas(
      Math.max(1, Math.round(bitmap.width * ratio)),
      Math.max(1, Math.round(bitmap.height * ratio)),
    );
    const ctx = c.getContext("2d");
    if (white) {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.imageSmoothingQuality = "high";
    // Low-pass in stages when reducing very large originals to thumbnails.
    let source=bitmap;
    while(source.width>2*c.width && source.height>2*c.height && source.width*source.height<=48e6){
      const smaller=canvas(Math.round(source.width/2),Math.round(source.height/2));
      const stage=smaller.getContext("2d");
      stage.imageSmoothingQuality="high";
      stage.drawImage(source,0,0,smaller.width,smaller.height);
      source=smaller;
    }
    ctx.drawImage(source, 0, 0, c.width, c.height);
    return [c, ratio < 1, bitmap.width, bitmap.height];
  } finally {
    bitmap.close();
  }
}

async function example(id, second) {
  if (id === "ink") await document.fonts.load("110px Hand");
  const c = canvas(1000, 620),
    ctx = c.getContext("2d");
  if (["palette", "resize", "diff"].includes(id)) {
    const img = new Image();
    img.src = "./lake.jpg";
    await img.decode();
    ctx.drawImage(img, 0, 0, 1000, 620);
    if (second) {
      ctx.fillStyle = "#ffba34";
      ctx.beginPath();
      ctx.arc(680, 120, 56, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = id === "ink" ? "#f8f7f1" : "#bac4d0";
    ctx.fillRect(0, 0, 1000, 620);
    ctx.translate(500, 310);
    if (id === "scan") ctx.transform(1, 0.08, -0.15, 1, 0, 0);
    ctx.fillStyle = "#f8f7f1";
    ctx.fillRect(-410, -240, 820, 480);
    ctx.fillStyle = "#133968";
    ctx.font = "bold 58px Georgia";
    if (id === "ink") {
      ctx.font = "110px Hand, cursive";
      ctx.fillText("Field notes", -275, 35);
    } else {
      ctx.fillText("Field notes", -340, -116);
      ctx.font = "34px sans-serif";
      [
        "Station 8   /   Alpine survey",
        "Researcher     Casey Morgan",
        "Reference      PLX-2026-438",
        "Elevation        2,460 m",
      ].forEach((s, i) => ctx.fillText(s, -340, -40 + 62 * i));
    }
  }
  return new File([await png(c)], second ? "revised.png" : "sample.png", {
    type: "image/png",
  });
}

const help = {
  ink: "Choose dark writing on light paper. Adjust the cutoff to remove the background, then save the transparent PNG.",
  scan: "Drag the four corners onto the page edges, then preview the straightened scan.",
  diff: "Choose two aligned images of equal dimensions. Warm colors mark pixels with a channel change above the threshold.",
  redact:
    "Drag over private details to cover them. The exported PNG contains flattened pixels. Check every box before sharing.",
  palette:
    "Pick a point to inspect its color. The palette estimates the most common colors from a sample of opaque pixels.",
  resize:
    "Choose up to 30 images. Smaller files keep their original dimensions. JPEG uses white behind transparent areas.",
};

export function images(id, root) {
  const batch = id === "resize",
    pair = id === "diff";
  const urls = new Set();
  let generation = 0,
    files = [],
    original,
    other,
    boxes = [],
    points,
    start,
    active = -1,
    saved = [],
    output;
  root.innerHTML = `<p>${help[id]}</p>
    <div class="panel" data-drop>
      <div class="row"><button class="primary" data-load>${pair ? "Choose first image" : batch ? "Choose images" : "Choose image"}</button>
        ${pair ? "<button data-next>Choose second image</button>" : ""}
        <button data-example>Try sample</button><span>Paste or drop ${pair ? "two images" : batch ? "images" : "an image"} here</span></div>
      <input type="file" accept="image/*" hidden ${batch || pair ? "multiple" : ""}>
      <div data-info style="overflow-wrap:anywhere;margin-top:8px;font-size:.9rem"></div>
    </div>
    <p role="status"></p>
    <div data-tools hidden class="img-layout ${batch?"is-batch":""}">
      <div class="img-stage">
        <canvas style="display:block;max-height:58vh;width:auto;max-width:100%;margin:auto"></canvas>
        <div class="row" data-results style="margin:14px 0;overflow-wrap:anywhere"></div>
      </div>
      <div class="img-adjust">
        <h3>${({scan:"Page settings",redact:"Redactions",ink:"Ink adjustments",diff:"Comparison",resize:"Output settings",palette:"Color palette"})[id]}</h3>
        <div class="row" data-controls></div>
        <div class="hint" data-note></div>
        <div class="row" data-actions></div>
      </div>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const fileInput = $("[type=file]"),
    info = $("[data-info]"),
    status = $("[role=status]"),
    tools = $("[data-tools]");
  const controls = $("[data-controls]"),
    results = $("[data-results]"),
    actions = $("[data-actions]");
  const view = $("canvas"),
    ctx = view.getContext("2d", { willReadFrequently: true });
  const error = (e) => {
    status.textContent = e.message || "Could not process that file.";
  };
  function button(container, text, fn, primary = false) {
    const b = document.createElement("button");
    b.textContent = text;
    if (primary) b.className = "primary";
    b.onclick = async () => {
      status.textContent = "";
      try {
        await fn();
      } catch (e) {
        error(e);
      }
    };
    container.append(b);
    return b;
  }
  function field(name, values, value, change) {
    const label = document.createElement("label");
    label.style.cssText =
      "display:flex;align-items:center;gap:8px;flex-wrap:wrap";
    label.append(name);
    const el = document.createElement(
      typeof values[0] === "number" ? "input" : "select",
    );
    if (el.tagName === "INPUT") {
      el.type = "range";
      el.min = values[0];
      el.max = values[1];
      el.step = values[2] || 1;
    } else values.forEach((v) => el.add(new Option(v, v)));
    el.value = value;
    label.append(el);
    const number = document.createElement("span");
    if (el.type === "range") {
      number.textContent = value;
      label.append(number);
    }
    el.oninput = () => {
      number.textContent = el.value;
      try {
        change();
      } catch (e) {
        error(e);
      }
    };
    controls.append(label);
    return el;
  }
  function href(blob) {
    const url = URL.createObjectURL(blob);
    urls.add(url);
    return url;
  }
  function clearUrls() {
    for (const u of urls) URL.revokeObjectURL(u);
    urls.clear();
  }
  function download(blob, name) {
    const a = document.createElement("a");
    a.href = href(blob);
    a.download = name;
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      urls.delete(a.href);
    }, 60000);
  }
  function draw(c = original) {
    if (view.width !== c.width || view.height !== c.height) {
      view.width = c.width;
      view.height = c.height;
    }
    ctx.drawImage(c, 0, 0);
  }
  function render() {
    status.textContent = "";
    const p = pixels(original);
    if (id === "ink") {
      if (adjust.value === "Correct shadows") correctPaper(p);
      const color = tint.value;
      isolate(
        p.data,
        +level.value,
        +soft.value,
        color === "Original"
          ? null
          : color === "Black"
            ? [0, 0, 0]
            : [23, 61, 149],
      );
    } else {
      const second = pixels(other);
      if (softFilter.value === "Smooth noise") {
        smoothImage(p);
        smoothImage(second);
      }
      const count = compare(
        p.data,
        second.data,
        +level.value,
        context.value === "Faded image",
      );
      results.textContent =
        count.toLocaleString() +
        " pixels changed (" +
        ((100 * count) / (p.width * p.height)).toFixed(2) +
        "%)";
    }
    ctx.putImageData(p, 0, 0);
  }
  function swatches() {
    saved = palette(pixels(original).data, +level.value);
    results.replaceChildren();
    for (const s of saved) {
      const b = button(
        results,
        s.hex + " · " + (100 * s.share).toFixed(1) + "%",
        async () => {
          status.textContent = s.hex;
          if (navigator.clipboard) {
            await navigator.clipboard.writeText(s.hex);
            status.textContent = "Copied " + s.hex;
          }
        },
      );
      b.style.borderTop = "32px solid " + s.hex;
      const rgb=s.hex.match(/[0-9a-f]{2}/ig).map(h=>parseInt(h,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      const light=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
      const contrast=Math.max(1.05/(light+.05),(light+.05)/.05);
      s.text=light>.17913?"#000000":"#FFFFFF";
      s.contrast=+contrast.toFixed(2);
      b.title="Copy "+s.hex;
      b.style.flexDirection="column";
      const sub=document.createElement("span");
      sub.textContent=(s.text==="#000000"?"Black":"White")+" text · "+s.contrast+":1";
      b.append(sub);
    }
  }
  function paint() {
    draw();
    if (id === "redact") {
      ctx.fillStyle = "#000";
      const pad = +padding.value;
      for (const [x,y,w,h] of boxes) ctx.fillRect(Math.floor(x)-pad, Math.floor(y)-pad, Math.ceil(w)+2*pad+1, Math.ceil(h)+2*pad+1);
      undo.disabled = !boxes.length;
      redo.disabled = !undone.length;
      results.textContent = boxes.length ? boxes.length+" covered regions · Check the edges before sharing." : "Drag across the image to cover a region.";
      save.disabled = !boxes.length;
      return;
    }
    const radius = Math.max(
      1,
      Math.min(
        view.width / 10,
        (14 * view.width) / Math.max(view.clientWidth, 1),
      ),
    );
    ctx.lineWidth = radius * 0.2;
    ctx.strokeStyle = "#104ef4";
    ctx.fillStyle = "#357aff29";
    ctx.beginPath();
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "white";
    for (const [x, y] of points) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }
  function scan() {
    const dist = (a, b) =>
      Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
    const w = Math.round(Math.max(dist(0, 1), dist(2, 3))),
      h = Math.round(Math.max(dist(1, 2), dist(3, 0)));
    if (w < 2 || h < 2 || w * h > 16777216)
      throw Error(
        "Select a smaller rectangular page with four distinct corners.",
      );
    const p = ctx.createImageData(w, h);
    rectify(pixels(original), p, points, mode.value === "Correct shadows" ? "Color" : mode.value, +level.value);
    if (mode.value === "Correct shadows") correctPaper(p);
    view.width = w;
    view.height = h;
    ctx.putImageData(p, 0, 0);
    view.style.touchAction = "auto";
    view.style.cursor = "default";
    output = true;
    save.disabled = false;
    edit.disabled = false;
    results.textContent = w + " × " + h + " px";
  }
  function editScan() {
    view.style.touchAction = "none";
    view.style.cursor = "crosshair";
    output = false;
    save.disabled = true;
    edit.disabled = true;
    results.textContent = "";
    paint();
  }
  function position(e) {
    const r = view.getBoundingClientRect();
    return [
      clamp(((e.clientX - r.left) / r.width) * view.width, view.width - 1),
      clamp(((e.clientY - r.top) / r.height) * view.height, view.height - 1),
    ];
  }
  if (["scan", "redact", "palette"].includes(id)) {
    view.style.cursor = "crosshair";
    view.style.touchAction = "none";
    view.onpointerdown = (e) => {
      if (!e.isPrimary || output) return;
      const [x, y] = position(e);
      view.setPointerCapture(e.pointerId);
      if (id === "palette") {
        const rgb = Array.from(ctx.getImageData(x, y, 1, 1).data);
        status.textContent = hex(rgb) + "  ·  RGBA (" + rgb.join(", ") + ")";
      } else if (id === "scan") {
        const d = points.map(([a, b]) => Math.hypot(a - x, b - y));
        active = d.indexOf(Math.min(...d));
        points[active] = [x, y];
        paint();
      } else {
        undone=[];
        start = [x, y];
        boxes.push([Math.floor(x), Math.floor(y), 1, 1]);
        paint();
      }
    };
    view.onpointermove = (e) => {
      if (!e.isPrimary || (active < 0 && !start)) return;
      const [x, y] = position(e);
      if (start) {
        const a = Math.floor(Math.min(start[0], x)),
          b = Math.floor(Math.min(start[1], y));
        boxes[boxes.length - 1] = [
          a,
          b,
          Math.ceil(Math.max(start[0], x)) - a + 1,
          Math.ceil(Math.max(start[1], y)) - b + 1,
        ];
      } else points[active] = [x, y];
      paint();
    };
    view.onlostpointercapture = () => {
      start = null;
      active = -1;
    };
  }
  function resetBatch() {
    generation++;
    results.replaceChildren();
    clearUrls();
    status.textContent = "";
    run.disabled = false;
  }
  async function convert() {
    resetBatch();
    const key = generation,
      batchFiles = [];
    run.disabled = true;
    try {
      for (const [i, file] of files.entries()) {
        if (key !== generation) return;
        status.textContent = "Converting " + (i + 1) + " of " + files.length;
        const [c] = await decode(file, +level.value, mode.value === "JPEG");
        const ext = mode.value.toLowerCase(),
          blob = await png(c, "image/" + ext, +quality.value / 100);
        if (key !== generation) return;
        const name =
          i + 1 + "-" + file.name.replace(/\.[^.]+$/, "") + "." + ext;
        const a = document.createElement("a");
        batchFiles.push({ name, blob });
        a.download = name;
        a.href = href(blob);
        a.textContent =
          name +
          " · " +
          c.width +
          " × " +
          c.height +
          " · " +
          Math.ceil(blob.size / 1024) +
          " KB";
        a.style.cssText = "width:100%;text-decoration:underline";
        results.append(a);
      }
      if (batchFiles.length > 1)
        button(
          results,
          "Download all as ZIP",
          async () => {
            const blob = await zip(batchFiles);
            if (key === generation) download(blob, "media-workbench-images.zip");
          },
          true,
        );
      status.textContent = "Ready. Select a file to save it.";
    } finally {
      if (key === generation) run.disabled = false;
    }
  }
  let redo, undone=[], adjust, padding, softFilter, level, soft, tint, context, mode, quality, edit, run, undo, save;
  if (id === "ink") {
    adjust = field("Paper", ["Original", "Correct shadows"], "Original", render);
    level = field("Cutoff", [1, 255], 180, render);
    soft = field("Softness", [1, 150], 42, render);
    tint = field("Ink", ["Original", "Black", "Blue"], "Original", render);
    button(controls,"Auto contrast",()=>{
      const data=pixels(original);
      if(adjust.value==="Correct shadows")correctPaper(data);
      level.value=inkLevel(data.data);
      level.oninput();
    });
    const backdrop=field("Backdrop",["Checkerboard","White","Dark"],"Checkerboard",()=>{
      view.style.background=backdrop.value==="Dark"?"#26262b":backdrop.value==="White"?"white":"repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/20px 20px";
    });
    $("[data-note]").textContent="The preview backdrop stays out of the transparent PNG.";
    view.style.background =
      "repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/20px 20px";
  } else if (pair) {
    softFilter = field("Comparison", ["Exact pixels", "Smooth noise"], "Exact pixels", render);
    level = field("Threshold", [0, 255], 20, render);
    context = field(
      "Background",
      ["Faded image", "Black"],
      "Faded image",
      render,
    );
    button(controls, "First", () => draw());
    button(controls, "Second", () => draw(other));
    button(controls, "Difference", render);
    const wipe=field("Split view (%)",[0,100],50,()=>{
      draw();
      const cut=Math.round(view.width*Number(wipe.value)/100);
      if(cut<view.width)ctx.drawImage(other,cut,0,view.width-cut,view.height,cut,0,view.width-cut,view.height);
      ctx.fillStyle="#0071e3";
      ctx.fillRect(cut,0,Math.max(1,view.width/330),view.height);
    });
    $("[data-note]").textContent="Slide to compare the originals. PNG export always saves the difference map.";
  } else if (id === "palette") {
    level = field("Colors", [2, 20], 6, swatches);
    button(
      actions,
      "Download CSS",
      () =>
        download(
          new Blob([
            ":root {\n" +
              saved
                .map((s, i) => "  --color-" + (i + 1) + ": " + s.hex + ";")
                .join("\n") +
              "\n}",
          ]),
          "palette.css",
        ),
      true,
    );
    button(actions, "Download JSON", () =>
      download(new Blob([JSON.stringify(saved, null, 2)]), "palette.json"),
    );
  } else if (batch) {
    level = field("Longest edge (px)", [100, 4096, 1], 1600, resetBatch);
    mode = field("Format", ["JPEG", "WebP", "PNG"], "JPEG", () => {
      quality.disabled = mode.value === "PNG";
      resetBatch();
    });
    quality = field("Quality (%)", [5, 100], 92, resetBatch);
    run = button(controls, "Convert images", convert, true);
    view.hidden = true;
    view.style.display = "none";
  } else if (id === "scan") {
    mode = field(
      "Output",
      ["Color", "Correct shadows", "Grayscale", "Black and white"],
      "Color",
      () => {
        level.disabled = mode.value !== "Black and white";
        if (output) scan();
      },
    );
    level = field("Threshold", [1, 255], 150, () => {
      if (output) scan();
    });
    level.disabled = true;
    button(controls,"Find page",()=>{
      const found=paperQuad(pixels(original));
      if(!found)throw Error("No clear page boundary. Adjust the four blue corners by hand.");
      points=found;editScan();
    });
    button(controls, "Preview scan", scan, true);
    edit = button(controls, "Edit corners", editScan);
  } else if (id === "redact") {
    padding = field("Safety margin (px)", [0, 50], 4, paint);
    undo = button(controls, "Undo box", () => {
      undone.push(boxes.pop());
      paint();
    });
    redo = button(controls,"Redo box",()=>{boxes.push(undone.pop());paint();});
    button(controls, "Clear boxes", () => {
      undone.push(...boxes.slice().reverse());
      boxes = [];
      paint();
    });
  }
  if (!batch && id !== "palette")
    save = button(
      actions,
      "Download PNG",
      async () => {
        if (pair) render();
        download(await png(view), "media-workbench-" + id + ".png");
      },
      true,
    );

  async function load(list, second = false, sample = false) {
    if (!list.length) return;
    const key = ++generation;
    tools.hidden = true;
    status.textContent = "Reading images…";
    info.textContent = "";
    boxes = []; undone=[];
    start = null;
    active = -1;
    output = false;
    try {
      if (list.length > (batch ? 30 : pair ? 2 : 1))
        throw Error(
          "Choose up to " + (batch ? 30 : pair ? 2 : 1) + " file(s).",
        );
      files =
        pair && list.length === 1
          ? second
            ? [files[0], list[0]]
            : [list[0], files[1]]
          : list;
      info.textContent = files
        .map((f) => f?.name || "Choose image")
        .join("  ·  ");
      if (pair && (!files[0] || !files[1])) {
        status.textContent = "Choose the other image to compare.";
        return;
      }
      if (batch) {
        resetBatch();
        status.textContent =
          files.length + " selected. Choose your settings and convert.";
        tools.hidden = false;
        return;
      }
      const [first, scaled, w, h] = await decode(
        files[0],
        pair ? 3000 : 4096,
        id !== "palette" && id !== "ink",
      );
      if (key !== generation) return;
      original = first;
      if (pair) {
        const [secondCanvas, , w2, h2] = await decode(files[1], 3000);
        if (key !== generation) return;
        if (w !== w2 || h !== h2)
          throw Error(
            "Dimensions differ (" +
              w +
              " × " +
              h +
              " and " +
              w2 +
              " × " +
              h2 +
              "). Choose matching images.",
          );
        other = secondCanvas;
      }
      info.textContent +=
        "  ·  " +
        (scaled ? "Scaled to " : "") +
        original.width +
        " × " +
        original.height +
        " px";
      status.textContent = "";
      tools.hidden = false;
      draw();
      if (pair || id === "ink") render();
      if (id === "palette") swatches();
      if (id === "redact") paint();
      if (id === "scan") {
        points = paperQuad(pixels(original)) ?? (sample
          ? [
              [126, 37],
              [946, 103],
              [874, 583],
              [54, 517],
            ]
          : [
              [0.1, 0.1],
              [0.9, 0.1],
              [0.9, 0.9],
              [0.1, 0.9],
            ].map(([x, y]) => [x * original.width, y * original.height]));
        editScan();
      }
    } catch (e) {
      if (key === generation) error(e);
    }
  }
  let second = false;
  $("[data-load]").onclick = () => {
    second = false;
    fileInput.click();
  };
  if (pair)
    $("[data-next]").onclick = () => {
      second = true;
      fileInput.click();
    };
  fileInput.onchange = () => {
    load(Array.from(fileInput.files), second);
    fileInput.value = "";
  };
  $("[data-example]").onclick = async () => {
    const key = ++generation;
    try {
      const samples = await Promise.all(
        (pair ? [false, true] : [false]).map((next) => example(id, next)),
      );
      if (key === generation) load(samples, false, true);
    } catch (e) {
      error(e);
    }
  };
  root.ondragover = (e) => e.preventDefault();
  root.ondrop = (e) => {
    e.preventDefault();
    load(Array.from(e.dataTransfer.files), pair && files[0] && !files[1]);
  };
  function paste(e) {
    const incoming = Array.from(e.clipboardData?.files || []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (
      !incoming.length ||
      e.target.matches("input[type=number],input[type=text],textarea")
    )
      return;
    e.preventDefault();
    load(incoming, pair && files[0] && !files[1]);
  }
  document.addEventListener("paste", paste);
  return () => {
    document.removeEventListener("paste", paste);
    generation++;
    clearUrls();
    root.ondrop = root.ondragover = null;
  };
}

// Store encoded images without recompression. The UI limits each archive to 30 files.
const checksumTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let b = 0; b < 8; b++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
export async function zip(entries) {
  const files = [],
    directory = [];
  let offset = 0,
    directoryBytes = 0;
  for (const { name, blob } of entries) {
    const filename = new TextEncoder().encode(name.replace(/[\\/]/g, "_"));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++)
      crc = checksumTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x800, true); // UTF-8
    local.setUint16(12, 33, true); // 1980-01-01
    local.setUint32(14, crc ^ 0xffffffff, true);
    local.setUint32(18, blob.size, true);
    local.setUint32(22, blob.size, true);
    local.setUint16(26, filename.length, true);
    files.push(local, filename, blob);
    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true);
    header.setUint16(4, 20, true);
    new Uint8Array(header.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
    header.setUint32(42, offset, true);
    directory.push(header, filename);
    offset += local.byteLength + filename.length + blob.size;
    directoryBytes += header.byteLength + filename.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directoryBytes, true);
  end.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end], { type: "application/zip" });
}

// Estimate slowly changing illumination with a summed-area luminance table.
export function correctPaper({data, width:w, height:h}) {
  const step = w+1;
  const sum = new Float64Array(step*(h+1));
  const radius = Math.max(8, Math.round(Math.min(w,h)/24));
  for (let y=0;y<h;y++) {
    let row=0;
    for (let x=0;x<w;x++) {
      row += gray(data,4*(y*w+x));
      sum[(y+1)*step+x+1] = sum[y*step+x+1]+row;
    }
  }
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const l=Math.max(0,x-radius), r=Math.min(w,x+radius+1);
    const t=Math.max(0,y-radius), b=Math.min(h,y+radius+1);
    const bg=(sum[b*step+r]-sum[t*step+r]-sum[b*step+l]+sum[t*step+l])/((r-l)*(b-t));
    const gain=252/Math.max(80,bg);
    for(let k=0;k<3;k++) data[4*(y*w+x)+k]*=gain;
  }
}
export function smoothImage({data,width:w,height:h}) {
  const original=data.slice();
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    for(let k=0;k<3;k++) {
      const i=(y*w+x)*4+k;
      data[i]=(4*original[i]+original[i-4]+original[i+4]+original[i-4*w]+original[i+4*w])/8;
    }
  }
}

// Otsu separation with a small soft edge for anti-aliased writing.
export function inkLevel(p){
  const hist=new Uint32Array(256);
  let total=0, n=0;
  for(let i=0;i<p.length;i+=4)if(p[i+3]>128){
    const v=Math.round(gray(p,i));hist[v]++;total+=v;n++;
  }
  let score=0,threshold=180,count=0,sum=0;
  for(let i=0;i<255;i++){
    count+=hist[i];sum+=hist[i]*i;
    if(!count||count===n)continue;
    const a=sum/count,b=(total-sum)/(n-count);
    const separation=count*(n-count)*(a-b)**2;
    if(separation>score){score=separation;threshold=Math.round(.4*a+.6*b);}
  }
  return threshold;
}

// Segment light paper at thumbnail scale. Use only the largest connected
// component, and fall back to manual corners for cropped or low-contrast pages.
export function paperQuad({data,width:w,height:h}){
  const stride=Math.max(1,Math.ceil(Math.max(w,h)/520));
  const W=Math.ceil(w/stride),H=Math.ceil(h/stride);
  const mask=new Uint8Array(W*H),queue=new Int32Array(W*H);
  const threshold=Math.max(112,inkLevel(data));
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)mask[y*W+x]=gray(data,4*stride*(y*w+x))>threshold;
  let best=W*H*.14,quad=null;
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    mask[i]=0;queue[0]=i;
    const ext=[Infinity,Infinity,Infinity,Infinity],corners=[];
    let size=1;
    for(let k=0;k<size;k++){
      const j=queue[k], x=j%W,y=(j/W)|0;
      const scores=[x+y,y-x,-x-y,x-y];
      for(let q=0;q<4;q++)if(scores[q]<ext[q]){
        ext[q]=scores[q];corners[q]=[x*stride,y*stride];
      }
      if(x&&mask[j-1]){mask[j-1]=0;queue[size++]=j-1;}
      if(x<W-1&&mask[j+1]){mask[j+1]=0;queue[size++]=j+1;}
      if(mask[j-W]){mask[j-W]=0;queue[size++]=j-W;}
      if(mask[j+W]){mask[j+W]=0;queue[size++]=j+W;}
    }
    if(size<best||size>W*H*.97)continue;
    if(corners.some(([x,y])=>x<1||y<1||x>=w-stride||y>=h-stride))continue;
    const area=corners.reduce((v,[x,y],k)=>v+x*corners[(k+1)%4][1]-y*corners[(k+1)%4][0],0)/2;
    if(area<.13*w*h || size*stride*stride<.45*area)continue;
    best=size;quad=corners;
  }
  return quad;
}
