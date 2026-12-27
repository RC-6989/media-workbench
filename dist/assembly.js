import {pieces,project,sizes,pixels,corners} from './paper.js';

const median=a=>a.slice().sort((a,b)=>a-b)[a.length>>1];
const turn=q=>q.slice(1).concat([q[0]]);
// Put separately uploaded crops on the same long axis as detected pieces.
export function upright(tile){
  const {width:w,height:h}=tile;
  return w>h?project(tile,turn(corners(w,h)),[h,w]):tile;
}
export function split(src){
  const shapes=pieces(src);
  if(shapes.length<2){
    const equal=periodic(src);
    if(equal)return equal;
    throw Error('No separate pieces found. Place them flat with a little space between them on a plain contrasting surface.');
  }
  if(shapes.length>96)throw Error('Use up to 96 separate pieces from one page.');
  return shapes.map(({quad})=>{
    const [w,h]=sizes(quad);
    const q=w>h?turn(quad):quad;
    const [W,H]=sizes(q);
    const tile=project(src,q,[W,H]);
    tile.bleed=1;
    return tile;
  });
}

// Detect regularly spaced abrupt seams in an already packed digital scan.
// Reject ordinary photographs without a recurrent boundary.
function periodic(src){
  const {width:w,height:h,data:p}=src;
  const changes=new Float64Array(w);
  for(let x=1;x<w;x++)for(let y=0;y<h;y+=Math.max(1,h>>9)){
    const i=(y*w+x)*4;
    for(let k=0;k<3;k++)changes[x]+=Math.abs(p[i+k]-p[i+k-4]);
  }
  const baseline=median(Array.from(changes))||1;
  let best=4,n=0;
  for(let k=3;k<=Math.min(64,w/10);k++){
    const edges=[];
    for(let j=1;j<k;j++){
      const x=Math.round(w*j/k);
      edges.push(Math.max(changes[x-1],changes[x],changes[x+1])/baseline);
    }
    const support=edges.filter(v=>v>2.6).length/edges.length;
    const score=edges.reduce((s,v)=>s+Math.min(v,12),0)/edges.length*Math.log2(k);
    if(support>=.75&&score>best){n=k;best=score;}
  }
  if(!n)return null;
  return Array.from({length:n},(_,j)=>{
    const x=Math.round(w*j/n),b=Math.round(w*(j+1)/n)-1;
    return project(src,[[x,0],[b,0],[b,h-1],[x,h-1]]);
  });
}

// Each edge carries a full color profile and its inward neighbors. Compare
// both sides of a join in the same coordinate system, including 180° turns.
function edge(tile,side,reverse,n,inset){
  const {width:w,height:h,data:p}=tile;
  const values=new Float32Array(n*6);
  for(let i=0;i<n;i++){
    const along=.015+.97*(i+.5)/n;
    const at=(d)=>{
      let x=side===0?d:side===1?w-1-d:Math.floor(w*along);
      let y=side===2?d:side===3?h-1-d:Math.floor(h*along);
      if(reverse){x=w-1-x;y=h-1-y;}
      return (y*w+x)*4;
    };
    const a=at(inset),b=at(inset+1),c=at(inset+2);
    for(let k=0;k<3;k++){
      values[i*6+k]=.76*p[a+k]+.24*p[b+k];
      values[i*6+3+k]=.6*p[b+k]+.4*p[c+k];
    }
  }
  return values;
}
// Suppress low-amplitude compression noise. A strong gradient within a
// piece can also explain a larger jump across the cut.
function difference(a,b,shift=0){
  let d=0;
  for(let i=Math.max(0,-shift);i<a.length-Math.max(0,shift);i+=6)for(let k=i;k<i+3;k++){
    const jump=a[k]-b[k+shift],continuation=2*jump-a[k+3]+b[k+shift+3];
    const v=(Math.abs(jump)+.14*Math.abs(continuation))/(1+.05*(Math.abs(a[k]-a[k+3])+Math.abs(b[k+shift]-b[k+shift+3])));
    d+=Math.max(0,v-6);
  }
  return d/((a.length-Math.abs(shift))/2);
}
function align(a,b){
  let best=difference(a,b);
  const radius=Math.min(4,Math.floor(a.length/330));
  for(let k=1;k<=radius;k++)for(const dir of [-1,1]){
    const score=difference(a,b,k*6*dir)*(1+.025*k);
    if(score<best)best=score;
  }
  return best;
}
function scores(variants,side){
  const m=variants.length;
  const raw=variants.map((a,i)=>Float64Array.from(variants,(b,j)=>
    i>>1===j>>1?Infinity:align(a[side+1],b[side])));
  const middle=raw.map(row=>median(Array.from(row).filter(Number.isFinite)));
  // Normalize for sparsely printed paper. Blank joins supply little evidence.
  return raw.map((row,i)=>Float64Array.from(row,(d,j)=>{
    if(!isFinite(d))return -Infinity;
    const background=Math.sqrt((middle[i]+1)*(middle[j^1]+1));
    return Math.log(background/(d+1))+.18;
  }));
}

