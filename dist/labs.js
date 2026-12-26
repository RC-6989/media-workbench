import {download, waveFile} from './media.js';

const modes={
  hum:{
    prompt:'Look for a faint electrical hum in a recording. Use at least 5 seconds of audio, preferably 30 or more. A strong tone alone cannot prove when or where a clip was made.',
    options:'<label>Nominal frequency <select data-mode><option value="0">Automatic</option><option value="50">50 Hz</option><option value="60">60 Hz</option></select></label>',
    headline:'Frequency over time',units:'Hz',csv:'seconds,frequency_hz,local_snr_db',
    note:'Two-second windows measure phase drift at the fundamental or its second or third harmonic. The plot shows equivalent grid frequency. Gaps indicate weak signals. Fans and other tones can mimic grid hum.',
    source:'https://www.swgde.org/documents/published-complete-listing/09-a-001-swgde-electric-network-frequency-discussion-paper/'
  },
  room:{
    prompt:'Record a single hand clap, then stay quiet for two seconds. Compare how quickly sound fades in different spaces. Use the same microphone and distance in each room.',
    headline:'Energy decay',units:'dB',csv:'seconds_after_peak,relative_energy_db',
    note:'The estimate fits the decay between −5 and −25 dB and extrapolates to −60 dB. Noise reduction, automatic gain and additional sounds can distort the result. Different spaces can have similar decay times.',
    source:'https://pmc.ncbi.nlm.nih.gov/articles/PMC6375510/'
  },
  stereo:{
    prompt:'Check whether the left and right channels of a stereo recording arrive together. Use synchronized channels with distinct sounds in both. A mono file cannot provide this measurement.',
    options:'<label>Search range <select data-mode><option value="3">±3 ms</option><option value="1">±1 ms</option><option value="8">±8 ms</option></select></label>',
    headline:'Channel delay',units:'ms',csv:'seconds,right_delay_ms,correlation,lag_samples',
    note:'Every quarter second the analyzer compares changes in both channels. A positive delay means the right side arrives later. Repeated tones, echoes or unrelated tracks can give ambiguous peaks, which are skipped. Delay alone cannot determine a 3D location.'
  }
};
function example(id){
  const rate=16000, n=rate*({hum:38,room:3,stereo:8}[id]);
  let state=2026;
  const noise=()=>((state=state*16807%2147483647)/1073741824-1);
  let phase=0;
  const a=Float32Array.from({length:n},(_,i)=>{
    const t=i/rate;
    if(id==='room')return .00007*noise()+(t<.25?0:.84*noise()*10**(-3*(t-.25)/.8));
    if(id==='hum'){
      phase+=2*Math.PI*(120+.06*Math.sin(t*.53)+.035*Math.cos(t*1.2))/rate;
      return .05*Math.sin(phase)+.016*noise();
    }
    return noise()*.13*(.56+.44*Math.cos(6*t));
  });
  const channels=[a];
  if(id==='stereo')channels.push(a.map((_,i)=>.8*(a[i-Math.round(12+6*Math.sin(i/rate*1.1))]||0)+.003*noise()));
  return {channels,rate};
}
function chart(canvas,rows,units,other){
  const c=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
  const traces=[rows,...(other?[other]:[])];
  const values=traces.flatMap(a=>a.map(r=>r[1]).filter(Number.isFinite));
  let low=Math.min(...values),high=Math.max(...values);
  if(units==='dB'){low=-60;high=0;}
  else{
    const margin=Math.max((high-low)*.2,units==='Hz' ? .01:.05);
    low-=margin;high+=margin;
  }
  const duration=Math.max(...traces.map(a=>a.at(-1)[0]),.01);
  c.fillStyle='#f5f7fb';c.fillRect(0,0,W,H);
  c.font='23px system-ui';c.fillStyle='#525866';c.textAlign='right';
  for(let i=0;i<5;i++){
    const y=34+i*(H-98)/4;
    c.fillText((high-i*(high-low)/4).toFixed(units==='Hz'?3:units==='ms'?2:0),107,y+8);
    c.strokeStyle='#d9dfe8';c.lineWidth=1.5;c.beginPath();c.moveTo(125,y);c.lineTo(W-38,y);c.stroke();
  }
  c.textAlign='center';
  for(let i=0;i<6;i++)c.fillText((duration*i/5).toFixed(duration<2?2:1)+'s',125+i*(W-163)/5,H-19);
  traces.forEach((a,j)=>{
    c.strokeStyle=j?'#a04dd0':'#0071e3';c.lineWidth=4;c.lineJoin='round';c.lineCap='round';c.beginPath();
    let live=false;
    for(const [t,y] of a){
      if(!Number.isFinite(y)){live=false;continue;}
      const x=125+t/duration*(W-163),pos=34+(high-Math.max(low,y))/(high-low)*(H-98);
      if(live)c.lineTo(x,pos);else {c.moveTo(x,pos);c.lineTo(x+.1,pos);}
      live=true;
    }
    c.stroke();
  });
  return duration;
}
export function labs(id,root){
  const m=modes[id];
  root.innerHTML=`<div class="sound-lab">
  <p>${m.prompt}</p>
  <div class="panel"><div class="row"><input hidden type=file accept="audio/*,video/*" data-file>
    <button class="primary" data-open>Choose recording</button><button data-example>Try sample</button>
  </div><p data-name>Drop audio or video here · Up to 80 MB and ${id==='room'?1:5} minutes</p></div>
  <div class="row" data-player hidden><audio controls data-audio></audio>${m.options||''}</div>
  <p role=status data-status></p>
  <section data-report hidden>
    <div class="metrics" data-values></div>
    <div class="row"><h3>${m.headline} · ${m.units}</h3><output data-readout></output></div>
    <canvas width="1190" height="420" data-chart aria-label="${m.headline}"></canvas>
    <p data-summary></p>
    <div class="row"><button class="primary" data-csv>Download CSV</button><button data-png>Save chart</button>
    ${id==='stereo'?'':`<button data-compare>${id==='hum'?'Match reference CSV':'Compare another clap'}</button><input hidden type=file data-extra accept="${id==='hum' ? '.csv':'audio/*,video/*'}">`}
    </div>
    <p data-comparison></p>
    <details><summary>How to read this result</summary>
      <p>${m.note} ${m.source?'<a href="'+m.source+'" target="_blank" rel="noopener">Method reference</a>':''}</p>
      ${id==='hum'?'<p>To compare, load a clip of at least 22 seconds and supply a longer reference CSV with seconds and grid Hz at half-second intervals. You can use a previous export. Results show the best relative time offset, not a verified timestamp.</p>':''}
    </details>
  </section></div>`;
  const $=k=>root.querySelector('[data-'+k+']');
  const audio=$('audio'), chartEl=$('chart');
  let current,last,job,version=0,url,span;
  function dispose(){
    version++;job?.terminate();audio.pause();audio.removeAttribute('src');audio.load();
    if(url) URL.revokeObjectURL(url);
    current=last=url=null;
  }
  async function decode(file){
    if(file.size>80e6)throw Error('Choose a file under 80 MB.');
    const context=new OfflineAudioContext(2,1,44100);
    const buffer=await context.decodeAudioData(await file.arrayBuffer());
    if(buffer.duration>(id==='room'?60:300))throw Error('Trim the recording to the supported duration.');
    return {channels:Array.from({length:Math.min(id==='stereo'?2:1,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i)),rate:buffer.sampleRate};
  }
  function display(r){
    last=r;
    const p=v=>Math.round(v*100)+'%';
    const cards=id==='hum'?[['Median',r.center.toFixed(3)+' Hz'],['Detected tone',r.freq+' Hz'],['Usable windows',p(r.coverage)]]:
      id==='room'?[['Estimated RT60',r.center.toFixed(2)+' s'],['Fit R²',r.r2.toFixed(3)],['Peak above floor',r.dynamic.toFixed(1)+' dB']]:
      [['Median delay',r.center.toFixed(3)+' ms'],['10–90% span',r.spread.toFixed(3)+' ms'],['Usable windows',p(r.coverage)]];
    $('values').innerHTML=cards.map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('');
    $('summary').textContent=id==='hum'?'The '+r.grid+' Hz family gave the strongest narrow tone. Click the chart to listen at a specific point.':
      id==='room'?'The sound peaked at '+r.at.toFixed(3)+' s. The curve shows the energy remaining after that peak.':
      (Math.abs(r.center)<.02?'The median channel timing is nearly aligned.':(r.center>0?'Left':'Right')+' leads at the median.')+(r.coverage<.5?' Fewer than half the windows had a reliable peak.':'')+(r.rows.filter(v=>v[2]<-.5).length>r.rows.length/2?' The channels may have opposite polarity.':'');
    span=chart(chartEl,r.rows,m.units);
    $('report').hidden=false;
    $('status').textContent='';
    $('readout').textContent='';
    $('comparison').textContent='';
  }
  function measure(data,done){
    job?.terminate();
    const worker=job=new Worker(new URL('./acoustic-worker.js',import.meta.url),{type:'module'});
    $('status').textContent='Analyzing locally…';
    worker.onmessage=({data})=>{
      if(job!==worker)return;
      worker.terminate();
      $('status').textContent=data.error||'';
      if(!data.error)done(data.result);
    };
    worker.onerror=()=>{if(job===worker)$('status').textContent='Analysis unavailable. Reload the page and try again.';};
    worker.postMessage({id,setting:+$('mode')?.value||0,...data});
  }
  async function load(file){
    dispose();const ticket=version;
    $('report').hidden=$('player').hidden=true;
    $('name').textContent=file?.name||'Synthetic example · generated on this device';
    $('status').textContent='Reading audio…';
    try{
      const result=file?await decode(file):example(id);
      if(ticket!==version)return;
      current=result;
      const {channels,rate}=result;
      const blob=file||new Blob([waveFile(channels,rate,0,channels[0].length,false)],{type:'audio/wav'});
      audio.src=url=URL.createObjectURL(blob);
      $('player').hidden=false;
      if($('mode'))$('mode').selectedIndex=0;
      measure(current,display);
    }catch(e){if(ticket===version)$('status').textContent='Cannot open recording. '+e.message;}
  }
  $('open').onclick=()=>$('file').click();
  $('file').onchange=e=>{const f=e.target.files[0];if(f)load(f);e.target.value='';};
  root.ondragover=e=>e.preventDefault();
  root.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files[0])load(e.dataTransfer.files[0]);};
  $('example').onclick=()=>load();
  if($('mode'))$('mode').onchange=()=>{version++;$('report').hidden=true;measure(current,display);};
  $('csv').onclick=()=>download(new Blob([m.csv+'\n'+last.rows.map(row=>row.join(',')).join('\n')],{type:'text/csv'}),id+'.csv');
  $('png').onclick=()=>chartEl.toBlob(blob=>download(blob,id+'.png'));
  function hover(e){
    const rect=chartEl.getBoundingClientRect();
    const t=Math.max(0,Math.min(1,((e.clientX-rect.left)*1190/rect.width-125)/1027))*span;
    const row=last.rows.reduce((a,b)=>Math.abs(a[0]-t)<Math.abs(b[0]-t)?a:b);
    $('readout').textContent=row[0].toFixed(3)+' s · '+(row[1]===null?'Uncertain':row[1].toFixed(3)+' '+m.units);
    if(e.type==='click')audio.currentTime=row[0]+(last.at||0);
  }
  chartEl.onpointermove=chartEl.onclick=hover;
  if($('compare')){
    $('compare').onclick=()=>$('extra').click();
    $('extra').onchange=async e=>{
      const file=e.target.files[0];e.target.value='';
      if(!file)return;
      const ticket=++version;
      try{
        if(id==='room'){
          const clip=await decode(file);
          if(ticket!==version)return;
          measure(clip,r=>{
            span=chart(chartEl,last.rows,m.units,r.rows);
            $('comparison').textContent='First clap (blue) '+last.center.toFixed(2)+' s · Second clap (purple) '+r.center.toFixed(2)+' s · Difference '+Math.abs(r.center-last.center).toFixed(2)+' s.';
          });
        }else{
          if(file.size>12e6)throw Error('Limit the reference to 12 MB.');
          const lines=(await file.text()).trim().split(/\r?\n/);
          if(ticket!==version)return;
          if(!Number.isFinite(+lines[0].split(',')[0]))lines.shift();
          const reference=lines.map(line=>{const [x,y]=line.split(',');return [+x,y?.trim()?+y:null];});
          if(reference.some(([x,y],i)=>!Number.isFinite(x)||(y!==null&&!(Math.abs(y-last.grid)<.5))||(i&&Math.abs(x-reference[i-1][0]-.5)>.002)))throw Error('Use half-second rows of elapsed seconds and grid Hz in the same frequency family.');
          measure({reference,rows:last.rows},r=>{
            const weak=r.score<.8||(r.alternative!==null&&r.score-r.alternative<.05);
            $('comparison').textContent=(weak?'Inconclusive. ':'')+'Best offset '+r.offset.toFixed(1)+' s · Correlation '+r.score.toFixed(3)+(r.alternative===null?' · No independent alternative offset.':' · Next separate peak '+r.alternative.toFixed(3))+'. Verify against independent evidence.';
          });
        }
      }catch(error){if(ticket===version)$('status').textContent=error.message;}
    };
  }
  return dispose;
}
