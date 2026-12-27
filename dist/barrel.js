// Rigid in-plane tracking for a visible length of ordinary pen.
// A and B are points on the shaft. No samples from the inferred nib enter
// the estimator. Coordinates always refer to the downsampled video.
export function luminance(rgba) {
  const out = new Uint8Array(rgba.length / 4);
  for (let i=0,j=0; i<rgba.length; i+=4) out[j++]=(54*rgba[i]+183*rgba[i+1]+19*rgba[i+2])>>8;
  return out;
}

export function tip(pose, extension) {
  if (!pose) return null;
  return {x: pose.b.x + (pose.b.x-pose.a.x)*extension,
          y: pose.b.y + (pose.b.y-pose.a.y)*extension};
}

// Propose an elongated component using its principal axis. Multiple cuts
// let dark or light barrels stand out against different backgrounds.
export function suggest(gray,w,h) {
  let best=null, high=0;
  const mask=new Uint8Array(w*h), queue=new Int32Array(w*h);
  const minimum=Math.max(24, Math.min(w,h)*.085);
  for (const cut of [55,92,133,172,205,235]) {
    for (let i=0;i<mask.length;i++) mask[i]=cut>195 ? gray[i]>cut : gray[i]<cut;
    for (let i=0;i<mask.length;i++) {
      if (!mask[i]) continue;
      mask[i]=0; queue[0]=i;
      let n=1,sx=0,sy=0,sxx=0,syy=0,sxy=0;
      for (let j=0;j<n;j++) {
        const k=queue[j],x=k%w,y=(k/w)|0;
        sx+=x; sy+=y; sxx+=x*x; syy+=y*y; sxy+=x*y;
        if(x && mask[k-1]){mask[k-1]=0;queue[n++]=k-1;}
        if(x<w-1 && mask[k+1]){mask[k+1]=0;queue[n++]=k+1;}
        if(mask[k-w]){mask[k-w]=0;queue[n++]=k-w;}
        if(mask[k+w]){mask[k+w]=0;queue[n++]=k+w;}
      }
      if(n<60 || n>w*h*.13) continue;
      sx/=n; sy/=n;
      const angle=.5*Math.atan2(2*(sxy/n-sx*sy),sxx/n-sx*sx-syy/n+sy*sy);
      const u=Math.cos(angle),v=Math.sin(angle);
      let lo=Infinity,hi=-Infinity,variance=0;
      for(let j=0;j<n;j++){
        const x=queue[j]%w-sx, y=Math.floor(queue[j]/w)-sy;
        const along=x*u+y*v;
        lo=Math.min(lo,along); hi=Math.max(hi,along);
        variance+=(x*v-y*u)**2;
      }
      const length=hi-lo, diameter=Math.sqrt(12*variance/n);
      const fill=n/(diameter*length);
      if (length<minimum || diameter<3 || diameter>length*.32 || fill<.64 ||
          !Number.isFinite(fill) || length>Math.max(w,h)*.84) continue;
      // Check BOTH sides for sustained contrast. Blank paper between
      // consecutive ruled lines is also an elongated bright component.
      let contrast=0,good=0;
      for(let j=1;j<=9;j++){
        const s=lo+length*j/10;
        const sampleAt=t=>bilinear(gray,w,h,sx+s*u-t*v,sy+s*v+t*u);
        const center=sampleAt(0);
        const sign=cut>195 ? -1:1;
        const strength=Math.min(sign*(sampleAt(.86*diameter)-center),sign*(sampleAt(-.86*diameter)-center));
        if(strength>14){good++;contrast+=Math.min(140,strength);}
      }
      if(good<6)continue;
      const score=length*Math.min(diameter,14)**.5*Math.min(1,fill)**2*contrast;
      if(score<=high)continue;
      // Reject ruled bands and frame borders, even if they have a strong
      // aspect ratio. A cap on at least one side must be inside the frame.
      const margin=t=>Math.min(sx+t*u,sy+t*v,w-1-sx-t*u,h-1-sy-t*v);
      if(Math.max(margin(lo),margin(hi))<3)continue;
      const at=t=>({x:sx+u*t,y:sy+v*t});
      const [start,end]=v<0?[hi,lo]:[lo,hi];
      // The grip usually obscures the lower end. Stop short of the hand.
      best={a:at(start),b:at(start+.94*(end-start)),diameter:Math.round(diameter)};
      high=score;
    }
  }
  return best;
}

function bilinear(gray,w,h,x,y) {
  if(x<0||y<0||x>=w-1||y>=h-1)return NaN;
  const ix=x|0, iy=y|0, i=iy*w+ix, fx=x-ix, fy=y-iy;
  return (1-fy)*(gray[i]*(1-fx)+gray[i+1]*fx)
    +fy*(gray[i+w]*(1-fx)+gray[i+w+1]*fx);
}

