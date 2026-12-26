import {checkClip} from './check-clip.mjs';
// Run against a local copy of dist at port 8040 using Chrome.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror',e=>console.log('Browser exception',e.stack));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')console.log('Browser',m.text())});
  await page.goto('http://127.0.0.1:8040/');
  page.on('console',m=>{if(/^(PHOTO|PROBE)/.test(m.text()))console.log(m.text());});
  await (await import("./probe.mjs")).probe(page);
  const links = await page.locator('.card a').evaluateAll(a => a.map(el => el.hash));
  assert.deepEqual(links,["#pen","#strip","#scan","#ink","#diff","#cuts"]);
  for (const hash of links) {
    console.log('Checking', hash);
    await page.locator('.card a[href="'+hash+'"]').click();
    const mount = page.locator('#mount');
    await mount.locator('.sample-card').waitFor();
    await mount.locator('.sample-card').click();
    if (hash === '#strip') {
      await mount.getByText(/Mean seam/).waitFor();
      await mount.locator('#solve').click();
    } else {
      if (hash === '#scan') await mount.getByText('Preview scan').click();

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
      await mount.locator('.plane summary').click();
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
    await page.setViewportSize({width:390,height:844});
    const overflow=await page.evaluate(()=>[...document.querySelectorAll('#mount, #mount *')].filter(n=>n.offsetWidth&&n.getBoundingClientRect().right>innerWidth+1).map(n=>[n.tagName,n.className,n.getBoundingClientRect().right]).slice(0,4));
    assert.deepEqual(overflow,[],hash+' should fit a 390px screen');
    await page.setViewportSize({width:1280,height:800});
    await page.getByRole('link',{name:'All tools',exact:true}).click();
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('.card').first().waitFor();
  assert.ok(await page.evaluate(()=>document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors,[]);
  if (process.env.GITHUB_REF === 'refs/heads/main') {
    const live = await browser.newPage();
    await live.goto('https://media-workbench-rust.vercel.app/');
    await live.locator('.card').first().waitFor();
    assert.equal(await live.locator('.card').count(),6);
    await live.locator('a[href="#pen"]').click();
    await live.locator('[data-demo]').waitFor();
    assert.equal(live.url(), 'https://media-workbench-rust.vercel.app/#pen');
    await live.locator('[data-demo]').click();
    await live.locator('[data-post]').waitFor();
    console.log('Public deployment verified');
  }
} finally { await browser.close(); }
