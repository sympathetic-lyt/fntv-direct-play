import assert from 'node:assert/strict';
import {verifySweep} from './shimmer.mjs';
const waiting={state:'visible',timeout:7500};
const btn=(root,name)=>root.getByRole('button',{name,exact:true});
async function drag(page,src,dst){
 const [x,y]=await Promise.all([src.boundingBox(),dst.boundingBox()]);
 assert(x&&y);
 await page.mouse.move(x.x+x.width/2,x.y+x.height/2);
 await page.mouse.down();
 await page.mouse.move(y.x+y.width/2,y.y+y.height/2,{steps:14});
 await page.mouse.up();
}
export async function nativeMenu(page,shot){
 const local=btn(page,'本机直放'),native=btn(page,'飞牛播放');
 assert.equal(await local.count(),1);assert.equal(await native.getAttribute('aria-pressed'),'true');
 const options=page.locator('.option');
 assert.deepEqual(await options.locator('span:first-child').allTextContents(),['原画','1080p','720p','540p','480p','360p','自动']);
 await page.locator('.heading').click();assert.equal(await local.count(),0);
 await page.locator('.heading').click();await local.waitFor();
 for(const name of ['设置','选集','音频','自定义','倍速']){
   await page.evaluate(n=>menu(n),name);
   assert.equal(await local.count(),0);
 }
 for(let i=0;i<3;i++){
   await page.evaluate(()=>menu());await local.waitFor();assert.equal(await local.count(),1);
 }
 await page.waitForTimeout(190);
 await page.mouse.move(30,150);
 await page.locator('.trim-ui__player--popover').screenshot({path:'output/playwright/menu-native.png',animations:'disabled'});
 await shot(page,'native-mode');
 await page.setViewportSize({width:620,height:365});
 await page.waitForTimeout(320);
 const box=await page.locator('.trim-ui__player--popover').boundingBox();
 assert(box.y>=0&&box.y+box.height<=365,'popover clipped on a short screen');
 await page.setViewportSize({width:1360,height:780});
 await options.filter({hasText:'720p'}).click();
 await native.waitFor();
 assert.equal(await page.evaluate(()=>window.quality),'720p');
 await drag(page,native,local);
}
export async function localChoices(page,f,shot,mediaId){
 const panel=f.locator('#quality'),button=f.locator('#qualityBtn'),items=f.locator('#sources button');
 const open=async()=>{
   await button.hover();
   if(!await panel.isVisible())await button.click();
   await panel.waitFor(waiting);
 };
 await f.locator('#controls').waitFor(waiting);
 assert.equal(await page.evaluate(()=>ops.quit),1);assert.equal(await page.evaluate(()=>ops.stop),1);
 assert.equal(await f.locator('#largePlay').isVisible(),true);
 assert.equal(await page.evaluate(()=>fixture.video.paused),true);
 const position=async()=>Number(await f.locator('#timeline').inputValue());
 assert(Math.abs(await position()-2.5)<.1,'lost paused position');
 await open();
 assert.equal(await btn(f,'本机直放').getAttribute('aria-pressed'),'true');
 assert.deepEqual(await items.locator('span:first-child').allTextContents(),['4K','1080p']);
 assert(!/720p|自动|自定义/.test(await panel.innerText()));
 assert.equal(await button.innerText(),'4K');
 await page.waitForTimeout(350);
 await shot(page,'local-mode');
 await items.filter({hasText:'1080p'}).click();
 await f.waitForFunction(()=>document.querySelector('#qualityBtn').textContent==='1080p'&&!document.querySelector('#controls').hidden);
 assert.match(await f.locator('#brief').textContent(),/1920 × 872/);
 assert.equal(await f.locator('#largePlay').isVisible(),true);
 await page.waitForTimeout(200);
 assert.equal(await position(),2.5);
 await open();
 assert.equal(await items.last().getAttribute('aria-pressed'),'true');
 assert.equal(await page.evaluate(()=>ops.start),1,'source switch launched a transcode');
 await shot(page,'second-source');
 await page.evaluate(()=>window.slowNative=4300);
 await drag(page,btn(f,'本机直放'),btn(f,'飞牛播放'));
 const note=f.locator('#handoff');
 await note.waitFor();
 assert.equal(await note.textContent(),'正在切回飞牛播放，等待 NAS 准备视频…');
 assert.equal(await note.locator('button').count(),0);
 assert.equal(await note.getAttribute('aria-label'),await note.textContent());
 await verifySweep(page,note);
 for(const media of [{reducedMotion:'reduce'},{reducedMotion:'no-preference',forcedColors:'active'}]){
   await page.emulateMedia(media);
   assert.equal(await note.locator('i').first().evaluate(i=>getComputedStyle(i).animationName),'none');
   assert.equal(await note.locator('b').isVisible(),true);
 }
 await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'none'});
 await shot(page,'switch-light');
 assert.equal(await note.isVisible(),true);
 await page.locator('#fn-local-player').waitFor({state:'detached',timeout:6500});
 await page.waitForTimeout(250);
 assert.equal(await page.evaluate(()=>fixture.currentTime),2.5);
 assert.equal(await page.evaluate(()=>fixture.video.paused),true);
 assert.equal(await page.evaluate(()=>ops.regenerate),1);
 assert.equal(await page.evaluate(()=>ops.start),2);
 assert.equal(await page.evaluate(()=>quality),'720p');
 assert.equal(await page.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'native');
 await btn(page,'飞牛播放').focus();await page.keyboard.press('ArrowLeft');
 const again=page.frameLocator('#fn-local-player iframe');
 await again.locator('#controls').waitFor(waiting);
 assert.equal(await again.locator('#qualityBtn').innerText(),'1080p','lost preferred file');
 assert.equal(await page.evaluate(()=>ops.quit),2);
 console.log('Switch, drag, keyboard, original-only qualities, native preference and paused position passed');
 await page.reload();
 await again.locator('#controls').waitFor(waiting);
 assert.equal(await page.evaluate(()=>ops.start),0,'remembered local mode started a native session');
 assert.equal(await page.evaluate(()=>ops.quit),0);
 assert.equal(await again.locator('#qualityBtn').innerText(),'1080p');
 await again.locator('#qualityBtn').hover();
 await btn(again,'飞牛播放').click();
 await page.locator('#fn-local-player').waitFor({state:'detached'});
 await page.waitForTimeout(240);
 assert.equal(await page.evaluate(()=>ops.start),1);
 assert.equal(await page.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'native');
 await page.evaluate(()=>history.pushState(null,'','/v/tv/season/season1234'));
 await page.locator('[data-fn-mode]').waitFor({state:'detached'});
 console.log('Reload with local preference, release on demand, exit route passed');
}
