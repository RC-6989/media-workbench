import assert from "node:assert/strict";
import test from "node:test";
import { followBarrel, suggest, tip } from "./dist/barrel.js";

// Only render the exposed end and barrel. The nib position is ground truth,
// never rendered or supplied to the tracking routine.
const w=320, h=220;
function fixture(i, ink=36, paper=220) {
  const t=i/30, theta=2.05+.19*Math.sin(3*t);
  const dx=Math.cos(theta),dy=Math.sin(theta);
  const nib={x:130+58*Math.cos(3.4*t),y:152+32*Math.sin(6.8*t)};
  const at=d=>({x:nib.x-d*dx,y:nib.y-d*dy});
  const a=at(104), b=at(39);
  const frame=new Uint8ClampedArray(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x-a.x)*dx+(y-a.y)*dy, v=(y-a.y)*dx-(x-a.x)*dy;
    const on=u>=0&&u<70&&Math.abs(v)<5;
    let gray=on ? ink+(v< -2?15:0) : paper-(y%15===0?18:0);
    gray+=Math.sin(i*.27)*9+6*Math.sin(x*.11)+(x*197+y*23+i*29)%11;
    frame[y*w+x]=gray;
  }
  return {a,b,nib,frame};
}
test("finds a dark pen amid ruled lines and rejects a blank sheet",()=>{
  const {a,frame}=fixture(0);
  const guess=suggest(frame,w,h);
  assert.ok(guess && Math.hypot(a.x-guess.a.x,a.y-guess.a.y)<3);
  assert.equal(suggest(new Uint8Array(w*h),w,h),null);
});
for(const [ink,paper] of [[36,220],[230,40]]) {
  test("recovers hidden tip from translation and rotation, barrel gray "+ink,()=>{
    const init=fixture(0,ink,paper);
    const track=followBarrel(init.frame,w,h,init.a,init.b,10);
    const errors=[];
    for(let i=0;i<90;i++){
      const truth=fixture(i,ink,paper);
      const predicted=tip(track(truth.frame).pose,39/65);
      if(predicted) errors.push(Math.hypot(predicted.x-truth.nib.x,predicted.y-truth.nib.y));
    }
    errors.sort((a,b)=>a-b);
    const median=errors[Math.floor(errors.length/2)], p95=errors[Math.floor(errors.length*.95)];
    console.log("Markerless 320x220: valid="+errors.length+"/90 median="+median+" p95="+p95);
    assert.ok(errors.length>=87 && median<1.5 && p95<3);
  });
}
test("does not invent a path through occlusion",()=>{
  const {a,b,frame}=fixture(0);
  const track=followBarrel(frame,w,h,a,b,10);
  assert.equal(track(new Uint8Array(w*h).fill(120)).pose,null);
  assert.equal(track(frame).reason,"tracked");
  assert.throws(()=>followBarrel(frame,w,h,a,a,10));
});
