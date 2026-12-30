import assert from 'node:assert/strict';
import {readMeter} from './meter.mjs';

// The fixture only implements the small public contract the adapter consumes.
// The actual site application, media names, account state and CSS stay out of
// the test package.
export function setupNative(cssOnly=false){
 const p=window.fixture;
 const css=document.createElement('style');
 css.textContent=`
 #bar,#fixtureTitle,.trim-ui__player--popover{z-index:5}
 #bar button{background:none;color:white;font:inherit;border:0;cursor:pointer}
 #bar{border:0}#bar:before{display:none}#bar .clock{flex:1;font-size:14px}
 xg-progress{position:absolute;top:-12px;inset-inline:0;height:20px;display:flex;align-items:center}
 xg-inners{position:relative;width:100%;height:3px;background:#ffffff4d}
 xg-inner,xg-cache,xg-played{position:absolute;inset:0;width:100%;border-radius:4px}
 xg-cache{background:#ffffffa6;width:8%}xg-played{background:#347bdb;width:0}
 #progress{margin:0;position:absolute;width:100%;opacity:0;cursor:pointer}`;
 document.head.append(css);
 p.root.append(document.querySelector('#trim-ui__player-shared-mount-point-wrapper'));
 const label=document.querySelector('#open');
 label.innerHTML='<span>原画</span>';
 const bar=document.querySelector('#bar');
 const play=document.createElement('button');play.id='toggle';play.textContent='播放';
 bar.prepend(play);
 const time=bar.querySelector('span');time.className='clock';
 const root=document.createElement('xg-progress');
 root.innerHTML='<xg-inners><xg-inner class="xgplayer-progress-inner"><xg-cache class="xgplayer-progress-cache"></xg-cache><xg-played></xg-played></xg-inner></xg-inners>';
 const cache=root.querySelector('xg-cache'),played=root.querySelector('xg-played');
 const cacheApi=cssOnly?{}:{
   innerList:{update({cached},duration){cache.style.width=100*cached/duration+'%'}},
   onCacheUpdate(){cache.style.width='8%'}
 };
 const progress=document.createElement('input');progress.type='range';progress.id='progress';
 progress.min=0;progress.max=10;progress.step=.01;root.append(progress);bar.prepend(root);
 const info=document.createElement('div');info.innerHTML='<div><div><button class="inline-flex">信息</button></div></div>';bar.append(info);
 Object.assign(p.plugins,{resolutionplugin:{root:label},playplugin:{root:play},progress:{root,...cacheApi},
   headerplugin:{root:info},recordplugin:{record(){ops.record=true},async postRecord(){ops.post=true}}});
 p.play=()=>p.video.play();p.pause=()=>p.video.pause();
 const orig=window.originals={play:p.play,pause:p.pause,label,bar,video:p.video,record:p.plugins.recordplugin.record};
 p.emit=name=>{
   if(name==='timeupdate'){
     time.textContent=p.currentTime.toFixed(2)+' / '+p.duration.toFixed(2);
     progress.value=p.currentTime;played.style.width=100*p.currentTime/p.duration+'%';
     p.plugins.recordplugin.record();
   }
   if(name==='pause'||name==='playing')play.textContent=p.paused?'播放':'暂停';
 };
 play.onclick=()=>p.paused?p.play():p.pause();
 progress.onchange=()=>p.currentTime=+progress.value;
 orig.button=play;
}
export async function checkNative(page,frame,shot){
 const wait=fn=>page.waitForFunction(fn,null,{timeout:5500});
 const native=page.getByRole('button',{name:'飞牛播放',exact:true});
 const toggle=page.locator('#toggle'),list=page.locator('.originals button');
 const host=page.locator('#fn-local-player');
 const detail=page.locator('[data-fn-details]'),seconds=detail.locator('[data-buffer-time]');
 const checkTime=async()=>{
   await wait(()=>{
     const el=document.querySelector('[data-fn-details]')?.shadowRoot?.querySelector('[data-buffer-time]');
     if(!el||!/^\d+\.\d{2} s$/.test(el.textContent))return false;
     const width=selector=>document.querySelector(selector).getBoundingClientRect().width;
     const buffered=fixture.duration*width('xg-cache')/width('xg-inners')-fixture.currentTime;
     return buffered>0&&Math.abs(parseFloat(el.textContent)-buffered)<.01;
   });
   assert.match(await seconds.locator('..').textContent(),/^缓冲时长\s+\d+\.\d{2} s$/);
 };
 await page.locator('dialog[data-inline]').waitFor({timeout:9500});
 await wait(()=>fixture.paused&&Math.abs(fixture.currentTime-2.5)<.05);
 const expectBuffered=async()=>{
   await wait(()=>{
     const seconds=el=>document.querySelector(el).getBoundingClientRect().width/document.querySelector('xg-inners').getBoundingClientRect().width*fixture.duration;
     return seconds('xg-cache')>fixture.currentTime+.4&&seconds('xg-cache')<=fixture.currentTime+3.2&&
       Math.abs(seconds('xg-played')-fixture.currentTime)<.01;
   });
   // Paused frames can still finish priming. Both displays update on different
   // ticks so compare fresh values until they agree, never a stale snapshot.
   let nativeEnd,localEnd;
   for(let i=0;i<30;i++){
     [nativeEnd,localEnd]=await Promise.all([
       page.evaluate(()=>fixture.duration*document.querySelector('xg-cache').getBoundingClientRect().width/
         document.querySelector('xg-inners').getBoundingClientRect().width),
       frame.locator('#timeline').evaluate(el=>parseFloat(el.style.getPropertyValue('--buffered'))*el.max/100)
     ]);
     if(Math.abs(nativeEnd-localEnd)<.01)return;
     await page.waitForTimeout(100);
   }
   assert.fail('Native cache end '+nativeEnd+' differs from player '+localEnd);
 };
 await expectBuffered();
 assert.equal(await frame.locator('#controls').isVisible(),false,'duplicate HUD');
 assert.equal(await page.evaluate(()=>fixture.video===originals.video&&originals.bar===document.querySelector('#bar')&&originals.button===document.getElementById('toggle')),true);
 assert.equal(await page.locator('.option:visible').count(),0);
 assert.deepEqual(await list.locator('span:first-child').allTextContents(),['4K','1080p']);
 assert.equal(await page.evaluate(()=>ops.quit),1);
 await page.evaluate(()=>{fixture.root.classList.add('not-allow-autoplay');fixture.pause()});
 await wait(()=>!fixture.root.classList.contains('not-allow-autoplay'));
 await page.keyboard.press('KeyI');await checkTime();
 const initial=await seconds.textContent();
 await toggle.click();await wait(()=>!fixture.paused&&fixture.currentTime>2.95);
 await page.waitForFunction(initial=>document.querySelector('[data-fn-details]').shadowRoot.querySelector('[data-buffer-time]').textContent!==initial,initial);
 await checkTime();
 const before=await page.evaluate(()=>{fixture.playbackRate=1.5;return fixture.currentTime});
 await page.waitForFunction(at=>fixture.playbackRate===1.5&&fixture.currentTime>at+1.1,before,{timeout:5500});
 const tone=await frame.evaluate(readMeter);
 assert(Math.abs(tone.peak-440)<2&&tone.minRms>.002,'Native speed control changed the 4K track pitch');
 console.log('Native 4K at 1.5x',tone);
 await toggle.click();await wait(()=>fixture.paused);
 await page.evaluate(()=>{
   const slider=document.getElementById('progress');slider.value='4';slider.dispatchEvent(new Event('change'));
   fixture.volume=.32;fixture.muted=true;fixture.playbackRate=1.5;
   fixture.media=fixture.video;
   fixture.media.style.cssText='width: 1040px; height: 780px; object-fit: fill; transform: scale(1) translate(15%, 0%) rotate(0deg);';
 });
 await frame.waitForFunction(()=>+document.querySelector('#timeline').value===4&&document.querySelector('#image').style.objectFit==='fill');
 await wait(()=>Math.abs(fixture.currentTime-4)<.05&&fixture.playbackRate===1.5&&fixture.muted&&Math.abs(fixture.volume-.32)<.001);
 await expectBuffered();
 await checkTime();await page.keyboard.press('KeyI');
 await page.getByRole('button',{name:'信息',exact:true}).click();
 await page.locator('[data-fn-details] [data-value=dimensions]').first().waitFor();
 assert.match(await page.locator('[data-fn-details] [data-value=dimensions]').first().textContent(),/3840 × 1744/);
 await checkTime();
 await detail.screenshot({path:'output/playwright/'+(process.env.EDGE?'edge':'chrome')+'-buffer-details.png',animations:'disabled'});
 await page.getByRole('button',{name:'关闭播放信息'}).click();
 await page.evaluate(()=>fixture.media.style.cssText='');
 await page.locator('.trim-ui__player--popover').screenshot({path:'output/playwright/menu-local.png',animations:'disabled'});
 await shot(page,'native-controls');
 await list.last().click();
 await wait(()=>document.querySelector('[data-fn-label]')?.dataset.fnLabel==='1080p');
 await expectBuffered();
 await page.getByRole('button',{name:'信息',exact:true}).click();
 await checkTime();await page.getByRole('button',{name:'关闭播放信息'}).click();
 console.log('Buffer duration matches the native bar on play, pause, reopen, seek at 1.5x and source switch');
 assert.equal(await page.evaluate(()=>ops.start),1);
 assert.equal(await page.evaluate(()=>ops.record),undefined);
 assert.equal(await native.count(),1);
 await page.evaluate(()=>window.slowNative=1000);
 await native.click();await frame.locator('#handoff').waitFor();
 // The hand-off text is made visible before the child posts its close
 // event. Wait for the parent to acknowledge it while the frame is alive.
 await page.locator('#fn-local-player dialog:modal:not([data-inline])').waitFor({timeout:900});
 assert.equal(await frame.locator('#handoff').isVisible(),true);
 await host.waitFor({state:'detached'});
 await page.waitForTimeout(200);
 assert.equal(await page.evaluate(()=>fixture.play===originals.play&&fixture.pause===originals.pause&&fixture.plugins.recordplugin.record===originals.record),true);
 assert.equal(await page.evaluate(()=>fixture.currentTime),4);
 assert.equal(await page.evaluate(()=>fixture.video.paused),true);
 assert.equal(await page.evaluate(()=>ops.regenerate),1);
 assert.equal(await page.locator('.option:visible').count(),7);
 assert.equal(await page.locator('[data-fn-surface],[data-fn-widget],[data-fn-label],[data-fn-details],[data-fn-buffer]').count(),0);
 assert.equal(await page.locator('xg-cache').evaluate(el=>el.style.width),'8%');
 console.log('Native controls: same DOM and player, clock, seek, pause, sound, tracks, info, source selection, hand-off and teardown passed');
}