// Exact subset optimization for strips. The two possible turns share a
// visited bit so it is impossible to place both versions of one piece.
function path(scores){
  const m=scores.length,n=m/2,N=1<<n;
  const dp=new Float64Array(m*N).fill(-Infinity),parent=new Int16Array(N*m);
  for(let i=0;i<m;i++)dp[(1<<(i>>1))*m+i]=0;
  for(let mask=1;mask<N;mask++)for(let i=0;i<m;i++){
    const here=dp[mask*m+i];
    if(!Number.isFinite(here))continue;
    for(let j=0;j<m;j++){
      const bit=1<<(j>>1);
      if(mask&bit)continue;
      const k=(mask|bit)*m+j,v=here+scores[i][j];
      if(v>dp[k]){dp[k]=v;parent[k]=i;}
    }
  }
  let mask=N-1,end=0;
  for(let j=1;j<m;j++)if(dp[mask*m+j]>dp[mask*m+end])end=j;
  const score=dp[mask*m+end],order=[];
  while(mask){order.unshift(end);const next=parent[mask*m+end];mask^=1<<(end>>1);end=next;}
  return {order,score};
}

// Beam search over rectangular layouts. Each new cell must agree with both
// its left and upper neighbors. Retain a bounded set of competing layouts.
function grid(X,Y,cols){
  const n=X.length/2,limit=n<=20?650:n<=32?380:n<=48?140:44;
  let beam=[{order:[],score:0}];
  for(let i=0;i<n;i++){
    const next=[];
    for(const item of beam){
      const used=new Uint8Array(n);
      for(const v of item.order)used[v>>1]=1;
      for(let j=0;j<2*n;j++)if(!used[j>>1]){
        let v=item.score;
        if(i%cols)v+=X[item.order[i-1]][j];
        if(i>=cols)v+=Y[item.order[i-cols]][j];
        next.push({v,j,item});
      }
    }
    next.sort((a,b)=>b.v-a.v);
    beam=next.slice(0,limit).map(({v,j,item})=>({score:v,order:item.order.concat(j)}));
  }
  return beam[0];
}
export function arrange(tiles){
  const n=tiles.length;
  if(n<2||n>96)throw Error('Choose 2–96 pieces.');
  const w=median(tiles.map(t=>t.width)),h=median(tiles.map(t=>t.height));
  if(tiles.some(t=>Math.min(t.width,t.height)<5))throw Error('Use a higher resolution photo.');
  const variants=Array.from({length:2*n},(_,i)=>[0,1,2,3].map(side=>
    {
      const tile=tiles[i>>1],nSamples=Math.min(side<2?h:w,Math.min(800,Math.floor(15000/n)));
      const p=edge(tile,side,i%2,nSamples,0);
      if(tile.bleed){
        const inner=edge(tile,side,i%2,nSamples,1);
        for(let k=0;k<p.length;k++)p[k]+=.8*(inner[k]-p[k]);
      }
      return p;
    }));
  const X=scores(variants,0),Y=scores(variants,2);
  let best=null;
  for(let cols=1;cols<=n;cols++){
    if(n%cols)continue;
    const rows=n/cols,aspect=cols*w/(rows*h);
    if(rows>1&&(aspect<.46||aspect>2.6))continue;
    let result=rows===1&&n<=15?path(X):grid(X,Y,cols);
    if(rows>1&&cols>1){
      const transposed=grid(Y,X,rows);
      if(transposed.score>result.score)result={score:transposed.score,
        order:result.order.map((_,i)=>transposed.order[i%cols*rows+Math.floor(i/cols)])};
    }
    const joins=2*n-cols-rows;
    const merit=result.score/Math.max(1,joins)**.62-.9*Math.abs(Math.log(aspect));
    if(!best||merit>best.merit)best={...result,cols,rows,merit};
  }
  const {cols,rows}=best;
  let order=best.order;
  // Global half-turns have identical seams. Preserve the majority direction.
  if(order.filter(v=>v%2).length>n/2)order=order.reverse().map(v=>v^1);
  let weak=0;
  for(let i=0;i<n;i++){
    if(i%cols&&X[order[i-1]][order[i]]<.16)weak++;
    if(i>=cols&&Y[order[i-cols]][order[i]]<.16)weak++;
  }
  return {cols,rows,order,weak};
}

export function stitch(tiles,{cols,rows,order}){
  const widths=Array.from({length:cols},(_,j)=>median(order.filter((_,i)=>i%cols===j).map(i=>tiles[i>>1].width)));
  const heights=Array.from({length:rows},(_,j)=>median(order.slice(j*cols,j*cols+cols).map(i=>tiles[i>>1].height)));
  const sum=a=>a.reduce((s,b)=>s+b,0);
  const scale=Math.min(1,6000/sum(widths),6000/sum(heights),Math.sqrt(14000000/(sum(widths)*sum(heights))));
  const W=widths.map(v=>Math.max(1,Math.round(v*scale))),H=heights.map(v=>Math.max(1,Math.round(v*scale)));
  const out=pixels(sum(W),sum(H));
  for(let i=0,y=0;i<rows;y+=H[i++]){
    for(let j=0,x=0;j<cols;x+=W[j++]){
      const v=order[i*cols+j],tile=tiles[v>>1];
      for(let yy=0;yy<H[i];yy++)for(let xx=0;xx<W[j];xx++){
        const pad=tile.bleed||0;
        const u=Math.min(tile.width-1-pad,Math.max(pad,Math.floor((xx+.5)*tile.width/W[j])));
        const r=Math.min(tile.height-1-pad,Math.max(pad,Math.floor((yy+.5)*tile.height/H[i])));
        let a=r*tile.width+u;
        if(v&1)a=tile.width*tile.height-1-a;
        const b=((y+yy)*out.width+x+xx)*4;
        for(let k=0;k<4;k++)out.data[b+k]=tile.data[a*4+k];
      }
    }
  }
  return out;
}
