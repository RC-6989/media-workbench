import test from "node:test";
import assert from "node:assert/strict";
import {
  isolate,
  compare,
  projection,
  rectify,
  palette,
} from "./dist/images.js";

test("Ink mask removes paper, keeps ink and preserves existing transparency", () => {
  const p = new Uint8ClampedArray([
    220, 220, 220, 255, 30, 30, 30, 128, 100, 100, 100, 200, 0, 0, 0, 0,
  ]);
  isolate(p, 150, 100, [24, 48, 60]);
  assert.deepEqual(
    [...p],
    [24, 48, 60, 0, 24, 48, 60, 128, 24, 48, 60, 100, 24, 48, 60, 0],
  );
});

test("Difference counts only pixels past the selected channel threshold", () => {
  const a = new Uint8ClampedArray([
    30, 0, 0, 255, 0, 0, 29, 255, 0, 31, 0, 255,
  ]);
  assert.equal(compare(a, new Uint8ClampedArray(a.length), 30, false), 1);
  assert.deepEqual([...a], [0, 0, 0, 255, 0, 0, 0, 255, 255, 164, 60, 255]);
});

test("Projective transform hits all four corners of a skewed page", () => {
  const points = [
    [18, 11],
    [152, 45],
    [105, 102],
    [38, 97],
  ];
  const [a, b, c, d, e, f, g, h] = projection(points);
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].forEach(([x, y], i) => {
    const z = 1 + g * x + h * y;
    assert.ok(Math.abs((a * x + b * y + c) / z - points[i][0]) < 1e-6);
    assert.ok(Math.abs((d * x + e * y + f) / z - points[i][1]) < 1e-6);
  });
});
test("Crossed and collapsed scan boundaries are rejected", () => {
  assert.throws(() =>
    projection([
      [0, 0],
      [100, 100],
      [0, 100],
      [100, 0],
    ]),
  );
  assert.throws(() =>
    projection([
      [0, 0],
      [100, 0],
      [100, 0],
      [0, 100],
    ]),
  );
});

test("Rectification samples edges and interpolates the middle", () => {
  const src = {
    width: 2,
    height: 2,
    data: new Uint8ClampedArray([
      0, 0, 0, 255, 100, 0, 0, 255, 200, 0, 0, 255, 240, 0, 0, 255,
    ]),
  };
  const dest = { width: 3, height: 3, data: new Uint8ClampedArray(36) };
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  rectify(src, dest, corners, "Color");
  assert.deepEqual(
    [...dest.data.filter((x, i) => i % 4 === 0)],
    [0, 50, 100, 100, 135, 170, 200, 220, 240],
  );
  rectify(src, dest, corners, "Black and white", 28);
  assert.deepEqual([...dest.data.slice(16, 20)], [255, 255, 255, 255]);
});

test("Palette ignores transparency, sorts by share and avoids duplicate swatches", () => {
  const pixels = new Uint8ClampedArray([
    0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255,
  ]);
  assert.deepEqual(palette(pixels, 10), [
    { hex: "#FF0000", share: 2 / 3 },
    { hex: "#0000FF", share: 1 / 3 },
  ]);
  assert.throws(() => palette(new Uint8ClampedArray(4), 3));
});

test("Batch export writes ZIP records with correct checksum and offsets", async () => {
  const { zip } = await import("./dist/images.js");
  const archive = await zip([
    { name: "1.png", blob: new Blob(["123456789"]) },
    { name: "2.jpg", blob: new Blob(["abc"]) },
  ]);
  const data = new DataView(await archive.arrayBuffer());
  const end = data.byteLength - 22;
  const dir = data.getUint32(end + 16, true);
  assert.equal(data.getUint32(14, true), 0xcbf43926);
  assert.equal(data.getUint16(end + 10, true), 2);
  assert.equal(data.getUint32(dir, true), 0x02014b50);
  assert.equal(data.getUint32(dir + 46 + 5 + 42, true), 30 + 5 + 9);
});

import {correctPaper, smoothImage} from "./dist/images.js";
test("paper correction preserves dark strokes and smoothing reduces isolated noise",()=>{
  const data=new Uint8ClampedArray(36).fill(150);
  data.fill(0,16,19);
  const image={data,width:3,height:3};
  correctPaper(image);
  assert.equal(data[16],0);
  assert.equal(data[0],255);
  smoothImage(image);
  assert.equal(data[16],128);
  assert.equal(data[19],150);
});

import {paperQuad,inkLevel} from './dist/images.js';
test("find paper boundaries without a fixture-specific crop",()=>{
  const data=new Uint8ClampedArray(80*60*4).fill(255);
  for(let y=0;y<60;y++)for(let x=0;x<80;x++)if(x<6||x>68||y<5||y>50)
    data.fill(32,(y*80+x)*4,(y*80+x)*4+3);
  assert.deepEqual(paperQuad({data,width:80,height:60}),[[6,5],[68,5],[68,50],[6,50]]);
  assert.equal(inkLevel(data),166);
  data.fill(240);
  assert.equal(paperQuad({data,width:80,height:60}),null);
});
