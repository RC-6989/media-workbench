// One flood-fill queue per run. Measuring separate components avoids drawing
// an imaginary point between two different objects of the same color.
export function segmenter(width, height) {
  const mask = new Uint8Array(width * height);
  const queue = new Uint32Array(mask.length);
  return (pixels, color, tolerance, minimum = 5) => {
    const [r, g, b] = color,
      cutoff = tolerance * tolerance;
    for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
      const dr = pixels[i] - r,
        dg = pixels[i + 1] - g,
        db = pixels[i + 2] - b;
      mask[p] = dr * dr + dg * dg + db * db <= cutoff && pixels[i + 3] > 128;
    }
    const candidates = [];
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p]) continue;
      mask[p] = 0;
      queue[0] = p;
      let n = 1,
        sx = 0,
        sy = 0;
      for (let head = 0; head < n; head++) {
        const k = queue[head],
          x = k % width,
          y = Math.floor(k / width);
        sx += x;
        sy += y;
        if (x > 0 && mask[k - 1]) {
          mask[k - 1] = 0;
          queue[n++] = k - 1;
        }
        if (x + 1 < width && mask[k + 1]) {
          mask[k + 1] = 0;
          queue[n++] = k + 1;
        }
        if (mask[k - width]) {
          mask[k - width] = 0;
          queue[n++] = k - width;
        }
        if (mask[k + width]) {
          mask[k + width] = 0;
          queue[n++] = k + width;
        }
      }
      if (n >= minimum && n < mask.length * 0.12)
        candidates.push({ x: sx / n, y: sy / n, area: n });
    }
    return candidates;
  };
}

// Predict one step ahead, discount abrupt size changes and reject near ties.
export function tracker(diagonal) {
  let previous = null,
    vx = 0,
    vy = 0,
    missed = 0;
  return (candidates) => {
    const scored = [];
    for (const p of candidates) {
      let score = 1 / Math.sqrt(p.area);
      if (previous) {
        const step = Math.hypot(p.x - previous.x, p.y - previous.y);
        const gate = diagonal * 0.105 * (1 + missed * 0.5);
        if (step > gate) continue;
        const delta = Math.hypot(p.x - previous.x - vx, p.y - previous.y - vy);
        score =
          delta / gate + 0.22 * Math.abs(Math.log(p.area / previous.area));
      }
      scored.push({ p, score });
    }
    scored.sort((a, b) => a.score - b.score);
    const tie =
      scored.length > 1 &&
      (previous
        ? scored[1].score - scored[0].score < 0.09
        : scored[1].score < scored[0].score * 1.25);
    if (tie || !scored.length) {
      if (++missed >= 3) previous = null;
      vx = vy = 0;
      return {
        point: null,
        reason: tie ? "ambiguous" : candidates.length ? "jump" : "missing",
      };
    }
    const point = scored[0].p;
    if (previous && !missed) {
      vx = 0.7 * (point.x - previous.x) + 0.3 * vx;
      vy = 0.7 * (point.y - previous.y) + 0.3 * vy;
    }
    previous = point;
    missed = 0;
    return { point, reason: "tracked" };
  };
}

export function strokes(records, radius, flipX = false, flipY = false) {
  const groups = [];
  let segment = null;
  for (const { point } of records) {
    if (!point) {
      segment = null;
      continue;
    }
    if (!segment) {
      segment = [];
      groups.push(segment);
    }
    segment.push(point);
  }
  return groups
    .filter((g) => g.length >= 2)
    .map((group) =>
      group.map((point, i) => {
        let x = 0,
          y = 0,
          w = 0;
        const window = Math.min(radius, i, group.length - i - 1);
        for (let k = -window; k <= window; k++) {
          const weight = window + 1 - Math.abs(k);
          x += group[i + k].x * weight;
          y += group[i + k].y * weight;
          w += weight;
        }
        return [(x / w) * (flipX ? -1 : 1), (y / w) * (flipY ? -1 : 1)];
      }),
    );
}

function waitForFrame(video, t, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  if (
    video.readyState >= 2 &&
    Math.abs(t - video.currentTime) < 1e-5 &&
    !video.seeking
  )
    return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 12000);
    function clear() {
      clearTimeout(timer);
      video.removeEventListener("seeked", success);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
    }
    function success() {
      clear();
      resolve();
    }
    function fail() {
      clear();
      reject(
        new Error(
          "Could not read a frame. Shorten the clip or choose a browser-playable video.",
        ),
      );
    }
    signal.addEventListener("abort", fail);
    video.addEventListener("seeked", success);
    video.addEventListener("error", fail);
    video.currentTime = t;
  });
}

