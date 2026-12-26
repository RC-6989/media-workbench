// Measurements use linear PCM. Missing estimates are null, never silent zeros.
const logDb=x=>10*Math.log10(Math.max(1e-15,x));
function quantile(values,fraction=.5){
  const a=values.filter(Number.isFinite).sort((a,b)=>a-b);
  return a.length ? a[Math.floor((a.length-1)*fraction)] : null;
}

// Project each two-second Hann window onto the complex sinusoid at the
// nominal harmonic. An integer-second carrier keeps successive phase
// observations in the same coordinate system for a half-second hop.
export function hum(samples,rate,base=0){
  if(samples.length<rate*5)throw Error("Choose at least five seconds. A steady 30-second recording works best.");
  const hop=Math.round(rate/2), n=4*hop;
  function windows(freq,limit=Infinity){
    const c=new Float32Array(n),s=new Float32Array(n);
    for(let j=0;j<n;j++){
      const a=2*Math.PI*j/rate,win=(1-Math.cos(2*Math.PI*j/n))/n;
      c[j]=Math.cos(a*freq)*win;s[j]=-Math.sin(a*freq)*win;
    }
    const out=[];
    for(let i=0;i+n<=samples.length&&out.length<limit;i+=hop){
      let x=0,y=0;
      for(let k=0;k<n;k++){x+=samples[i+k]*c[k];y+=samples[i+k]*s[k];}
      out.push({phase:Math.atan2(y,x),power:x*x+y*y});
    }
    return out;
  }
  const candidates=[];
  for(const grid of base?[base]:[50,60])for(const multiple of [1,2,3]){
    const freq=grid*multiple;
    const power=quantile(windows(freq,25).map(z=>z.power));
    const noise=quantile([-4,-2.5,2.5,4].flatMap(d=>windows(freq+d,25).map(z=>z.power)));
    candidates.push({grid,multiple,freq,noise,score:logDb(power/Math.max(1e-12,noise))});
  }
  const {grid,multiple,freq,noise}=candidates.sort((a,b)=>b.score-a.score)[0];
  const signal=windows(freq),lo=windows(freq-3),hi=windows(freq+3);
  let prev=false;
  const rows=[];
  for(let i=0;i<signal.length;i++){
    const snr=logDb(signal[i].power/Math.max(1e-12,noise*.1,(lo[i].power+hi[i].power)/2));
    const valid=snr>=10 && signal[i].power>1e-11;
    if(i>0){
      const diff=signal[i].phase-signal[i-1].phase;
      const drift=Math.atan2(Math.sin(diff),Math.cos(diff))*rate/(2*Math.PI*hop*multiple);
      rows.push([(i+1.5)*hop/rate,valid&&prev&&Math.abs(drift)<.35?grid+drift:null,snr]);
    }
    prev=valid;
  }
  const usable=rows.map(r=>r[1]).filter(Number.isFinite);
  if(usable.length<Math.max(3,.35*rows.length))throw Error("No stable mains tone above the nearby noise. Try a longer, unfiltered recording.");
  return {grid,freq,rows,center:quantile(usable),coverage:usable.length/rows.length};
}

// Reference rows must be evenly spaced half-second grid-frequency estimates.
// The runner-up outside a nearby overlap helps expose non-unique matches.
export function align(rows,reference){
  if(rows.length<40 || reference.length<rows.length)throw Error("Compare a clip of at least 22 seconds with a longer half-second reference.");
  if(rows.length*(reference.length-rows.length+1)>6e7)throw Error("Narrow the reference range before matching.");
  const scores=[];
  for(let start=0;start<=reference.length-rows.length;start++){
    let a=0,b=0,aa=0,bb=0,ab=0,n=0;
    for(let j=0;j<rows.length;j++){
      const x=rows[j][1],y=reference[start+j][1];
      if(!Number.isFinite(x)||!Number.isFinite(y)) continue;
      a+=x;b+=y;aa+=x*x;bb+=y*y;ab+=x*y;n++;
    }
    const va=aa-a*a/n, vb=bb-b*b/n;
    if(n<rows.length*.85||Math.min(va,vb)/n<1e-6)continue;
    scores.push({start,score:(ab-a*b/n)/Math.sqrt(va*vb)});
  }
  scores.sort((x,y)=>y.score-x.score);
  if(!scores.length)throw Error("Too many gaps or too little variation for a meaningful comparison.");
  const best=scores[0],other=scores.find(s=>Math.abs(s.start-best.start)>6);
  return {offset:reference[best.start][0]-rows[0][0],score:best.score,alternative:other?.score??null};
}

