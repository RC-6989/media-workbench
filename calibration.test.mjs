import test from 'node:test';
import assert from 'node:assert/strict';
import {projection} from './dist/images.js';
import {followBarrel,tip} from './dist/barrel.js';
import {calibrate} from './dist/calibration.js';

const views=[
  [[60,107],[295,153],[276,238],[30,176]],
  [[290,230],[62,204],[46,114],[244,128]],
  [[61,206],[228,94],[292,151],[100,246]]
];
for(const [index,corners] of views.entries())test("Hidden nib, tilted viewpoint "+index,()=>{
  const [a,b,c,d,e,f,g,h]=projection(corners);
  const expected=[];
  const stop=(x,y)=>{
    const prev=expected.at(-1);
    if(prev)for(let i=1;i<32;i++)expected.push([prev[0]+(x-prev[0])*i/32,prev[1]+(y-prev[1])*i/32]);
    for(let i=0;i<18;i++)expected.push([x,y]);
  };
  stop(0,0);stop(1,0);stop(1,1);stop(0,1);stop(.15,.55);
  const start=expected.length;
  for(let i=1;i<=120;i++){
    const t=i/120;
    expected.push([.15+.7*t+.035*Math.sin(t*8*Math.PI),.55-.21*Math.sin(t*6*Math.PI)]);
  }
  let follow;
  const records=expected.map(([u,v],i)=>{
    const z=g*u+h*v+1,x=(a*u+b*v+c)/z,y=(d*u+e*v+f)/z;
    const r=1.43+.25*Math.sin(i*.04),dx=Math.cos(r),dy=Math.sin(r);
    const frame=new Uint8Array(340*260).fill(225);
    // Only a shaft and a patch of hand are rendered. No tip, page or ink.
    for(let Y=Math.max(0,Math.floor(y)-86);Y<y;Y++)for(let X=Math.max(0,Math.floor(x)-46);X<Math.min(340,x+46);X++){
      const t=(x-X)*dx+(y-Y)*dy,s=(x-X)*dy-(y-Y)*dx;
      if(t>=30&&t<=80&&Math.abs(s)<5)frame[340*Y+X]=40;
      else if(((t-25)/12)**2+((s-6)/14)**2<1)frame[340*Y+X]=151;
    }
    follow??=followBarrel(frame,340,260,{x:x-80*dx,y:y-80*dy},{x:x-30*dx,y:y-30*dy},10);
    return {t:i/30,point:tip(follow(frame).pose,.6)};
  });
  const {transform,first}=calibrate(records,2);
  assert.ok(Math.abs(first-start)<14);
  const error=[];
  for(let i=start;i<records.length;i++){
    const p=records[i].point&&transform(records[i].point);
    if(p)error.push(Math.hypot(p.x-500*expected[i][0],p.y-250*expected[i][1]));
  }
  error.sort((x,y)=>x-y);
  console.log('Projected stroke error',index,error.length,error[60],error[113]);
  assert.ok(error.length>=115&&error[113]<18);
});
test("Do not calibrate from continuous motion",()=>{
  assert.throws(()=>calibrate(Array.from({length:120},(_,i)=>({t:i/30,point:{x:i,y:4}})),2),/pauses/);
});
