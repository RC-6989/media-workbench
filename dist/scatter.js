// Build the sample input from a real photograph. No layout information
// is passed to detection, ordering or rendering.
export function scatter(img,cols=4,rows=2,rotated=true,light=false,seed=12){
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  const n=cols*rows,w=Math.floor(Math.min(1000,img.width)/cols),h=Math.floor(w*cols*img.height/img.width/rows);
  const dest=document.createElement("canvas");
  const order=Array.from({length:n},(_,i)=>i);
  for(let i=n-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  const gap=Math.ceil(h*.125)+14;
  dest.width=cols*(w+gap);dest.height=rows*(h+gap);
  const ctx=dest.getContext("2d");
  ctx.fillStyle=light?"#ece8e2":"#171921";ctx.fillRect(0,0,dest.width,dest.height);
  for(const [k,v] of order.entries()){
    ctx.save();
    ctx.translate(Math.floor((k%cols+.5)*(w+gap)),Math.floor((Math.floor(k/cols)+.5)*(h+gap)));
    ctx.rotate((k%3===1?Math.PI:0)+(rotated?(random()-.5)*.135:0));
    ctx.drawImage(img,(v%cols)*img.width/cols,Math.floor(v/cols)*img.height/rows,img.width/cols,img.height/rows,-w/2,-h/2,w,h);
    ctx.restore();
  }
  return dest;
}