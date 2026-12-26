import {luminance, suggest, tip, followBarrel} from "./barrel.js";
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
// No trace or marker is drawn on the page. The grip occludes the writing
// end. Only the rendered pixels are passed to the tracker.
function makeSample(shape) {
  const path = document.createElementNS("http://www.w3.org/2000/svg","path");
  path.setAttribute("d",samples[shape]);
  const length=path.getTotalLength();
  return (ctx,t)=>{
    ctx.fillStyle="#faf9f5";
    ctx.fillRect(0,0,640,360);
    ctx.fillStyle="#dfe4eb";
    for(let y=19;y<360;y+=22) ctx.fillRect(0,y,640,1);
    const at=path.getPointAtLength(length*t/3);
    ctx.save();
    ctx.translate(96+at.x*.67,151+at.y*.5);
    ctx.rotate(.54+.102*Math.sin(4*t));
    ctx.shadowColor="#32251d34";
    ctx.shadowBlur=5;
    ctx.shadowOffsetX=3;
    ctx.shadowOffsetY=3;
    const body=ctx.createLinearGradient(-8,0,8,0);
    body.addColorStop(0,"#242527");
    body.addColorStop(.28,"#62666a");
    body.addColorStop(.65,"#36383c");
    body.addColorStop(1,"#17181a");
    ctx.fillStyle=body;
    ctx.beginPath();ctx.roundRect(-8,-160,16,160,5);ctx.fill();
    ctx.fillStyle="#d9b398";
    ctx.beginPath();ctx.roundRect(-25,-50,240,115,40);ctx.fill();
    ctx.fillStyle="#e2bea0";
    ctx.beginPath();ctx.roundRect(-20,-52,96,38,19);ctx.fill();
    ctx.fillStyle="#efcdb4";
    ctx.beginPath();ctx.roundRect(-19,-17,118,39,19);ctx.fill();
    ctx.restore();
  };
}