const samples = {
  hello:
    "M50 222 C120 188 241 44 169 64 C136 77 107 212 92 263 C129 171 189 133 165 212 C134 298 210 248 248 199 C285 144 201 165 202 222 C204 347 410 39 338 62 C302 71 279 182 276 226 C275 352 493 36 415 60 C388 68 358 174 354 220 C350 307 436 236 475 174 C419 167 389 271 439 266 C491 263 514 171 473 175 C444 181 499 242 584 173",
  wave: "M50 180 Q105 32 160 180 T270 180 T380 180 T490 180 T600 180",
  spiral:
    "M320 180 C320 157 359 159 359 190 C358 245 270 241 267 179 C263 94 403 85 406 185 C410 321 190 333 185 177 C182 -21 477 -20 482 183",
};
function makeSample(shape) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", samples[shape]);
  const length = path.getTotalLength();
  return (ctx, t) => {
    ctx.fillStyle = "#f7f7f3";
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = "#d3d8dc";
    for (let y = 0; y < 360; y += 18)
      for (let x = 0; x < 640; x += 18) ctx.fillRect(x, y, 2, 2);
    const { x, y } = path.getPointAtLength((length * t) / 3);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.62);
    ctx.fillStyle = "#1c2a48";
    ctx.fillRect(-11, -350, 22, 347);
    ctx.fillStyle = "#4e607d";
    ctx.fillRect(-8, -350, 5, 332);
    ctx.fillStyle = "#fb305c";
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
}