// Reject weak, periodic or competing correlation peaks. A positive delay
// means that the right channel lags the left. This is not a 3D bearing.
export function stereo(left,right,rate,maxMs=3){
  if(!right)throw Error("Use a true stereo recording. Mono contains no channel timing difference.");
  const reach=Math.round(rate*maxMs/1000),rows=[];
  const step=Math.round(rate/4),n=Math.min(4096,step-reach*2-2);
  const scores=new Float64Array(2*reach+1);
  for(let start=0;start+step<=left.length;start+=step){
    const x=start+Math.floor((step-n)/2);
    let best=0;
    for(let lag=-reach;lag<=reach;lag++){
      let xy=0,xx=0,yy=0;
      for(let j=x;j<x+n;j++){
        const a=left[j]-left[j-1],b=right[j+lag]-right[j+lag-1];
        xy+=a*b;xx+=a*a;yy+=b*b;
      }
      const i=lag+reach;
      scores[i]=Math.min(xx,yy)>1e-9*n?xy/Math.sqrt(xx*yy):0;
      if(Math.abs(scores[i])>Math.abs(scores[best]))best=i;
    }
    const peak=Math.abs(scores[best]);
    let rival=0;
    for(let i=0;i<scores.length;i++)if(Math.abs(i-best)>3)rival=Math.max(rival,Math.abs(scores[i]));
    const valid=peak>.28 && peak-rival>.09 && best>0 && best<scores.length-1;
    const l=Math.abs(scores[best-1]),r=Math.abs(scores[best+1]);
    const frac=valid ? .5*(l-r)/(l-2*peak+r||1):0;
    rows.push([(start+step*.5)/rate,valid?1000*(best-reach+frac)/rate:null,scores[best],valid?best-reach:null]);
  }
  const values=rows.map(r=>r[1]).filter(Number.isFinite);
  if(values.length<2)throw Error("No unique delay found. Try a stereo clip with distinct sounds shared between channels, or increase the search range.");
  return {rows,center:quantile(values),coverage:values.length/rows.length,spread:quantile(values,.9)-quantile(values,.1)};
}

// Reverse-integrated sound energy and a straight-line fit from -5 to -25 dB.
// Assumes an isolated impulse followed by a stationary, quiet noise floor.
export function room(samples,rate){
  let peak=0,at=0;
  for(let i=0;i<samples.length;i++)if(Math.abs(samples[i])>peak){peak=Math.abs(samples[i]);at=i;}
  if(peak<.002 || samples.length-at<rate*.55)throw Error("Use one distinct clap followed by at least a second of quiet.");
  const step=Math.max(1,Math.round(rate*.005)),energy=[];
  for(let i=at;i+step<=samples.length&&i<at+rate*6;i+=step){
    let sum=0;for(let j=i;j<i+step;j++)sum+=samples[j]**2;
    energy.push(sum/step);
  }
  const noise=Math.max(1e-14,quantile(energy.slice(-40)));
  const dynamic=logDb(Math.max(...energy)/noise);
  if(dynamic<35)throw Error("Not enough decay above the noise. Record a single sharper clap with a longer quiet tail.");
  let end=energy.length-40;
  for(let i=5;i+9<energy.length;i++){
    if(energy.slice(i,i+10).every(v=>v<noise*4)){end=i;break;}
  }
  let integrated=0;
  const rows=[];
  for(let i=end-1;i>=0;i--){
    integrated+=Math.max(0,energy[i]-noise);
    rows.push([i*step/rate,integrated]);
  }
  rows.reverse();
  if(!integrated)throw Error("Could not isolate the impulse.");
  for(const row of rows)row[1]=logDb(row[1]/integrated);
  const fit=rows.filter(r=>r[1]<=-5&&r[1]>=-25);
  if(fit.length<6)throw Error("Too few decay samples. Try a less damped room or a cleaner impulse.");
  const avg=k=>fit.reduce((s,r)=>s+r[k],0)/fit.length;
  const x=avg(0),y=avg(1);
  let xx=0,xy=0,yy=0;
  for(const [t,v] of fit){xx+=(t-x)**2;xy+=(t-x)*(v-y);yy+=(v-y)**2;}
  const r2=xy*xy/(xx*yy);
  if(!(r2>.9 && xy<0))throw Error("The decay is uneven. Use one isolated clap without speech or music.");
  return {rows,center:-60*xx/xy,r2,dynamic,at:at/rate};
}
