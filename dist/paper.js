import {rectify} from './images.js';

const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export const area=q=>q.reduce((s,a,i)=>s+cross([0,0],a,q[(i+1)%q.length]),0)/2;
export const sizes=q=>[Math.round(.5*(distance(q[0],q[1])+distance(q[2],q[3])))+1,
  Math.round(.5*(distance(q[1],q[2])+distance(q[3],q[0])))+1];
export const corners=(w,h)=>[[0,0],[w-1,0],[w-1,h-1],[0,h-1]];
export const pixels=(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)});
export function project(src,quad,dimensions=sizes(quad)){
  const [w,h]=dimensions;
  if(w<3||h<3||w*h>16000000||quad.some((p,i)=>cross(p,quad[(i+1)%4],quad[(i+2)%4])<=0))
    throw Error('Keep the corners in order around the paper.');
  const out=pixels(w,h);
  rectify(src,out,quad,'Color');
  return out;
}

// Reduce the convex envelope of a component to its four dominant vertices.
// Only the two outermost samples on each scanline can belong to the hull.
function shape(left,right,top,bottom,boxes){
  const hull=[];
  function push(x,y,min){
    const p=[x,y];
    while(hull.length>=min+2 && cross(hull.at(-2),hull.at(-1),p)<=0)hull.pop();
    hull.push(p);
  }
  for(let y=top;y<=bottom;y++)push(right[y],y,0);
  const min=hull.length-1;
  for(let y=bottom;y>=top;y--)push(left[y],y,min);
  if(boxes){
    let best=Infinity,box;
    for(let i=0;i<hull.length;i++){
      const [x,y]=hull[i],[X,Y]=hull.at(i-1),d=Math.hypot(X-x,Y-y);
      if(!d)continue;
      const a=(X-x)/d,b=(Y-y)/d;
      let u=Infinity,U=-Infinity,v=Infinity,V=-Infinity;
      for(const [m,n] of hull){
        const s=m*a+n*b,t=n*a-m*b;
        u=Math.min(u,s);v=Math.min(v,t);U=Math.max(U,s);V=Math.max(V,t);
      }
      if((U-u)*(V-v)<best){
        best=(U-u)*(V-v);
        box=[[u,v],[U,v],[U,V],[u,V]].map(([s,t])=>[s*a-t*b,s*b+t*a]);
      }
    }
    if(box)hull.splice(0,hull.length,...box);
  }
  while(hull.length>4){
    let least=Infinity,idx=0;
    for(let i=0;i<hull.length;i++){
      const v=cross(hull.at(i-1),hull[i],hull[(i+1)%hull.length]);
      if(v<least){least=v;idx=i;}
    }
    hull.splice(idx,1);
  }
  if(hull.length!==4||area(hull)<4)return null;
  const first=hull.reduce((a,b)=>a[0]+a[1]<b[0]+b[1]?a:b);
  const k=hull.indexOf(first);
  return hull.slice(k).concat(hull.slice(0,k));
}

function regions(mask,w,h,minimum,boxes=false){
  const queue=new Int32Array(mask.length),left=new Int32Array(h),right=new Int32Array(h);
  const list=[];
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    let n=1,top=Math.floor(i/w),bottom=top;
    mask[i]=0;queue[0]=i;left[top]=right[top]=i%w;
    for(let j=0;j<n;j++){
      const k=queue[j],x=k%w,y=Math.floor(k/w);
      if(y>bottom){bottom=y;left[y]=right[y]=x;}
      left[y]=Math.min(left[y],x);right[y]=Math.max(right[y],x);
      if(x&&mask[k-1]){mask[k-1]=0;queue[n++]=k-1;}
      if(x+1<w&&mask[k+1]){mask[k+1]=0;queue[n++]=k+1;}
      if(mask[k-w]){mask[k-w]=0;queue[n++]=k-w;}
      if(mask[k+w]){mask[k+w]=0;queue[n++]=k+w;}
    }
    if(n<minimum||bottom-top<2)continue;
    const quad=shape(left,right,top,bottom,boxes);
    if(!quad)continue;
    const a=area(quad),fill=n/a;
    if(fill<.46||fill>1.45)continue;
    list.push({quad,fill,area:a});
  }
  return list.sort((a,b)=>b.area-a.area);
}

