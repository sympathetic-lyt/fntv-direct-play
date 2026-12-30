import assert from 'node:assert/strict';

export async function startupChecks(page,base,id,calls){
 const host=page.locator('#fn-local-player');
 const local=page.getByRole('button',{name:'本机直放',exact:true});
 const player=page.frameLocator('#fn-local-player iframe');
 const url=base+'/v/video/movieid111?media_guid='+id;
 const failed=page.getByText('本机播放器未能启动，已切回飞牛播放。',{exact:true});
 // Cover a real load event with no extension code, not just a network error.
 await page.addInitScript(()=>{
   if(top!==self||location.hostname!=='player.test')return;
   new MutationObserver(()=>{
     const f=document.querySelector('#fn-local-player')?.shadowRoot?.querySelector('iframe');
     if(f&&sessionStorage.getItem('simulate-blank')==='on'&&f.src!=='about:blank')f.src='about:blank';
   }).observe(document,{childList:true,subtree:true});
 });
 await page.route('**/synthetic-control.mp4',route=>route.fulfill({path:'tests/.media/control.mp4',contentType:'video/mp4'}));
 await page.goto(base+'/v');
 await page.evaluate(()=>{
   localStorage.removeItem('fn-direct:mode-v2');
   sessionStorage.setItem('simulate-blank','on');
 });
 for(const scenario of ['playing','paused','automatic']){
   if(scenario==='automatic')await page.evaluate(()=>localStorage.setItem('fn-direct:mode-v2','local'));
   await page.goto(url);
   if(scenario!=='automatic'){
     await local.waitFor();
     // Use a native HTMLVideoElement: JS property overrides from the fixture
     // are not visible in a content script's isolated world.
     await page.evaluate(async paused=>{
       const v=document.createElement('video');fixture.video.replaceWith(v);fixture.video=v;
       v.volume=.43;v.muted=true;
       v.src=URL.createObjectURL(await (await fetch('/synthetic-control.mp4')).blob());
       await v.play();
       v.playbackRate=1.5;
       if(paused)v.pause();
       const seeked=new Promise(r=>v.addEventListener('seeked',r,{once:true}));
       v.currentTime=2.5;await seeked;
     },scenario==='paused');
     assert.deepEqual(await page.evaluate(()=>[fixture.video.playbackRate,fixture.video.paused]),[1.5,scenario==='paused']);
     await local.click();
   }
   await host.locator('iframe').waitFor({state:'attached'});
   assert.equal(await host.locator('iframe').isVisible(),false,'unresponsive frame covered the movie');
   const at=await page.evaluate(()=>fixture.video.currentTime);
   if(scenario==='automatic')assert.equal(await page.evaluate(()=>ops.start),0);
   else assert.equal(await page.evaluate(()=>fixture.video.paused),true);
   await failed.waitFor({timeout:8000});
   assert.equal(await host.count(),0);
   await page.waitForFunction(()=>ops.start===1);
   await page.waitForTimeout(120);
   const state=await page.evaluate(()=>{
     const v=fixture.video;
     return {paused:v.paused,at:v.currentTime,volume:v.volume,muted:v.muted,rate:v.playbackRate,
             started:ops.start,quit:ops.quit,stop:ops.stop,mode:localStorage.getItem('fn-direct:mode-v2')};
   });
   assert.equal(state.mode,'native');assert.equal(state.started,1);
   assert.equal(state.quit,0);assert.equal(state.stop,0);
   assert.equal(state.paused,scenario==='paused');
   if(scenario!=='automatic'){
     assert.deepEqual([state.volume,state.muted,state.rate],[.43,true,1.5]);
     assert(Math.abs(state.at-at)<(scenario==='paused' ? .05 : .95),'lost position');
     if(scenario==='playing')assert(state.at>at,'native playback did not actually advance');
   }
   assert(!calls.some(c=>c.url.startsWith('/v/api/')),'read media before the frame acknowledged startup');
   assert.equal(await page.getByRole('button',{name:'飞牛播放',exact:true}).getAttribute('aria-pressed'),'true');
   console.log('Blank frame recovered:',scenario);
 }
 // The real app can render its controls using an empty play link. Its
 // regenerate action is ignored before canplay, so this path needs a reload.
 await page.evaluate(()=>localStorage.setItem('fn-direct:mode-v2','local'));
 await page.goto(url+'&emptyShell=1');
 await page.locator('[data-fn-standby] video').waitFor({state:'attached'});
 assert.equal(await page.evaluate(()=>ops.start),0);
 await failed.waitFor({timeout:9000});
 await page.waitForFunction(()=>window.fixture?.config.playLink==='sample-play-session');
 assert.deepEqual(await page.evaluate(()=>[ops.start,ops.quit,!!document.querySelector('#fn-local-player'),
    localStorage.getItem('fn-direct:mode-v2'),performance.getEntriesByType('navigation')[0].type]),
    [1,0,false,'native','reload']);
 console.log('Blank frame recovered: native controls without a stream');
 // Retry on the same page. Waiting for server metadata is not a blank frame.
 await page.evaluate(()=>sessionStorage.removeItem('simulate-blank'));
 await page.route('**/v/api/v1/play/info',async route=>{
   await new Promise(r=>setTimeout(r,5600));await route.continue();
 },{times:1});
 await local.click();
 await host.locator('iframe').waitFor();
 await player.locator('#controls').waitFor({timeout:13000});
 assert.equal(await host.getAttribute('data-ready'),'true');
 assert.equal(await page.evaluate(()=>ops.quit),1);
 assert.equal(await page.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'local');
 console.log('Retry and slow NAS metadata passed');
}
