export async function probe(page){
  await page.evaluate(async()=>{
    const {split,arrange,stitch}=await import('/assembly.js');
    const {flatten,page,project,pieces,finish}=await import('/paper.js');
    const {scatter}=await import('/scatter.js');
    async function load(src){
      const img=new Image();img.src=src;await img.decode();return img;
    }
    const pixels=img=>{
      const c=document.createElement("canvas");
      c.width=img.width;c.height=img.height;
      const ctx=c.getContext("2d");ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height);
    };
    function show(k,a){
      const c=document.createElement('canvas');c.width=a.width;c.height=a.height;c.getContext("2d").putImageData(new ImageData(a.data,a.width,a.height),0,0);
      const b=document.createElement("canvas");b.width=300;b.height=300*a.height/a.width;
      const ctx=b.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,b.width,b.height);
      ctx.drawImage(c,0,0,b.width,b.height);
      if(b.height<900)console.log('PHOTO'+k+'='+b.toDataURL("image/jpeg",.82).split(',')[1]);
    }
    for(const [key,src] of [["receipt","/samples/receipt.jpg"],["text","/samples/manuscript.jpg"]]){
      const a=pixels(await load(src)),q=page(a);
      console.log("PROBE",key,JSON.stringify(q));
      const result=flatten(q?project(a,q):a);
      if(key==="text")show("cleanink",finish(result,"ink",36));
    }
    for(const seed of [12,45,117,273])for(const [name,src,cols,rows,rotated,light] of [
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
      try{
        if(!["bridge"].includes(name))continue;
        const pic=await load(src),shuffled=scatter(pic,cols,rows,rotated,light,seed);
        const input=pixels(seed===273?await load(shuffled.toDataURL("image/jpeg",.91)):shuffled);
        const tiles=split(input);
        for(const [level,p] of [.4,.65,.8].flatMap(l=>[-1,-3,-6,.1,.5,1,2,5].map(p=>[l,p]))){
        const a=arrange(tiles,level,p);
        const result=stitch(tiles,a);if(level===.8&&p===.1){show('r'+seed,result);console.log("PROBE orientation",seed,JSON.stringify(a));}
        const srcCanvas=document.createElement('canvas');srcCanvas.width=result.width;srcCanvas.height=result.height;
        srcCanvas.getContext('2d').drawImage(pic,0,0,result.width,result.height);
        const orig=pixels(srcCanvas);
        let err=0,flip=0;
        for(let i=0;i<result.data.length;i+=4){
          err+=Math.abs(result.data[i]-orig.data[i]);flip+=Math.abs(result.data[i]-orig.data[result.data.length-4-i]);
        }
        console.log("PROBE error",name+"-"+seed+"-"+level+"_"+p,4*err/result.data.length,4*flip/result.data.length);
        }
      }catch(e){console.log('PROBE',name,e.message);}
    }
  });
}