// Estimate the mat color on the perimeter. Color distance also catches
// darker photographs against white backgrounds and transparent margins.
export function pieces({width:w,height:h,data:p}){
  const bins=new Map();
  function vote(i){
    const key=p[i+3]<80?-1:(p[i]>>5)*64+(p[i+1]>>5)*8+(p[i+2]>>5);
    let b=bins.get(key);
    if(!b)bins.set(key,b=[0,0,0,0,key]);
    b[0]++;for(let k=0;k<3;k++)b[1+k]+=p[i+k];
  }
  for(let x=0;x<w;x++){vote(4*x);vote(4*((h-1)*w+x));}
  for(let y=0;y<h;y++){vote(4*y*w);vote(4*((y+1)*w-1));}
  const [n,r,g,b,key]=[...bins.values()].sort((a,b)=>b[0]-a[0])[0];
  const mask=new Uint8Array(w*h);
  const noise=[];
  for(let x=0;x<w;x++)for(const y of [0,h-1]){
    const k=(y*w+x)*4;
    noise.push(Math.hypot(p[k]-r/n,p[k+1]-g/n,p[k+2]-b/n));
  }
  noise.sort((a,b)=>a-b);
  const threshold=Math.min(65,Math.max(7,noise[Math.floor(noise.length*.84)]*2.8));

  for(let i=0;i<mask.length;i++){
    const j=i*4;
    mask[i]=p[j+3]>128&&(key===-1||(p[j]-r/n)**2+(p[j+1]-g/n)**2+(p[j+2]-b/n)**2>threshold**2);
  }
  const all=regions(mask,w,h,Math.max(64,w*h*.00028),true).filter(s=>Math.min(...sizes(s.quad))>=5);
  if(!all.length)return [];
  const large=all.filter(s=>s.area>=all[0].area*.17);
  const kept=large.filter(s=>s.area>=large[large.length>>1].area*.34);
  if(key!==-1&&kept.length<=96)for(const s of kept){
    s.quad=refine(s.quad,{width:w,height:h,data:p},[r/n,g/n,b/n]);
  }
  return kept;
}

