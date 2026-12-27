// Quantized, dilated temporal CNN. All inference is local, including in workers.
const T=64;
export function network(model){
  const layers=model.map(([scale,data,bias],i)=>{
    const weights=Float32Array.from(atob(data),c=>(c.charCodeAt(0)<<24>>24)*scale);
    return {weights,bias,dilation:[1,1,2,4,8,1,0][i]};
  });
  return xy=>{
    let signal=features(xy);
    if(!signal)return null;
    for(const {weights,bias,dilation:d} of layers){
      const out=new Float32Array(T*bias.length);
      for(let j=0,k=0;j<bias.length;j++){
        const y=j*T;
        out.fill(bias[j],y,y+T);
        for(let x=0;x<signal.length;x+=T){
          if(d){
            const a=weights[k++],b=weights[k++],c=weights[k++];
            for(let t=0;t<T;t++)out[y+t]+=(t>=d?signal[x+t-d]*a:0)+signal[x+t]*b+(t+d<T?signal[x+t+d]*c:0);
          }else{
            const b=weights[k++];
            for(let t=0;t<T;t++)out[y+t]+=signal[x+t]*b;
          }
        }
        if(d)for(let t=0;t<T;t++)out[y+t]=Math.max(0,out[y+t]);
      }
      signal=out;
    }
    return signal;
  };
}

export function features(points){
  if(points.length<6)return null;
  const arc=[0],a=new Float32Array(8*T);
  for(let i=1;i<points.length;i++)arc.push(arc.at(-1)+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));
  let sx=0,sy=0;
  for(let i=0,j=1;i<T;i++){
    const v=arc.at(-1)*i/(T-1);
    while(j<arc.length-1&&arc[j]<v)j++;
    const f=(v-arc[j-1])/(arc[j]-arc[j-1]||1);
    a[i]=points[j-1][0]*(1-f)+points[j][0]*f;
    a[T+i]=points[j-1][1]*(1-f)+points[j][1]*f;
    sx+=a[i];sy+=a[T+i];
  }
  const ys=a.subarray(T,T*2),scale=Math.max(...ys)-Math.min(...ys);
  if(!(scale>.0001))return null;
  for(let i=0;i<T;i++){
    a[i]=.8*(a[i]-sx/T)/scale;
    a[T+i]=.8*(a[T+i]-sy/T)/scale;
    if(i===0)continue;
    const dx=(a[i]-a[i-1])/.8,dy=(a[T+i]-a[T+i-1])/.8;
    const f=1/Math.sqrt(dx*dx+dy*dy+.00001);
    a[2*T+i]=dx*6;a[3*T+i]=dy*6;
    a[4*T+i]=dx*f;a[5*T+i]=dy*f;
    a[6*T+i]=a[4*T+i]-a[4*T+i-1];a[7*T+i]=a[5*T+i]-a[5*T+i-1];
  }
  return a;
}

// CTC prefix search. Keep separate paths that end on a blank or a
// character, so doubled letters need a separating time step.
export function lexicon(words){
  const prefixes=new Map(),rank=new Map();
  for(const [index,word] of words.entries()){
    if(!/^[a-z]{2,10}$/.test(word)||/^(?:x{0,3}(?:ix|iv|v?i{1,3}|v)|x{2,3})$/.test(word))continue;
    rank.set(word,index);
    for(let i=0;i<word.length;i++){
      const s=word.slice(0,i);
      if(!prefixes.has(s))prefixes.set(s,new Set());
      prefixes.get(s).add(word.charCodeAt(i)-96);
    }
  }
  return {prefixes,rank};
}
export function candidates(scores,dict,width=60){
  if(!scores)return [];
  let live=[{s:"",b:1,c:0,total:1}],scale=0;
  const p=new Float64Array(27);
  for(let t=0;t<T;t++){
    let peak=-Infinity,sum=0;
    for(let k=0;k<27;k++)peak=Math.max(peak,scores[k*T+t]);
    for(let k=0;k<27;k++)sum+=(p[k]=Math.exp((scores[k*T+t]-peak)/1.15));
    for(let k=0;k<27;k++)p[k]/=sum;
    if(p[0]>.9995)continue;
    const next=new Map();
    function add(s,b,c){
      let e=next.get(s);
      if(!e)next.set(s,e={s,b:0,c:0,total:0});
      e.b+=b;e.c+=c;e.total+=b+c;
    }
    for(const {s,b,c,total} of live){
      const last=s?s.charCodeAt(s.length-1)-96:0;
      add(s,total*p[0],last?c*p[last]:0);
      const letters=dict.prefixes.get(s);
      if(!letters)continue;
      for(const k of letters)if(p[k]>1e-8)add(s+String.fromCharCode(96+k),0,(last===k?b:total)*p[k]);
    }
    live=Array.from(next.values()).sort((a,b)=>b.total-a.total).slice(0,width);
    const max=live[0].total;
    if(!max)return [];
    scale+=Math.log(max);
    for(const e of live){e.b/=max;e.c/=max;e.total/=max;}
  }
  return live.filter(e=>dict.rank.has(e.s)).map(e=>({word:e.s,score:scale+Math.log(e.total)-.14*Math.log(5+dict.rank.get(e.s))})).sort((a,b)=>b.score-a.score).slice(0,5);
}

