import {mobileUploads} from './mobile-check.mjs';
import {checkClip} from './check-clip.mjs';
// Run against a local copy of dist at port 8040 using Chrome.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({hasTouch:true});
  page.setDefaultTimeout(30000);
  page.on('pageerror',e=>console.log('Browser exception',e.stack));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')console.log('Browser',m.text())});
  await page.goto('http://127.0.0.1:8040/');

  const links = await page.locator('.card a').evaluateAll(a => a.map(el => el.hash));
  assert.deepEqual(links,["#pen","#strip","#scan","#ink","#diff","#cuts"]);
  await page.setViewportSize({width:390,height:844});
  for (const hash of links) {
    console.log('Checking', hash);
    await page.locator('.card a[href="'+hash+'"]').click();
    const mount = page.locator('#mount');
    await mount.locator('.sample-card').waitFor();
    await mount.locator('.sample-card').click();
    if (['#strip','#ink','#scan'].includes(hash)) {
      await mount.locator('.document-result').waitFor({timeout:10000}).catch(async e=>{console.log("Document error",await mount.innerText());throw e;});
      if(hash==='#strip')assert.match(await mount.locator('[data-meta]').innerText(),/8 pieces · 4 × 2/);
      if(hash==='#scan')assert.match(await mount.locator('[data-meta]').innerText(),/Perspective corrected/);
      await mount.locator('[data-before]').click();
      await mount.locator('[data-after]').click();
    }
    if (hash==='#pen') {
      await mount.locator('[data-post]').waitFor().catch(async err=>{console.log(await mount.innerText());throw err;});
      const quality=await mount.locator('[data-quality]').innerText();
      console.log('Pen coverage',quality);
      assert.ok(parseInt(quality)>=80);
    }
    const save = mount.getByRole('button',{name:/Download (PNG|SVG|WAV|CSS|CSV)/}).first();
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    assert.equal(await download.failure(),null);
    const stream = await download.createReadStream();
    let bytes=0;
    for await (const chunk of stream) bytes+=chunk.length;
    assert.ok(bytes > 40);
    if(hash==='#cuts'){
      const scenes=await mount.locator('.temporal-scenes button').allTextContents();
      console.log("Scene times",scenes);
      assert.equal(scenes.length,3);
      assert.ok(Math.abs(parseFloat(scenes[1])-2)<.11&&Math.abs(parseFloat(scenes[2])-4)<.11);
    }
    if(hash==='#cuts')console.log("Results", hash, (await mount.innerText()).replaceAll("\n"," ").slice(-480));
    if(hash==='#pen'){
      await page.setViewportSize({width:390,height:844});

      await page.setViewportSize({width:1280,height:800});
      if(!await mount.locator(".trace-tools").evaluate(el=>el.open))await mount.locator(".trace-tools > summary").click();
      await mount.locator('.plane > summary').click();
      await mount.locator('[data-map]').click();
      const src=mount.locator('[data-source]');
      await src.scrollIntoViewIfNeeded();
      const bounds=await src.boundingBox();
      for(const [x,y] of [[.08,.06],[.92,.11],[.96,.92],[.06,.91]]){
        await page.mouse.click(bounds.x+x*bounds.width,bounds.y+y*bounds.height);
      }
      assert.ok(await mount.locator('[data-unmap]').isEnabled());
      await mount.locator('[data-rotate]').click();
      await mount.locator('[data-original]').click();
      assert.equal(await mount.locator('[data-angle]').inputValue(),'0');
      const [csv]=await Promise.all([page.waitForEvent('download'),mount.locator('[data-csv]').click()]);
      const buffer=await (await import("node:fs/promises")).readFile(await csv.path());
      const measured=buffer.toString().trim().split("\n").slice(1).map(line=>line.split(",").map(Number));
      // Independently inspected nib locations in the 640x360 footage.
      const checks=[[0,155,105],[8,152,165],[32,245,110],[64,300,179],[80,366,151]];
      const offsets=checks.map(([i,x,y])=>Math.hypot(measured[i][1]-x,measured[i][2]-y));
      console.log("Calligraphy checkpoints (px)",offsets.join(" "));
      assert.ok(offsets.filter(d=>d<24).length>=4);
      await mount.locator('input[type=file]').setInputFiles({name:"example.csv",mimeType:"text/csv",buffer});
      await mount.getByText(/Imported example/).waitFor();
      await mount.locator('[data-post]').waitFor();
      await page.setViewportSize({width:390,height:844});
      assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
      await page.setViewportSize({width:1280,height:800});
    }
    if(hash==='#pen') await checkClip(page).catch(err=>{console.log('Video test',err);errors.push('H.264 '+err.message);});
    if(hash==='#pen'){
      const {spawnSync}=await import("node:child_process");
      const clip=spawnSync("node_modules/@ffmpeg-installer/linux-x64/ffmpeg",
        ["-loglevel","error","-y","-i","dist/samples/lettering.mp4","-vf","transpose=1","-an","-c:v","libx264","/tmp/portrait.mp4"]);
      assert.equal(clip.status,0);
      await page.setViewportSize({width:375,height:812});
      await mount.locator('input[type=file]').setInputFiles('/tmp/portrait.mp4');
      const source=mount.locator('.portrait [data-source]');
      await source.waitFor();
      const box=await source.boundingBox();
      assert.ok(Math.abs(box.width/box.height-360/640)<.015,'Keep tap coordinates aligned with portrait footage '+JSON.stringify(box));
      await mount.locator('[data-feature]').click();
      await source.tap({position:{x:box.width*.70,y:box.height*.24}});
      await mount.getByText(/Point selected/).waitFor();
      console.log("Portrait source",JSON.stringify(box));
    }
    await page.setViewportSize({width:390,height:844});

    const overflow=await page.evaluate(()=>[...document.querySelectorAll('#mount, #mount *')].filter(n=>n.offsetWidth&&n.getBoundingClientRect().right>innerWidth+1).map(n=>[n.tagName,n.className,n.getBoundingClientRect().right]).slice(0,4));
    assert.deepEqual(overflow,[],hash+' should fit a 390px screen');
    for(const width of [320,375,430,768,1280]){
      await page.setViewportSize({width,height:850});
      assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),hash+' overflow at '+width);
    }
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('link',{name:'All tools',exact:true}).click();
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('.card').first().waitFor();
  assert.ok(await page.evaluate(()=>document.body.scrollWidth <= innerWidth));

  assert.deepEqual(errors,[]);
  await mobileUploads(browser,'http://127.0.0.1:8040/');
  await (await import('./documents-check.mjs')).checkDocuments(page);
  if (process.env.GITHUB_REF === 'refs/heads/main') {
    const live = await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
    await live.goto('https://media-workbench-rust.vercel.app/');
    await live.locator('.card').first().waitFor();
    assert.equal(await live.locator('.card').count(),6);
    await live.locator('a[href="#pen"]').click();
    await live.locator('[data-demo]').waitFor();
    assert.equal(live.url(), 'https://media-workbench-rust.vercel.app/#pen');
    await live.locator('[data-demo]').tap();
    await live.locator('[data-post]').waitFor();
    for(const id of ["strip","scan","ink"]){
      await live.getByRole("link",{name:"All tools",exact:true}).click();
      await live.locator('a[href="#'+id+'"]').click();
      await live.locator('[data-example]').tap();
      await live.locator('.document-result [data-save]').waitFor();
    }
    await mobileUploads(browser,'https://media-workbench-rust.vercel.app/');
    console.log('Public deployment verified');
  }
} finally { await browser.close(); }
