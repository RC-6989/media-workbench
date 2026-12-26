import test from "node:test";
import assert from "node:assert/strict";
import { activity, centroid, accumulate, waveFile } from "./dist/media.js";

test("Activity windows merge across quiet spans and keep partial last window", () => {
  const s = new Float32Array(93).fill(0.1, 40, 80);
  const silent = new Float32Array(93);
  assert.deepEqual(activity([silent, s], 1000, -30), [
    { start: 0, end: 0.04, active: false },
    { start: 0.04, end: 0.08, active: true },
    { start: 0.08, end: 0.093, active: false },
  ]);
  assert.deepEqual(activity([s], 1000, -10, 30, 90), [
    { start: 0.03, end: 0.09, active: false },
  ]);
});
test("PCM export preserves channel order, selected range and common normalization gain", () => {
  const bytes = waveFile(
    [
      [1, 0.25, 0],
      [-1, -0.5, 0.125],
    ],
    44100,
    1,
    3,
    true,
  );
  const d = new DataView(bytes);
  assert.equal(bytes.byteLength, 52);
  assert.equal(d.getUint16(22, true), 2);
  assert.equal(d.getUint32(24, true), 44100);
  assert.equal(d.getUint32(40, true), 8);
  assert.deepEqual(
    [44, 46, 48, 50].map((i) => d.getInt16(i, true)),
    [15564, -31129, 0, 7782],
  );
});
test("A missing color yields a gap and two matches yield the center", () => {
  const rgba = [255, 20, 10, 255, 0, 0, 0, 255, 0, 0, 0, 255, 250, 20, 10, 255];
  assert.equal(centroid(rgba, 2, [0, 255, 0], 5), null);
  assert.deepEqual(centroid(rgba, 2, [255, 20, 10], 5), {
    x: 0.5,
    y: 0.5,
    count: 2,
  });
});
test("Motion ignores alpha and changes below the threshold", () => {
  const counts = new Uint16Array(2);
  const before = [0, 0, 0, 255, 0, 0, 0, 255];
  const after = [10, 10, 10, 0, 50, 0, 0, 255];
  accumulate(after, before, counts, 10);
  accumulate(before, after, counts, 10);
  assert.deepEqual(Array.from(counts), [0, 2]);
});

import { bridge, exposureDelta } from "./dist/media.js";
test("exposure compensation ignores a uniform flash and preserves motion", () => {
  const a = new Uint8Array([10,10,10,255,10,10,10,255,10,10,10,255]);
  const b = new Uint8Array([60,60,60,255,60,60,60,255,160,160,160,255]);
  const result = new Uint16Array(3);
  assert.equal(exposureDelta(b,a),50);
  accumulate(b,a,result,20,true);
  assert.deepEqual([...result],[0,0,1]);
});
test("bridging only merges short interior pauses", () => {
  const r = [true,false,true,false].map((active,i)=>({start:i/10,end:(i+1)/10,active}));
  assert.deepEqual(bridge(r,.1), [{start:0,end:.3,active:true},r[3]]);
});
test("fades reach zero at both ends of exported audio", () => {
  const view = new DataView(waveFile([new Float32Array(10).fill(1)],1000,0,10,false,2));
  assert.equal(view.getInt16(44,true),0);
  assert.equal(view.getInt16(50,true),32767);
  assert.equal(view.getInt16(62,true),0);
});

import { peaks, rangeFromDrag, followColor } from "./dist/media.js";

test("waveform captures peaks in either channel and short clips",()=>{
  assert.deepEqual([...peaks([[0,-.5,0,0],[0,0,1,0]],2)],[.5,1]);
  assert.deepEqual([...peaks([[.5]],3)],[.5,.5,.5]);
});
test("dragging reverses, changes edges and reselects",()=>{
  assert.deepEqual(rangeFromDrag(2,4,1,3,.1),[2,4]);
  assert.deepEqual(rangeFromDrag(1,4,1,3,.1),[3,4]);
  assert.deepEqual(rangeFromDrag(3,2,1,3,.1),[1,2]);
});
test("local lock follows one connected component through a missing frame",()=>{
  const frame=(...xs)=>{
    const data=new Uint8Array(40*4);
    for(const x of xs) data.set([255,0,0,255],4*x);
    return data;
  };
  const track=followColor(20,2,[255,0,0],10,2,{x:3,y:0});
  assert.deepEqual(track(frame(2,3,15,16,17)),{x:2.5,y:0,count:2});
  assert.equal(track(frame(4,15,16,17)),null);
  assert.deepEqual(track(frame(4,5,15,16,17)),{x:4.5,y:0,count:2});
  assert.equal(track(frame(19,20)),null);
});
test("motion timeline reports changed pixels per transition",()=>{
  const p=[0,0,0,255,255,255,255,255];
  assert.equal(accumulate(p,new Uint8Array(8),new Uint16Array(2),20),1);
});
