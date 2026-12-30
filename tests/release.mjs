// Exercise a real release build against local, synthetic responses. No NAS or user session needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {mod as script,html as markup,code as api,lib,ui} from './native-fixture.mjs';
import {launch} from './platform.mjs';
import {withTestHosts, bindFixture, openPopup} from './harness.mjs';
import {setupNative} from './native-ui.mjs';
import {sampleTracks,setupTrackControls,trackLib} from './track-ui.mjs';

const directory=resolve(process.argv[2]||'dist');
const manifest=JSON.parse(fs.readFileSync(resolve(directory,'manifest.json'),'utf8'));
const origin='http://player.test:48572';
const other='http://player.test:48573';
const second='https://second.test';
const playingSites=new Set([origin]);
assert.equal(manifest.name,'飞牛 · 本机直放');
assert.equal(manifest.manifest_version,3);
assert.deepEqual(manifest.permissions,['activeTab','scripting','storage']);
assert(!manifest.host_permissions&&!manifest.content_scripts);
assert.equal(manifest.background.service_worker,'background.js');
assert.equal(manifest.web_accessible_resources[0].use_dynamic_url,true);
assert.deepEqual(manifest.web_accessible_resources[0].resources,['frame.html']);
for(const filename of ['adapter.js','content.js','popup.js','player.js']){
  const code=fs.readFileSync(resolve(directory,filename),'utf8');
  assert(!code.includes('player.test'));
}
const media=fs.readFileSync('tests/.media/cinema.mkv');
const calls=[],issues=[],platform=new Set();
let integrated=false;
const run=await launch(withTestHosts(directory));
try{
 const {context,id}=run;
 await context.route(/^https?:\/\//,async route=>{
   const req=route.request(),url=new URL(req.url()),u=url.pathname;
   const send=(contentType,body)=>route.fulfill({contentType,body});
   const json=data=>route.fulfill({json:{code:0,data}});
   if(![origin,other,second].includes(url.origin))return route.abort();
   if(u===ui)return send('text/javascript',lib+trackLib);
   if(u===script)return send('text/javascript',api);
   if(!u.startsWith('/v/api/'))return send('text/html; charset=utf-8',markup);
   calls.push(u);
   if(!playingSites.has(url.origin)||new URL(req.frame().url()).origin!==url.origin){
     issues.push('Wrong origin');return route.abort();
   }
   if(u==='/v/api/v1/play/info'){
     assert.equal(req.postDataJSON().item_guid,'demo_episode');
     return json({guid:'demo_episode',media_guid:'fixture_video',item:{can_play:1,title:'原片直放测试'},
       ...(integrated?{audio_guid:'track_cn',subtitle_guid:'_no_display_'}:{})});
   }
   if(u==='/v/api/v1/stream/list/demo_episode')return json({files:[{guid:'fixture_video',can_play:1}],
     ...(integrated?sampleTracks:{})});
   if(u==='/v/api/v1/media/range/fixture_video'){
     const range=/^bytes=(\d+)-(\d+)$/.exec(req.headers().range);
     assert(range&&req.method()==='GET');
     const start=Number(range[1]),end=Math.min(Number(range[2]),media.length-1);
     assert(end>=start&&end-start<1024*1024);
     return route.fulfill({status:206,contentType:'application/octet-stream',headers:{'Content-Range':'bytes '+start+'-'+end+'/'+media.length},body:media.subarray(start,end+1)});
   }
   issues.push('Unexpected NAS API');return route.abort();
 });
 await context.addInitScript(()=>{
   if(location.protocol!=='chrome-extension:')return;
   const v=window.__timing=[],paints=window.__paints=[];
   const paint=()=>{paints.push(Math.round(performance.now()-v[0][0]));if(paints.length<16)requestAnimationFrame(paint)};
   const start=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     if(v.length&&!window.__soundAt)window.__soundAt=Math.round(performance.now()-v[0][0]);
     return start.apply(this,args);
   };
   const orig=CanvasRenderingContext2D.prototype.drawImage;
   CanvasRenderingContext2D.prototype.drawImage=function(frame,...args){
     if(frame instanceof VideoFrame){
       const t=performance.now();v.push([t,Math.round(frame.timestamp/1000)]);
       if(v.length===1)requestAnimationFrame(paint);
     }
     return orig.apply(this,arguments);
   };
 });
 await bindFixture(run,origin);
 const page=context.pages()[0];
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>issues.push(e.name));
 page.on('framenavigated',async f=>{
  if(f.url()!=='chrome-extension://'+id+'/frame.html')return;
  try{
    const d=await context.newCDPSession(f);
    d.on('Media.playerPropertiesChanged',({properties})=>{
      for(const p of properties)if(['kVideoDecoderName','kIsPlatformVideoDecoder'].includes(p.name))platform.add(p.value);
    });
    d.on('Media.playerMessagesLogged',({messages})=>{
      for(const m of messages)if(/luid/i.test(m.message))console.log(m.message.slice(0,180));
    });
    await d.send('Media.enable');
  }catch{}
 });
 const host=page.locator('#fn-local-player');
 for(const url of [other+'/v/video/demo_episode',origin+'/v/login',origin+'/v/tv/episode/demo_episode',origin+'/v/tv/season/demo_season']){
   await page.goto(url);await page.waitForTimeout(230);assert.equal(await host.count(),0);assert.equal(await page.locator('[data-fn-mode]').count(),0);
 }
 assert.equal(calls.length,0);
 await page.goto(origin+'/v/video/demo_episode');
 const action=page.getByRole('button',{name:'本机直放',exact:true});
 await action.waitFor();assert.equal(calls.length,0);
 await action.click();
 const player=page.frameLocator('#fn-local-player iframe');
 await player.locator('#controls').waitFor();
 await page.waitForTimeout(750);
 if(await player.locator('#action').isVisible())await player.locator('#action').click();
 await player.locator('#info').click();
 const frame=page.frames().find(f=>f.url()==='chrome-extension://'+id+'/frame.html');
 await frame.waitForFunction(()=>Number(document.getElementById('timeline').value)>=4.5);
 const fields=await player.locator('#details dd').allTextContents();
 console.log('Presentation ticks and audio schedule (ms)',await frame.evaluate(()=>[window.__paints,window.__soundAt]));
 console.log('First draws and interruptions',await frame.evaluate(()=>{
   const v=window.__timing;
   return v.map(([t,p],i)=>[i,Math.round(t-v[0][0]),p]).filter((x,i)=>i<6||x[2]-v[i-1][1]>75);
 }));
 assert.equal(await player.locator('#statSource').textContent(),'NAS 原片 · 按需读取');
 assert.equal(await player.locator('#details dt').nth(6).textContent(),'累计读取');
 assert.match(fields[6],/^\d+(?:\.\d+)? MiB · 请求次数 [1-9]\d*$/);
 assert.match(fields[1],/HEVC.*3840 × 1744/);
 assert.match(fields[5],/EAC3.*6.*WASM/);
 assert(parseInt(fields[8])>65&&parseInt(fields[9])>40);
 assert(calls.filter(p=>p.includes('media/range')).length>=4);
 assert(platform.has('true'),'No platform decoder reported');
 await player.locator('#dismissInfo').click();
 await player.locator('#qualityBtn').hover();
 assert.deepEqual(await player.locator('#sources button>span:first-child').allTextContents(),['4K']);
 assert.equal(await page.evaluate(()=>ops.quit),1);
 await page.keyboard.press('Escape');
 await page.keyboard.press('Escape');await host.locator('iframe').waitFor({state:'detached'});
 await page.waitForTimeout(250);const count=calls.length;await page.waitForTimeout(500);
 assert.equal(calls.length,count);assert.deepEqual(issues,[]);
 // Validate the same release in integrated mode as well as the fallback.
 integrated=true;
 // Only the display signal is synthetic. Start paused with the actual HDR
 // output inside the integrated iframe before switching audio and seeking.
 await context.addInitScript(()=>{
   if(location.protocol!=='chrome-extension:')return;
   const orig=window.matchMedia.bind(window);
   const screen=Object.assign(new EventTarget(),{matches:true});
   window.matchMedia=q=>q.includes('dynamic-range: high')?screen:orig(q);
   window.testMiniFrames=0;
   const transfer=OffscreenCanvas.prototype.transferToImageBitmap;
   OffscreenCanvas.prototype.transferToImageBitmap=function(){
     const result=transfer.call(this);
     if(this.width===960&&this.height>400)window.testMiniFrames++;
     return result;
   };
 });
 await page.goto(origin+'/v');
 await page.evaluate(async()=>{
   localStorage.removeItem('fn-direct:mode-v2');
   history.pushState({idx:1},'','/v/video/demo_episode');
   await window.mount({media:'fixture_video',at:2,paused:true});
 });
 // Older skins expose the standard cache element but no innerList API.
 await page.evaluate(setupNative,true);
 await page.evaluate(setupTrackControls);
 await page.evaluate(()=>{
   const pip=document.createElement('button');
   pip.id='mini';pip.textContent='画中画';
   document.getElementById('bar').append(pip);
   fixture.plugins.pipplugin={root:pip};
 });
 await action.click();
 await page.locator('dialog[data-inline]').waitFor();
 await page.locator('[data-fn-label="4K"]').waitFor();
 await page.waitForFunction(()=>document.querySelector('xg-cache').getBoundingClientRect().width>
   document.querySelector('xg-played').getBoundingClientRect().width+12);
 assert.equal(await player.locator('#controls').isVisible(),false);
 const checkHDR=async()=>{
   const surface=player.locator('#hdr');
   await surface.waitFor();
   await player.locator('#image').waitFor({state:'hidden'});
   const source=await surface.evaluate(video=>{
     const f=new VideoFrame(video);
     try{return [f.displayWidth,f.colorSpace.primaries,f.colorSpace.transfer,video.muted]}
     finally{f.close()}
   });
   assert.deepEqual(source,[3840,'bt2020','pq',true]);
 };
 await checkHDR();
 await page.locator('#bar .inline-flex').click();
 await page.locator('[data-fn-details]').getByText(/画面.*HDR10.*浏览器 HDR/).waitFor();
 const detail=page.locator('[data-fn-details]');
 assert.equal(await detail.locator('[data-value=source]').textContent(),'NAS 原片 · 按需读取');
 assert.match(await detail.locator('[data-value=bytes]').textContent(),/^累计读取\s+\d+(?:\.\d+)? MiB$/);
 assert.match(await detail.locator('[data-value=requests]').textContent(),/^请求次数\s+[1-9]\d*$/);
 const buffer=page.locator('[data-fn-details] [data-buffer-time]');
 assert.match(await buffer.textContent(),/^\d+\.\d{2} s$/);
 assert(parseFloat(await buffer.textContent())>0);
 await page.getByRole('button',{name:'关闭播放信息'}).click();
 assert.equal(await page.locator('.originals button').count(),1);
 // The live player is on English + embedded Chinese, unlike play/info.
 assert.equal(await player.locator('#audio').inputValue(),'1');
 assert.equal(await player.locator('#subs').inputValue(),'m0');
 const select=(selector,value)=>player.locator(selector).evaluate((el,v)=>{
   el.value=v;el.dispatchEvent(new Event('change'));
 },value);
 await select('#audio','0');await select('#subs','off');
 await page.waitForFunction(()=>fixture.paused&&Math.abs(fixture.currentTime-2)<.2);
 await checkHDR();
 await page.locator('#mini').click();
 const hdrFrame=page.frames().find(f=>f.url()==='chrome-extension://'+id+'/frame.html');
 await hdrFrame.waitForFunction(()=>window.testMiniFrames>=1);
 await page.locator('#toggle').click();
 await page.waitForFunction(()=>!fixture.paused&&fixture.currentTime>2.45);
 await hdrFrame.waitForFunction(()=>window.testMiniFrames>=4);
 await page.locator('#mini').click();
 await checkHDR();
 console.log('4K HDR integrated controls, info panel, paused first frame, PiP preview and audio restart OK');
 await page.locator('#toggle').click();
 await page.waitForFunction(()=>fixture.paused);
 const pausedAt=await page.evaluate(()=>fixture.currentTime);
 assert.equal(await page.evaluate(()=>ops.quit),1);
 await page.getByRole('button',{name:'飞牛播放',exact:true}).click();
 await host.waitFor({state:'detached'});
 assert(Math.abs(await page.evaluate(()=>fixture.currentTime)-pausedAt)<.2);
 assert.equal(await page.locator('[data-fn-surface]').count(),0);
 assert.equal(await page.locator('[data-fn-buffer]').count(),0);
 assert.equal(await page.locator('xg-progress').evaluate(el=>el.style.getPropertyValue('--fn-buffered')),'');
 assert.equal(await page.locator('.option:visible').count(),7);
 assert.equal(await page.evaluate(()=>ops.regenerate),1);
 assert.equal(await page.evaluate(()=>ops.audioIndex),1);
 assert.deepEqual(await page.evaluate(()=>[ops.trackFields.audio_guid,ops.trackFields.subtitle_guid,
   fixture.config.mediaConfig.audio_guid,fixture.config.mediaConfig.subtitle_guid]),
   ['track_cn','_no_display_','track_cn','_no_display_']);
 assert.equal(await page.evaluate(()=>fixture.video.paused),true);
 console.log('Track handoff OK: English + embedded to Chinese + captions off, single playback request');
 // Verify the toolbar selector against real decoder frames on two different
 // sites with deliberately identical media IDs. One must outlive the other.
 async function switchMode(tab,mode){
   const popup=await openPopup(run,tab);
   const choice=popup.getByRole('button',{name:mode,exact:true});
   assert.equal(await choice.getAttribute('aria-pressed'),'false');
   await choice.click();
   if(!popup.isClosed())await popup.close();
 }
 const live='#fn-local-player[data-ready]';
 await switchMode(page,'本机直放');
 await page.locator(live+' dialog[data-connected] iframe').waitFor();
 const firstPlayer=await page.locator(live).elementHandle();
 const secondTab=await context.newPage();
 secondTab.setDefaultTimeout(9000);
 await secondTab.goto(second+'/v/video/demo_episode');
 const add=await openPopup(run,secondTab);
 await add.getByRole('button',{name:'绑定此站点'}).click();
 await add.getByText('刷新并启用',{exact:true}).waitFor({timeout:3000});
 await add.close();
 playingSites.add(second);
 integrated=false;
 await secondTab.reload();
 await secondTab.getByRole('button',{name:'本机直放',exact:true}).waitFor();
 await switchMode(secondTab,'本机直放');
 await secondTab.locator(live+' dialog[data-connected] iframe').waitFor();
 const secondPlayer=await secondTab.locator(live).elementHandle();
 assert(await firstPlayer.evaluate(node=>node.isConnected));
 const manage=await openPopup(run,secondTab);
 assert.equal(await manage.getByRole('button',{name:'本机直放',exact:true}).getAttribute('aria-pressed'),'true');
 await manage.locator('#manage').click();
 await manage.getByRole('button',{name:'解除绑定 '+origin,exact:true}).click();
 const refreshed=page.waitForEvent('load');
 await manage.getByRole('button',{name:'确认解除'}).click();
 await refreshed;
 await manage.close();
 assert.equal(await page.locator(live).count(),0);
 assert.equal(await page.getByRole('button',{name:'本机直放',exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'native');
 assert(await secondPlayer.evaluate(node=>node.isConnected));
 assert.equal(await secondTab.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'local');
 await switchMode(secondTab,'飞牛播放');
 await secondTab.locator('#fn-local-player').waitFor({state:'detached'});
 assert.equal(await secondTab.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'native');
 console.log('Two 4K players: toolbar switching, isolated range reads, targeted unbind and native return OK');
 assert.deepEqual(issues,[]);
 console.log('Release',manifest.version,'OK',fields,'decoder',[...platform],'requests',calls.length);
}finally{await run.close()}
