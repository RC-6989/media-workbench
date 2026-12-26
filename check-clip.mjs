import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Encode an ordinary gray pen in motion with no nib or ink in the file.
// This fixture exercises browser decoding, input selection, tracking and CSV.
export async function checkClip(page){
  const w=320,h=220,n=60;
  const pixels=Buffer.alloc(w*h*n),truth=[];
  for(let i=0;i<n;i++){
    const t=i/30,theta=2.05+.19*Math.sin(3*t);
    const dx=Math.cos(theta),dy=Math.sin(theta);
    const x=130+58*Math.cos(3.4*t), y=152+32*Math.sin(6.8*t);
    truth.push([x,y]);
    for(let j=0;j<w*h;j++){
      const a=j%w-x,b=Math.floor(j/w)-y;
      const along=-(a*dx+b*dy),across=Math.abs(a*dy-b*dx);
      const hidden=i>=28&&i<31;
      const pen=along>=34&&along<104&&across<=5&&!hidden;
      pixels[i*w*h+j]=(pen?36:227-(Math.floor(j/w)%17===0?22:0))+Math.round(7*Math.sin(t));
    }
  }
  const res=spawnSync('node_modules/@ffmpeg-installer/linux-x64/ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','gray','-s','320x220','-r','30','-i','-','-c:v','libx264','-crf','23','-pix_fmt','yuv420p','/tmp/shaft.mp4'],{input:pixels});
  assert.equal(res.status,0,String(res.stderr));
  const root=page.locator('#mount');
  await root.locator('input[type=file]').setInputFiles('/tmp/shaft.mp4');
  await root.locator('[data-guide]').waitFor({timeout:5000}).catch(async e=>{console.log(await root.innerText());throw e;});
  console.log("Detected",await root.locator('[data-guide]').innerText(),await root.locator('[data-thick]').innerText());
  if((await root.locator('[data-guide]').innerText()).includes('manually')){
    await root.locator('[data-pick]').click();
    console.log('Repeat detection',await root.locator('[data-guide]').innerText());
  }
  assert.ok((await root.locator('[data-guide]').innerText()).includes('Check the blue line'));
  await root.locator('[data-run]').click();
  const [download]=await Promise.all([page.waitForEvent('download'),root.locator('[data-csv]').click()]);
  const data=await readFile(await download.path(),'utf8');
  const errors=[];
  for(const line of data.trim().split('\n').slice(1)){
    const [s,x,y]=line.split(',');
    const frame=Math.round(s*30);
    if(frame===29)assert.equal(x,'');
    if(!x)continue;
    const [tx,ty]=truth[frame];
    const error=Math.hypot(x-tx,y-ty);
    if(error>4)console.log("Large error at frame",frame,error, x,y,tx,ty);
    errors.push(error);
  }
  errors.sort((a,b)=>a-b);
  console.log('H.264 markerless fixture',errors.length,'/60 tracked, median error',errors[errors.length>>1], 'p95',errors[Math.floor(.95*errors.length)]);
  assert.ok(errors.length>=51 && errors[errors.length>>1]<4 && errors[Math.floor(.95*errors.length)]<9);
}
