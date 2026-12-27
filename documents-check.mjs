export async function checkDocuments(page){
  const results=await page.evaluate(async()=>{
    const {split,arrange,stitch,upright}=await import('/assembly.js');
    const {flatten,page,project,distance,finish}=await import('/paper.js');
    const {scatter}=await import('/scatter.js');
    async function load(src){
      const img=new Image();img.src=src;await img.decode();return img;
    }
    const pixels=img=>{
      const c=document.createElement("canvas");
      c.width=img.width;c.height=img.height;
      const ctx=c.getContext("2d");ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height);
    };
    for(const [key,src] of [["receipt","/samples/receipt.jpg"],["text","/samples/manuscript.jpg"]]){
      const a=pixels(await load(src)),q=page(a);
      if(key==="receipt"){
        const expected=[[130,303],[650,255],[794,1096],[191,1160]];
        if(!q||q.some((p,i)=>distance(p,expected[i])>16))throw Error("Receipt boundary "+JSON.stringify(q));
      }
      const result=flatten(q?project(a,q):a);
      if(key==="text"){
        const ink=finish(result,"ink",36);
        let opaque=0,transparent=0;
        for(let i=3;i<ink.data.length;i+=4){
          if(ink.data[i]>180)opaque++;
          if(ink.data[i]<5)transparent++;
        }
        if(opaque<.005*ink.width*ink.height||transparent<.55*ink.width*ink.height)
          throw Error("Expected both writing and clear background in the manuscript");
      }
    }
    // Individual uploads can include both sideways and inverted strips.
    const photo=pixels(await load('/samples/bus.jpg'));
    const W=Math.floor(photo.width/8),H=photo.height;
    const strips=[5,1,6,0,2,4,7,3].map((k,i)=>{
      const x=W*k;
      const q=[[x,0],[x+W-1,0],[x+W-1,H-1],[x,H-1]];
      for(let j=0;j<[1,2,0,3,0,0,0,0][i];j++)q.push(q.shift());
      return upright(project(photo,q));
    });
    const stitched=stitch(strips,arrange(strips));
    if(stitched.width!==8*W||stitched.height!==H)throw Error("Individual strip layout");
    let error=0;
    for(let y=0;y<H;y++)for(let x=0;x<8*W;x++)
      error+=Math.abs(stitched.data[(y*8*W+x)*4]-photo.data[(y*photo.width+x)*4]);
    if(error>W*H*8)throw Error("Mixed quarter-turns in separate uploads");
    const results=[];
    for(const seed of [12,45,117,273])for(const [name,src,cols,rows,rotated,light] of [
      ["lake","/lake.jpg",10,2,true,false],
      ["book","/samples/manuscript.jpg",6,2,true,false],
      ["long","/samples/cyclists.jpg",15,1,true,false],
      ["slope","/peak.jpg",8,3,true,false],
      ["sample","/peak.jpg",4,2,true,false],
      ["manuscript","/samples/manuscript.jpg",8,1,true,false],
      ["street","/samples/cyclists.jpg",6,2,true,false],
      ["strip","/peak.jpg",8,1,false,false],
      ["page","/samples/manuscript.jpg",4,2,false,false],
      ["traffic","/samples/bus.jpg",6,2,false,true],
      ["bridge","/samples/golden-gate.jpg",8,1,true,true]
    ]){
        const pic=await load(src),shuffled=scatter(pic,cols,rows,rotated,light,seed);
        const input=pixels(seed===273?await load(shuffled.toDataURL("image/jpeg",.91)):shuffled);
        const tiles=split(input);
        const a=arrange(tiles);
        if(a.cols!==cols||a.rows!==rows||tiles.length!==rows*cols)
          throw Error(name+" "+seed+" detected "+tiles.length+" pieces in "+a.cols+" x "+a.rows);
        const result=stitch(tiles,a);
        const srcCanvas=document.createElement('canvas');srcCanvas.width=result.width;srcCanvas.height=result.height;
        srcCanvas.getContext('2d').drawImage(pic,0,0,result.width,result.height);
        const orig=pixels(srcCanvas);
        let err=0;
        for(let i=0;i<result.data.length;i+=4){
          for(let k=0;k<3;k++)err+=Math.abs(result.data[i+k]-orig.data[i+k]);
        }
        results.push({name,seed,mae:4*err/(3*result.data.length)});
    }
    return results;
  });
  for(const {name,seed,mae} of results)console.log("Reconstruction",name,seed,"RGB MAE",mae.toFixed(2));
  const failed=results.filter(r=>r.mae>12);
  if(failed.length)throw Error("Poor reconstruction "+JSON.stringify(failed));
}