// Score several paper masks by area, fill and edge support. Using the
// weakest color channel reduces false positives from skin and wooden desks.
export function page(src){
  const stride=Math.max(1,Math.ceil(Math.max(src.width,src.height)/740));
  const w=Math.ceil(src.width/stride),h=Math.ceil(src.height/stride);
  const tone=new Uint8Array(w*h),p=src.data;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=4*stride*(y*src.width+x);
    tone[y*w+x]=Math.min(p[i],p[i+1],p[i+2])*.75+(p[i]+p[i+1]+p[i+2])/12;
  }
  let best=.1,found=null;
  for(const t of [52,75,96,118,140,164,188,211,230]){
    const mask=tone.map(x=>x>=t);
    for(const {quad,area:a,fill} of regions(mask,w,h,w*h*.095)){
      if(a>w*h*.96||fill<.62||Math.min(...sizes(quad))<.17*Math.min(w,h))continue;
      let support=0,border=0;
      for(let j=0;j<4;j++){
        const [x,y]=quad[j],[u,v]=quad[(j+1)%4];
        if(x<1||y<1||x>=w-2||y>=h-2)border++;
        const d=Math.hypot(u-x,v-y),dx=4*(y-v)/d,dy=4*(u-x)/d;
        for(let k=1;k<=30;k++){
          const xx=x+(u-x)*k/31,yy=y+(v-y)*k/31;
          const sample=(s)=>tone[Math.max(0,Math.min(h-1,Math.round(yy+s*dy)))*w+Math.max(0,Math.min(w-1,Math.round(xx+s*dx)))];
          support+=Math.min(1,Math.max(0,(sample(1)-sample(-1))/40));
        }
      }
      if(border>2||support<55)continue;
      const score=Math.sqrt(a/(w*h))*Math.min(1,fill)*support/120*(1-.09*border);
      if(score>best){best=score;found=quad.map(pair=>pair.map(v=>v*stride));}
    }
  }
  // Search for partial edges missed where the page is occluded. A line
  // supported along most of its length can extrapolate a covered corner.
  if(!found)return null;
  const lines=found.map(([x0,y0],j)=>{
    let [x1,y1]=found[(j+1)%4];
    x0/=stride;y0/=stride;x1/=stride;y1/=stride;
    const len=Math.hypot(x1-x0,y1-y0),dx=(y0-y1)/len,dy=(x1-x0)/len;
    const sample=(x,y)=>tone[Math.max(0,Math.min(h-1,Math.round(y)))*w+Math.max(0,Math.min(w-1,Math.round(x)))];
    let score=-Infinity,result;
    const range=Math.round(Math.min(80,len*.29));
    function test(u,v){
      const x=x0+u*dx,y=y0+u*dy,X=x1+v*dx,Y=y1+v*dy;
      let s=-.035*(Math.abs(u)+Math.abs(v));
      for(let k=1;k<48;k++){
        const a=x+(X-x)*k/48,b=y+(Y-y)*k/48;
        const delta=sample(a+dx*2,b+dy*2)-sample(a-dx*2,b-dy*2);
        s+=Math.max(0,Math.min(1,delta/48));
      }
      if(s>score){score=s;result=[x,y,X-x,Y-y,u,v];}
    }
    test(0,0);
    for(let i=-range;i<=range;i+=2)for(let k=-range;k<=range;k+=2)test(i,k);
    const [,,,,u,v]=result;
    for(let i=u-2;i<=u+2;i+=.5)for(let k=v-2;k<=v+2;k+=.5)test(i,k);
    return result;
  });
  const refined=lines.map(([x,y,dx,dy],i)=>{
    const [X,Y,DX,DY]=lines.at(i-1),d=dx*DY-dy*DX;
    const t=((X-x)*DY-(Y-y)*DX)/d;
    return [Math.max(0,Math.min(src.width-1,(x+t*dx)*stride)),Math.max(0,Math.min(src.height-1,(y+t*dy)*stride))];
  });
  const q=area(refined)>0 && refined.every((p,i)=>distance(p,found[i])<Math.max(w,h)*stride*.19)?refined:found;
  // Step just inside the mat transition to avoid black borders in the export.
  return q.map(([x,y],i)=>{
    const [u,v]=q[(i+1)%4],[a,b]=q.at(i-1);
    const n=Math.min(4,Math.min(w,h)*stride*.0035);
    const s=n/Math.hypot(x-u,y-v),t=n/Math.hypot(x-a,y-b);
    return [x+(u-x)*s+(a-x)*t,y+(v-y)*s+(b-y)*t];
  });
}

// A separable grayscale closing estimates the local paper underneath
// handwriting. Monotonic queues bound work even for large phone photos.
function sweep(src,dst,w,h,r,axis,max){
  const len=axis?w:h,lines=axis?h:w,step=axis?1:w;
  const deque=new Int32Array(len);
  for(let j=0;j<lines;j++){
    const base=axis?j*w:j;
    let lo=0,hi=0;
    for(let k=0;k<len+r;k++){
      if(k<len){
        const v=src[base+k*step];
        while(hi>lo && (max?src[base+deque[hi-1]*step]<=v:src[base+deque[hi-1]*step]>=v))hi--;
        deque[hi++]=k;
      }
      if(deque[lo]<k-2*r)lo++;
      if(k>=r)dst[base+(k-r)*step]=src[base+deque[lo]*step];
    }
  }
}

