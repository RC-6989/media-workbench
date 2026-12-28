import {followMotion} from './dist/flow.js';
import {openSync,readSync,writeFileSync} from 'node:fs';
import {luminance,suggest,followBarrel,tip} from './dist/barrel.js';
const [w,h,n,id]=process.argv.slice(2).map(Number);
const fd=openSync('/tmp/test.rgb','r'),size=w*h*4;
function read(i){const b=Buffer.alloc(size);readSync(fd,b,0,size,i*size);return b}
import {locate} from './dist/locate.js';
const start=luminance(read(0)),seed=locate([0,5,11,18,28].map(i=>read(Math.min(i,n-1))),w,h)||suggest(start,w,h);
console.log("INFO detected",id,JSON.stringify(seed));
const points=[];
if(seed){
 try{
 const track=followMotion(start,w,h,seed);
 for(let i=0;i<n;i++){
  const rgba=read(i),m=track(luminance(rgba),rgba);
  points.push(m.pose?[m.pose.a.x,m.pose.a.y,m.pose.b.x,m.pose.b.y].map(v=>+v.toFixed(4)):null);
 }
 }catch(e){console.log('ERR',e.message)}
}
console.log('RESULT',id,n,points.filter(Boolean).length);for(let i=0;i<n;i+=90)console.log('TRACK'+id+' '+JSON.stringify(points.slice(i,i+90)));
writeFileSync('/tmp/results.json',JSON.stringify({seed,points}));