// Recover a left-to-right axis from robust temporal chords. Test several
// possible page foreshortenings without referencing any expected phrase.
function smooth(a){
  return a.map((p,i)=>{
    const left=a[i-1]||p,right=a[i+1]||p;
    return p.map((x,k)=>(left[k]+2*x+right[k])/4);
  });
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const quantile=(a,p)=>a.slice().sort((a,b)=>a-b)[Math.floor((a.length-1)*p)];
function normalize(input){
  let points=smooth(input);
  const extent=xy=>Math.hypot(...[0,1].map(k=>quantile(xy.map(p=>p[k]),.95)-quantile(xy.map(p=>p[k]),.05)));
  const size=extent(points);
  if(size<6)return;
  const first=points.findIndex(p=>distance(p,points[0])>.022*size);
  const last=points.findLastIndex(p=>distance(p,points.at(-1))>.022*size);
  points=points.slice(Math.max(0,first-1),last+2);
  if(points.length<12)return;
  const n=points.length,chords=[];
  for(let i=0;i<n*.5;i+=Math.max(1,n>>5))for(let j=Math.ceil(i+.4*n);j<n;j+=Math.max(1,n>>5)){
    const d=distance(points[i],points[j]);
    if(d>size*.26)chords.push([(points[j][0]-points[i][0])/d,(points[j][1]-points[i][1])/d]);
  }
  if(!chords.length)return;
  const c=quantile(chords.map(p=>p[0]),.5),s=quantile(chords.map(p=>p[1]),.5);
  const roll=Math.atan2(s,c);
  const turn=angle=>points.map(([x,y])=>[x*Math.cos(angle)+y*Math.sin(angle),y*Math.cos(angle)-x*Math.sin(angle)]);
  const xy=turn(roll);
  const xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1]);
  const aspect=(quantile(xs,.96)-quantile(xs,.04))/(quantile(ys,.96)-quantile(ys,.04));
  if(!Number.isFinite(aspect)||aspect>18||aspect<.68)return;
  return {xy,roll,aspect};
}
export function readWord(models,dict,input){
  const state=normalize(input);
  if(!state)return [];
  const {xy,aspect}=state;
  const all=new Map();
  const variants=[[0,1],[0,.72],[0,1.4],[-.12,1],[.12,1],[0,-1],[0,-.72],[0,-1.4]];
  for(const infer of models)for(const [angle,stretch] of variants){
    const projected=xy.map(([x,y])=>[x+y*angle,(y-x*angle)*stretch]);
    const results=candidates(infer(projected),dict);
    for(const [k,{word,score}] of results.entries()){
      let v=all.get(word);
      if(!v)all.set(word,v={word,votes:0,best:-Infinity,mass:0,first:0});
      const quality=score/Math.max(3,word.length);
      v.best=Math.max(v.best,quality);
      v.votes++;
      if(!k)v.support=(v.support||0)|(1<<models.indexOf(infer));
      if(!k)v.first++;
      v.mass+=Math.exp(Math.max(-24,quality*1.6))*(k===0?1:.4);
    }
  }
  return [...all.values()].sort((a,b)=>b.mass-a.mass).slice(0,4);
}

// Split only at sustained travel between words or a pause followed by travel.
// Never bridge a loss of tracking that spans more than a few frames.
export function readMotion(infer,dict,path,fps){
  const valid=path.filter(Boolean);
  if(valid.length<14||valid.length<path.length*.72)return [];
  const result=[],limit=Math.max(3,Math.round(.16*fps));
  let start=path.findIndex(Boolean),end=start;
  const segment=(a,b)=>{
    const xy=path.slice(a,b+1).filter(Boolean);
    if(xy.length<14)return;
    if(xy.length>fps*8.5)return;
    const top=readWord(infer,dict,xy);
    const best=top[0];
    // Abstain when only one network supports the reading, a competing
    // spelling is nearly as strong, or short fragments explain the motion.
    if(best&&best.support===3&&best.first>=4&&best.best>-1.65&&best.mass>.16&&
       (best.word.length>2||best.first>=9&&best.best>-.45)&&
       best.mass>1.55*(top[1]?.mass||0)){
      result.push({a,b,words:top.filter(t=>t.mass>top[0].mass*.23&&t.first>0&&t.support===3).slice(0,3).map(t=>t.word)});
    }
  };
  const split=(a,b)=>{
    const k=Math.max(2,Math.round(fps*.12));
    const speed=[];
    for(let i=a;i<=b-k;i++)if(path[i]&&path[i+k])speed.push(distance(path[i],path[i+k]));
    const typical=quantile(speed,.5);
    let last=a;
    for(let i=a+k*3;i<b-k*4;i++){
      if(!path[i]||!path[i+k])continue;
      const d=distance(path[i],path[i+k]);
      if(d<Math.max(8,typical*3.5))continue;
      const pause=path[i-k*2]&&distance(path[i-k*2],path[i])<typical*.55;
      if(!pause&&d<typical*5)continue;
      if(i-last<fps*.55||b-i<fps*.55)continue;
      segment(last,i);last=i+k;i+=k*2;
    }
    segment(last,b);
  };
  for(let i=start+1;i<path.length;i++)if(path[i]){
    if(i-end>limit){split(start,end);start=i;}
    end=i;
  }
  split(start,end);
  return result;
}