// Template registration by weighted normalized cross-correlation. The cap
// gets extra samples because a uniform cylinder is ambiguous along its axis.
export function followBarrel(initial,w,h,a,b,diameter=12,centered=false) {
  const length=Math.hypot(a.x-b.x,a.y-b.y);
  if (length<18) throw Error("Choose points at least 18 pixels apart on the same pen.");
  const initialAngle=Math.atan2(b.y-a.y,b.x-a.x);
  const first={x:(a.x+b.x)/2,y:(a.y+b.y)/2,r:initialAngle};
  const half=length/2;
  function template(rows,cols) {
    const points=[];
    function append(s,t){
      const x=first.x+s*Math.cos(first.r)-t*Math.sin(first.r);
      const y=first.y+s*Math.sin(first.r)+t*Math.cos(first.r);
      const value=bilinear(initial,w,h,x,y);
      if(Number.isFinite(value))points.push({s,t,value});
    }
    for(let j=0;j<rows;j++)for(let k=0;k<cols;k++){
      const across=diameter*1.8*(k/(cols-1)-.5);
      append(length*(j/(rows-1)-.5),across);
    }
    if(!centered)for(let j=-3;j<=3;j++)for(let k=-2;k<=2;k++){
      append(-half+diameter*j*.18,diameter*k*.19);
    }
    const mean=points.reduce((s,p)=>s+p.value,0)/points.length;
    const energy=points.reduce((s,p)=>s+(p.value-mean)**2,0);
    if(points.length<24 || energy<points.length*36)
      throw Error("Too little contrast. Include the back edge of the pen and check the width.");
    const n=points.length, norm=Math.sqrt(energy);
    const dx=new Float32Array(n),dy=new Float32Array(n),target=new Float32Array(n);
    points.forEach((p,i)=>{dx[i]=p.s;dy[i]=p.t;target[i]=(p.value-mean)/norm;});
    return (gray,x,y,r)=>{
      const u=Math.cos(r),v=Math.sin(r);
      let sum=0,sq=0,cross=0,ts=0,tt=0,count=0;
      for(let k=0;k<n;k++){
        const f=bilinear(gray,w,h,x+dx[k]*u-dy[k]*v,y+dx[k]*v+dy[k]*u);
        if(!Number.isFinite(f))continue;
        count++;ts+=target[k];tt+=target[k]*target[k];
        sum+=f;sq+=f*f;cross+=target[k]*f;
      }
      // Recompute both means on the visible intersection near a frame boundary.
      if(count<n*.61)return -1;
      const power=sq-sum*sum/count,energy=tt-ts*ts/count;
      return power>count*25&&energy>.08 ? (cross-sum*ts/count)/Math.sqrt(power*energy)-.09*(1-count/n) : -1;
    };
  }
  const fast=template(7,5), precise=template(23,11);
  let last=first, vx=0,vy=0,vr=0,lost=0;
  const step=centered?2.5:Math.min(5,Math.max(1.5,diameter*.32));
  const stride=Math.min(.1,Math.max(.017,step/half));
  const radius=Math.max(12,Math.min(32,Math.hypot(w,h)*.038));
  function pose(p){
    const dx=half*Math.cos(p.r),dy=half*Math.sin(p.r);
    return {a:{x:p.x-dx,y:p.y-dy}, b:{x:p.x+dx,y:p.y+dy}};
  }
  return (gray,hint=null)=>{
    if(hint){
      const {a,b}=hint;
      last={x:(a.x+b.x)/2,y:(a.y+b.y)/2,r:Math.atan2(b.y-a.y,b.x-a.x)};
      vx=vy=vr=0;
    }
    const origin={x:last.x+vx,y:last.y+vy,r:last.r+vr};
    const span=Math.ceil(radius*(lost ? 1.65:1)/step);
    let pick=null,second=null;
    function consider(x,y,r,score){
      const value=score-.00016*((x-origin.x)**2+(y-origin.y)**2)-.32*Math.abs(r-origin.r);
      const candidate={x,y,r,score,value};
      if(!pick||value>pick.value){
        if(pick && Math.hypot(x-pick.x,y-pick.y)>diameter)second=pick;
        pick=candidate;
      }else if((!second||value>second.value)&&Math.hypot(x-pick.x,y-pick.y)>diameter)second=candidate;
    }
    for(let j=-span;j<=span;j++)for(let i=-span;i<=span;i++){
      const x=origin.x+i*step, y=origin.y+j*step;
      for(let k=-2;k<=2;k++){
        const r=origin.r+k*stride;
        const score=fast(gray,x,y,r);
        if(score>.32)consider(x,y,r,score);
      }
    }
    const refine=p=>{
      if(!p)return null;
      let best={...p,score:-1};
      for(let level=0;level<4;level++){
        const center=best, d=step/(2**(level+1));
        for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) for(let k=-1;k<=1;k++){
          const x=center.x+i*d,y=center.y+j*d,r=center.r+k*d/half;
          const score=precise(gray,x,y,r);
          if(score>best.score)best={x,y,r,score};
        }
      }
      return best;
    };
    const rival=second && pick && second.value>pick.value-.13 ? refine(second) : null;
    let best=refine(pick);
    const rank=p=>p.score-.00012*((p.x-origin.x)**2+(p.y-origin.y)**2);
    let tied=false;
    if(rival&&best){
      tied=Math.abs(rank(rival)-rank(best))<.018 &&
        Math.hypot(best.x-rival.x,best.y-rival.y)>Math.max(10,diameter);
      if(rank(rival)>rank(best))best=rival;
    }
    if(!best||best.score<.63||tied){
      lost++;vx=vy=vr=0;
      return {pose:null,score:best?.score??0,reason:tied?'ambiguous':'missing'};
    }
    vx=lost?0:.68*(best.x-last.x)+.32*vx;
    vy=lost?0:.68*(best.y-last.y)+.32*vy;
    vr=lost?0:.58*(best.r-last.r)+.42*vr;
    lost=0;last=best;
    return {pose:pose(best),score:best.score,reason:'tracked'};
  };
}

// Rotation-invariant target center. The synthetic endpoints only specify
// a square patch, so a tip, ferrule or textured grip can be tracked alone.
export function followFeature(initial,w,h,p,size=32){
  const side=Math.max(18,Math.min(80,size));
  const follow=followBarrel(initial,w,h,{x:p.x-side/2,y:p.y},{x:p.x+side/2,y:p.y},side/1.8,true);
  return gray=>{
    const {pose,...match}=follow(gray);
    return {...match,point:pose?{x:(pose.a.x+pose.b.x)/2,y:(pose.a.y+pose.b.y)/2}:null};
  };
}
