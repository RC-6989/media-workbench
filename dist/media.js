// All timestamps are seconds relative to the input. Exports never leave this page.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const time = (x) => x.toFixed(3);

export function activity(
  channels,
  rate,
  threshold,
  start = 0,
  end = channels[0].length,
) {
  const step = Math.max(1, Math.round(rate / 50));
  const runs = [];
  for (let i = start; i < end; i += step) {
    const until = Math.min(end, i + step);
    let energy = 0;
    for (const samples of channels) {
      for (let j = i; j < until; j++) energy += samples[j] ** 2;
    }
    const rms = Math.sqrt(energy / (channels.length * (until - i)));
    const active = rms >= 10 ** (threshold / 20);
    if (runs.at(-1)?.active === active) runs.at(-1).end = until / rate;
    else runs.push({ start: i / rate, end: until / rate, active });
  }
  return runs;
}

export function waveFile(channels, rate, start, end, normalize, fadeMs = 0) {
  const fade = Math.min(Math.floor((end-start-1)/2), Math.round(rate*fadeMs/1000));
  const n = channels.length;
  const length = 2 * n * (end - start);
  const out = new DataView(new ArrayBuffer(44 + length));
  const tag = (i, name) =>
    [...name].forEach((c, j) => out.setUint8(i + j, c.charCodeAt(0)));
  tag(0, "RIFF");
  out.setUint32(4, 36 + length, true);
  tag(8, "WAVEfmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, n, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2 * n, true);
  out.setUint16(32, 2 * n, true);
  out.setUint16(34, 16, true);
  tag(36, "data");
  out.setUint32(40, length, true);
  let peak = 0;
  if (normalize)
    for (const channel of channels) {
      for (let i = start; i < end; i++)
        peak = Math.max(peak, Math.abs(channel[i]));
    }
  const gain = peak ? 0.95 / peak : 1;
  let offset = 44;
  for (let i = start; i < end; i++)
    for (const channel of channels) {
      out.setInt16(
        offset,
        Math.round(clamp(channel[i] * gain * (fade ? Math.min(1, (i-start)/fade, (end-i-1)/fade) : 1), -1, 1) * 32767),
        true,
      );
      offset += 2;
    }
  return out.buffer;
}

export function centroid(pixels, width, rgb, tolerance) {
  let x = 0,
    y = 0,
    count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const d =
      (pixels[i] - rgb[0]) ** 2 +
      (pixels[i + 1] - rgb[1]) ** 2 +
      (pixels[i + 2] - rgb[2]) ** 2;
    if (d <= tolerance ** 2) {
      x += (i / 4) % width;
      y += Math.floor(i / (4 * width));
      count++;
    }
  }
  return count ? { x: x / count, y: y / count, count } : null;
}

export function accumulate(pixels, previous, scores, threshold, compensate = false) {
  const offset = compensate ? exposureDelta(pixels, previous) : 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const difference =
      Math.abs(pixels[i] - previous[i] - offset) +
      Math.abs(pixels[i + 1] - previous[i + 1] - offset) +
      Math.abs(pixels[i + 2] - previous[i + 2] - offset);
    if (difference > 3 * threshold) scores[i / 4]++;
  }
}

function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "media-workbench-" + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function exampleFrame(c, seconds) {
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#15213d";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = "#24365a";
  for (let x = 0; x <= c.width; x += 40) {
    ctx.strokeRect(x, 0, 40, c.height);
    ctx.strokeRect(0, x, c.width, 40);
  }
  const phase = (seconds % 2) - 1;
  ctx.beginPath();
  ctx.arc(42 + seconds * 145, 70 + 242 * phase ** 2, 24, 0, Math.PI * 2);
  ctx.fillStyle = "#ff683d";
  ctx.fill();
}

function exampleSound() {
  const signal = new Float32Array(44100 * 6);
  for (let i = 0; i < signal.length; i++) {
    const t = i / 44100;
    const gate = Math.max(0, Math.sin(t * Math.PI * 1.5)) ** 2;
    signal[i] = 0.15 * gate * Math.sin(t * 440 * Math.PI * 2);
  }
  return new Blob([waveFile([signal], 44100, 0, signal.length, false)], {
    type: "audio/wav",
  });
}

