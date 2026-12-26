import {test} from "node:test";
import assert from "node:assert/strict";
import {analyse,layout,readTrack} from "./dist/review.js";
import {followFeature} from "./dist/barrel.js";

for(const degrees of [0,28,75,120,180,-39,-96,-145]){
  test("Separate lines in a rotated track at "+degrees+" degrees",()=>{
    const a=degrees*Math.PI/180;
    const track=[];
    function add(x,y){
      track.push({t:track.length/30,point:{x:100+x*Math.cos(a)-y*Math.sin(a),y:150+x*Math.sin(a)+y*Math.cos(a)}});
    }
    for(let i=0;i<120;i++)add(i,5*Math.sin(.3*i));
    for(let i=0;i<10;i++)add(119-12*i,2*i);
    for(let i=0;i<110;i++)add(i,20+6*Math.cos(.27*i));
    const result=analyse(track);
    assert.ok(Math.cos((result.angle+degrees)*Math.PI/180)>.99);
    const view=layout(track,result,{angle:result.angle});
    assert.equal(view[124].hover,true);
    assert.equal(view[170].row,1);
    assert.ok(view[100].point.x>view[10].point.x);
    assert.ok(view[80].point.y<view[200].point.y);
    assert.ok(layout(track,result,{mode:"off"}).every(r=>r.point));
  });
}
test("Reject invalid or non-monotone tracks",()=>{
  assert.throws(()=>readTrack("x,y\\n1,2"));
  assert.throws(()=>readTrack("time_s,x_px,y_px,area_px,status\n1,1,2,,tracked\n1,2,2,,tracked"));
});
test("A single visible point can move in two dimensions and disappear",()=>{
  const w=160,h=130;
  function frame(a,b){
    return Uint8Array.from({length:w*h},(_,i)=>{
      const x=i%w-a,y=Math.floor(i/w)-b;
      return Math.hypot(x,y)<6?30:(x>=1&&x<9&&y>=2&&y<11)?90:220;
    });
  }
  const follow=followFeature(frame(40,40),w,h,{x:40,y:40},32);
  for(let i=0;i<18;i++){
    const x=40+3*i,y=40+12*Math.sin(i*.35);
    const {point}=follow(frame(x,y));
    assert.ok(point&&Math.hypot(point.x-x,point.y-y)<2);
  }
  assert.equal(follow(frame(-100,-100)).point,null);
});

import {pageMapping} from "./dist/review.js";
import {projection} from "./dist/images.js";
import {followBarrel,tip} from "./dist/barrel.js";
for(const points of [
  [[30,25],[336,82],[420,245],[5,280]],
  [[310,5],[27,8],[80,270],[370,250]],
  [[210,245],[66,219],[18,94],[260,30]]
]){
  test("Undo perspective for an interior stroke with corners "+points[0],()=>{
    const [a,b,c,d,e,f,g,h]=projection(points);
    const restore=pageMapping(points.map(([x,y])=>({x,y})),1.5);
    for(let i=0;i<=10;i++){
      const u=i/10,v=.5+.3*Math.sin(i),z=1+g*u+h*v;
      const p=restore({x:(a*u+b*v+c)/z,y:(d*u+e*v+f)/z});
      assert.ok(Math.hypot(p.x-500*u,p.y-500*v/1.5)<1e-6);
    }
  });
}
for(const degrees of [12,89,163,251,320]){
  test("Follow a partial shaft at "+degrees+" degrees",()=>{
    const w=230,h=220,angle=degrees*Math.PI/180;
    const xy=(i,s)=>({x:108+9*Math.cos(i*.4)+s*Math.cos(angle+.04*Math.sin(i*.27)),
      y:100+11*Math.sin(i*.3)+s*Math.sin(angle+.04*Math.sin(i*.27))});
    const frame=i=>{
      const a=xy(i,-30),b=xy(i,28),dx=(b.x-a.x)/58,dy=(b.y-a.y)/58;
      return Uint8Array.from({length:w*h},(_,k)=>{
        const x=k%w-a.x,y=Math.floor(k/w)-a.y,t=x*dx+y*dy;
        const on=t>=0&&t<=58&&Math.abs(x*dy-y*dx)<5;
        return (on?45:208)+Math.round(Math.sin(k*11+i)*8);
      });
    };
    const follow=followBarrel(frame(0),w,h,xy(0,-30),xy(0,28),10);
    for(let i=1;i<19;i++){
      const found=tip(follow(frame(i)).pose,.5),truth=xy(i,57);
      assert.ok(found&&Math.hypot(found.x-truth.x,found.y-truth.y)<4);
    }
  });
}
