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
  let changed=0;
  const offset = compensate ? exposureDelta(pixels, previous) : 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const difference =
      Math.abs(pixels[i] - previous[i] - offset) +
      Math.abs(pixels[i + 1] - previous[i + 1] - offset) +
      Math.abs(pixels[i + 2] - previous[i + 2] - offset);
    if (difference > 3 * threshold) {
      scores[i / 4]++;
      changed++;
    }
  }
  return changed;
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

// A compact envelope keeps scrubbing independent of recording length.
export function peaks(channels, count) {
  const bins = new Float32Array(count);
  const n = channels[0].length;
  for (let i=0; i<count; i++) {
    const a = Math.floor(i*n/count);
    const b = Math.max(a+1, Math.floor((i+1)*n/count));
    for (const channel of channels) {
      for (let j=a; j<b; j++) bins[i] = Math.max(bins[i], Math.abs(channel[j]));
    }
  }
  return bins;
}

// A drag near either edge edits that endpoint. A drag elsewhere starts over.
export function rangeFromDrag(initial, current, a, b, radius) {
  if (Math.abs(initial-a) <= radius && Math.abs(initial-a) <= Math.abs(initial-b)) initial = b;
  else if (Math.abs(initial-b) <= radius) initial = a;
  return [Math.min(initial, current), Math.max(initial, current)];
}

// Pick a connected region rather than averaging distant objects.
// Reuse storage across frames and reject jumps after a lock is established.
export function followColor(w, h, target, tolerance, minimum, seed) {
  const mask = new Uint8Array(w*h);
  const queue = new Uint32Array(w*h);
  const radius = Math.hypot(w,h)*0.14;
  let last = seed, vx = 0, vy = 0, lost = 0;
  return (rgba) => {
    for (let i=0; i<mask.length; i++) {
      const k=i*4;
      mask[i] = rgba[k+3] > 0 && (rgba[k]-target[0])**2 +
        (rgba[k+1]-target[1])**2 + (rgba[k+2]-target[2])**2 <= tolerance**2;
    }
    let best = null, cost = Infinity;
    for (let i=0; i<mask.length; i++) {
      if (!mask[i]) continue;
      mask[i]=0;
      let count=1, x=0, y=0;
      queue[0]=i;
      for (let head=0; head<count; head++) {
        const k=queue[head], column=k%w;
        x+=column;
        y+=Math.floor(k/w);
        if (column && mask[k-1]) {mask[k-1]=0; queue[count++]=k-1;}
        if (column+1<w && mask[k+1]) {mask[k+1]=0; queue[count++]=k+1;}
        if (mask[k-w]) {mask[k-w]=0; queue[count++]=k-w;}
        if (mask[k+w]) {mask[k+w]=0; queue[count++]=k+w;}
      }
      if (count < minimum) continue;
      x/=count;
      y/=count;
      let score=-count;
      if (last) {
        const dist = Math.hypot(x-last.x-vx,y-last.y-vy);
        if (dist > radius*(1+Math.min(lost,5)*0.65) + Math.sqrt(count)/2) continue;
        score=dist + (last.count ? Math.abs(Math.log(count/last.count))*radius*0.20 : 0);
      }
      if (score < cost) {
        cost=score;
        best={x,y,count};
      }
    }
    if (!best) {
      lost++;
      vx=vy=0;
      return null;
    }
    if (last?.count && !lost) {
      vx=0.65*(best.x-last.x)+0.35*vx;
      vy=0.65*(best.y-last.y)+0.35*vy;
    }
    lost=0;
    last=best;
    return best;
  };
}

const guides = {
  audio:
    "Measure quiet and active intervals in a recording. The threshold uses RMS levels over 20 ms windows.",
  trim: "Drag over the waveform to choose a clip. Adjust the edges, listen to the preview and save a 16-bit WAV.",
  frames:
    "Save a single frame at the playhead or sample an interval to make a timestamped contact sheet.",
  track:
    "Pause on a clear frame and sample the object’s color. The tracker follows one region using its size and movement.",
  motion:
    "Map where pixels change between samples. Warm colors indicate more frequent changes. A fixed camera works best.",
};