function seek(video, t, signal) {
  if (
    video.readyState >= 2 &&
    Math.abs(video.currentTime - t) < 1e-6 &&
    !video.seeking
  )
    return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 12000);
    function done(error) {
      clearTimeout(timer);
      video.removeEventListener("seeked", success);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
      if (error) reject(error);
      else resolve();
    }
    function success() {
      done();
    }
    function fail() {
      done(
        new Error(
          "Could not read this frame. Try another time or an H.264 MP4.",
        ),
      );
    }
    video.addEventListener("seeked", success);
    video.addEventListener("error", fail);
    signal.addEventListener("abort", fail);
    video.currentTime = t;
  });
}

const guides = {
  audio:
    "Measure quiet and active intervals in a recording. The threshold uses RMS levels over 20 ms windows.",
  trim: "Choose a section of a recording and save it as a 16-bit WAV. Peak normalization adjusts the whole clip by the same amount.",
  frames:
    "Save a single frame at the playhead or sample an interval to make a timestamped contact sheet.",
  track:
    "Pick a distinctive color on the first frame. The trace follows the center of all matching pixels. Use a marker whose color appears nowhere else.",
  motion:
    "Map where pixels change between samples. Warm colors indicate more frequent changes. A fixed camera works best.",
};

export function media(id, root) {
  const audio = id === "audio" || id === "trim";
  const frames = id === "frames",
    track = id === "track";
  const kind = audio ? "audio" : "video";
  let url,
    previewUrl,
    task,
    generation = 0;
  let player, channels, rate, duration, width, height, sample, runs, csv;
  root.innerHTML = `
    <p>${guides[id]}</p>
    <div class="panel" data-drop style="text-align:center;padding:26px;border:1px dashed #a0acbd;border-radius:14px">
      <input type="file" hidden accept="${kind}/*${audio ? ",video/*" : ""}">
      <div class="row" style="justify-content:center;margin:0"><button class="primary" data-pick>Choose ${kind}</button>
      <button data-example>Try example</button></div>
      <p style="margin:12px 0 0">Or drop ${audio ? "WAV, MP3 or a video with audio · up to 80 MB" : "MP4, WebM or another browser-playable video"} here</p>
    </div>
    <p role="status" style="overflow-wrap:anywhere"></p>
    <section hidden>
      <div data-player></div>
      <div class="row" style="margin:14px 0">
        <label>Start (s) <input data-start type="number" min="0" step="0.001" style="width:108px"></label>
        <label>End (s) <input data-end type="number" min="0" step="0.001" style="width:108px"></label>
        <button data-in>Set start here</button><button data-out>Set end here</button>
        <button data-all>Full range</button>
      </div>
      <div class="row" style="margin-bottom:14px">
      ${
        audio
          ? id === "audio"
            ? '<label>Bridge pauses <select data-bridge><option value="0">Off</option><option value="0.1">100 ms</option><option value="0.3">300 ms</option></select></label><label>Activity threshold <input data-level type="range" min="-80" max="-5" value="-35"> <output></output></label>'
            : '<label><input type="checkbox" data-normal> Normalize peak to 95%</label><label><input type=checkbox checked data-fade> Fade edges by 5 ms to reduce clicks</label>'
          : `${id === "motion" ? '<label><input type="checkbox" checked data-exposure> Compensate for exposure shifts</label>' : ""}${track ? '<label>Minimum matched pixels <input type=number data-min min=1 max=100000 value=5></label>' : ""}<label>Samples <input data-count type="number" min="2" max="${frames ? 36 : 300}" value="${frames ? 9 : 60}" style="width:85px"></label>
        ${track ? '<label>Marker <input type="color" data-color value="#ff683d"></label>' : ""}
        ${
          frames
            ? "<button data-still>Save current frame</button><label>Sheet detail <select data-detail><option value=460>Standard</option><option value=720>High</option></select></label>"
            : `<label>${track ? "Color tolerance" : "Change threshold"} <input data-level type="range" min="1" max="${track ? 200 : 120}" value="${track ? 55 : 24}"> <output></output></label>`
        }`
      }
      </div>
      <div class="row">
        <button data-run class="primary">${{ frames: "Build contact sheet", motion: "Map motion", track: "Trace marker", audio: "Analyze intervals", trim: "Preview clip" }[id]}</button>
        <button hidden style="display:none" data-stop>Cancel</button>
      </div>
      <p data-info role="status"></p>
      <div data-result></div>
    </section>`;
  const $ = (s) => root.querySelector(s);
  const status = $("[role=status]"),
    section = $("section"),
    area = $("[data-player]");
  const result = $("[data-result]"),
    info = $("[data-info]");
  const start = $("[data-start]"),
    end = $("[data-end]"),
    level = $("[data-level]");
  const runner = $("[data-run]"),
    stop = $("[data-stop]");
  function reset() {
    result.querySelector("audio")?.pause();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    result.replaceChildren();
    info.textContent = "";
    csv = "";
  }
  function cancel() {
    task?.abort();
    task = null;
    runner.disabled = false;
    stop.style.display = "none";
    reset();
  }
  function cleanup() {
    generation++;
    cancel();
    player?.pause?.();
    if (url) URL.revokeObjectURL(url);
    channels = null;
    area.replaceChildren();
  }
  function invalidate() {
    cancel();
    if (level) $("output").textContent = level.value + (audio ? " dBFS" : "");
  }
  section.oninput = (event) => {
    if (event.target.matches("input,select")) invalidate();
  };
  stop.onclick = cancel;
  $("[data-pick]").onclick = () => $("input").click();
  $("input").onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) load(file);
  };
  $("[data-example]").onclick = () => load(null);
  const drop = $("[data-drop]");
  drop.ondragover = (e) => e.preventDefault();
  drop.ondrop = (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) load(e.dataTransfer.files[0]);
  };

  function pos() {
    return sample && !audio
      ? Number($("[data-scrub]").value)
      : player.currentTime;
  }
  $("[data-in]").onclick = () => {
    start.value = time(pos());
    invalidate();
  };
  $("[data-out]").onclick = () => {
    end.value = time(pos());
    invalidate();
  };
  $("[data-all]").onclick = () => {
    start.value = 0;
    end.value = time(duration);
    invalidate();
  };

  async function load(file) {
    cleanup();
    const nonce = generation;
    sample = !file;
    section.hidden = true;
    status.textContent = "Reading media…";
    try {
      if (audio && !file) file = exampleSound();
      if (file) {
        if (audio && file.size > 80000000)
          throw new Error("Choose a recording under 80 MB.");
        const source = document.createElement(kind);
        player = source;
        source.controls = true;
        source.playsInline = true;
        source.style.cssText = "width:100%;max-height:340px;display:block";
        area.append(source);
        url = URL.createObjectURL(file);
        await new Promise((resolve, reject) => {
          const fail = () =>
            reject(
              new Error(
                "This browser cannot read the file. Try " +
                  (audio ? "WAV or MP3." : "H.264 MP4."),
              ),
            );
          const timeout = setTimeout(fail, 15000);
          source.onloadeddata = () => {
            clearTimeout(timeout);
            resolve();
          };
          source.onerror = () => {
            clearTimeout(timeout);
            fail();
          };
          source.preload = "auto";
          source.src = url;
        });
        if (generation !== nonce) return;
        duration = source.duration;
        if (!Number.isFinite(duration) || duration <= 0)
          throw new Error("Choose a recording with a known duration.");
        if (audio) {
          if (duration > 1200)
            throw new Error("Choose a recording of 20 minutes or less.");
          const decoder = new OfflineAudioContext(2, 1, 44100);
          const buffer = await decoder.decodeAudioData(
            await file.arrayBuffer(),
          );
          if (generation !== nonce) return;
          if (buffer.numberOfChannels > 2)
            throw new Error("Choose mono or stereo audio.");
          channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
            buffer.getChannelData(i),
          );
          duration = buffer.duration;
          rate = buffer.sampleRate;
        } else {
          width = source.videoWidth;
          height = source.videoHeight;
          if (!width || !height)
            throw new Error("Choose a file with a video track.");
        }
      } else {
        duration = 4;
        width = 664;
        height = 360;
        player = canvas(width, height);
        player.style.cssText =
          "display:block;width:100%;max-width:664px;margin:auto";
        const scrub = document.createElement("input");
        scrub.type = "range";
        scrub.min = 0;
        scrub.max = duration;
        scrub.value = 0;
        scrub.step = 0.01;
        scrub.dataset.scrub = "";
        scrub.style.width = "100%";
        scrub.setAttribute("aria-label", "Example playhead");
        scrub.oninput = () => exampleFrame(player, +scrub.value);
        area.append(player, scrub);
        exampleFrame(player, 0);
      }
      if (track) {
        const pick = canvas(1, 1);
        const ctx = pick.getContext("2d");
        const selector = canvas(width, height);
        selector.style.cssText = "cursor:crosshair;width:auto;display:block";
        selector.getContext("2d").drawImage(player, 0, 0);
        selector.onclick = (e) => {
          const box = selector.getBoundingClientRect();
          ctx.drawImage(
            selector,
            Math.floor(((e.clientX - box.left) * width) / box.width),
            Math.floor(((e.clientY - box.top) * height) / box.height),
            1,
            1,
            0,
            0,
            1,
            1,
          );
          const rgb = ctx.getImageData(0, 0, 1, 1).data;
          $("[data-color]").value =
            "#" +
            Array.from(rgb.slice(0, 3), (n) =>
              n.toString(16).padStart(2, "0"),
            ).join("");
          invalidate();
        };
        const details = document.createElement("details");
        details.innerHTML =
          '<summary style="cursor:pointer">Pick color from first frame</summary>';
        details.append(selector);
        area.append(details);
      }
      status.textContent =
        (sample ? "Example" : file.name) +
        " · " +
        time(duration) +
        " s · " +
        (audio ? channels.length + " ch · 44.1 kHz" : width + " × " + height);
      start.value = 0;
      end.value = time(duration);
      section.hidden = false;
      invalidate();
      if (audio || sample) runner.click();
    } catch (err) {
      if (nonce === generation) {
        cleanup();
        status.textContent =
          err.name === "EncodingError"
            ? "Audio decoding failed. Try a mono or stereo WAV."
            : err.message;
      }
    }
  }

  function addButton(text, fn) {
    const button = document.createElement("button");
    button.textContent = text;
    button.onclick = fn;
    button.style.display = "inline-flex";
    button.style.margin = "10px 8px 10px 0";
    result.append(button);
  }
  function png(c, name) {
    c.toBlob((blob) => {
      if (blob) download(blob, name + ".png");
      else info.textContent = "Could not encode the image. Try fewer samples.";
    });
  }
  function showCanvas(c) {
    c.style.cssText = "display:block;width:auto;height:auto";
    result.append(c);
    addButton("Download PNG", () => png(c, id));
    if (csv)
      addButton("Download CSV", () =>
        download(new Blob([csv], { type: "text/csv" }), id + ".csv"),
      );
  }
  function frame(c, seconds) {
    if (sample) exampleFrame(c, seconds);
    else c.getContext("2d").drawImage(player, 0, 0, c.width, c.height);
  }
  if (frames)
    $("[data-still]").onclick = () => {
      const c = canvas(width, height);
      frame(c, pos());
      png(c, "frame-" + time(pos()) + "s");
    };

  function analyzeAudio(a, b) {
    const from = Math.round(a * rate);
    const until = Math.min(channels[0].length, Math.round(b * rate));
    if (from >= until) throw new Error("Select at least one sample.");
    if (id === "trim") {
      const data = waveFile(
        channels,
        rate,
        from,
        until,
        $("[data-normal]").checked,
        $("[data-fade]").checked ? 5 : 0,
      );
      const clip = new Blob([data], { type: "audio/wav" });
      previewUrl = URL.createObjectURL(clip);
      const preview = document.createElement("audio");
      preview.src = previewUrl;
      preview.controls = true;
      preview.style.width = "100%";
      result.append(preview);
      addButton("Download WAV", () => download(clip, "clip.wav"));
      info.textContent =
        time((until - from) / rate) +
        " s · 16-bit PCM · " +
        (clip.size / 1e6).toFixed(2) +
        " MB";
      return;
    }

    runs = bridge(activity(channels, rate, +level.value, from, until), +$("[data-bridge]").value);
    const total = runs.reduce(
      (s, r) => s + (r.active ? r.end - r.start : 0),
      0,
    );
    info.textContent =
      time(total) +
      " s active (blue) · " +
      time(Math.max(0, (until - from) / rate - total)) +
      " s quiet (gray). Click the waveform to seek.";
    csv =
      "start_s,end_s,duration_s,state\n" +
      runs
        .map((r) =>
          [
            time(r.start),
            time(r.end),
            time(r.end - r.start),
            r.active ? "active" : "quiet",
          ].join(","),
        )
        .join("\n");

    const c = canvas(1200, 280);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#f0f3f9";
    ctx.fillRect(0, 0, c.width, c.height);
    let current = 0,
      peak = 0;
    for (const channel of channels)
      for (let i = from; i < until; i++)
        peak = Math.max(peak, Math.abs(channel[i]));
    for (let x = 0; x < c.width; x++) {
      const i = from + Math.floor((x * (until - from)) / c.width);
      const j = from + Math.floor(((x + 1) * (until - from)) / c.width);
      while (current < runs.length - 1 && runs[current].end <= i / rate)
        current++;
      let local = 0;
      for (const channel of channels)
        for (let k = i; k < Math.max(j, i + 1); k++)
          local = Math.max(local, Math.abs(channel[k]));
      ctx.fillStyle = runs[current].active ? "#425be4" : "#99a5ba";
      const amp = Math.max(1, (local / (peak || 1)) * 110);
      ctx.fillRect(x, 120 - amp, 1, amp * 2);
      ctx.fillRect(x, 235, 1, 6);
    }
    ctx.font = "20px sans-serif";
    ctx.fillStyle = "#17213a";
    for (let i = 0; i <= 5; i++) {
      ctx.textAlign = i === 5 ? "right" : i === 0 ? "left" : "center";
      ctx.fillText(time(a + (i * (b - a)) / 5) + "s", 8 + i * 236, 269);
    }
    showCanvas(c);
    c.style.cursor = "pointer";
    c.onclick = (e) => {
      const rect = c.getBoundingClientRect();
      player.currentTime = a + ((e.clientX - rect.left) / rect.width) * (b - a);
    };
  }

  async function analyzeVideo(a, b, signal) {
    const n = +$("[data-count]").value;
    const limit = frames ? 36 : 300;
    if (!Number.isInteger(n) || n < 2 || n > limit)
      throw new Error("Choose between 2 and " + limit + " whole samples.");
    const scale = Math.min(1, (frames ? +$("[data-detail]").value : 1080) / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    const c = canvas(w, h),
      ctx = c.getContext("2d", { willReadFrequently: true });
    const columns = Math.ceil(Math.sqrt(n));
    const out = frames
      ? canvas(columns * w, Math.ceil(n / columns) * (h + 26))
      : canvas(w, h);
    const output = out.getContext("2d");
    const scores = new Uint16Array(w * h);
    const marker =
      track &&
      $("[data-color]")
        .value.slice(1)
        .match(/../g)
        .map((s) => parseInt(s, 16));
    const points = [];
    let previous;
    if (!sample) player.pause();
    for (let i = 0; i < n; i++) {
      const t = a + ((b - a) * i) / n;
      info.textContent = "Reading sample " + (i + 1) + " of " + n + "…";
      if (!sample) await seek(player, t, signal);
      else if (i % 8 === 0)
        await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal.aborted) return;
      frame(c, t);
      if (frames) {
        const x = (i % columns) * w,
          y = Math.floor(i / columns) * (h + 26);
        output.drawImage(c, x, y);
        output.fillStyle = "#17213a";
        output.fillRect(x, y + h, w, 26);
        output.fillStyle = "#fff";
        output.font = "15px monospace";
        output.fillText(time(t) + "s", x + 5, y + h + 18, Math.max(1, w - 10));
      } else {
        if (!i) output.drawImage(c, 0, 0);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        if (track) {
          const point = centroid(pixels, w, marker, +level.value);
          points.push({t, point: point?.count >= Math.max(1,+$("[data-min]").value) ? point : null});
        } else {
          if (previous) accumulate(pixels, previous, scores, +level.value, $("[data-exposure]").checked);
          previous = pixels;
        }
      }
    }
    if (frames)
      info.textContent =
        n +
        " frames · " +
        time((b - a) / n) +
        " s spacing · " +
        out.width +
        " × " +
        out.height;
    else if (track) {
      const rows = ["time_s,x_px,y_px,matched_sample_pixels"];
      let found = 0,
        last;
      for (const { t, point } of points) {
        if (!point) {
          rows.push(time(t) + ",,,0");
          last = null;
          continue;
        }
        found++;
        const { x, y, count } = point;
        rows.push(
          [
            time(t),
            time(((x + 0.5) * width) / w - 0.5),
            time(((y + 0.5) * height) / h - 0.5),
            count,
          ].join(","),
        );
        output.fillStyle = "#00fff2";
        output.strokeStyle = "#00fff2";
        output.lineWidth = 2.5;
        if (last) {
          output.beginPath();
          output.moveTo(last.x, last.y);
          output.lineTo(x, y);
          output.stroke();
        }
        output.beginPath();
        output.arc(x, y, 3, 0, Math.PI * 2);
        output.fill();
        last = point;
      }
      csv = rows.join("\n");
      info.textContent =
        found +
        " of " +
        n +
        " samples matched. " +
        (found
          ? "CSV coordinates use source pixels from the upper left. Blank rows indicate no match."
          : "Pick another color or raise the tolerance.");
    } else {
      const pixels = output.getImageData(0, 0, w, h);
      let max = 0,
        changed = 0;
      for (const score of scores) {
        if (score) changed++;
        max = Math.max(max, score);
      }
      for (let i = 0; i < scores.length; i++) {
        if (!scores[i]) continue;
        const value = Math.sqrt(scores[i] / max);
        const rgb = [255, 210 * (1 - value) + 36, 40];
        for (let k = 0; k < 3; k++)
          pixels.data[4 * i + k] =
            pixels.data[4 * i + k] * 0.17 + rgb[k] * 0.83;
      }
      output.putImageData(pixels, 0, 0);
      info.textContent =
        ((100 * changed) / scores.length).toFixed(1) +
        "% of sampled pixels changed. Peak frequency was " +
        max +
        " of " +
        (n - 1) +
        " transitions.";
    }
    showCanvas(out);
  }

  runner.onclick = async () => {
    cancel();
    const a = start.valueAsNumber,
      b = Math.min(duration, end.valueAsNumber);
    if (!(a >= 0 && b > a) || end.valueAsNumber > duration + 0.001) {
      info.textContent =
        "Choose a start before the end, both within the recording.";
      return;
    }
    const own = (task = new AbortController());
    runner.disabled = true;
    stop.hidden = audio;
    stop.style.display = audio ? "none" : "flex";
    try {
      if (audio) analyzeAudio(a, b);
      else await analyzeVideo(a, b, own.signal);
    } catch (err) {
      if (!own.signal.aborted) info.textContent = err.message;
    } finally {
      if (task === own) {
        stop.style.display = "none";
        runner.disabled = false;
        task = null;
      }
    }
  };
  return cleanup;
}

export { canvas, seek, download };

export function bridge(runs, gap) {
  const out = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (!r.active && out.at(-1)?.active && runs[i+1]?.active && r.end-r.start <= gap + 1e-9) {
      out.at(-1).end = runs[++i].end;
    } else out.push({...r});
  }
  return out;
}

// Use a sample of pixels to estimate the frame-wide brightness offset.
export function exposureDelta(p, q) {
  const bins = new Uint32Array(511);
  let total = 0;
  const stride = 4 * Math.max(1, Math.floor(p.length / 16384));
  for (let i = 0; i < p.length; i += stride) {
    const offset = Math.round((p[i]+p[i+1]+p[i+2]-q[i]-q[i+1]-q[i+2])/3);
    bins[offset + 255]++;
    total++;
  }
  let count = 0;
  for (let i = 0; i < bins.length; i++) if ((count += bins[i]) >= total/2) return i-255;
  return 0;
}
