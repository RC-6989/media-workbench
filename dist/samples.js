// Source records and adaptation details are in SAMPLES.md.
const library={
  pen:["Calligraphy in motion","Follow the nib across a line of cursive.","writing","lettering.mp4"],
  strip:["Mountain in eight pieces","Match the ridgeline across eight shuffled strips.","../peak","../peak.jpg"],
  clean:["A Ljubljana crosswalk","Compare passing pedestrians with the rebuilt street.","street-view","street.mp4"],
  motion:["Headlights in Cologne","Map the cars moving through the intersection.","headlights","night-drive.mp4"],
  cuts:["Three city views","Locate the two edits in this six-second reel.","bus","cities.mp4"],
  scan:["A tilted receipt","Check the corners and straighten the voucher.","receipt","receipt.jpg"],
  track:["Red car in traffic","Follow a sedan as it passes a bus.","traffic","sedan.mp4"],
  light:["Golden Gate at night","Blend headlights into continuous trails.","golden-gate","bridge.mp4"],
  finish:["Cyclist crossing","See when the wheels reach the line.","bike","crosswalk.mp4"],
  ink:["Lincoln’s handwriting","Lift the ink from an 1863 manuscript.","manuscript","manuscript.jpg"],
  diff:["One second apart","Spot what moved between two street photos.","cyclists","cyclists.jpg","crossing.jpg"],
  frames:["San Francisco transit","Explore nine moments in a bus ride.","bus","buses.mp4"],
  palette:["Alpine lake","Pull a palette from the water and mountains.","../lake","../lake.jpg"],
  redact:["A postcard from 1905","Inspect the address mask or draw another.","postcard","postcard.jpg"],
  resize:["Travel collection","Convert three photographs together.","../peak","../lake.jpg","../peak.jpg","golden-gate.jpg"],
  hum:["Mains hum in Poland","Inspect the frequency drift in a 5.5-second recording.","mains","mains.wav"],
  room:["A single hand clap","Measure the sound fading after the clap.","clap","clap.wav"],
  stereo:["Night traffic in Cologne","Compare arrival times as cars pass the microphones.","cologne","cologne.wav"]
};
const asset=name=>new URL('./samples/'+name,import.meta.url).href;
export function cover(id){
  const [, ,name,file]=library[id], audio=file.endsWith('.wav');
  return '<span aria-hidden="true" class="cover '+id+(audio?' wave':'')+'"><img loading="lazy" alt="" src="'+asset(name+(audio?'.png':'.jpg'))+'"></span>';
}
export function sampleButton(root,id,load){
  const [title,detail,,...paths]=library[id];
  const button=root.querySelector('[data-example],[data-demo],#sample');
  const panel=button.closest('.panel');
  const dock=document.createElement('div');
  dock.className='source-dock';
  panel.before(dock);
  dock.append(panel,button);
  button.className='sample-card';
  button.innerHTML=cover(id)+'<span class="sample-copy"><strong>'+title+'</strong><span>'+detail+'</span><b>Try sample <span aria-hidden="true">→</span></b></span>';
  const action=button.querySelector('b');
  const icon=document.createElement('div');
  icon.className='upload-icon';
  icon.innerHTML='<svg width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14v5q0 2 2 2h12q2 0 2-2v-5M12 16V3m-5 5 5-5 5 5"/></svg>';
  panel.prepend(icon);
  let controller;
  function compact(){
    controller?.abort();
    dock.classList.add('compact');
  }
  root.addEventListener('change',e=>{if(e.target.files?.length)compact();},true);
  root.addEventListener('drop',compact,true);
  if(id!=='pen')root.addEventListener('paste',compact,true);
  const note=document.createElement('p');
  note.className='sample-note';
  note.setAttribute('role','status');
  dock.after(note);
  button.onclick=async()=>{
    controller=new AbortController();
    const {signal}=controller;
    button.disabled=true;
    action.textContent='Opening…';
    note.textContent='';
    try{
      const files=await Promise.all(paths.map(async path=>{
        const res=await fetch(asset(path),{signal});
        if(!res.ok)throw Error();
        const blob=await res.blob();
        if(!blob.size||blob.type.includes("text/html"))throw Error();
        return new File([blob],path.split('/').pop(),{type:blob.type});
      }));
      if(!signal.aborted && root.isConnected){
        dock.classList.add('compact');
        await load(files);
      }
    }catch(e){
      if(!signal.aborted)note.textContent='Could not open the sample. Check your connection and try again.';
    }finally{
      button.disabled=false;
      action.textContent=dock.classList.contains('compact')?'Reload sample':'Try sample →';
    }
  };
}
