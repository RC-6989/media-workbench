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
    if(!/^[a-z]{2,10}$/.test(word))continue;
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
