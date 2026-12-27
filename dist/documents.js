import {sampleButton} from './samples.js';
import {scatter} from './scatter.js';
import {corners,finish} from './paper.js';

export function documents(id,root){
  const many=id==="strip",ink=id==="ink";
  const label=many?"Reconstruction":ink?"Isolated ink":"Straightened page";
  root.innerHTML=`<div class="panel">
    <div class=row><input type=file accept="image/*" hidden ${many?"multiple":""}>
    <button class=primary data-open>${many?"Choose photos":"Choose photo"}</button>
    <button data-example>Try sample</button></div>
    <p>${many?"Use one overhead photo of separated strips or rectangular pieces on a contrasting surface. You can also select individual crops together.":"Photograph the whole page on a contrasting surface. You can also paste an image."}</p>
  </div>
  <p role=status data-state></p>
  <section hidden class="document-result">
    <div class="doc-head"><div class="segments"><button data-after aria-pressed=true>${many?"Result":ink?"Ink":"Scan"}</button><button data-before aria-pressed=false>Original</button></div>
    <button data-save class=primary>Download PNG</button></div>
    <div class="paper-view"><canvas aria-label="${label}"></canvas></div>
    <div class="doc-foot"><p data-meta></p><button data-turn>Rotate 90°</button></div>
    ${many?'':`<div class="doc-options">
      <button data-crop>Edit corners</button>
      <button data-full hidden>Full image</button>
      <label data-format>${ink?"Ink tone":"Finish"} <select>${ink?'<option value=black>Black</option><option value=blue>Blue</option><option value=source>Original</option>':'<option value=clean>Clean color</option><option value=gray>Grayscale</option><option value=mono>Black &amp; white</option><option value=raw>Original light</option>'}</select></label>
      <label data-strength ${ink?"":"hidden"}>Cutoff <input type=range min=4 max=185 value=${ink?36:70}></label>
    </div>`}
  </section>`;
  const $=key=>root.querySelector('[data-'+key+']');
  const input=root.querySelector('input[type=file]'),section=root.querySelector("section");
  const canvas=root.querySelector('canvas'),ctx=canvas.getContext('2d');
  const select=root.querySelector('select'),slider=root.querySelector('input[type=range]');
  let job,generation=0,source,clean,raw,output,points,angle=0,active=-1,editing=false,original=false,meta='';
  const status=text=>$("state").textContent=text;
  function run(images,quad){
    job?.terminate();
    const worker=job=new Worker(new URL('./document-worker.js',import.meta.url),{type:"module"});
    $("save").disabled=true;
    section.hidden=true;
    status(many?"Finding pieces and matching edges…":"Straightening the page and balancing light…");
    worker.onmessage=({data})=>{
      if(worker!==job)return;
      worker.terminate();
      if(data.error){status(data.error);return;}
      ({points,clean,raw,meta}=data);
      section.hidden=false;
      editing=false;active=-1;
      if(!many){$("crop").textContent="Edit corners";$("full").hidden=true;}
      status(data.note||'');
      update();
    };
    worker.onerror=()=>{if(worker===job)status("Could not process this image. Try a smaller photo.");};
    worker.postMessage({id,images,quad});
  }
  async function load(files,sample=false){
    if(!files.length)return;
    const token=++generation;
    job?.terminate();job=null;
    section.hidden=true;
    status('Opening images…');
    try{
      if(files.length>(many?96:1))throw Error(many?"Use up to 96 images.":"Choose a single image.");
      const frames=[];
      const budget=12000000/files.length;
      for(const file of files){
        const bitmap=await createImageBitmap(file);
        try{
          if(token!==generation)return;
          const image=sample&&many?scatter(bitmap):bitmap;
          const scale=Math.min(1,3600/Math.max(image.width,image.height),Math.sqrt(budget/(image.width*image.height)));
          const c=document.createElement("canvas");
          c.width=Math.round(image.width*scale);c.height=Math.round(image.height*scale);
          if(Math.min(c.width,c.height)<5)throw Error("Image is too small.");
          const dc=c.getContext("2d");
          if(!many){dc.fillStyle="white";dc.fillRect(0,0,c.width,c.height);}
          dc.drawImage(image,0,0,c.width,c.height);
          frames.push(dc.getImageData(0,0,c.width,c.height));
        }finally{bitmap.close();}
      }
      source=frames[0];angle=0;
      $("before").hidden=files.length>1;
      if(select){select.selectedIndex=0;slider.value=ink?36:70;}
      run(frames);
    }catch(e){if(token===generation)status(e.name==="InvalidStateError"?"Choose a JPEG, PNG or WebP image.":e.message);}
  }
  function update(){
    output=clean;
    if(ink){
      output=finish(clean,'ink',+slider.value);
      const q=output.data;
      if(select.value!=="black")for(let i=0;i<q.length;i+=4){
        if(select.value==="blue"){q[i]=20;q[i+1]=55;q[i+2]=154;}
        else{q[i]=raw.data[i];q[i+1]=raw.data[i+1];q[i+2]=raw.data[i+2];}
      }
    }else if(!many){
      $("strength").hidden=select.value!=="mono";
      if(select.value==="raw")output=raw;
      else if(select.value!=="clean")output=finish(clean,select.value,+slider.value);
    }
    draw(false);
  }
  function draw(before){
    original=before||editing;
    const a=original?source:output;
    const turns=original?0:angle;
    canvas.width=turns%2?a.height:a.width;
    canvas.height=turns%2?a.width:a.height;
    const data=new ImageData(a.data,a.width,a.height);
    if(!turns)ctx.putImageData(data,0,0);
    else{
      const c=document.createElement('canvas');c.width=a.width;c.height=a.height;
      c.getContext("2d").putImageData(data,0,0);
      ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(turns*Math.PI/2);
      ctx.drawImage(c,-a.width/2,-a.height/2);
    }
    canvas.classList.toggle("transparent",!original&&ink);
    canvas.classList.toggle("corners",editing);
    $("before").setAttribute('aria-pressed',original);
    $("after").setAttribute('aria-pressed',!original);
    $("save").disabled=editing;$("turn").disabled=original;
    $("meta").textContent=(editing?"Drag the blue handles":original?"Original":meta)+" · "+canvas.width+" × "+canvas.height;
    if(editing){
      const r=canvas.width*9/Math.max(20,canvas.clientWidth);
      ctx.beginPath();points.forEach(([x,y])=>ctx.lineTo(x,y));ctx.closePath();
      ctx.lineWidth=r*.24;ctx.strokeStyle='#007aff';ctx.fillStyle='#007aff22';ctx.fill();ctx.stroke();
      for(const [x,y] of points){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle="white";ctx.fill();ctx.stroke();}
    }
  }
  if(!many){
    select.onchange=slider.oninput=update;
    $("crop").onclick=()=>{
      if(editing){
        const valid=points.every(([x,y],i)=>{
          const [u,v]=points[(i+1)%4],[a,b]=points[(i+2)%4];return (u-x)*(b-y)-(v-y)*(a-x)>20;
        });
        if(!valid){status('Keep all four corners in order.');return;}
        run([source],points);return;
      }
      editing=true;$("full").hidden=false;$("crop").textContent="Apply corners";draw(true);
    };
    $("full").onclick=()=>{points=corners(source.width,source.height);draw(true);};
    const point=e=>{
      const r=canvas.getBoundingClientRect();
      return [Math.min(canvas.width-1,Math.max(0,(e.clientX-r.left)*canvas.width/r.width)),Math.min(canvas.height-1,Math.max(0,(e.clientY-r.top)*canvas.height/r.height))];
    };
    canvas.onpointerdown=e=>{
      if(!editing||!e.isPrimary)return;
      canvas.setPointerCapture(e.pointerId);
      const [x,y]=point(e),ds=points.map(([a,b])=>Math.hypot(x-a,y-b));
      active=ds.indexOf(Math.min(...ds));points[active]=[x,y];draw(true);
    };
    canvas.onpointermove=e=>{if(active>=0&&e.isPrimary){points[active]=point(e);draw(true);}};
    canvas.onlostpointercapture=()=>active=-1;
  }
  $("before").onclick=()=>draw(true);
  $("after").onclick=()=>editing?$("crop").click():draw(false);
  $("turn").onclick=()=>{angle=(angle+1)%4;draw(false);};
  $("save").onclick=()=>{
    if(original)draw(false);
    canvas.toBlob(blob=>{
      if(!blob){status("The browser could not create this file.");return;}
      const link=document.createElement('a');link.href=URL.createObjectURL(blob);
      link.download=(many?"reconstructed":id)+".png";link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    });
  };
  $("open").onclick=()=>input.click();
  input.onchange=()=>{load([...input.files]);input.value="";};
  root.ondragover=e=>e.preventDefault();
  root.ondrop=e=>{e.preventDefault();load([...e.dataTransfer.files]);};
  const paste=e=>{if(e.clipboardData.files.length)load([...e.clipboardData.files]);};
  window.addEventListener("paste",paste);
  sampleButton(root,id,files=>load(files,true));
  return ()=>{generation++;job?.terminate();window.removeEventListener("paste",paste);};
}