import {followMotion} from './dist/flow.js';
import {openSync,readSync,writeFileSync} from 'node:fs';
import {luminance,suggest,followBarrel,tip} from './dist/barrel.js';
const [w,h,n,id]=process.argv.slice(2).map(Number);
const fd=openSync('/tmp/test.rgb','r'),size=w*h*4;
function read(i){const b=Buffer.alloc(size);readSync(fd,b,0,size,i*size);return b}
import {locate} from './dist/locate.js';
const start=luminance(read(0)),seed=locate([0,5,11,18,28].map(i=>read(Math.min(i,n-1))),w,h)||suggest(start,w,h);
console.log("INFO detected",id,JSON.stringify(seed));