export function pen(id, root) {
  root.innerHTML = `<section class="pen-studio">
    <div class="panel pen-import">
      <input type=file accept="video/*" hidden>
      <div class="row"><button class="primary" data-open>Choose video</button>
      <button data-demo>Try sample</button><label class="shape">Example <select data-shape><option value=hello>Cursive hello</option><option value=spiral>Spiral</option><option value=wave>Wave</option></select></label></div>
      <p data-file>Drop a recording here. A steady side view of the pen works best. The page can be out of sight.</p>
    </div>
    <p role=status></p>
    <div data-controls hidden>
      <div class="row pen-toolbar">
        <div class="segments" aria-label="Tracking method">
          <button data-plain aria-pressed="true">Ordinary pen</button>
          <button data-marked aria-pressed="false">Color marker</button>
        </div>
        <button data-pick>Find pen</button><button data-swap>Reverse direction</button>
      </div>
      <p data-guide></p>
      <div class="pen-panes">
        <div>
          <h3>Source video</h3>
          <div class="pen-view"><canvas aria-label="Source video. Select the back end, then the grip." data-source></canvas></div>
          <div class="row playback"><button data-play>Play</button><input aria-label="Source time" type=range data-time min="0" step=".001" value=0><output data-second></output></div>
        </div>
        <div>
          <h3>Estimated path</h3>
          <div class="pen-view" style="position:relative">
            <canvas data-trace width=800 height=450 aria-label="Estimated movement of pen tip"></canvas>
            <span data-cursor hidden></span>
            <span data-empty>Trace the pen to see its path</span>
          </div>
          <p data-quality></p>
        </div>
      </div>
      <section class="pen-settings">
        <div data-barrel class="row">
          <label>Hidden length <input type=range min=0 max=220 step=1 value=60 data-offset><output data-distance>60%</output></label>
          <label>Pen width <input type=range min=3 max=60 step=1 value=14 data-diameter><output data-thick>14 px</output></label>
        </div>
        <p data-advice>Adjust the dashed line so its orange end reaches the estimated tip. The percentage is relative to the visible section. Change it after tracing without rerunning the tracker.</p>
        <div data-pigment class=row hidden>
          <label>Marker <input type=color data-color value="#fb305c"></label>
          <label>Tolerance <input type=range data-tol min=5 max=180 value=64> <output data-limit>64</output></label>
          <label>Min. area (px) <input data-area type=number value=5 min=1 max=2000></label>
        </div>
        <div class="row pen-range">
          <label>Start (s) <input data-start type=number value=0 min=0 step=".001"></label>
          <label>End (s) <input data-end type=number min=0 step=".001"></label>
          <label>Samples/s <select data-fps><option>12</option><option>24</option><option selected>30</option><option>60</option></select></label>
          <button class=primary data-run>Trace pen</button>
          <button data-stop hidden>Stop</button>
        </div>
        <div class="row trim-here"><button data-in>Start here</button><button data-out>End here</button><button data-full>Reset range</button></div>
        <progress data-progress hidden style="width:100%"></progress>
        <p data-log role=status></p>
      </section>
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
      <p>Scrub to compare the source with the estimated path. A pen lift can look like a stroke. Remove those sections before exporting. Camera shake and changes in depth can distort the path.</p>
    </div></section>`;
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
  let plain=true, seed=null, pending=null, raw=null, frameTime=0;
  const offset=()=>+$("offset").value/100;
  const read=()=>preview.getImageData(0,0,source.width,source.height);
  function dot(p,color) {
    preview.beginPath(); preview.arc(p.x,p.y,5,0,2*Math.PI);
    preview.fillStyle=color;preview.fill();
    preview.lineWidth=2;preview.strokeStyle="white";preview.stroke();
  }
  function overlay(pose){
    if(!raw)return;
    preview.putImageData(raw,0,0);
    if (!plain)return;
    if (pending){dot(pending,"#0071e3");return;}
    if(!pose)return;
    const {a,b}=pose,c=tip(pose,offset());
    preview.save();
    function line(p,q,color,width){
      preview.beginPath();preview.moveTo(p.x,p.y);preview.lineTo(q.x,q.y);
      preview.lineWidth=width;preview.strokeStyle=color;preview.stroke();
    }
    line(a,b,"#007aff44",+$("diameter").value);
    line(a,b,"#007aff",2);
    preview.setLineDash([5,4]);line(b,c,"#f57818",2);
    preview.restore();
    dot(a,"#0071e3");dot(b,"#0071e3");dot(c,"#f57818");
  }
  function redraw(){
    if(!raw)return;
    const i=records.length? Math.round((frameTime-records[0].t)*+$("fps").value):-1;
    const r=records[i];
    overlay(r ? (r.reason==="removed" ? null:r.pose) : Math.abs(frameTime-(seed?.time??-1))<.02 ? seed:null);
  }
  function setSeed(a,b,diameter){
    seed={a,b,time:frameTime,gray:luminance(raw.data)};
    pending=null;
    if(diameter)$("diameter").value=diameter;
    $("thick").textContent=$("diameter").value+" px";
    $("guide").textContent="Check the blue line. To correct it, tap the back end of the pen, then the exposed barrel nearest the grip. The orange dot estimates the tip.";
    $("swap").disabled=false;
    overlay(seed);
  }
  function auto(){
    if(!ready || running || !raw)return;
    pause();clear();pending=null;seed=null;
    const s=suggest(luminance(raw.data),source.width,source.height);
    if(s)setSeed(s.a,s.b,s.diameter);
    else {
      overlay(null);
      $("guide").textContent="Select the pen manually. Tap its back end, then the exposed barrel nearest the grip.";
      $("swap").disabled=true;
    }
  }
  function method(value){
    plain=value;pending=null;seed=null;
    $("plain").setAttribute("aria-pressed",plain);
    $("marked").setAttribute("aria-pressed",!plain);
    for(const key of ["barrel","pick","swap","advice"])$(key).hidden=!plain;
    $("pigment").hidden=plain;
    $("guide").textContent=plain?"Find a clear frame and select the pen.":"Click a distinct color on the pen in the source video.";
    clear();overlay(null);
    if(plain && ready)auto();
  }
  $("plain").onclick=()=>method(true);
  $("marked").onclick=()=>method(false);
  $("pick").onclick=auto;
  $("swap").onclick=()=>{
    if(!seed)return;
    clear();pending=null;
    [seed.a,seed.b]=[seed.b,seed.a];
    move(seed.time);
  };
  $("offset").oninput=()=>{
    $("distance").textContent=$("offset").value+"%";
    const update=r=>{if(r.pose&&r.reason!=="removed")r.point=tip(r.pose,offset());};
    records.forEach(update);
    exclusions.forEach(list=>list.forEach(update));
    if(records.length)render();
    redraw();
  };
  $("diameter").oninput=()=>{
    clear();$("thick").textContent=$("diameter").value+" px";redraw();
  };
  $("in").onclick=()=>{pause();$("start").value=frameTime.toFixed(3);clear();if(plain)auto();};
  $("out").onclick=()=>{pause();$("end").value=Math.min(duration,frameTime).toFixed(3);clear();};
  $("full").onclick=()=>{clear();$("start").value=0;$("end").value=Math.min(900/+$("fps").value,duration);};

  function marks() {
    $("from").textContent = (+$("time").value).toFixed(3) + " s";
    $("until").textContent = (+$("time").value).toFixed(3) + " s";
  }
  const clear = () => {
    $("empty").hidden=false;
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
    if(pending && Math.abs(t-pending.time)>.001)pending=null;
    cursorAt(t);
    if (sample) sample(preview, t);
    else preview.drawImage(video, 0, 0, source.width, source.height);
    frameTime=t;
    raw=read();
    if(!running)redraw();
    $("second").textContent = t.toFixed(2) + " s";
    $("time").value = t;
  }
  function move(t) {
    if (sample) show(t);
    else video.currentTime = Math.min(t, Math.max(0, duration - 0.001));
  }
  function busy(state) {
    for (const key of [
      "plain","marked","pick","swap","in","out","full","offset","diameter",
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
    $("stop").hidden = !state;
    $("swap").disabled=state||!seed;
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
    method(true);
    status.textContent = "";
    $("quality").textContent = "Waiting for a trace.";
  }
  function open(input) {
    dispose();
    raw=null;seed=null;pending=null;
    clear();
    busy(false);
    $("controls").hidden = true;
    $("file").textContent = input
      ? input.name
      : "Synthetic pen movement · " + $("shape").value;
    if (!input) {
      sample = makeSample($("shape").value);
      $("offset").value=58; $("distance").textContent="58%";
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
    $("offset").value=60;$("distance").textContent="60%";
    $("fps").value = 30;
    status.textContent = "Opening video…";
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onloadeddata = async () => {
      const player=video;
      try {
        if(player.duration>.05) await waitForFrame(player,.001,new AbortController().signal);
        if(video!==player)return;
        setup(video.videoWidth, video.videoHeight, video.duration);
      } catch (e) {
        if(player===video)notify(e);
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
    if(plain){
      clear();
      if(!pending){
        pending={x,y,time:frameTime};
        seed=null;$("swap").disabled=true;
        overlay(null);
        $("guide").textContent="Now tap the same pen near the grip, just before it disappears behind the hand.";
      }else if(Math.hypot(pending.x-x,pending.y-y)<18){
        $("guide").textContent="Move farther along the pen. Choose at least 18 pixels of visible barrel.";
      }else setSeed(pending,{x,y});
      return;
    }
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
        plain ? "No continuous path. Pick a clearer view of the cap, adjust the width, or trim the clip." : "No continuous path. Select the marker in the source and adjust tolerance.";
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
    $("empty").hidden=true;
    redraw();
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
    if(plain && (!seed || seed.time<from-.002 || seed.time>to+.002)){
      $("log").textContent="Choose a frame inside the selected range, then tap Find pen or select two points on the pen.";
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
      // Follow both ways from the chosen calibration frame. Always register
      // against the original patch, never paint the overlay onto the input.
      const anchor=plain?Math.min(count-1,Math.max(0,Math.round((seed.time-from)*fps))):0;
      const positions=[];
      for(let k=anchor;k<count;k++) positions.push(k);
      for(let k=anchor-1;k>=0;k--) positions.push(k);
      let follow;
      for(let j=0;j<count;j++){
        const i=positions[j],t=from+i/fps;
        if(plain && (i===anchor || i===anchor-1))follow=followBarrel(seed.gray,source.width,source.height,seed.a,seed.b,+$("diameter").value);
        // A timestamp rounded to the previous frame boundary can return
        // the preceding decoded image. Step 1 ms inside the desired frame.
        if (video) await waitForFrame(video, Math.min(t+.001,duration-.0001), controller.signal);
        controller.signal.throwIfAborted();
        show(t);
        if(plain){
          const match=follow(luminance(raw.data));
          records[i]={...match,point:tip(match.pose,offset()),t};
          overlay(match.pose);
        }else records[i]={...next(find(raw.data,color,tolerance,area)),t};
        progress.value=j+1;
        if(j%5===0){
          $("log").textContent="Tracking "+(j+1)+" of "+count+" frames…";
          await new Promise(resolve=>setTimeout(resolve,0));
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
      if (running === controller) records=[];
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
    const rows = records.map(({ t, point, reason, score, pose }) =>
      [
        t.toFixed(5),
        point?.x.toFixed(3),
        point?.y.toFixed(3),
        point?.area,
        reason, score?.toFixed(4), pose?.a.x.toFixed(2), pose?.a.y.toFixed(2), pose?.b.x.toFixed(2), pose?.b.y.toFixed(2),
      ].join(","),
    );
    save(
      new Blob(["time_s,x_px,y_px,area_px,status,correlation,back_x,back_y,grip_x,grip_y\n" + rows.join("\n")], {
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
