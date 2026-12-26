import { canvas, seek, download } from "./media.js";

// Channel-wise median over an odd stack. Reusing one scratch buffer avoids
// allocating an array for every channel of every pixel.
export function median(frames, out, start = 0, end = out.length) {
  if (!frames.length || frames.length % 2 === 0)
    throw new Error("Use an odd number of frames.");
  const scratch = new Uint8Array(frames.length);
  for (let i = start; i < end; i++) {
    if (i % 4 === 3) {
      out[i] = 255;
      continue;
    }
    for (let j = 0; j < frames.length; j++) {
      const channel = frames[j][i];
      let k = j;
      while (k && scratch[k - 1] > channel) {
        scratch[k] = scratch[k - 1];
        k--;
      }
      scratch[k] = channel;
    }
    out[i] = scratch[scratch.length >> 1];
  }
}

export function lighten(out, incoming) {
  for (let i = 0; i < out.length; i++) {
    if (incoming[i] > out[i]) out[i] = incoming[i];
  }
}

// Histogram overlap is insensitive to where colors occur in a scene.
export function histogram(rgba) {
  const bins = new Float64Array(512);
  for (let i = 0; i < rgba.length; i += 4) {
    const bin =
      ((rgba[i] >> 5) << 6) | ((rgba[i + 1] >> 5) << 3) | (rgba[i + 2] >> 5);
    bins[bin]++;
  }
  for (let i = 0; i < bins.length; i++) bins[i] /= rgba.length / 4;
  return bins;
}

export function distance(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return Math.min(1, d / 2);
}

export function slit(frame, width, x, output, outputWidth, column, repeat) {
  const source = Math.round((width - 1) * x);
  for (let y = 0; y < frame.length / (4 * width); y++) {
    const pos = (y * width + source) * 4;
    const dest = (y * outputWidth + column * repeat) * 4;
    for (let dx = 0; dx < repeat; dx++)
      for (let c = 0; c < 4; c++) {
        output[dest + dx * 4 + c] = frame[pos + c];
      }
  }
}

// Pick a complete observed RGB triple nearest to the marginal medians. This
// avoids inventing an intermediate hue when objects overlap in a pixel.
export function observedMedian(frames, out, start = 0, end = out.length) {
  median(frames, out, start, end);
  for (let i = start; i < end; i += 4) {
    let best = Infinity, source;
    for (let j = 0; j < frames.length; j++) {
      const p = frames[j];
      const d = Math.abs(p[i]-out[i]) + Math.abs(p[i+1]-out[i+1]) + Math.abs(p[i+2]-out[i+2]);
      if (d < best) {
        best = d;
        source = p;
        if (best === 0) break;
      }
    }
    out[i] = source[i];
    out[i+1] = source[i+1];
    out[i+2] = source[i+2];
  }
}

// Preserve the hue of the brightest observed pixel. Use the opening
// frame as a base and ignore dim fluctuations under the chosen floor.
export function peakLight(out, incoming, floor = 0) {
  for (let i = 0; i < out.length; i += 4) {
    const peak = Math.max(incoming[i], incoming[i+1], incoming[i+2]);
    if (peak < floor) continue;
    const energy = incoming[i] * 3 + incoming[i+1] * 5 + incoming[i+2] * 2;
    if (energy <= out[i] * 3 + out[i+1] * 5 + out[i+2] * 2) continue;
    out[i] = incoming[i];
    out[i+1] = incoming[i+1];
    out[i+2] = incoming[i+2];
    out[i+3] = 255;
  }
}

// A grid of local color histograms also detects edits between shots with
// similar overall palettes but different layouts. Average over all pixels.
export function spatialHistogram(rgba, width) {
  const bins = new Float64Array(4 * 3 * 512);
  const height = rgba.length / (4 * width);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y * 3 / height) * 4;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const bin = ((rgba[i] >> 5) << 6) | ((rgba[i+1] >> 5) << 3) | (rgba[i+2] >> 5);
      bins[(row + Math.floor(x * 4 / width)) * 512 + bin]++;
    }
  }
  for (let i = 0; i < bins.length; i++) bins[i] /= width * height;
  return bins;
}

// Only suppress an isolated excursion if both surrounding shots match.
export function isFlash(before, current, after, threshold) {
  return distance(before,current) >= threshold &&
    distance(current,after) >= threshold &&
    distance(before,after) < threshold * 0.45;
}