export function pen(id, root) {
  root.innerHTML = `
    <p>Use a fixed camera and a bright, round marker near the pen tip. Keep the marker visible, with no matching colors in the background. Trace one continuous stroke at a time.</p>
    <div class="panel">
      <div class="row"><button class="primary" data-open>Choose video</button>
      <input type=file accept="video/*" hidden>
      <button data-demo>Try sample</button><label>Sample path <select data-shape><option value=hello>Cursive hello</option><option value=spiral>Spiral</option><option value=wave>Wave</option></select></label></div>
      <p>Drop a video here. MP4 and WebM support depends on your browser.</p>
      <div data-file style="overflow-wrap:anywhere"></div>
    </div>
    <p role=status></p>
    <div data-controls hidden>
      <p>Scrub to a clear frame and click the colored tip to sample its color. Set the time range to exclude pen lifts.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:18px">
        <div><h3>Source</h3>
          <canvas aria-label="Source frame. Click to select marker color." data-source style="width:100%;cursor:crosshair"></canvas>
          <div class="row"><button data-play>Play</button><input aria-label="Source time" type=range data-time min="0" step=".001" value=0 style="min-width:90px;flex:1"><output data-second></output></div>
        </div>
        <div><h3>Pen path</h3>
          <div style="position:relative;margin:14px 0">
            <canvas data-trace width=800 height=450 aria-label="Reconstructed pen path" style="width:100%;margin:0;background:white;border:1px solid #d9dee8"></canvas>
            <span data-cursor hidden style="position:absolute;pointer-events:none;transform:translate(-50%,-50%);width:14px;height:14px;background:#fb305c;border-radius:50%;border:2px solid white;box-shadow:0 0 0 1px #0003"></span>
          </div>
          <p data-quality></p>
        </div>
      </div>
      <div class=row>
        <label>Marker <input type=color data-color value="#fb305c"></label>
        <label>Tolerance <input type=range data-tol min=5 max=180 value=64> <output data-limit>64</output></label>
        <label>Min. area (px) <input data-area type=number value=5 min=1 max=2000></label>
      </div>
      <div class=row>
        <label>Start (s) <input data-start type=number value=0 min=0 step=".01"></label>
        <label>End (s) <input data-end type=number min=0 step=".01"></label>
        <label>Samples/s <select data-fps><option>12</option><option>24</option><option selected>30</option><option>60</option></select></label>
        <button class=primary data-run>Trace pen</button>
        <button data-stop disabled>Stop</button>
      </div>
      <progress data-progress hidden style="width:100%"></progress>
      <p data-log role=status></p>
      <div data-post hidden>
        <div class=row>
          <label>Smoothing <input data-smooth type=range min=0 max=6 value=1> <output data-radius>1</output></label>
          <label>Width <input data-size type=range min=2 max=50 value=12> <output data-width>12</output></label>
          <label><input data-x type=checkbox> Flip horizontally</label>
          <label><input data-y type=checkbox> Invert vertically</label>
        </div>
        <details><summary>Remove a section of the path</summary>
          <p>Use the source slider to find the start and end of a pen lift or a tracking error. Removed samples become gaps in the trace and are marked in the CSV.</p>
          <div class=row>
            <button data-a>Mark start</button><output data-from></output>
            <button data-b>Mark end</button><output data-until></output>
            <button data-remove>Remove section</button><button data-undo disabled>Undo removal</button>
          </div><p data-warning role=status></p>
        </details>
        <div class=row><button data-png class=primary>Download PNG</button><button data-svg>Download SVG</button><button data-csv>Track CSV</button></div>
      </div>
      <p>Play or scrub to follow the pink dot along the path. Skipped samples leave gaps. Movement above the page can appear as a stroke even when the tip is lifted.</p>
    </div>`;
  const $ = (key) => root.querySelector("[data-" + key + "]");
  const file = root.querySelector("input[type=file]"),
    status = root.querySelector("[role=status]");
  const source = $("source"),
    preview = source.getContext("2d", { willReadFrequently: true });
  const trace = $("trace"),
    ctx = trace.getContext("2d");
  let video,
    url,
    sample,
    duration,
    timer,
    running,
    records = [],
    markup,
    replay = [],
    ready = false;
  const notify = (e) => {
    status.textContent = e.message || "Could not load this video.";
  };
  const exclusions = [];
  function marks() {
    $("from").textContent = (+$("time").value).toFixed(3) + " s";
    $("until").textContent = (+$("time").value).toFixed(3) + " s";
  }
  const clear = () => {
    replay = [];
    $("cursor").hidden = true;
    exclusions.length = 0;
    $("undo").disabled = true;
    $("warning").textContent = "";
    records = [];
    markup = "";
    $("post").hidden = true;
    $("quality").textContent = "";
    $("log").textContent = "";
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, trace.width, trace.height);
  };
  function pause() {
    cancelAnimationFrame(timer);
    video?.pause();
    $("play").textContent = "Play";
  }
  function dispose() {
    pause();
    running?.abort();
    running = null;
    if (video) {
      video.onloadeddata = video.onerror = video.onseeked = null;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      video = null;
    }
    ready = false;
  }
  function cursorAt(t) {
    if (!replay.length) return;
    const index = Math.round((t - records[0].t) * +$("fps").value);
    const position = replay[index];
    const cursor = $("cursor");
    cursor.hidden = !position;
    if (position) {
      cursor.style.left = (position[0] / 800) * 100 + "%";
      cursor.style.top = (position[1] / 450) * 100 + "%";
    }
  }
  function show(t) {
    cursorAt(t);
    if (sample) sample(preview, t);
    else preview.drawImage(video, 0, 0, source.width, source.height);
    $("second").textContent = t.toFixed(2) + " s";
    $("time").value = t;
  }
  function move(t) {
    if (sample) show(t);
    else video.currentTime = Math.min(t, Math.max(0, duration - 0.001));
  }
  function busy(state) {
    for (const key of [
      "run",
      "play",
      "time",
      "color",
      "tol",
      "area",
      "start",
      "end",
      "fps",
    ])
      $(key).disabled = state;
    $("stop").disabled = !state;
    $("progress").hidden = !state;
  }
  function setup(w, h, d) {
    if (!Number.isFinite(d) || d <= 0 || !w || !h)
      throw Error(
        "This clip needs a finite duration and a visible video track.",
      );
    const scale = Math.min(1, 720 / Math.max(w, h));
    source.width = Math.max(1, Math.round(w * scale));
    source.height = Math.max(1, Math.round(h * scale));
    source.style.width = "auto";
    source.style.maxWidth = "100%";
    duration = d;
    $("time").max = d;
    $("start").value = 0;
    $("end").value = Math.min(10, d);
    $("start").max = d;
    $("end").max = d;
    $("controls").hidden = false;
    ready = true;
    show(0);
    status.textContent = "";
    $("quality").textContent = "Waiting for a trace.";
  }
  function open(input) {
    dispose();
    clear();
    busy(false);
    $("controls").hidden = true;
    $("file").textContent = input
      ? input.name
      : "Synthetic pen movement · " + $("shape").value;
    if (!input) {
      sample = makeSample($("shape").value);
      $("color").value = "#fb305c";
      $("area").value = 5;
      $("fps").value = 60;
      $("tol").value = 64;
      $("limit").textContent = "64";
      setup(640, 360, 3);
      run();
      return;
    }
    sample = null;
    $("fps").value = 30;
    status.textContent = "Opening video…";
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onloadeddata = () => {
      try {
        setup(video.videoWidth, video.videoHeight, video.duration);
      } catch (e) {
        notify(e);
      }
    };
    video.onseeked = () => {
      if (ready && !running) show(video.currentTime);
    };
    video.onerror = () => {
      status.textContent =
        "This file could not be decoded. Try an MP4 with H.264 video.";
    };
    url = URL.createObjectURL(input);
    video.src = url;
  }
  $("open").onclick = () => file.click();
  file.onchange = () => {
    if (file.files.length) open(file.files[0]);
    file.value = "";
  };
  $("demo").onclick = () => open(null);
  $("shape").onchange = () => open(null);
  root.ondragover = (e) => e.preventDefault();
  root.ondrop = (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) open(e.dataTransfer.files[0]);
  };
  $("time").oninput = () => {
    pause();
    move(+$("time").value);
  };
  $("play").onclick = async () => {
    if ($("play").textContent === "Pause") {
      pause();
      return;
    }
    const here = +$("time").value;
    const start =
      here >= duration - 0.01 ||
      (replay.length && here >= records.at(-1).t - 0.001)
        ? +$("start").value
        : here;
    const clock = performance.now();
    $("play").textContent = "Pause";
    if (video) {
      video.currentTime = start;
      try {
        await video.play();
      } catch (e) {
        pause();
        notify(e);
        return;
      }
    }
    function tick() {
      if (!ready || running || $("play").textContent !== "Pause") return;
      const t = sample
        ? Math.min(duration, start + (performance.now() - clock) / 1000)
        : video.currentTime;
      show(t);
      if (t >= duration || video?.ended) pause();
      else timer = requestAnimationFrame(tick);
    }
    tick();
  };
  source.onclick = (e) => {
    if (!ready || running) return;
    pause();
    const box = source.getBoundingClientRect();
    const x = Math.min(
      source.width - 1,
      Math.floor(((e.clientX - box.left) * source.width) / box.width),
    );
    const y = Math.min(
      source.height - 1,
      Math.floor(((e.clientY - box.top) * source.height) / box.height),
    );
    const rgb = preview.getImageData(x, y, 1, 1).data.slice(0, 3);
    $("color").value =
      "#" + Array.from(rgb, (c) => c.toString(16).padStart(2, "0")).join("");
    clear();
    $("quality").textContent =
      "Selected " + $("color").value + ". Trace again to update the path.";
  };
  for (const key of ["start", "end", "tol", "area", "color", "fps"])
    $(key).oninput = () => {
      clear();
      $("limit").textContent = $("tol").value;
    };
  function render() {
    const groups = strokes(
      records,
      +$("smooth").value,
      $("x").checked,
      $("y").checked,
    );
    const tracked = records.filter((r) => r.point).length;
    const ambiguous = records.filter((r) => r.reason === "ambiguous").length;
    const jumps = records.filter((r) => r.reason === "jump").length;
    const removed = records.filter((r) => r.reason === "removed").length;
    const missing = records.length - ambiguous - tracked - jumps - removed;
    $("quality").textContent =
      tracked +
      " / " +
      records.length +
      " tracked (" +
      Math.round((100 * tracked) / records.length) +
      "%). " +
      groups.length +
      " segments · " +
      missing +
      " missing · " +
      ambiguous +
      " ambiguous · " +
      jumps +
      " jumps skipped · " +
      removed +
      " removed.";
    if (!groups.length) {
      $("log").textContent =
        "No continuous path found. Select the marker in the source and adjust tolerance or minimum area.";
      return;
    }
    const points = groups.flat();
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const left = Math.min(...xs),
      top = Math.min(...ys);
    const w = Math.max(...xs) - left,
      h = Math.max(...ys) - top;
    const scale = Math.min(700 / Math.max(1, w), 350 / Math.max(1, h));
    // Isolated points were discarded by strokes(). Map the remaining
    // timestamps onto the same smoothed points as the exported polyline.
    let j = 0;
    replay = records.map(({ point }, i) => {
      if (!point || (!records[i - 1]?.point && !records[i + 1]?.point))
        return null;
      const [x, y] = points[j++];
      return [
        (x - left - w / 2) * scale + 400,
        (y - top - h / 2) * scale + 225,
      ];
    });
    cursorAt(+$("time").value);
    const paths = groups
      .map((g) =>
        g
          .map(
            ([x, y], i) =>
              (i ? "L" : "M") +
              ((x - left - w / 2) * scale + 400).toFixed(2) +
              " " +
              ((y - top - h / 2) * scale + 225).toFixed(2),
          )
          .join(" "),
      )
      .join(" ");
    const width = +$("size").value;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 800, 450);
    ctx.strokeStyle = "black";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = width;
    ctx.stroke(new Path2D(paths));
    markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450"><rect width="800" height="450" fill="white"/><path d="' +
      paths +
      '" stroke="black" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width="' +
      width +
      '"/></svg>';
    $("post").hidden = false;
  }
  for (const key of ["smooth", "size", "x", "y"])
    $(key).oninput = () => {
      $("radius").textContent = $("smooth").value;
      $("width").textContent = $("size").value;
      render();
    };
  async function run() {
    if (!ready || running) return;
    pause();
    clear();
    const from = +$("start").value,
      to = +$("end").value,
      fps = +$("fps").value;
    const count = Math.ceil((to - from) * fps),
      area = +$("area").value;
    if (
      !$("start").value ||
      from < 0 ||
      to > duration ||
      count < 2 ||
      count > 900 ||
      area < 1 ||
      area > 2000 ||
      !Number.isInteger(area)
    ) {
      $("log").textContent =
        "Use 2–900 samples within the clip and a minimum area of 1–2000 whole pixels.";
      return;
    }
    const controller = new AbortController();
    running = controller;
    busy(true);
    const color = $("color")
      .value.slice(1)
      .match(/../g)
      .map((s) => parseInt(s, 16));
    const tolerance = +$("tol").value;
    const find = segmenter(source.width, source.height);
    const next = tracker(Math.hypot(source.width, source.height));
    const progress = $("progress");
    progress.max = count;
    progress.value = 0;
    try {
      for (let i = 0; i < count; i++) {
        const t = from + i / fps;
        if (video) await waitForFrame(video, t, controller.signal);
        controller.signal.throwIfAborted();
        show(t);
        const pixels = preview.getImageData(
          0,
          0,
          source.width,
          source.height,
        ).data;
        records.push({ ...next(find(pixels, color, tolerance, area)), t });
        progress.value = i + 1;
        if (i % 6 === 0) {
          $("log").textContent =
            "Reading sample " + (i + 1) + " of " + count + "…";
          await new Promise((resolve) => setTimeout(resolve, 0));
          controller.signal.throwIfAborted();
        }
      }
      $("log").textContent =
        "Sampled at " +
        source.width +
        " × " +
        source.height +
        " px. CSV coordinates use this frame size.";
      marks();
      render();
    } catch (e) {
      if (running === controller)
        $("log").textContent = controller.signal.aborted
          ? "Stopped."
          : e.message;
    } finally {
      if (running === controller) {
        busy(false);
        running = null;
      }
    }
  }
  $("a").onclick = () => {
    pause();
    $("from").textContent = (+$("time").value).toFixed(3) + " s";
  };
  $("b").onclick = () => {
    pause();
    $("until").textContent = (+$("time").value).toFixed(3) + " s";
  };
  $("remove").onclick = () => {
    const a = parseFloat($("from").textContent),
      b = parseFloat($("until").textContent);
    const next = records.map((r) =>
      r.point && r.t >= a - 0.0005 && r.t <= b + 0.0005
        ? { ...r, point: null, reason: "removed" }
        : r,
    );
    if (!next.some((r, i) => records[i] !== r) || !strokes(next, 0).length) {
      $("warning").textContent =
        "Select a section containing tracked samples. Leave at least two adjacent samples in the path.";
      return;
    }
    exclusions.push(records);
    records = next;
    $("undo").disabled = false;
    $("warning").textContent = "Section removed.";
    render();
  };
  $("undo").onclick = () => {
    if (!exclusions.length) return;
    records = exclusions.pop();
    $("undo").disabled = !exclusions.length;
    $("warning").textContent = "Section restored.";
    render();
  };
  $("run").onclick = run;
  $("stop").onclick = () => running?.abort();
  function save(blob, ext) {
    if (!blob) {
      status.textContent = "Could not export this image.";
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pen-path." + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  $("png").onclick = () => trace.toBlob((blob) => save(blob, "png"));
  $("svg").onclick = () =>
    save(new Blob([markup], { type: "image/svg+xml" }), "svg");
  $("csv").onclick = () => {
    const rows = records.map(({ t, point, reason }) =>
      [
        t.toFixed(5),
        point?.x.toFixed(3),
        point?.y.toFixed(3),
        point?.area,
        reason,
      ].join(","),
    );
    save(
      new Blob(["time_s,x_px,y_px,area_px,status\n" + rows.join("\n")], {
        type: "text/csv",
      }),
      "csv",
    );
  };
  return () => {
    dispose();
    root.ondragover = root.ondrop = null;
  };
}
