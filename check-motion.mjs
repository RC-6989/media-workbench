import {followMotion} from './dist/flow.js';
import {openSync,readSync,writeFileSync} from 'node:fs';
import {luminance,suggest,followBarrel,tip} from './dist/barrel.js';
const [w,h,n,id]=process.argv.slice(2).map(Number);
const fd=openSync('/tmp/test.rgb','r'),size=w*h*4;
function read(i){const b=Buffer.alloc(size);readSync(fd,b,0,size,i*size);return b}
import {locate} from './dist/locate.js';
let anchor=0,seed;
for(let k=0;k<Math.min(60,n-10);k+=12){
 const line=locate([0,5,11,18,28].map(i=>read(Math.min(i+k,n-1))),w,h);
 if(line){anchor=k;seed=line;break}
}
const start=luminance(read(anchor));seed??=suggest(start,w,h);console.log('INFO anchor',id,anchor);
console.log("INFO detected",id,JSON.stringify(seed));
const points=[];
if(seed){
 try{
 const track=followMotion(start,w,h,seed);
 for(let i=0;i<anchor;i++)points.push(null);
 for(let i=anchor;i<n;i++){
  const rgba=read(i),m=track(luminance(rgba),rgba);
  points.push(m.pose?[m.pose.a.x,m.pose.a.y,m.pose.b.x,m.pose.b.y].map(v=>+v.toFixed(1)):null);
 }
 }catch(e){console.log('ERR',e.message)}
}
console.log('RESULT',id,n,points.filter(Boolean).length);for(let i=0;i<n;i+=90)console.log('TRACK'+id+' '+JSON.stringify(points.slice(i,i+90)));
writeFileSync('/tmp/results.json',JSON.stringify({seed,points}));