export function sampleTime(a, b, n, fraction) {
  const index = Math.min(n - 1, Math.max(0, Math.floor(fraction * n)));
  return a + index * (b - a) / n;
}

const modes = {
  clean: {
    guide:
      "Choose a steady shot with a clear background in most frames. People who stay in place will remain.",
    action: "Rebuild background",
    count: 11,
    max: 21,
    size: 1440,
  },
  light: {
    guide:
      "Use a fixed view of moving lights. Raise the brightness floor to exclude dim objects. More samples make trails smoother.",
    action: "Blend light",
    count: 90,
    max: 360,
    size: 1920,
  },
  finish: {
    guide:
      "Place the line where objects cross. Read the result from left to right to compare approximate crossing times.",
    action: "Build photo finish",
    count: 160,
    max: 600,
    size: 1080,
  },
  cuts: {
    guide:
      "Review possible edits by comparing color and layout across frames. Lower the threshold to find smaller changes.",
    action: "Find cuts",
    count: 60,
    max: 600,
    size: 480,
  },
};

function sampleFrame(c, t, mode) {
  const ctx = c.getContext("2d");
  ctx.save();
  ctx.scale(c.width / 720, c.height / 400);
  const phase = mode === "cuts" ? Math.min(3, Math.floor(t / 2)) : 0;
  ctx.fillStyle = ["#162749", "#e29a73", "#568eb0", "#493777"][phase];
  ctx.fillRect(0, 0, 720, 400);
  ctx.fillStyle = "#ffdf9a";
  ctx.beginPath();
  ctx.arc(540 - 90 * phase, 68, 32, 0, 2 * Math.PI);
  ctx.fill();
  for (let i = 0; i < 15; i++) {
    const h = 100 + ((i * 43 + phase * 21) % 110);
    ctx.fillStyle = ["#25385e", "#644558", "#33516c", "#251d42"][phase];
    ctx.fillRect(i * 50, 285 - h, 47, h);
    ctx.fillStyle = "#f6c378";
    for (let y = 300 - h; y < 256; y += 18)
      for (let x = 7; x < 42; x += 14) {
        if ((x + y) % 3) ctx.fillRect(i * 50 + x, y, 6, 6);
      }
  }
  ctx.fillStyle = "#0d1930";
  ctx.fillRect(0, 285, 720, 115);
  ctx.fillStyle = "#adbacc";
  for (let x = 0; x < 720; x += 55) ctx.fillRect(x, 333, 30, 2);
  for (let j = 0; j < 2; j++) {
    const x = t * (j ? 118 : 95) - (mode === "clean" ? -40 : 80),
      y = 270 + j * 65;
    ctx.fillStyle = j ? "#ff735c" : "#47dcc1";
    ctx.fillRect(x, y, 92, 25);
    ctx.fillRect(x + 13, y - 17, 50, 17);
    ctx.fillStyle = "#15233b";
    ctx.fillRect(x + 18, y - 13, 40, 13);
    for (const dx of [18, 72]) {
      ctx.beginPath();
      ctx.arc(x + dx, y + 24, 10, 0, Math.PI * 2);
      ctx.fillStyle = "#03071b";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + dx, y + 24, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#bacce1";
      ctx.fill();
    }
    ctx.fillStyle = "#fffaac";
    ctx.fillRect(x + 83, y + 5, 11, 7);
  }
  ctx.restore();
}

