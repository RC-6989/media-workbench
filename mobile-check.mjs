import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Follow the upload path independently from each sample shortcut.
export async function mobileUploads(browser,origin){
  const page=await browser.newPage({isMobile:true,hasTouch:true,deviceScaleFactor:2,
    viewport:{width:375,height:812}});
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const sample='dist/samples/';
  const cases=[
    ['strip',null],['scan','receipt.jpg'],['ink','manuscript.jpg'],
    ['diff',['cyclists.jpg','crossing.jpg']],['cuts','cities.mp4'],['pen','lettering.mp4']
  ];
  await page.goto(origin);
  for(const [id,files] of cases){
    console.log("Mobile upload",id);
    await page.locator('.card a[href="#'+id+'"]').tap();
    const root=page.locator('#mount');
    const field=root.locator('input[type=file]');
    if(id==='strip'){
      const jpeg=await page.evaluate(async()=>{
        const {scatter}=await import('/scatter.js');
        const im=new Image();im.src='/peak.jpg';await im.decode();
        return scatter(im,4,2,true,false,273).toDataURL("image/jpeg",.91).split(",")[1];
      });
      await field.setInputFiles({name:'pieces.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpeg,'base64')});
    }else await field.setInputFiles([files].flat().map(file=>sample+file));
    if(id==='cuts'){
      await root.locator('[data-run]').tap();
      await root.locator('.temporal-scenes button').first().waitFor();
      const times=await root.locator('.temporal-scenes button').allTextContents();
      assert.equal(times.length,3);
      assert.ok(Math.abs(parseFloat(times[1])-2)<.11&&Math.abs(parseFloat(times[2])-4)<.11);
    }else if(id==='diff'){
      await root.getByText(/pixels changed/).waitFor();
      assert.match(await root.innerText(),/\d*[1-9][\d,]* pixels changed/);
    }else if(id==='pen'){
      const canvas=root.locator('[data-source]');
      await canvas.waitFor();
      for(const [x,y] of [[194,217],[155,105]]){
        const box=await canvas.boundingBox();
        await canvas.tap({position:{x:x*box.width/640,y:y*box.height/360}});
      }
      await root.locator('[data-run]').tap();
      await root.locator('[data-post]').waitFor();
      const coverage=await root.locator('[data-quality]').innerText();
      console.log("Tapped pen",coverage);
      assert.ok(parseInt(coverage)>70);
      const [csv]=await Promise.all([page.waitForEvent('download'),root.locator('[data-csv]').tap()]);
      const rows=(await readFile(await csv.path(),'utf8')).trim().split('\n').slice(1).map(line=>line.split(','));
      const offsets=[[0,155,105],[8,152,165],[32,245,110],[64,300,179],[80,366,151]].map(([i,x,y])=>Math.hypot(rows[i][1]-x,rows[i][2]-y));
      console.log('Mobile nib offsets',offsets.join(' '));
      assert.ok(offsets.filter(d=>d<24).length>=4,'Nib position '+offsets);
    }else{
      await root.locator('.document-result').waitFor();
      const meta=await root.locator('[data-meta]').innerText();
      assert.match(meta,id==='scan'?/Perspective corrected/:id==='strip'?/8 pieces · 4 × 2/:/Transparent PNG/);
      await root.locator('[data-before]').tap();
      await root.locator('[data-after]').tap();
      const canvas=root.locator('.paper-view canvas');
      const size=()=>canvas.evaluate(c=>[c.width,c.height]);
      const initial=await size();
      await root.locator('[data-turn]').tap();
      assert.deepEqual(await size(),initial.reverse());
    }
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),id+' overflow');
    const save=root.getByRole('button',{name:/Download (PNG|SVG|CSV)/}).first();
    const [download]=await Promise.all([page.waitForEvent('download'),save.tap()]);
    const data=await readFile(await download.path());
    assert.ok(data.length>100);
    if(download.suggestedFilename().endsWith('.png'))assert.equal(data.toString('ascii',1,4),'PNG');
    console.log("Mobile verified",id,download.suggestedFilename(),data.length);
    await page.getByRole('link',{name:'All tools',exact:true}).tap();
  }
  // Exercise the automatic workflow without a seed, a calibration gesture
  // or a time selection. Check the worker response and both download types.
  await page.locator('.card a[href="#pen"]').tap();
  const root=page.locator('#mount');
  if(origin.startsWith("https:")){
    await root.locator('[data-hidden-demo]').tap();
  }else{
    const buffer=await readFile('dist/samples/pen-motion.mp4');
    await root.locator('input[type=file]').setInputFiles({name:"random-recording.mp4",mimeType:"video/mp4",buffer});
    await root.locator('[data-analyze]').tap();
  }
  await root.locator('[data-post]').waitFor({timeout:45000}).catch(async e=>{
    console.log("Automatic analysis error",await root.innerText());throw e;
  });
  await page.waitForFunction(()=>{
    const e=document.querySelector('[data-words]');
    return e&&e.textContent&&!e.textContent.includes('Reading pen');
  });
  const words=await root.locator('[data-words]').innerText();
  assert.doesNotMatch(words,/model could not load/);
  const quality=await root.locator('[data-quality]').innerText();
  console.log("Automatic analysis",quality,words.replaceAll("\n"," "));
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  assert.ok(parseInt(quality)>100);
  assert.match(words,/\bwhy\b/i);
  const [csv]=await Promise.all([page.waitForEvent('download'),root.locator('[data-csv]').tap()]);
  assert.ok((await readFile(await csv.path(),'utf8')).includes('time_s,x_px,y_px'));
  assert.deepEqual(errors,[]);
  await page.close();
}
