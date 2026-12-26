import {projection} from "./images.js";
// Geometry only. Speed estimates can suggest pen lifts, never prove contact.
const q=(a,p=.5)=>a.length ? [...a].sort((a,b)=>a-b)[Math.floor((a.length-1)*p)] : 0;
const norm=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const project=(p,a)=>({x:p.x*Math.cos(a)-p.y*Math.sin(a),y:p.x*Math.sin(a)+p.y*Math.cos(a)});

export function readTrack(text){
  const [header,...rows]=text.trim().split(/\r?\n/);
  const invalid=()=>{throw Error("Choose a Media Workbench pen CSV with 2–900 samples in time order.")};
  if(!header.startsWith("time_s,x_px,y_px,")||rows.length<2||rows.length>900)invalid();
  let last=-1;
  const result=rows.map(line=>{
    const [s,x,y,,state,score,ax,ay,bx,by]=line.split(",");
    const ok=v=>v?.trim() && Number.isFinite(+v) && Math.abs(+v)<1e6;
    if(!ok(s)||+s<0||+s<=last||!state)invalid();
    last=+s;
    if((x||y)&&(!ok(x)||!ok(y)))invalid();
    return {t:+s,point:x?{x:+x,y:+y}:null,reason:x?"tracked":(state==="removed"?"removed":"missing"),
      score:ok(score)?+score:undefined,pose:[ax,ay,bx,by].every(ok)?{a:{x:+ax,y:+ay},b:{x:+bx,y:+by}}:null};
  });
  if(!result.some((r,i)=>r.point&&result[i+1]?.point))invalid();
  return result;
}

// Use widely spaced point pairs to measure the direction of writing.
// A fast carriage return has one vote, regardless of its distance.
export function analyse(records){
  const pts=records.map(r=>r.point), usable=pts.filter(Boolean);
  const rate=(pts.length-1)/(records.at(-1).t-records[0].t);
  const gap=Math.min(Math.floor(pts.length/3),Math.max(3,Math.round(rate*1.2)));
  let sx=0,sy=0,total=0;
  for(let i=0;gap>0 && i+gap<pts.length;i+=Math.max(1,Math.round(gap/9))){
    const a=pts[i],b=pts[i+gap];
    if(!a||!b)continue;
    const d=norm(a,b);
    if(d<1)continue;
    sx+=(b.x-a.x)/d;sy+=(b.y-a.y)/d;total++;
  }
  const coherent=total>=3&&Math.hypot(sx,sy)/total>.36;
  const tilt=coherent ? -Math.atan2(sy,sx):0;
  const x=usable.map(p=>project(p,tilt).x);
  const span=q(x,.975)-q(x,.025);
  const half=Math.max(1,Math.min(15,Math.round(rate*.055)));
  const motion=pts.map((p,i)=>{
    const a=pts[i-half],b=pts[i+half];
    return p&&a&&b?norm(a,b):0;
  });
  const typical=q(motion.filter(d=>d>.1));
  const lifts=[];
  const threshold=Math.max(typical*2.55,span*.068,2);
  for(let i=half;i<pts.length-half;i++){
    if(motion[i]<threshold)continue;
    let lo=i,hi=i;
    while(lo>1&&motion[lo-1]>typical*1.25)lo--;
    while(hi+1<motion.length-1&&motion[hi+1]>typical*1.25)hi++;
    const prev=lifts.at(-1);
    if(prev&&lo-prev.hi<=half)prev.hi=hi;
    else lifts.push({lo,hi});
    i=hi;
  }
  for(const g of lifts){
    const travel=project(pts[g.lo],tilt).x-project(pts[g.hi],tilt).x;
    g.line=coherent && travel>span*.5 && g.lo>pts.length*.05;
    g.ratio=Math.max(...motion.slice(g.lo,g.hi+1))/Math.max(.1,typical);
  }
  // Refine the baseline from long, within-line chords. Ignore steep or
  // short chords so the slant of individual letters cannot dominate.
  const slopes=[];
  let row=0;
  const groups=[];
  const skip=new Set();
  for(const g of lifts)for(let i=g.lo;i<=g.hi;i++)skip.add(i);
  for(let i=0;i<pts.length;i++){
    if(lifts.some(g=>g.line&&g.hi===i))row++;
    if(!pts[i]||skip.has(i))continue;
    (groups[row]??=[]).push(project(pts[i],tilt));
  }
  if(coherent)for(const line of groups){
    if(!line?.length)continue;
    const stride=Math.max(1,Math.floor(line.length/80));
    for(let i=0;i<line.length;i+=stride)for(let j=i+stride;j<line.length;j+=stride){
      const dx=line[j].x-line[i].x,dy=line[j].y-line[i].y;
      if(dx>span*.32&&Math.abs(dy)<dx*.6)slopes.push(Math.atan2(dy,dx));
    }
  }
  let angle=Math.round((tilt-(slopes.length>20?q(slopes):0))*180/Math.PI);
  angle=(angle+540)%360-180;
  return {angle,lifts,coherent,span};
}

export function layout(records,analysis,{angle=0,height=1,mode="balanced",restored=new Set()}={}){
  const gaps=analysis.lifts.filter(g=>mode!=="off"&&!restored.has(g.lo)&&
    (g.line||mode==="sensitive"||(mode==="balanced"&&g.ratio>=3.4)));
  let row=0;
  const adjusted=records.map((r,i)=>{
    const gap=gaps.find(g=>i>=g.lo&&i<=g.hi);
    if(gap?.line&&i===gap.hi)row++;
    const point=r.point&&!gap?project(r.point,angle*Math.PI/180):null;
    return {point,row,hover:!!gap};
  });
  // Keep rows apart when a low camera angle compresses line spacing.
  let floor=-Infinity;
  for(let k=0;k<=row;k++){
    const line=adjusted.filter(r=>r.row===k&&r.point);
    if(!line.length)continue;
    const ys=line.map(r=>r.point.y);
    const offset=Math.max(0,floor-Math.min(...ys));
    for(const {point} of line)point.y=(point.y+offset)*height;
    floor=Math.max(...ys)+offset+Math.max(2,(q(ys,.95)-q(ys,.05))*.3);
  }
  return adjusted;
}
// Invert the scanner's page-to-camera homography. The corners are
// ordered from the writer's perspective, including mirrored recordings.
export function pageMapping(corners,ratio){
  const [a,b,c,d,e,f,g,h]=projection(corners.map(p=>[p.x,p.y]));
  const determinant=a*(e-f*h)-b*(d-f*g)+c*(d*h-e*g);
  if(!Number.isFinite(determinant)||Math.abs(determinant)<120||!(ratio>=.1&&ratio<=10))
    throw Error("Mark a larger rectangle and enter a width / height between 0.1 and 10.");
  return ({x,y})=>{
    const A=a-g*x,B=b-h*x,D=d-g*y,E=e-h*y;
    const scale=A*E-B*D;
    if(Math.abs(scale)<1e-6)return null;
    const u=((x-c)*E-(y-f)*B)/scale,v=(A*(y-f)-D*(x-c))/scale;
    if(!Number.isFinite(u+v)||Math.max(Math.abs(u-.5),Math.abs(v-.5))>1.2)return null;
    return {x:500*u,y:500*v/ratio};
  };
}