function contactSheet(shots, w, h) {
  const cols = Math.ceil(Math.sqrt(shots.length));
  const out = canvas(cols * w, Math.ceil(shots.length / cols) * (h + 26));
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#15213a";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.font = "14px monospace";
  ctx.fillStyle = "#fff";
  shots.forEach(({ pixels, t, score }, i) => {
    const x = (i % cols) * w,
      y = Math.floor(i / cols) * (h + 26);
    ctx.putImageData(pixels, x, y);
    ctx.fillText(
      t.toFixed(3) + "s · " + (i ? Math.round(score * 100) + "%" : "Start"),
      x + 6,
      y + h + 18,
      Math.max(1, w - 12),
    );
  });
  return out;
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
export function temporal(id, root) {
  const { guide, action, count, max, size } = modes[id];
  const finish = id === "finish",
    cuts = id === "cuts",
    clean = id === "clean";
  if (!document.querySelector("link[data-temporal-styles]")) {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("./temporal-workspace.css", import.meta.url).href;
    sheet.dataset.temporalStyles = "";
    document.head.append(sheet);
  }
  root.innerHTML = `
    <div class="temporal-workspace">
      <div class="panel" data-drop>
        <input hidden type="file" accept="video/*">
        <div class="row"><button class="primary" data-pick>Choose video</button>
        <button data-example>Try example</button></div>
        <p>Drop a video here or choose an MP4 or WebM file.</p>
      </div>
      <p data-status role="status"></p>
      <p data-guide>${guide}</p>
      <section hidden>
        <div class="temporal-layout">
          <div class="temporal-media">
            <div data-source></div>
            ${finish ? '<p>Drag the red line onto the crossing point, or use the slider.</p>' : ""}
            <div class="temporal-time">
              <label>Start (s) <input data-start type="number" min="0" step="0.001"></label>
              <label>End (s) <input data-end type="number" min="0" step="0.001"></label>
            </div>
            <div class="row temporal-presets">
              <button data-in>Set start here</button><button data-out>Set end here</button>
              <button data-all>Full range</button>
            </div>
          </div>
          <div class="temporal-options">
            <h3>Processing</h3>
            <label>${clean ? "Samples (odd)" : "Samples"} <input data-count type="number" min="${clean ? 3 : 2}" max="${max}" value="${count}" step="${clean ? 2 : 1}"></label>
            ${clean ? '<label>Color method<select data-method><option value="observed">Preserve real colors</option><option value="median">Channel median</option></select></label>' : ""}
            ${finish || cuts ? `<label>${finish ? "Crossing line" : "Cut threshold"} <output data-level-value></output>
              <input data-level type="range" min="${finish ? 0 : 1}" max="100" step="${finish ? "0.1" : "1"}" value="${finish ? 50 : 45}"></label>` : ""}
            ${finish ? '<label>Column width (px) <input data-width type="number" min="1" max="6" value="4"></label>' : ""}
            ${cuts ? '<label>Ignore brief flashes <input data-flash type="checkbox" checked></label>' : ""}
            ${id === "light" ? '<label>Blend<select data-blend><option value="peak">Preserve light colors</option><option value="channels">Channel maximum</option></select></label><label data-floor-label>Brightness floor <output data-floor-value>90%</output><input data-floor type="range" min="0" max="100" value="90"></label>' : ""}
            <p data-detail></p>
            <button data-run class="primary">${action}</button><button data-stop hidden>Cancel</button>
          </div>
        </div>
        <progress hidden data-bar max="1" value="0" aria-label="Video processing progress"></progress>
        <p data-progress role="status"></p>
        <div data-result></div>
      </section>
    </div>`;
  const $ = (selector) => root.querySelector(selector);
  const drop = $("[data-drop]"),
    input = $("input"),
    source = $("[data-source]");
  const section = $("section"),
    progress = $("[data-progress]"),
    status = $("[data-status]");
  const run = $("[data-run]"),
    stop = $("[data-stop]"),
    result = $("[data-result]");
  const start = $("[data-start]"),
    end = $("[data-end]"),
    level = $("[data-level]");
  let video,
    url,
    controller,
    duration,
    width,
    height,
    generation = 0,
    line,
    scrub;

  function busy(state) {
    run.disabled = state;
    stop.hidden = !state;
    $("[data-bar]").hidden = !state;
    $("[data-bar]").value = 0;
    if (video) video.controls = !state;
  }
  function reset() {
    controller?.abort();
    controller = null;
    busy(false);
    progress.textContent = "";
    result.replaceChildren();
    if (level) $("[data-level-value]").textContent = level.value + "%";
    if (id === "light") {
      $("[data-floor-label]").hidden = $("[data-blend]").value !== "peak";
      $("[data-floor-value]").textContent = $("[data-floor]").value + "%";
    }
    const spacing = (+end.value - +start.value) / +$("[data-count]").value;
    $("[data-detail]").textContent =
      (Number.isFinite(spacing) && spacing > 0 ? (spacing * 1000).toFixed(1) + " ms per sample · " : "") +
      "Up to " + max + " samples at " + size + " px on the long edge.";
    if (line) line.style.left = level.value + "%";
  }
  function cleanup() {
    generation++;
    reset();
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    if (url) URL.revokeObjectURL(url);
    source.replaceChildren();
    video = line = scrub = url = null;
  }
  stop.onclick = reset;
  $("[data-pick]").onclick = () => input.click();
  $("[data-example]").onclick = () => load(null);
  input.onchange = () => {
    const file = input.files[0];
    input.value = "";
    if (file) load(file);
  };
  drop.ondragover = (e) => e.preventDefault();
  drop.ondrop = (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) load(e.dataTransfer.files[0]);
  };
  section.oninput = (e) => {
    if (e.target !== scrub && e.target.closest(".temporal-layout") && e.target.matches("input, select")) reset();
  };
  function setRange(a, b) {
    start.value = a.toFixed(3);
    end.value = b.toFixed(3);
    reset();
  }
  const position = () => (video ? video.currentTime : +scrub.value);
  $("[data-in]").onclick = () => setRange(position(), +end.value);
  $("[data-out]").onclick = () => setRange(+start.value, position());
  $("[data-all]").onclick = () => setRange(0, duration);

  async function load(file) {
    cleanup();
    const ticket = generation;
    status.textContent = "Reading video…";
    section.hidden = true;
    const box = document.createElement("div");
    box.className = "temporal-frame";
    box.style.cssText =
      "width:fit-content;max-width:100%;position:relative;margin:auto";
    source.append(box);
    try {
      if (file) {
        const player = (video = document.createElement("video"));
        box.append(player);
        player.style.cssText =
          "display:block;max-height:380px;max-width:100%;width:auto";
        player.controls = true;
        player.playsInline = true;
        player.preload = "auto";
        url = URL.createObjectURL(file);
        await new Promise((resolve, reject) => {
          const fail = () =>
            reject(new Error("Could not read this video. Try an H.264 MP4."));
          const timer = setTimeout(fail, 15000);
          player.onloadeddata = () => {
            clearTimeout(timer);
            resolve();
          };
          player.onerror = () => {
            clearTimeout(timer);
            fail();
          };
          player.src = url;
        });
        if (generation !== ticket) return;
        duration = player.duration;
        width = player.videoWidth;
        height = player.videoHeight;
        if (!width || !height || !Number.isFinite(duration) || duration <= 0)
          throw new Error(
            "Choose a video with a known duration and a playable video track.",
          );
      } else {
        duration = 8;
        width = 720;
        height = 400;
        const example = canvas(width, height);
        example.style.cssText =
          "display:block;margin:0;max-width:100%;height:auto;max-height:none";
        box.append(example);
        scrub = document.createElement("input");
        scrub.type = "range";
        scrub.min = 0;
        scrub.max = duration;
        scrub.value = 3.8;
        scrub.step = 0.01;
        scrub.style.width = "100%";
        scrub.setAttribute("aria-label", "Example playhead");
        scrub.oninput = () => sampleFrame(example, +scrub.value, id);
        source.append(scrub);
        scrub.oninput();
      }
      if (finish) {
        line = document.createElement("span");
        line.style.cssText =
          "position:absolute;top:0;bottom:0;width:2px;transform:translateX(-1px);background:#ff3655;box-shadow:0 0 3px #000;pointer-events:none";
        box.append(line);
        line.className = "temporal-crossing";
        line.style.pointerEvents = "auto";
        const place = (event) => {
          const rect = box.getBoundingClientRect();
          level.value = String(100 * (event.clientX - rect.left) / rect.width);
          reset();
        };
        line.onpointerdown = (event) => {
          line.setPointerCapture(event.pointerId);
          event.preventDefault();
          place(event);
        };
        line.onpointermove = (event) => {
          if (line.hasPointerCapture(event.pointerId)) place(event);
        };
        if (!file) box.querySelector("canvas").onclick = place;
      }
      status.textContent =
        (file ? file.name : "Example") +
        " · " +
        duration.toFixed(3) +
        " s · " +
        width +
        " × " +
        height;
      section.hidden = false;
      setRange(0, duration);
      if (!file) run.click();
    } catch (err) {
      if (generation === ticket) {
        cleanup();
        status.textContent = err.message;
      }
    }
  }

  function show(c, csv) {
    c.style.cssText +=
      ";max-width:100%;height:auto;max-height:none;display:block";
    const buttons = document.createElement("div");
    buttons.className = "row";
    function add(label, handler) {
      const button = document.createElement("button");
      button.textContent = label;
      button.onclick = handler;
      if (label === "Download PNG") button.className = "primary";
      buttons.append(button);
    }
    add("Download PNG", () =>
      c.toBlob((blob) => {
        if (blob) download(blob, id + ".png");
        else
          progress.textContent =
            "Could not encode the image. Try fewer samples.";
      }),
    );
    if (csv)
      add("Download CSV", () =>
        download(new Blob([csv], { type: "text/csv" }), id + ".csv"),
      );
    const title = document.createElement("h3");
    title.textContent = clean ? "Clean background" : cuts ? "Scene review" :
      finish ? "Crossing timeline" : "Light trails";
    const header = document.createElement("div");
    header.className = "temporal-result-title";
    header.append(title, buttons);
    result.replaceChildren(header, c);
  }

  function jump(t) {
    if (video) {
      video.pause();
      video.currentTime = t;
    } else {
      scrub.value = t;
      scrub.oninput();
    }
  }

  function review(scenes) {
    const list = document.createElement("div");
    list.className = "temporal-scenes";
    list.setAttribute("aria-label", "Jump to a scene");
    for (const [i, scene] of scenes.entries()) {
      const button = document.createElement("button");
      button.textContent = i ? scene.t.toFixed(3) + " s · " +
        Math.round(scene.score * 100) + "% change" : "Opening frame";
      button.setAttribute("aria-pressed", "false");
      button.onclick = () => {
        const active = list.querySelector('[aria-pressed="true"]');
        if (active) active.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        jump(scene.t);
        source.scrollIntoView({block:"nearest"});
      };
      list.append(button);
    }
    result.append(list);
  }

  // Composite the wipe with CSS. The exported canvas never includes the
  // comparison frame, handle or overlay.
  function compare(out, firstFrame) {
    const frame = document.createElement("div");
    frame.className = "temporal-compare";
    const before = canvas(out.width, out.height);
    before.getContext("2d").putImageData(firstFrame, 0, 0);
    before.setAttribute("aria-hidden", "true");
    const marker = document.createElement("i");
    const label = document.createElement("label");
    label.className = "temporal-wipe";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.setAttribute("aria-label", "Reveal the opening frame");
    slider.value = "0";
    slider.oninput = () => {
      before.style.clipPath = "inset(0 " + (100-slider.value) + "% 0 0)";
      marker.style.left = slider.value + "%";
      marker.hidden = +slider.value === 0 || +slider.value === 100;
    };
    slider.oninput();
    label.append("Result", slider, "Original");
    result.append(frame, label);
    frame.append(out, before, marker);
  }

  async function process(signal) {
    const a = start.valueAsNumber,
      b = Math.min(duration, end.valueAsNumber);
    const n = $("[data-count]").valueAsNumber;
    const fraction = level ? +level.value / 100 : 0;
    const repeat = finish ? $("[data-width]").valueAsNumber : 1;
    if (!(a >= 0 && b > a) || end.valueAsNumber > duration + 0.001)
      throw new Error("Choose a start before the end, both within the video.");
    if (
      !Number.isInteger(n) ||
      n < (clean ? 3 : 2) ||
      n > max ||
      (clean && n % 2 === 0)
    ) {
      throw new Error(
        "Choose " +
          (clean ? "an odd number from 3" : "a whole number from 2") +
          " to " +
          max +
          ".",
      );
    }
    if (!Number.isInteger(repeat) || repeat < 1 || repeat > 6)
      throw new Error("Column width must be a whole number from 1 to 6.");
    const factor = Math.min(1, size / Math.max(width, height));
    const w = Math.max(1, Math.round(width * factor)),
      h = Math.max(1, Math.round(height * factor));
    const c = canvas(w, h),
      context = c.getContext("2d", { willReadFrequently: true });
    const out = canvas(finish ? n * repeat : w, h),
      output = out.getContext("2d");
    const image = output.createImageData(out.width, h);
    const frames = [],
      shots = [],
      rows = ["sample_time_s,color_distance,scene_cut"];
    const scenes = [];
    const soften = cuts && $("[data-flash]").checked;
    const preserve = id === "light" && $("[data-blend]").value === "peak";
    const floor = preserve ? Math.round(255 * +$("[data-floor]").value / 100) : 0;
    const solve = clean && $("[data-method]").value === "observed" ? observedMedian : median;
    let before, previous, opening, skipNext = false;

    function recordCut(next) {
      if (!previous) return;
      const { t, score, pixels } = previous;
      const flash = !skipNext && soften && before && next &&
        isFlash(before, previous.hist, next, fraction);
      const changed = score >= fraction && !flash && !skipNext;
      skipNext = !!flash;
      if (changed || !scenes.length) {
        if (shots.length < 24) shots.push({pixels, t, score});
        scenes.push({t, score});
      }
      rows.push([t.toFixed(6), score.toFixed(6), Number(changed)].join(","));
      before = previous.hist;
    }
    video?.pause();
    for (let i = 0; i < n; i++) {
      const t = a + (i * (b - a)) / n;
      progress.textContent = "Sampling " + (i + 1) + " of " + n + "…";
      $("[data-bar]").value = (i + 1) / n * (clean ? 0.7 : 1);
      if (video) await seek(video, t, signal);
      if (i % 6 === 0) await wait();
      if (signal.aborted) return;
      if (video) context.drawImage(video, 0, 0, w, h);
      else sampleFrame(c, t, id);
      const pixels = context.getImageData(0, 0, w, h);
      if (i === 0 && !finish && !cuts) opening = pixels;
      if (clean) frames.push(pixels.data);
      else if (finish)
        slit(pixels.data, w, fraction, image.data, out.width, i, repeat);
      else if (cuts) {
        const hist = spatialHistogram(pixels.data, w);
        const score = previous ? distance(previous.hist, hist) : 0;
        recordCut(hist);
        previous = {hist, pixels, t, score};
      } else if (i === 0) image.data.set(pixels.data);
      else if (preserve) peakLight(image.data, pixels.data, floor);
      else lighten(image.data, pixels.data);
    }
    const interval = ((b - a) / n).toFixed(4);
    if (cuts) {
      recordCut(null);
      const changes = scenes.length - 1;
      progress.textContent = changes + (changes === 1 ? " possible cut" : " possible cuts") +
        " · " + interval + " s between samples. " +
        (scenes.length > 24 ? "The sheet shows the first 24 scenes. " : "") +
        "Select a timestamp to check the source. The CSV includes every sample.";
      show(contactSheet(shots, w, h), rows.join("\n"));
      review(scenes);
      return;
    }
    if (clean) {
      const step = 64 * w * 4;
      for (let i = 0; i < image.data.length; i += step) {
        progress.textContent =
          "Rebuilding background · " +
          Math.round((i / image.data.length) * 100) +
          "%";
        await wait();
        if (signal.aborted) return;
        $("[data-bar]").value = 0.7 + 0.3 * i / image.data.length;
        solve(frames, image.data, i, Math.min(i + step, image.data.length));
      }
    }
    output.putImageData(image, 0, 0);
    progress.textContent =
      out.width +
      " × " +
      h +
      " px · " +
      n +
      " samples · " +
      interval +
      " s spacing.";
    if (finish) {
      const prompt = progress.textContent;
      let anchor = null;
      progress.textContent += " Select two columns to measure elapsed time.";
      out.style.cursor = "crosshair";
      out.onclick = (e) => {
        const rect = out.getBoundingClientRect();
        const t = sampleTime(a, b, n, (e.clientX-rect.left) / rect.width);
        jump(t);
        if (anchor === null) {
          anchor = t;
          progress.textContent = prompt + " First crossing at " + t.toFixed(4) +
            " s. Select a second column.";
        } else {
          progress.textContent = prompt + " " + anchor.toFixed(4) + " s and " +
            t.toFixed(4) + " s · " + Math.abs(t-anchor).toFixed(4) +
            " s apart. Select another pair to measure again.";
          anchor = null;
        }
      };
    }
    show(out, finish ? ["first_column,last_column,time_s", ...Array.from({length:n},(_,i) =>
      [i*repeat,(i+1)*repeat-1,(a+i*(b-a)/n).toFixed(6)].join(","))].join("\n") : null);
    if (!finish) compare(out, opening);
  }

  run.onclick = async () => {
    reset();
    const own = (controller = new AbortController());
    busy(true);
    try {
      await process(own.signal);
    } catch (err) {
      if (!own.signal.aborted) progress.textContent = err.message;
    } finally {
      if (controller === own) {
        controller = null;
        busy(false);
      }
    }
  };
  return cleanup;
}