export function media(id, root) {
  if (!document.querySelector("[data-av-style]")) {
    const link = document.createElement("link");
    link.dataset.avStyle = "";
    link.rel = "stylesheet";
    link.href = new URL("./media-workspace.css", import.meta.url).href;
    document.head.append(link);
  }
  const audio = id === "audio" || id === "trim";
  const frames = id === "frames",
    track = id === "track";
  const kind = audio ? "audio" : "video";
  let url,
    previewUrl,
    task,
    generation = 0;
  let player, channels, rate, duration, width, height, sample, runs, csv, seed, drawTimeline;
  root.innerHTML = `
    <p>${guides[id]}</p>
    <div class="panel" data-drop>
      <input type="file" hidden accept="${kind}/*${audio ? ",video/*" : ""}">
      <div class="row" style="justify-content:center;margin:0"><button class="primary" data-pick>Choose ${kind}</button>
      <button data-example>Try example</button></div>
      <p style="margin:12px 0 0">Or drop ${audio ? "WAV, MP3 or a video with audio · up to 80 MB" : "MP4, WebM or another browser-playable video"} here</p>
    </div>
    <p role="status" style="overflow-wrap:anywhere"></p>
    <section data-av hidden>
      <div class="av-source">
      <div class="av-title"><h3>Source</h3><span data-length></span></div>
      <div data-player></div>
      <div class="row av-range">
        <label>Start (s) <input data-start type="number" min="0" step="0.001" style="width:108px"></label>
        <label>End (s) <input data-end type="number" min="0" step="0.001" style="width:108px"></label>
        <button data-in>Set start here</button><button data-out>Set end here</button>
        <button data-all>Full range</button>
      </div>
      </div>
      <div class="av-settings">
      <h3>${audio ? "Audio settings" : "Sampling"}</h3>
      <div class="row av-fields">
      ${
        audio
          ? id === "audio"
            ? '<label>Bridge pauses <select data-bridge><option value="0">Off</option><option value="0.1">100 ms</option><option value="0.3">300 ms</option></select></label><label>Activity threshold <input data-level type="range" min="-80" max="-5" value="-35"> <output></output></label>'
            : '<label><input type="checkbox" data-normal> Normalize peak to 95%</label><label><input type=checkbox checked data-fade> Fade edges by 5 ms to reduce clicks</label>'
          : `${id === "motion" ? '<label><input type="checkbox" checked data-exposure> Compensate for exposure shifts</label>' : ""}${track ? '<label>Minimum matched pixels <input type=number data-min min=1 max=100000 value=5></label>' : ""}<label>Samples <input data-count type="number" min="2" max="${frames ? 36 : 300}" value="${frames ? 9 : 60}" style="width:85px"></label>
        ${track ? '<label>Target <input type="color" data-color value="#ff683d"></label>' : ""}
        ${
          frames
            ? "<button data-still>Save current frame</button><label>Sheet detail <select data-detail><option value=460>Standard</option><option value=720>High</option></select></label><label>Columns <select data-cols><option value=0>Auto</option><option>2</option><option>3</option><option>4</option><option>5</option><option>6</option></select></label>"
            : `<label>${track ? "Color tolerance" : "Change threshold"} <input data-level type="range" min="1" max="${track ? 200 : 120}" value="${track ? 55 : 24}"> <output></output></label>`
        }`
      }
      </div>
      <div class="row">
        <button data-run class="primary">${{ frames: "Build contact sheet", motion: "Map motion", track: "Trace object", audio: "Analyze intervals", trim: "Preview clip" }[id]}</button>
        <button hidden style="display:none" data-stop>Cancel</button><progress data-progress hidden></progress>
      </div>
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
    $("[data-progress]").hidden = true;
    stop.hidden = true;
    stop.style.display = "none";
    reset();
  }
  function cleanup() {
    generation++;
    cancel();
    player?.pause?.();
    if (url) URL.revokeObjectURL(url);
    seed = null;
    drawTimeline = null;
    channels = null;
    area.replaceChildren();
  }
  function invalidate() {
    cancel();
    const length=end.valueAsNumber-start.valueAsNumber;
    $("[data-length]").textContent = length > 0 ? time(length)+" s selected" : "Check range";
    drawTimeline?.();
    if (level) $("output").textContent = level.value + (audio ? " dBFS" : "");
  }
  section.oninput = (event) => {
    if (event.target.matches("input,select") && !event.target.closest("[data-result],[data-player]")) {
      if (event.target === start) seed = null;
      invalidate();
    }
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
    seed = null;
    start.value = time(pos());
    invalidate();
  };
  $("[data-out]").onclick = () => {
    end.value = time(pos());
    invalidate();
  };
  $("[data-all]").onclick = () => {
    seed = null;
    start.value = 0;
    end.value = time(duration);
    invalidate();
  };

  function jump(t) {
    if (sample && !audio) {
      const scrub=$("[data-scrub]");
      scrub.value=t;
      exampleFrame(player,t);
    } else {
      player.pause();
      player.currentTime=clamp(t,0,duration);
    }
  }

  function waveform() {
    const c=canvas(1600,204);
    c.className="av-wave";
    c.setAttribute("aria-label","Drag to select a range, or seek by clicking the waveform.");
    const ctx=c.getContext("2d");
    const bars=peaks(channels,800);
    const scale=84/Math.max(.00001,...bars);
    const note=document.createElement("p");
    note.textContent="Drag to select a range. Drag an edge to adjust it or click to seek.";
    area.prepend(c);
    area.append(note);
    const owner=player;
    drawTimeline=()=>{
      const x0=clamp(+start.value/duration,0,1)*c.width;
      const x1=clamp(+end.value/duration,0,1)*c.width;
      ctx.fillStyle="#f1f3f6";
      ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle="#dcecff";
      ctx.fillRect(x0,0,x1-x0,c.height);
      bars.forEach((v,i)=>{
        const amp=Math.max(1,v*scale);
        ctx.fillStyle=i*2>=x0 && i*2<=x1 ? "#0071e3" : "#a2a9b5";
        ctx.fillRect(i*2,102-amp,1.7,amp*2);
      });
      ctx.fillStyle="#0071e3";
      for (const x of [x0,x1]) {
        ctx.fillRect(x-2,0,4,c.height);
        ctx.fillRect(x-7,75,14,54);
      }
      ctx.fillStyle="#ed465a";
      ctx.fillRect(owner.currentTime/duration*c.width-1,0,3,c.height);
    };
    owner.ontimeupdate=drawTimeline;
    const seconds=(e)=>{
      const r=c.getBoundingClientRect();
      return clamp((e.clientX-r.left)/r.width,0,1)*duration;
    };
    let drag;
    c.onpointerdown=(e)=>{
      if (!e.isPrimary) return;
      owner.pause();
      c.setPointerCapture(e.pointerId);
      drag={from:seconds(e),x:e.clientX,a:+start.value,b:+end.value,moved:false};
    };
    c.onpointermove=(e)=>{
      if (!drag || !e.isPrimary || (!drag.moved && Math.abs(e.clientX-drag.x)<3)) return;
      drag.moved=true;
      const range=rangeFromDrag(drag.from,seconds(e),drag.a,drag.b,14*duration/c.clientWidth);
      start.value=time(range[0]);
      end.value=time(range[1]);
      invalidate();
    };
    c.onpointerup=(e)=>{
      if (!drag || !e.isPrimary) return;
      jump(drag.moved ? +start.value : seconds(e));
      drag=null;
    };
    c.onlostpointercapture=()=>{drag=null;};
  }

  function colorSampler() {
    const take=document.createElement("button");
    take.textContent="Pick color at playhead";
    const selector=canvas(width,height);
    selector.hidden=true;
    selector.style.cursor="crosshair";
    const note=document.createElement("p");
    take.onclick=()=>{
      player.pause?.();
      selector.getContext("2d").drawImage(player,0,0);
      selector.hidden=false;
      note.textContent="Click an object to set its color and begin tracking from this frame.";
      selector.dataset.at=pos();
    };
    selector.onclick=(e)=>{
      const box=selector.getBoundingClientRect();
      const x=clamp((e.clientX-box.left)/box.width,0,0.99999);
      const y=clamp((e.clientY-box.top)/box.height,0,0.99999);
      const rgb=selector.getContext("2d").getImageData(Math.floor(x*width),Math.floor(y*height),1,1).data;
      const value="#"+Array.from(rgb.slice(0,3),n=>n.toString(16).padStart(2,"0")).join("");
      $("[data-color]").value=value;
      seed={x,y};
      start.value=time(Math.min(+selector.dataset.at,Math.max(0,duration-.001)));
      if (+end.value<=+start.value) end.value=time(duration);
      selector.hidden=true;
      note.textContent="Locked "+value.toUpperCase()+" at "+start.value+" s. Trace to follow the object.";
      invalidate();
    };
    $("[data-color]").oninput=()=>{seed=null;note.textContent="";};
    area.append(take,note,selector);
  }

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
      if (track) colorSampler();
      if (audio) waveform();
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
    if (text.startsWith("Download")) button.className="av-download";
    result.append(button);
    return button;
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
    activityList();
    c.style.cursor = "pointer";
    c.onclick = (e) => {
      const rect = c.getBoundingClientRect();
      player.currentTime = a + ((e.clientX - rect.left) / rect.width) * (b - a);
    };
  }

  function activityList() {
    const active = runs.filter(r=>r.active);
    if (!active.length) return;
    const list=document.createElement("div");
    list.className="av-clips";
    const title=document.createElement("h3");
    title.textContent="Active intervals · "+active.length;
    list.append(title);
    let displayed=0;
    const more=document.createElement("button");
    more.textContent="Show more";
    function page() {
      more.remove();
      for (const {start:a,end:b} of active.slice(displayed,displayed+20)) {
        const row=document.createElement("div");
        const seek=document.createElement("button");
        seek.textContent=time(a)+" – "+time(b)+" s";
        seek.setAttribute("aria-label","Seek to "+time(a)+" seconds");
        seek.onclick=()=>jump(a);
        const save=document.createElement("button");
        save.textContent="Save WAV";
        save.onclick=()=>{
          const data=waveFile(channels,rate,Math.round(a*rate),Math.round(b*rate),false,5);
          download(new Blob([data],{type:"audio/wav"}),"interval-"+time(a)+"s.wav");
        };
        row.append(seek,save);
        list.append(row);
        displayed++;
      }
      if (displayed<active.length) list.append(more);
    }
    more.onclick=page;
    page();
    result.append(list);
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
    const columns = frames ? Math.min(n,+$("[data-cols]").value || Math.ceil(Math.sqrt(n))) : 1;
    if (frames && (columns*w>8192 || Math.ceil(n/columns)*(h+26)>8192)) {
      throw Error("The sheet is too tall or wide. Set Columns to Auto or lower the detail.");
    }
    const out = frames
      ? canvas(columns * w, Math.ceil(n / columns) * (h + 26))
      : canvas(w, h);
    const output = out.getContext("2d");
    const scores = new Uint16Array(w * h);
    let adjustMap;
    const marker =
      track &&
      $("[data-color]")
        .value.slice(1)
        .match(/../g)
        .map((s) => parseInt(s, 16));
    const points = [];
    const follow = track && followColor(w,h,marker,+level.value,Math.max(1,+$("[data-min]").value),
      seed ? {x:seed.x*w, y:seed.y*h} : null);
    const timeline = [];
    const progress=$("[data-progress]");
    progress.hidden=false;
    progress.max=n;
    progress.value=0;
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
      progress.value=i+1;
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
          points.push({t, point:follow(pixels)});
        } else {
          if (previous) {
            const changed=accumulate(pixels,previous,scores,+level.value,$("[data-exposure]").checked);
            timeline.push([t,100*changed/scores.length]);
          }
          previous = pixels;
        }
      }
    }
    if (frames) {
      const times=Array.from({length:n},(_,i)=>a+(b-a)*i/n);
      csv=["frame,time_s", ...times.map((t,i)=>[i+1,time(t)].join(","))].join("\n");
      out.onclick=async e=>{
        const box=out.getBoundingClientRect();
        const col=Math.floor((e.clientX-box.left)*columns/box.width);
        const row=Math.floor((e.clientY-box.top)*Math.ceil(n/columns)/box.height);
        const i=row*columns+col;
        if (i>=n) return;
        jump(times[i]);
        info.textContent="Frame "+(i+1)+" · "+time(times[i])+" s. Save current frame exports it at source resolution.";
      };
      info.textContent =
        n +
        " frames · " +
        time((b - a) / n) +
        " s spacing · " +
        out.width +
        " × " +
        out.height+" px. Select a tile to move the playhead.";
    } else if (track) {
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
      const base=pixels.data.slice();
      const strongest=timeline.reduce((best,entry)=>entry[1]>best[1]?entry:best);
      csv=["time_s,changed_percent",...timeline.map(([t,p])=>[time(t),p.toFixed(5)].join(","))].join("\n");
      adjustMap=()=>{
        const options=document.createElement("div");
        options.className="row av-map";
        options.innerHTML='<label>Overlay <input data-opacity type="range" min="0" max="100" value="85"></label><label>Background <select data-base><option>First frame</option><option>Dark</option></select></label>';
        result.prepend(options);
        function redraw() {
          const alpha=+$("[data-opacity]").value/100;
          const dark=$("[data-base]").value==="Dark";
          for (let i=0;i<scores.length;i++) {
            const k=i*4, value=max ? Math.sqrt(scores[i]/max) : 0;
            const opacity=value ? alpha : 0;
            pixels.data[k]=(dark?12:base[k])*(1-opacity)+255*opacity;
            pixels.data[k+1]=(dark?20:base[k+1])*(1-opacity)+(244-212*value)*opacity;
            pixels.data[k+2]=(dark?36:base[k+2])*(1-opacity)+40*opacity;
          }
          output.putImageData(pixels,0,0);
        }
        options.oninput=redraw;
        redraw();
        if (max) addButton("Inspect peak · "+time(strongest[0])+" s",()=>jump(strongest[0]));
      };
      info.textContent=
        (100*changed/scores.length).toFixed(1)+"% of pixels changed at least once. "+
        (max ? "Most movement at "+time(strongest[0])+" s ("+strongest[1].toFixed(1)+"% of frame)." :
          "Reduce the threshold or choose a longer time range.");
    }
    showCanvas(out);
    if (frames) out.style.cursor="pointer";
    adjustMap?.();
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
        stop.hidden=true;
        $("[data-progress]").hidden=true;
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
