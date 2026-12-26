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
  const links = await page.locator('.card a').evaluateAll(a => a.map(el => el.hash));
  assert.equal(links.length, 18);
  for (const hash of links) {
    console.log('Checking', hash);
    await page.locator('.card a[href="'+hash+'"]').click();
    const mount = page.locator('#mount');
    await mount.locator('.sample-card').waitFor();
    if(hash==='#pen')console.log('PHOTOopen='+(await page.screenshot({type:"jpeg",quality:58})).toString('base64'));
    await mount.locator('.sample-card').click();
    if (hash === '#strip') {
      await mount.getByText(/Mean seam/).waitFor();
      await mount.locator('#solve').click();
    } else {
      if (hash === '#scan') await mount.getByText('Preview scan').click();

      if (hash === '#redact') {
        const canvas = mount.locator('canvas');
        await canvas.waitFor({state:'visible'});
        await canvas.scrollIntoViewIfNeeded();
        const rect = await canvas.boundingBox();
        await page.mouse.move(rect.x+40,rect.y+40);
        await page.mouse.down();
        await page.mouse.move(rect.x+140,rect.y+85);
        await page.mouse.up();
      }
    }
    if (hash==='#pen') {
      await mount.locator('[data-post]').waitFor().catch(async err=>{console.log(await mount.innerText());throw err;});
      const quality=await mount.locator('[data-quality]').innerText();
      console.log('Pen coverage',quality);
      assert.ok(parseInt(quality)>=80);
      console.log("PHOTOtrace="+(await mount.locator('[data-trace]').screenshot({type:"jpeg"})).toString("base64"));
    }
    const save = hash === '#resize' ? mount.locator('a[download]').first() :
      mount.getByRole('button',{name:/Download (PNG|SVG|WAV|CSS|CSV)/}).first();
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    assert.equal(await download.failure(),null);
    const stream = await download.createReadStream();
    let bytes=0;
    for await (const chunk of stream) bytes+=chunk.length;
    assert.ok(bytes > 40);
    if (['#track','#cuts','#room','#hum','#stereo'].includes(hash))console.log("Results", hash, (await mount.innerText()).replaceAll("\n"," ").slice(-480));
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
    assert.equal(await live.locator('.card').count(),18);
    await live.locator('a[href="#pen"]').click();
    await live.locator('[data-demo]').waitFor();
    assert.equal(live.url(), 'https://media-workbench-rust.vercel.app/#pen');
    await live.locator('[data-demo]').click();
    await live.locator('[data-run]').waitFor();
    console.log('Public deployment verified');
  }
} finally { await browser.close(); }
