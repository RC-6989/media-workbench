import test from 'node:test';
import assert from 'node:assert/strict';
import {hum,room,stereo,align} from './dist/acoustics.js';

const rate=8000;
function random(){
  let seed=42;
  return ()=>((seed=seed*16807%2147483647)/1073741824-1);
}
test("mains measurement resolves drift at the second harmonic on each grid",()=>{
  for(const grid of [50,60]){
    const signal=Float32Array.from({length:rate*8},(_,i)=>.2*Math.sin(2*Math.PI*(grid+.035)*2*i/rate));
    const result=hum(signal,rate);
    assert.equal(result.grid,grid);
    assert.ok(Math.abs(result.center-grid-.035)<.001);
  }
  assert.throws(()=>hum(new Float32Array(rate*8),rate));
});
test("reference matching retrieves a known excerpt and rejects constant hum",()=>{
  const ref=Array.from({length:200},(_,i)=>[i/2,50+.03*Math.sin(i*.314)+.02*Math.cos(i*.143)]);
  const clip=ref.slice(69,150).map(([t,y])=>[t-34.5,y]);
  const result=align(clip,ref);
  assert.equal(result.offset,34.5);
  assert.ok(result.score>.999);
  assert.throws(()=>align(clip.map(([t])=>[t,50]),ref));
});
test("stereo lag finds a known shift even with reversed polarity",()=>{
  const rnd=random();
  const x=Float32Array.from({length:rate*2},rnd);
  const y=x.map((v,i)=>-(x[i-12]||0)*.5);
  const m=stereo(x,y,rate);
  assert.ok(Math.abs(m.center-1.5)<.01);
  assert.ok(m.rows[0][2]<-.99);
  assert.throws(()=>stereo(x,null,rate));
  assert.throws(()=>stereo(x,new Float32Array(x.length),rate));
});
test("decay regression reproduces a known 0.7-second exponential tail",()=>{
  const rnd=random();
  const x=Float32Array.from({length:rate*2},(_,i)=>rnd()*10**(-3*i/rate/.7));
  assert.ok(Math.abs(room(x,rate).center-.7)<.04);
  assert.throws(()=>room(new Float32Array(rate),rate));
});
