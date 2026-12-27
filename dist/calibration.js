import {pageMapping} from "./review.js";

// A fixed camera can observe a reference plane from the projected tip alone.
// The fifth stop separates the trip to the first letter from the writing.
export function calibrate(records,ratio){
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const measured=records.filter(r=>r.point);
  if(measured.length<15)throw Error("Track the pen throughout the five pauses first.");
  const span=Math.max(...["x","y"].map(k=>{
    const v=measured.map(r=>r.point[k]);
    return Math.max(...v)-Math.min(...v);
  }));
  const tolerance=Math.max(1.8,Math.min(5,span*.015));
  const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
  const center=a=>({x:median(a.map(p=>p.x)),y:median(a.map(p=>p.y))});
  const stops=[];
  for(let i=0;i<records.length;i++){
    const t=records[i].t;
    if(t-records[0].t>24)break;
    let j=i;
    while(j<records.length&&records[j].t<t+.32)j++;
    if(j===records.length)break;
    const points=records.slice(i,j+1).map(r=>r.point).filter(Boolean);
    if(points.length<Math.max(3,(j+1-i)*.8))continue;
    const p=center(points);
    if(points.some(q=>distance(p,q)>tolerance))continue;
    if(stops.length&&distance(p,stops.at(-1))<3*tolerance)continue;
    stops.push(p);
    if(stops.length===5){
      const quad=stops.slice(0,4);
      const cross=quad.map((a,k)=>{
        const b=quad[(k+1)%4],c=quad[(k+2)%4];
        return (b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
      });
      if(!cross.every(d=>d*cross[0]>0&&Math.abs(d)>span*span*.025))
        throw Error("The four pauses did not form a clear rectangle. Try a less edge-on view.");
      const transform=pageMapping(quad,ratio);
      const start=transform(p);
      if(!start||start.x< -25||start.x>525||start.y< -25/ratio||start.y>525/ratio)
        throw Error("The fifth pause must be inside the writing area.");
      const written=records.slice(j).filter(r=>r.point);
      if(written.length<4||written.filter(r=>transform(r.point)).length<written.length*.9)
        throw Error("Keep the writing inside the calibration area.");
      return {transform,first:j};
    }
    i=j;
  }
  throw Error("Found "+stops.length+" of 5 pauses. Hold the pen still at each position for half a second.");
}
