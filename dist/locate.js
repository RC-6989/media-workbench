// Oriented line voting over moving RGB boundaries. A shaft supplies two
// nearly parallel edges even when its grip merges with the hand.
export function locate(frames,w,h){
  const [p,...others]=frames,D=Math.ceil(Math.hypot(w,h)),stride=D*2+1;
  const votes=new Float32Array(stride*90),edges=[];
  const costs=new Float32Array(w*h),motion=new Float32Array(w*h);
  const angle=new Uint8Array(w*h);
  const sin=[],cos=[];
  for(let i=0;i<90;i++){sin.push(Math.sin(i*Math.PI/90));cos.push(Math.cos(i*Math.PI/90));}
  for(let y=3;y<h-3;y++)for(let x=3;x<w-3;x++){
    const z=y*w+x,i=z*4;
    let dx=0,dy=0,mag=0,m=0;
    for(let c=i;c<i+3;c++){
      const u=p[c+12]-p[c-12],v=p[c+12*w]-p[c-12*w];
      if(u*u+v*v>mag){dx=u;dy=v;mag=u*u+v*v;}
      for(const f of others)m=Math.max(m,Math.abs(p[c]-f[c]));
    }
    if(mag<300)continue;
    const a=(Math.round(Math.atan2(dy,dx)*90/Math.PI)+90)%90;
    const t=Math.min(1,Math.max(0,(m-4)/40));
    const weight=Math.min(1,Math.sqrt(mag)/62)*(.08+.92*t);
    costs[z]=weight;motion[z]=t;angle[z]=a;
    if(weight<.12)continue;
    for(let n=-6;n<=6;n++){
      const j=(a+n+90)%90;
      votes[j*stride+D+Math.round((x*cos[j]+y*sin[j])/2)]+=weight;
    }
  }
  let best=null,score=0;
  for(let a=0;a<90;a++){
    const u=cos[a],v=sin[a],offset=a*stride+D,peaks=[];
    for(let t=-Math.ceil(D/2);t<=D/2;t++){
      const k=offset+t,s=votes[k];
      if(s>5&&s>votes[k-1]&&s>=votes[k+1])peaks.push(t);
    }
    peaks.sort((i,j)=>votes[offset+j]-votes[offset+i]);
    const lines=peaks.slice(0,15).map(t=>{
      const line=new Float32Array(Math.ceil(D/2)*2+1);
      for(let j=0;j<line.length;j++){
        const d=(j-Math.ceil(D/2))*2;
        for(let r=t*2-3;r<=t*2+3;r++){
          const x=Math.round(u*r-v*d),y=Math.round(v*r+u*d);
          if(x<2||y<2||x>=w-2||y>=h-2)continue;
          const z=y*w+x,g=Math.abs(a-angle[z]);
          if(g<=10||g>=80)line[j]=Math.max(line[j],costs[z]);
        }
      }
      return line;
    });
    for(let i=0;i<lines.length;i++)for(let j=0;j<i;j++){
      const diameter=2*Math.abs(peaks[i]-peaks[j]);
      if(diameter<6||diameter>Math.min(w,h)*.27)continue;
      let sum=0,start=0,maximum=0,lo=0,hi=0;
      for(let k=0;k<lines[i].length;k++){
        const f=lines[i][k],g=lines[j][k];
        sum+=Math.min(f,g)*.8+.2*Math.max(f,g)-.26;
        if(sum<0){start=k+1;sum=0;}
        if(sum>maximum){maximum=sum;lo=start;hi=k;}
      }
      const length=(hi-lo)*2;
      if(length<Math.max(25,diameter*1.75))continue;
      const merit=maximum*Math.min(1,length/diameter/3)*Math.min(1,diameter/14)**.7;
      if(merit<=score)continue;
      const at=k=>{const r=peaks[i]+peaks[j],d=(k-Math.ceil(D/2))*2;return {x:r*u-d*v,y:r*v+d*u};};
      const first=at(lo),last=at(hi);
      score=merit;
      best={a:first.y<last.y?first:last,b:first.y<last.y?last:first,diameter:Math.min(60,diameter),score};
    }
  }
  return score>=1.9?best:null;
}
