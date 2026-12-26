import {sampleButton} from "./samples.js";
import { costs, solve, detectPaper } from "./seams.js";
export function strip(root) {
  root.innerHTML = `<div class="panel"><div class="row"><button class="primary" id=pick>Choose images</button><input hidden aria-label="Strip images" type=file multiple accept="image/*"><button id=sample>Try sample</button></div>
<p>Drop one scan or 2–15 individual strip images. Use vertical pieces from one page, cropped to the same height.</p></div>
<div class="strip-controls" hidden><label>Strips in scan <input id=count type=number min=2 max=15 value=8></label><button id=detect disabled>Detect gaps</button><button id=solve class=primary>Match edges</button><button id=reset>Reset order</button></div>
<p role=status></p><canvas></canvas><div class=row id=order></div>
<div class=row><button id=turn disabled>Rotate selected 180°</button><button id=undo disabled>Undo</button><button id=flip>Rotate page 180°</button></div>
<p class=hint>Select two strips in the image or by number to swap them. Select one strip to correct its orientation. Use Detect gaps for light paper on a dark background. Blank edges can give equally good matches.</p>
<div class=row><button id=save class=primary>Download PNG</button><button id=csv>Export seams CSV</button></div>`;
  const $ = (s) => root.querySelector(s),
    canvas = $("canvas"),
    ctx = canvas.getContext("2d"),
    status = $("[role=status]"),
    count = $("#count");
  let parts = [],
    order = [],
    cost,
    selected = -1,
    original,
    sample = true,
    version = 0;
  const history=[];
  $("#pick").onclick=()=>$("input").click();
  function remember(){
    history.push({order:order.slice(),parts:parts.slice()});
    if(history.length>16)history.shift();
  }
  function rotate(p){
    const out=document.createElement("canvas");
    out.width=p.width;out.height=p.height;
    const c=out.getContext("2d");
    c.translate(p.width,p.height);c.rotate(Math.PI);c.drawImage(p,0,0);
    out.left=c.getImageData(0,0,1,p.height).data;
    out.right=c.getImageData(p.width-1,0,1,p.height).data;
    return out;
  }
  $("#turn").onclick=()=>{
    if(selected<0)return;
    remember();const id=order[selected];
    parts[id]=rotate(parts[id]);cost=costs(parts);selected=-1;draw();
  };
  $("#flip").onclick=()=>{
    if(!parts.length)return;
    remember();parts=parts.map(rotate);order.reverse();cost=costs(parts);selected=-1;draw();
  };
  $("#undo").onclick=()=>{
    const prev=history.pop();if(!prev)return;
    parts=prev.parts;order=prev.order;cost=costs(parts);selected=-1;draw();
  };
  canvas.onclick=e=>{
    const bounds=canvas.getBoundingClientRect();
    let x=(e.clientX-bounds.left)*canvas.width/bounds.width;
    for(const [i,id] of order.entries()){
      x-=parts[id].width;
      if(x<0){$("#order").children[i].click();break;}
    }
  };
  function draw() {
    $("#turn").disabled=selected<0;
    $("#undo").disabled=!history.length;
    canvas.width = parts.reduce((sum, p) => sum + p.width, 0);
    canvas.height = parts[0].height;
    let x = 0;
    $("#order").replaceChildren();
    order.forEach((id, i) => {
      const p = parts[id];
      ctx.drawImage(p, x, 0);
      x += p.width;
      let b = document.createElement("button");
      b.textContent = id + 1;
      b.className = selected === i ? "primary" : "";
      b.onclick = () => {
        if (selected < 0) selected = i;
        else {
          if(selected!==i)remember();
          [order[i], order[selected]] = [order[selected], order[i]];
          selected = -1;
        }
        draw();
      };
      $("#order").append(b);
    });
    const mean =
      order.slice(1).reduce((a, v, i) => a + cost[order[i]][v], 0) /
      (order.length - 1);
    status.textContent =
      (sample ? "Sample · " : "") +
      canvas.width +
      " × " +
      canvas.height +
      " px · Mean seam difference " +
      mean.toFixed(2) +
      " / 255 (lower is closer)";
  }
  function prepare(files, spans) {
    let n = spans?.length ?? (files.length === 1 ? Number(count.value) : files.length);
    if (!Number.isInteger(n) || n < 2 || n > 15)
      throw Error("Choose 2–15 strips.");
    let h = Math.min(2400, ...files.map((f) => f.height)),
      widths = files.map((f) => (f.width * h) / f.height);
    let scale = Math.min(1, 6000 / widths.reduce((a, b) => a + b, 0));
    h = Math.max(1, Math.round(h * scale));
    history.length=0;
    parts = Array.from({ length: n }, (_, i) => {
      let one = files.length === 1,
        f = files[one ? 0 : i],
        p = document.createElement("canvas");
      let a = one ? Math.round((i * f.width) / n) : 0,
        b = one ? Math.round(((i + 1) * f.width) / n) : f.width;
      if (spans) [a,b] = spans[i];
      if (b <= a) throw Error("Image is too narrow.");
      p.width = Math.max(1, Math.round(((b - a) * h) / f.height));
      p.height = h;
      let c = p.getContext("2d");
      c.fillStyle = "white";
      c.fillRect(0, 0, p.width, h);
      c.drawImage(f, a, 0, b - a, f.height, 0, 0, p.width, h);
      p.left = c.getImageData(0, 0, 1, h).data;
      p.right = c.getImageData(p.width - 1, 0, 1, h).data;
      return p;
    });
    if (sample) parts = [4, 1, 6, 3, 7, 0, 2, 5].map((i) => parts[i]);
    cost = costs(parts);
    original = files;
    $("#detect").disabled = sample || files.length > 1;
    count.disabled = sample || files.length > 1;
    count.value = n;
    selected=-1;order=parts.map((_,i)=>i);draw();
  }
  $("#detect").onclick = () => {
    const img = original[0];
    const scan = document.createElement("canvas");
    scan.width = Math.min(6000, img.width);
    scan.height = Math.min(256, img.height);
    const c = scan.getContext("2d");
    c.drawImage(img, 0, 0, scan.width, scan.height);
    const spans = detectPaper(c.getImageData(0, 0, scan.width, scan.height));
    if (spans.length < 2 || spans.length > 15) {
      status.textContent = "Found " + spans.length + " strips. Use 2–15 light strips with dark gaps. Previous result retained.";
      return;
    }
    prepare(original, spans.map(pair => pair.map(x => Math.round(x * img.width / scan.width))));
    $("#solve").click();
    status.textContent = "Detected " + spans.length + " strips · " + status.textContent;
  };
  $("#reset").onclick = () => {
    remember();
    selected = -1;
    order = parts.map((_, i) => i);
    if (parts.length) draw();
  };
  $("#solve").onclick = () => {
    if (cost) {
      remember();
      selected = -1;
      order = solve(cost);
      draw();
    }
  };
  count.onchange = () => {
    try {
      prepare(original);
    } catch (e) {
      status.textContent = e.message;
    }
  };
  async function load(files, example=false) {
    let ticket = ++version;
    try {
      if (files?.length > 15) throw Error("Choose up to 15 images.");
      let imgs = await Promise.all(Array.from(files, (f) => createImageBitmap(f)));
      if (ticket !== version) return;
      sample = example;
      if (sample) count.value = 8;
      prepare(imgs);
      showEditor(true);
    } catch (e) {
      status.textContent = e.message + " Previous result retained.";
    }
  }
  $("input").onchange = (e) => { if(e.target.files.length)load(e.target.files);e.target.value="";};
  root.ondragover = (e) => e.preventDefault();
  root.ondrop = (e) => {
    e.preventDefault();
    load(e.dataTransfer.files);
  };
  sampleButton(root,"strip",files=>load(files,true));
  function download(blob, name) {
    let a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  $("#save").onclick = () => canvas.toBlob((b) => download(b, "assembled.png"));
  $("#csv").onclick = () =>
    download(
      new Blob([
        "left,right,mean_difference\n" +
          order
            .slice(1)
            .map((v, i) => [order[i] + 1, v + 1, cost[order[i]][v]].join(","))
            .join("\n"),
      ]),
      "seams.csv",
    );
  function showEditor(show){
    for(const node of root.children)if(node.matches(".strip-controls, canvas, .row, .hint"))node.hidden=!show;
  }
  showEditor(false);
}