export function flatten({width:w,height:h,data:p}){
  const out=pixels(w,h),q=out.data;
  const a=new Uint8Array(w*h),b=new Uint8Array(w*h);
  const r=Math.max(5,Math.min(60,Math.round(Math.min(w,h)/70)));
  for(let c=0;c<3;c++){
    for(let i=0;i<a.length;i++)a[i]=p[4*i+c];
    for(const max of [true,false]){
      sweep(a,b,w,h,r,true,max);
      sweep(b,a,w,h,r,false,max);
    }
    for(let i=0;i<a.length;i++){
      const k=4*i;
      const contrast=255*(1-(p[k+c]+3)/(Math.max(26,a[i])+3));
      q[k+c]=255-Math.max(0,contrast-5)*1.55;
      q[k+3]=255;
    }
  }
  return out;
}
export function finish(src,mode,cut=22){
  const out=pixels(src.width,src.height),p=src.data,q=out.data;
  for(let i=0;i<p.length;i+=4){
    const l=.27*p[i]+.61*p[i+1]+.12*p[i+2];
    if(mode==='ink'){
      const darkness=255-Math.min(l,.72*l+.28*Math.min(p[i],p[i+1],p[i+2]));
      q[i+3]=255*(darkness-cut)/Math.max(18,cut*1.6);
    }else{
      const value=mode==='mono'?(255-l>cut?0:255):l;
      q[i]=q[i+1]=q[i+2]=value;q[i+3]=255;
    }
  }
  return out;
}
// An enclosing rectangle can include JPEG ringing and antialiasing. Sample
// the edge from outside in, fit a robust line to the transition and intersect
// neighboring lines. The narrowest side determines the maximum search depth.
function refine(quad,src,bg){
  const {width:w,height:h,data:p}=src;
  function delta(x,y){
    if(x<0||x>w-1||y<0||y>h-1)return 0;
    const a=Math.floor(x),b=Math.floor(y),i=(a+w*b)*4;
    const u=a===w-1?0:4,v=b===h-1?0:4*w,X=x-a,Y=y-b;
    let sum=0;
    for(let c=0;c<3;c++){
      const k=i+c;
      const value=(p[k]*(1-X)+p[k+u]*X)*(1-Y)+(p[k+v]*(1-X)+p[k+v+u]*X)*Y;
      sum+=(value-bg[c])**2;
    }
    return Math.sqrt(sum);
  }
  const lines=quad.map(([x,y],i)=>{
    const [X,Y]=quad[(i+1)%4],len=Math.hypot(X-x,Y-y);
    const dx=(X-x)/len,dy=(Y-y)/len;
    const depth=Math.max(2,Math.min(12,distance(quad[i],quad.at(i-1))*.22));
    const points=[];
    const n=Math.min(90,Math.max(10,Math.round(len*.6)));
    for(let j=0;j<n;j++){
      const t=.06+.88*(j+.5)/n;
      const a=x+(X-x)*t,b=y+(Y-y)*t;
      let best=-Infinity,offset;
      for(let k=-3;k<depth;k+=.5){
        const low=delta(a-dy*(k-.6),b+dx*(k-.6));
        const high=delta(a-dy*(k+.6),b+dx*(k+.6));
        const merit=(high-low)/(high+32)-low/85-.012*Math.max(0,k);
        if(merit>best){best=merit;offset=k;}
      }
      if(best>.25)points.push([t,offset+1.11]);
    }
    let start=1,slope=0;
    if(points.length>n*.25){
      const mid=a=>a.sort((a,b)=>a-b)[a.length>>1];
      start=mid(points.map(p=>p[1]));
      for(const limit of [3,1.25,.8]){
        let sx=0,sy=0,xx=0,xy=0,m=0;
        for(const [t,d] of points){
          if(Math.abs(d-start-t*slope)>limit)continue;
          sx+=t;sy+=d;xx+=t*t;xy+=t*d;m++;
        }
        if(m>4&&m*xx-sx*sx>.02*m*m){
          slope=(m*xy-sx*sy)/(m*xx-sx*sx);
          start=(sy-slope*sx)/m;
        }
      }
    }
    return [x-dy*start,y+dx*start,X-x-dy*slope,Y-y+dx*slope];
  });
  return lines.map(([x,y,a,b],i)=>{
    const [X,Y,A,B]=lines.at(i-1),d=a*B-b*A;
    const t=((X-x)*B-(Y-y)*A)/d;
    return [x+t*a,y+t*b];
  });
}
