import {page,project,flatten,corners} from "./paper.js";
import {split,arrange,stitch} from "./assembly.js";
self.onmessage=({data:{id,images,quad}})=>{
  try{
    const src=images[0];
    if(id==="strip"){
      const tiles=images.length>1?images:split(src);
      const plan=arrange(tiles,images.length===1);
      const clean=stitch(tiles,plan);
      const meta=tiles.length+" pieces · "+plan.cols+" × "+plan.rows;
      const note=plan.weak?"Some edges have little detail. Check the joins before sharing.":"";
      self.postMessage({clean,meta,note},[clean.data.buffer]);
    }else{
      const points=quad||page(src);
      const raw=points?project(src,points):src;
      const clean=flatten(raw);
      const meta=(points?"Perspective corrected":"Full image")+" · "+(id==="ink"?"Transparent PNG":"Light balanced");
      self.postMessage({clean,raw,points:points||corners(src.width,src.height),meta},[clean.data.buffer,raw.data.buffer]);
    }
  }catch(e){self.postMessage({error:e.message||"Could not process this image."});}
};