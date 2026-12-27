import test from "node:test";
import assert from "node:assert/strict";
import {pixels,page,flatten,finish,project,distance} from "./dist/paper.js";
import {projection} from "./dist/images.js";

for (const quad of [
 [[38,34],[385,65],[416,520],[26,490]],
 [[98,95],[367,21],[449,448],[120,541]],
 [[22,46],[443,120],[352,535],[79,457]]
])test("Correct perspective and a moving band of shade "+quad[0],()=>{
  const scene=pixels(480,560);
  const [a,b,c,d,e,f,g,h]=projection(quad);
  for(let y=0;y<560;y++)for(let x=0;x<480;x++){
    const i=(480*y+x)*4;
    const A=a-g*x,B=b-h*x,D=d-g*y,E=e-h*y;
    const u=((x-c)*E-(y-f)*B)/(A*E-B*D),v=(A*(y-f)-D*(x-c))/(A*E-B*D);
    const shade=(.58+.4*u)*(1-.29*Math.exp(-((u+v-.95)**2)/.04));
    const stroke=u>.12&&u<.88&&v>.1&&v<.9&&(v*10)%1<.12;
    const l=u>=0&&v>=0&&u<=1&&v<=1?(stroke?34:245)*shade:40;
    scene.data.set([l,l*.98,l*.91,255],i);
  }
  const found=page(scene);
  assert.ok(found&&found.every((p,i)=>distance(p,quad[i])<6),JSON.stringify(found));
  const flat=flatten(project(scene,found,[380,480])),ink=finish(flat,"ink",36);
  let lines=0,recovered=0,bg=0,clean=0;
  for(let y=24;y<456;y++)for(let x=67;x<315;x++){
    const i=(y*380+x)*4;
    if(y%48>=10&&y%48<=38){
      bg++;
      if(ink.data[i+3]<5&&flat.data[i]>239)clean++;
    }else if(y%48===3&&y>60&&y<420){
      lines++;
      if(ink.data[i+3]>200)recovered++;
    }
  }
  assert.ok(clean/bg>.99,"Uneven background "+clean/bg);
  assert.ok(recovered/lines>.93,"Faint strokes "+recovered/lines);
});