import {locate} from "./locate.js";
import {followMotion} from "./flow.js";
import {calibrate} from "./calibration.js";
import {analyse,layout,readTrack,pageMapping} from "./review.js";
import { sampleButton } from "./samples.js";
import {luminance, suggest, tip, followBarrel, followFeature} from "./barrel.js";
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

export function pen(id, root) {
  root.innerHTML = `<section class="pen-studio">
    <div class="panel pen-import">
      <input type=file accept="video/*" hidden>
      <div class="row"><button class="primary" data-open>Choose video</button>
      <button data-import>Open CSV</button><button data-demo>Try sample</button></div>
      <p data-file>Choose a recording, then tap Analyze video. No setup movements needed.</p>
      <button data-hidden-demo>Try hidden handwriting</button>
    </div>
    <details class="pen-guide"><summary>How to get a clearer reading</summary>
      <p>Use a steady close-up of one word. Keep the upper shaft, grip and hand in frame. The tip and writing can be hidden. Strong blur, an edge-on camera and a pen moving out of view can make the result unreadable.</p>
    </details>
    <p role=status></p>
    <div data-controls hidden>
      <div class="motion-start"><button data-analyze class=primary>Analyze video</button>
      <span>Automatic pen detection · English word estimates</span></div>
      <div class="row pen-toolbar">
        <div class="segments" aria-label="Tracking method">
          <button data-plain aria-pressed="true">Barrel</button><button data-feature aria-pressed="false">Tip or grip</button>
          <button data-marked aria-pressed="false">Color</button>
        </div>
        <button data-pick>Find pen</button><button data-swap>Reverse direction</button>
      </div>
      <p data-guide></p>
      <div class="pen-panes">
        <div>
          <h3>Source video</h3>
          <div class="pen-view"><canvas aria-label="Source video. Tap the shaft and then the nib." data-source></canvas></div>
          <p role=status data-mapping></p>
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
        <p data-advice>Move the orange dot to the estimated tip. Set hidden length to zero for a visible tip.</p>
        <div data-patchrow class=row hidden><label>Patch size <input type=range data-patch min=18 max=80 value=36><output data-patchsize>36 px</output></label></div>
        <div data-pigment class=row hidden>
          <label>Marker <input type=color data-color value="#fb305c"></label>
          <label>Tolerance <input type=range data-tol min=5 max=180 value=64> <output data-limit>64</output></label>
          <label>Min. area (px) <input data-area type=number value=5 min=1 max=2000></label>
        </div>
        <div class="row pen-range">
          <label>Start (s) <input data-start type=number value=0 min=0 step=".001"></label>
          <label>End (s) <input data-end type=number min=0 step=".001"></label>
          <label>Samples/s <select data-fps><option>12</option><option>24</option><option selected>30</option><option>60</option></select></label>
          <button data-run>Trace selection</button>
          <button data-stop hidden>Stop</button>
        </div>
        <div class="row trim-here"><button data-in>Start here</button><button data-out>End here</button><button data-full>Reset range</button></div>
        <progress data-progress hidden style="width:100%"></progress>
        <p data-log role=status></p>
      </section>
      <div data-post hidden>
        <section class="motion-reading" aria-label="Word estimates">
          <div class="motion-title"><h3>Possible words</h3><span>Beta</span></div>
          <div data-words aria-live="polite"></div>
          <p data-wordnote></p>
        </section>
        <details class="trace-tools" open><summary>Adjust handwriting</summary>
          <div class="row">
            <button data-auto>Level writing</button>
            <button data-rotate>Rotate 90°</button>
            <button data-original>Camera view</button>
            <button data-erase aria-pressed="false">Erase strokes</button>
            <button data-undo disabled>Undo edit</button>
          </div>
          <details class="plane">
            <summary>Correct an angled view</summary>
            <p>For a fixed camera, mark a rectangle on the writing surface, such as the page itself. Use the writer’s left and right. The rectangle should surround the writing.</p>
            <div class=row><label>Width ÷ height <input data-ratio type=number min=".1" max="10" step=".01" value=".77"></label>
            <button data-map>Mark corners</button><button data-unmap disabled>Clear corners</button></div>
            <details><summary>Older guided recordings</summary>
            <p>Optional for clips recorded with a reference rectangle. Hold the pen briefly at each corner clockwise from the upper left, then at the first letter.</p>
            <button data-calibrate>Use five pauses</button><p data-calstatus role=status></p></details>
          </details>
          <div class="trace-sliders">
            <label>Rotation <input data-angle type=range min=-180 max=180 step=1 value=0><output data-degrees></output></label>
            <label>Height <input data-stretch type=range min=50 max=320 value=100 step=5><output data-factor></output></label>
            <label>Smoothing <input data-smooth type=range min=0 max=6 value=2><output data-radius>2</output></label>
            <label>Width <input data-size type=range min=1 max=20 value=4><output data-width>4</output></label>
          </div>
          <div class="row">
            <label><input data-x type=checkbox> Mirror</label>
            <label><input data-y type=checkbox> Flip vertically</label>
            <label>Pen lifts <select data-lifts><option value="off">Off</option><option value="lines">Line breaks</option><option value="balanced" selected>Balanced</option><option value="sensitive">Sensitive</option></select></label>
          </div>
          <p data-confidence></p>
          <div data-gaps></div>
        </details>
        <details><summary>Remove a section of the path</summary>
          <p>Use the source slider to find the start and end of a pen lift or a tracking error. Removed samples become gaps in the trace and are marked in the CSV.</p>
          <div class=row>
            <button data-a>Mark start</button><output data-from></output>
            <button data-b>Mark end</button><output data-until></output>
            <button data-remove>Remove section</button>
          </div><p data-warning role=status></p>
        </details>
        <div class="row trace-actions"><button data-png class=primary>Download PNG</button><button data-svg>SVG</button><button data-csv>CSV</button></div>
      </div>
      <p>Tap a stroke to jump to that moment. Use Erase strokes to brush away unwanted marks. PNG and SVG save the corrected view. CSV keeps the source coordinates and flags estimated lifts.</p>
    </div></section>`;
  const $ = (key) => root.querySelector("[data-" + key + "]");
  const tuning=root.querySelector('.trace-tools');
  const exports=root.querySelector('.trace-actions');
  tuning.before(exports);
  const settings=root.querySelector('.pen-settings');
  const range=document.createElement('details');
  range.className='clip-options';
  range.innerHTML='<summary>Time range and frame rate</summary>';
  const runRow=document.createElement('div');
  runRow.className='row run-panel';
  runRow.append($("run"),$("stop"));
  range.append(root.querySelector(".pen-range"),root.querySelector(".trim-here"));
  settings.append(range,runRow,$("progress"),$("log"));
  const file = root.querySelector("input[type=file]"),
    status = root.querySelector("[role=status]");
  const source = $("source"),
    preview = source.getContext("2d", { willReadFrequently: true });
  const trace = $("trace"),
    ctx = trace.getContext("2d");
  let video,
    url,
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
  root.querySelector(".pen-settings").before($("post"));
  let analysis, adjusted=[], ticket=0, csvOnly=false;
  const setupDetails=document.createElement("details");
  setupDetails.innerHTML="<summary>Tracking settings</summary>";
  setupDetails.className="setup-details";
  setupDetails.open=true;
  settings.before(setupDetails);
  setupDetails.append(settings);
  const restored=new Set();
  let corners=null,mapping=null,firstStroke=0;
  $("calibrate").onclick=()=>{
    pause();
    try{
      const {transform,first}=calibrate(records,+$("ratio").value);
      resetPage();
      mapping=transform;firstStroke=first;
      $("unmap").disabled=false;
      $("calstatus").textContent="Calibrated from pen motion. Writing starts at "+records[first].t.toFixed(2)+" s.";
      analysis=analyse(projected());setting("balanced",0);render();
    }catch(e){$("calstatus").textContent=e.message;}
  };
  const projected=()=>mapping?records.map((r,i)=>r.point?{...r,point:i<firstStroke?null:mapping(r.point)}:r):records;
  function resetPage(){
    firstStroke=0;$("calstatus").textContent="";
    corners=mapping=null;
    $("map").textContent="Mark corners";$("mapping").textContent="";
    $("unmap").disabled=true;
  }
  function promptCorner(){
    $("mapping").textContent="Tap the "+["top left","top right","bottom right","bottom left"][corners.length]+" corner · "+(corners.length+1)+" of 4";
  }
  $("map").onclick=()=>{
    pause();
    if(corners){corners=null;$("map").textContent="Mark corners";$("mapping").textContent="";redraw();return;}
    corners=[];$("map").textContent="Cancel";promptCorner();
    source.scrollIntoView({block:"center"});
  };
  $("unmap").onclick=()=>{resetPage();startReview();};
  function assignCorner(point){
    corners.push(point);redraw();
    if(corners.length<4){promptCorner();return;}
    try{
      const transform=pageMapping(corners,+$("ratio").value);
      const marked=records.filter(r=>r.point);
      if(marked.filter(r=>transform(r.point)).length<.9*marked.length)
        throw Error("Too many points outside this area. Mark a larger rectangle around the writing.");
      firstStroke=0;$("calstatus").textContent="";
      mapping=transform;
      $("unmap").disabled=false;
      $("mapping").textContent="Perspective corrected. Change the aspect ratio by marking the corners again.";
      corners=null;
      $("map").textContent="Mark corners";
      analysis=analyse(projected());
      setting("balanced",0);render();
    }catch(e){
      $("mapping").textContent=e.message;
      corners=null;$("map").textContent="Mark corners";redraw();
    }
  }
  const setting=(mode,angle,height=100)=>{
    $("angle").value=angle;
    $("stretch").value=height;
    $("lifts").value=mode;
    $("x").checked=$("y").checked=false;
    restored.clear();
  };
  function startReview(){
    analysis=analyse(projected());
    setting("balanced",analysis.angle);
    marks();
    render();
  }
  $("auto").onclick=()=>{analysis=analyse(projected());setting("balanced",analysis.angle);render();};
  $("original").onclick=()=>{resetPage();analysis=analyse(records);setting("off",0);render();};
  $("rotate").onclick=()=>{$("angle").value=(+$("angle").value+630)%360-180;render();};
  function review(){
    const angle=+$("angle").value,height=+$("stretch").value/100,mode=$("lifts").value;
    $("degrees").textContent=angle+"°";
    $("factor").textContent=Math.round(height*100)+"%";
    let list=layout(projected(),analysis,{angle,height,mode,restored});
    if(mapping&&!list.some((r,i)=>r.point&&list[i+1]?.point)){
      resetPage();analysis=analyse(records);
    }
    if(!list.some((r,i)=>r.point&&list[i+1]?.point)){
      list=layout(projected(),analysis,{angle,height,mode:"off"});
      $("lifts").value="off";
    }
    const lifts=analysis.lifts.filter(g=>list[g.lo].hover||restored.has(g.lo));
    const active=lifts.filter(g=>list[g.lo].hover);
    const missing=records.filter(r=>r.reason==="missing"||r.reason==="ambiguous"||r.reason==="jump").length;
    const weak=records.filter(r=>r.score!=null&&r.score<.8).length;
    const issues=missing>records.length*.08 || weak>records.length*.25 || analysis.span<8;
    const msg=issues?"Tracking is uncertain. Check for drift. ":"";
    $("confidence").textContent=msg+(active.length?
      active.length+" possible lifts hidden. Select a time to restore or hide the move.":
      "No lifts hidden. Use Sensitive for smaller moves or erase connectors on the trace.")+
      " Movement alone cannot confirm contact.";
    $("gaps").replaceChildren();
    for(const g of lifts){
      const b=document.createElement("button"),hidden=list[g.lo].hover;
      b.textContent=(hidden?"Restore ":"Hide ")+(g.line?"return ":"")+records[g.lo].t.toFixed(2)+"–"+records[g.hi].t.toFixed(2)+" s";
      b.onclick=()=>{
        if(hidden)restored.add(g.lo);else restored.delete(g.lo);
        pause();move(records[g.lo].t);render();
      };
      $("gaps").append(b);
    }
    return list;
  }
  function eraseMode(enabled){
    $("erase").setAttribute("aria-pressed",enabled);
    $("erase").textContent=enabled?"Finish erasing":"Erase strokes";
    trace.classList.toggle("erasing",enabled);
  }
  $("erase").onclick=()=>eraseMode(!trace.classList.contains("erasing"));
  let wiping=null;
  function atTrace(e){
    const r=trace.getBoundingClientRect();
    return [(e.clientX-r.left)*800/r.width,(e.clientY-r.top)*450/r.height];
  }
  function eraseAt(e){
    if(!wiping)return;
    const p=atTrace(e),a=wiping.prev||p,dx=p[0]-a[0],dy=p[1]-a[1];
    const size=800*9/trace.getBoundingClientRect().width;
    replay.forEach((pos,i)=>{
      if(!pos)return;
      const x=pos[0]-a[0],y=pos[1]-a[1];
      const t=Math.min(1,Math.max(0,(x*dx+y*dy)/(dx*dx+dy*dy||1)));
      if(Math.hypot(x-t*dx,y-t*dy)<=size)wiping.indices.add(i);
    });
    ctx.strokeStyle="#ff596677";ctx.lineWidth=size*2;ctx.beginPath();
    ctx.moveTo(...a);ctx.lineTo(...p);ctx.stroke();
    wiping.prev=p;
  }
  trace.onpointerdown=e=>{
    if(!e.isPrimary||!records.length||running)return;
    if(!trace.classList.contains("erasing")){
      const [x,y]=atTrace(e);
      let nearest=40,index=-1;
      replay.forEach((p,i)=>{if(p){const d=Math.hypot(p[0]-x,p[1]-y);if(d<nearest){nearest=d;index=i;}}});
      if(index>=0){pause();move(records[index].t);}
      return;
    }
    trace.setPointerCapture(e.pointerId);
    wiping={indices:new Set()};eraseAt(e);
  };
  trace.onpointermove=e=>{if(e.isPrimary)eraseAt(e);};
  trace.onlostpointercapture=()=>{
    if(!wiping||!records.length)return;
    const {indices}=wiping;
    wiping=null;
    const next=records.map((r,i)=>indices.has(i)?{...r,point:null,reason:"removed"}:r);
    if(indices.size && strokes(next,0).length){
      exclusions.push(records);records=next;$("undo").disabled=false;
    }
    render();
  };
  async function importTrack(file,token){
    try{
      if(file.size>2000000)throw Error("Choose a track under 2 MB.");
      const list=readTrack(await file.text());
      if(token!==ticket||!root.isConnected)return;
      records=list;
      csvOnly=true;feature=false;
      root.classList.add("csv-only");
      $("controls").hidden=false;
      const first=list[0].t,last=list.at(-1).t;
      duration=last;
      $("time").min=first;$("time").max=last;
      move(first);
      const pose=list.find(r=>r.pose&&r.point);
      if(pose){
        const {a,b}=pose.pose;
        $("offset").value=Math.round(100*Math.hypot(pose.point.x-b.x,pose.point.y-b.y)/(Math.hypot(a.x-b.x,a.y-b.y)||1));
        $("distance").textContent=$("offset").value+"%";
      }
      $("barrel").hidden=!pose;
      $("pigment").hidden=true;
      $("guide").textContent="Imported "+file.name+" · "+first.toFixed(2)+"–"+last.toFixed(2)+" s. Only saved frames are available.";
      status.textContent="";
      startReview();
    }catch(e){notify(e);}
  }

  let manualExtension=false, feature=false, plain=true, seed=null, pending=null, raw=null, frameTime=0;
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
    if(corners){
      preview.save();preview.beginPath();
      corners.forEach(p=>preview.lineTo(p.x,p.y));
      preview.lineWidth=2;preview.strokeStyle="#007aff";preview.stroke();
      corners.forEach(p=>dot(p,"#007aff"));
      preview.restore();
      return;
    }
    if(feature){
      const i=records.length?Math.round((frameTime-records[0].t)*+$("fps").value):-1;
      const center=records[i]?.point??(!records.length&&seed&&Math.abs(seed.time-frameTime)<.03?seed.a:null);
      if(center){
        const size=+$("patch").value;
        preview.strokeStyle="#007aff";preview.lineWidth=2;
        preview.strokeRect(center.x-size/2,center.y-size/2,size,size);
        dot(center,"#f57818");
      }
      return;
    }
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
    $("guide").textContent="Check the blue line. To make a manual selection, tap two points along the pen toward the nib.";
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
      $("guide").textContent="Analyze video searches for a moving pen. You can also tap two points along the shaft toward the tip.";
      $("swap").disabled=true;
    }
  }
  function method(value,point=false){
    feature=point;plain=value;
    $("feature").setAttribute("aria-pressed",feature);
    $("patchrow").hidden=!feature;pending=null;seed=null;
    $("plain").setAttribute("aria-pressed",plain&&!feature);
    $("marked").setAttribute("aria-pressed",!plain);
    for(const key of ["barrel","pick","swap","advice"])$(key).hidden=!plain||feature;
    $("pigment").hidden=plain;
    $("guide").textContent=plain?"Find a clear frame and select the pen.":"Click a distinct color on the pen in the source video.";
    clear();overlay(null);
    if(feature)$("guide").textContent="Tap the nib, grip or another distinct detail. Keep the square around a feature that moves with the pen. A grip trace only approximates tip motion.";
    else if(plain && ready)auto();
  }
  $("plain").onclick=()=>method(true);
  $("feature").onclick=()=>method(true,true);
  $("patch").oninput=()=>{clear();$("patchsize").textContent=$("patch").value+" px";redraw();};
  $("marked").onclick=()=>method(false);
  $("pick").onclick=auto;
  $("swap").onclick=()=>{
    if(!seed)return;
    clear();pending=null;
    [seed.a,seed.b]=[seed.b,seed.a];
    move(seed.time);
  };
  $("offset").oninput=()=>{
    manualExtension=true;
    if(firstStroke){resetPage();$("calstatus").textContent="Hidden length changed. Use the pauses again to recalibrate.";}
    $("distance").textContent=$("offset").value+"%";
    const update=r=>{if(r.pose&&r.reason!=="removed")r.point=tip(r.pose,offset());};
    records.forEach(update);
    exclusions.forEach(list=>list.forEach(update));
    if(records.length){analysis=analyse(projected());restored.clear();render();}
    redraw();
  };
  $("diameter").oninput=()=>{
    clear();$("thick").textContent=$("diameter").value+" px";redraw();
  };
  $("in").onclick=()=>{pause();$("start").value=frameTime.toFixed(3);clear();if(plain&&!feature)auto();};
  $("out").onclick=()=>{pause();$("end").value=Math.min(duration,frameTime).toFixed(3);clear();};
  $("full").onclick=()=>{clear();$("start").value=0;$("end").value=Math.min(900/+$("fps").value,duration);};

  function marks() {
    $("from").textContent = (+$("time").value).toFixed(3) + " s";
    $("until").textContent = (+$("time").value).toFixed(3) + " s";
  }
  const clear = () => {
    reading++;clearTimeout(delay);
    resetPage();eraseMode(false);
    wiping=null;
    $("empty").hidden=false;
    replay = [];
    $("cursor").hidden = true;
    exclusions.length = 0;
    $("undo").disabled = true;
    $("warning").textContent = "";
    records = [];
    markup = "";
    $("post").hidden = true;
    root.classList.remove("reviewing");
    setupDetails.open=true;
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
    const index = csvOnly ? records.findIndex(r=>r.t>=t-.0001) : Math.round((t - records[0].t) * +$("fps").value);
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
    preview.drawImage(video, 0, 0, source.width, source.height);
    frameTime=t;
    raw=read();
    if(!running)redraw();
    $("second").textContent = t.toFixed(2) + " s";
    $("time").value = t;
  }
  function move(t) {
    if(csvOnly){$("time").value=t;$("second").textContent=t.toFixed(2)+" s";cursorAt(t);return;}
    video.currentTime = Math.min(t, Math.max(0, duration - 0.001));
  }
  function busy(state) {
    for (const key of [
      "analyze","feature","patch","plain","marked","pick","swap","in","out","full","offset","diameter",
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
    $("analyze").textContent=state?"Analyzing…":"Analyze video";
    $("analyze").setAttribute("aria-busy",String(state));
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
    source.parentElement.classList.toggle("portrait",h>w);
    source.width = Math.max(1, Math.round(w * scale));
    source.height = Math.max(1, Math.round(h * scale));
    source.style.width = "auto";
    source.style.maxWidth = "100%";
    duration = d;
    $("time").max = d;
    $("fps").value=d<=30 ? 30 : d<=37.5 ? 24 : 12;
    $("start").value = 0;
    $("end").value = Math.min(900/+$("fps").value, d);
    $("start").max = d;
    $("end").max = d;
    $("controls").hidden = false;
    ready = true;
    show(0);
    method(true);
    status.textContent = d>+$("end").value ? "First "+$("end").value+" seconds selected. Adjust the time range to include later writing." : "";
    $("quality").textContent = "Waiting for a trace.";
  }
  function open(input, example=false) {
    range.open=false;
    dispose();
    raw=null;seed=null;pending=null;
    clear();
    busy(false);
    $("controls").hidden = true;
    $("file").textContent = input.name;
    csvOnly=false;root.classList.remove("csv-only");$("time").min=0;
    const token=++ticket;
    if(/\.csv$/i.test(input.name))return importTrack(input,token);
    manualExtension=false;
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
        // Some decoders emit seeked while the canvas still contains
        // an empty frame. Re-prime the decoder without advancing the
        // selected time or changing a genuinely blank first frame.
        const empty=()=>{
          const data=raw.data;
          for(let i=0;i<data.length;i+=64){
            if(data[i]>6||data[i+1]>6||data[i+2]>6)return false;
          }
          return true;
        };
        if(empty()&&player.duration>.05){
          const signal=new AbortController().signal;
          await waitForFrame(player,Math.min(.12,player.duration/2),signal);
          if(player!==video||running)return;
          await waitForFrame(player,.001,signal);
          if(player!==video||running)return;
          await new Promise(resolve=>setTimeout(resolve,40));
          if(player!==video||running)return;
          show(0);
        }
        if(example==="hidden"){
          $("analyze").click();
        }else if (example) {
          // The sample uses a manually selected pair, just like two taps.
          setSeed({x:194,y:217},{x:155,y:105},51);
          $("offset").value=0;
          $("distance").textContent="0%";
          $("guide").textContent="Play the clip to compare the pen and its trace.";
          run();
        }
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
  $("open").onclick = () => {file.accept="video/*";file.click();};
  $("import").onclick = () => {file.accept=".csv,text/csv";file.click();};
  file.onchange = () => {
    if (file.files.length) open(file.files[0]);
    file.value = "";
  };
  sampleButton(root,id,([clip])=>open(clip,true));
  $("hidden-demo").onclick=async()=>{
    const current=ticket;
    $("hidden-demo").disabled=true;
    try{
      const res=await fetch(new URL("./samples/pen-motion.mp4",import.meta.url));
      if(!res.ok)throw Error();
      const blob=await res.blob();
      if(!root.isConnected||current!==ticket)return;
      root.querySelector(".source-dock").classList.add("compact");
      open(new File([blob],"pen-motion.mp4",{type:"video/mp4"}),"hidden");
    }catch{if(current===ticket)status.textContent="Could not open the recording. Please try again.";}
    finally{$("hidden-demo").disabled=false;}
  };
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
      const t = video.currentTime;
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
    if(corners){assignCorner({x,y});return;}
    if(feature){
      clear();
      seed={a:{x,y},time:frameTime,gray:luminance(raw.data)};
      $("guide").textContent="Point selected. Adjust the patch to exclude the background, then trace.";
      redraw();return;
    }
    if(plain){
      clear();
      if(!pending){
        pending={x,y,time:frameTime};
        seed=null;$("swap").disabled=true;
        overlay(null);
        $("guide").textContent="Tap the nib. If hidden, tap the last visible point toward it, then set Hidden length.";
      }else if(Math.hypot(pending.x-x,pending.y-y)<18){
        $("guide").textContent="Move farther along the pen. Choose at least 18 pixels of visible barrel.";
      }else{
        // A manual second tap ends at the nib unless the user set an extension.
        if(!manualExtension){
          $("offset").value=0;
          $("distance").textContent="0%";
        }
        setSeed(pending,{x,y});
      }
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
  let reader,reading=0,delay;
  function requestWords(){
    const version=++reading,words=$("words"),note=$("wordnote");
    clearTimeout(delay);
    words.textContent="Reading pen motion…";note.textContent="";
    const fail=()=>{words.textContent="The word model could not load. Your trace is still available.";};
    delay=setTimeout(()=>{
      if(!root.isConnected||version!==reading)return;
      if(!reader){
        try{reader=new Worker(new URL("./word-worker.js",import.meta.url),{type:"module"});}
        catch{return fail();}
        reader.onerror=()=>{reader?.terminate();reader=null;fail();};
        reader.onmessage=({data})=>{
          if(data.version!==reading)return;
          if(data.error)return fail();
          words.replaceChildren();
          if(!data.result.length){
            words.textContent="No reliable word match";
            note.textContent="Try a shorter range around one word. Check that the blue line stays on the pen.";
            return;
          }
          for(const {a,b,free,words:options} of data.result){
            const row=document.createElement("div"),time=document.createElement("button");
            time.textContent=records[a].t.toFixed(1)+"–"+records[b].t.toFixed(1)+" s";
            time.onclick=()=>{pause();move(records[a].t);};
            row.append(time);
            for(const [i,word] of options.entries()){
              const el=document.createElement(i?"span":"strong");
              el.textContent=word;row.append(el);
            }
            if(!free){
              const flag=document.createElement("span");
              flag.textContent="Low confidence";
              row.append(flag);
            }
            words.append(row);
          }
          note.textContent=data.result.some(r=>!r.free)?"Low confidence means the reader needed the word list to get that spelling. Check the trace.":"A reader also found the leading spelling without the word list. Check the trace for tracking errors.";
        };
      }
      const path=projected().map(r=>r.point?[r.point.x*($("x").checked?-1:1),r.point.y*($("y").checked?-1:1)]:null);
      reader.postMessage({version,path,fps:(records.length-1)/(records.at(-1).t-records[0].t)});
    },180);
  }
  function render() {
    adjusted=review();
    const groups = strokes(
      adjusted,
      +$("smooth").value,
      $("x").checked,
      $("y").checked,
    );
    const tracked = records.filter((r) => r.point).length;
    const ambiguous = records.filter((r) => r.reason === "ambiguous").length;
    const jumps = records.filter((r) => r.reason === "jump").length;
    const removed = records.filter((r) => r.reason === "removed").length;
    const missing = records.length - ambiguous - tracked - jumps - removed;
    $("quality").textContent=tracked+" / "+records.length+" frames located · "+groups.length+(groups.length===1?" stroke · ":" strokes · ")+(missing+jumps+ambiguous)+" lost"+(removed?" · "+removed+" erased":"");
    if (!groups.length) {
      $("post").hidden=true;root.classList.remove("reviewing");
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
    replay = adjusted.map(({ point }, i) => {
      if (!point || (!adjusted[i - 1]?.point && !adjusted[i + 1]?.point))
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
    requestWords();
    if(!root.classList.contains("reviewing")){
      setupDetails.open=!matchMedia("(max-width:720px)").matches;
      tuning.open=!matchMedia("(max-width:720px)").matches;
      range.open=false;
    }
    root.classList.add("reviewing");
    $("empty").hidden=true;
    redraw();
  }
  for (const key of ["smooth", "size", "x", "y","lifts","angle","stretch"])
    $(key).oninput = () => {
      $("radius").textContent = $("smooth").value;
      $("width").textContent = $("size").value;
      render();
    };
  async function run(automatic=false) {
    if (!ready || running) return;
    pause();
    clear();
    const from = +$("start").value,
      to = +$("end").value,
      fps = +$("fps").value;
    const count = Math.ceil((to - from) * fps-1e-7),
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
    if(!automatic && plain && (!seed || seed.time<from-.002 || seed.time>to+.002)){
      $("log").textContent="Choose a frame inside the time range and mark the pen in the preview.";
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
      if(automatic){
        const frames=[];
        $("log").textContent="Finding the moving pen…";
        for(const index of [0,5,11,18,28]){
          await waitForFrame(video,Math.min(duration-.0001,from+Math.min(index,count-1)/fps+.001),controller.signal);
          controller.signal.throwIfAborted();
          show(from+Math.min(index,count-1)/fps);
          frames.push(raw.data);
        }
        const w=source.width,h=source.height,base=luminance(frames[0]);
        const found=locate(frames,w,h)||suggest(base,w,h);
        if(!found)throw Error("No moving shaft found. Tap the shaft twice or use Tip or grip.");
        seed={...found,gray:base,time:from};
        $("diameter").value=found.diameter;
        $("thick").textContent=$("diameter").value+" px";
        $("guide").textContent="The blue line follows the shaft. The orange point estimates the nib.";
      }
      // Follow both ways from the chosen calibration frame. Always register
      // against the original patch, never paint the overlay onto the input.
      const anchor=plain?Math.min(count-1,Math.max(0,Math.round((seed.time-from)*fps))):0;
      const positions=[];
      for(let k=anchor;k<count;k++) positions.push(k);
      for(let k=anchor-1;k>=0;k--) positions.push(k);
      let follow;
      for(let j=0;j<count;j++){
        const i=positions[j],t=from+i/fps;
        if(plain && (i===anchor || i===anchor-1))follow=automatic?followMotion(seed.gray,source.width,source.height,seed):feature?followFeature(seed.gray,source.width,source.height,seed.a,+$("patch").value):followBarrel(seed.gray,source.width,source.height,seed.a,seed.b,+$("diameter").value);
        // A timestamp rounded to the previous frame boundary can return
        // the preceding decoded image. Step 1 ms inside the desired frame.
        if (video) await waitForFrame(video, Math.min(t+.001,duration-.0001), controller.signal);
        controller.signal.throwIfAborted();
        show(t);
        if(plain){
          const match=follow(luminance(raw.data),automatic?raw.data:undefined);
          records[i]=feature?{...match,t}:{...match,point:tip(match.pose,offset()),t};
          overlay(match.pose);
        }else records[i]={...next(find(raw.data,color,tolerance,area)),t};
        progress.value=j+1;
        if(j%5===0){
          $("log").textContent="Tracking "+(j+1)+" of "+count+" frames…";
          if(automatic)$("analyze").textContent="Tracking "+Math.floor(100*(j+1)/count)+"%";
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
      startReview();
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
  $("analyze").onclick=()=>{
    if(!ready||running||csvOnly)return;
    $("offset").value=60;$("distance").textContent="60%";manualExtension=false;
    method(true);run(true);
  };
  $("run").onclick = ()=>run();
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
    const rows = records.map(({ t, point, reason, score, pose },i) =>
      [
        t.toFixed(5),
        point?.x.toFixed(3),
        point?.y.toFixed(3),
        point?.area,
        reason, score?.toFixed(4), pose?.a.x.toFixed(2), pose?.a.y.toFixed(2), pose?.b.x.toFixed(2), pose?.b.y.toFixed(2),
        i<firstStroke?"calibration":adjusted[i]?.hover?"possible_lift":point?"path":"gap",replay[i]?.[0].toFixed(3),replay[i]?.[1].toFixed(3),
      ].join(","),
    );
    save(
      new Blob(["time_s,x_px,y_px,area_px,status,correlation,back_x,back_y,grip_x,grip_y,motion,view_x,view_y\n" + rows.join("\n")], {
        type: "text/csv",
      }),
      "csv",
    );
  };
  return () => {
    reading++;clearTimeout(delay);reader?.terminate();
    dispose();
    root.ondragover = root.ondrop = null;
  };
}
