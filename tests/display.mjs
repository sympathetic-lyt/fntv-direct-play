// Unlike the transition test, use the browser's actual media queries.
// This flag only affects one temporary headless process, never the OS.
import assert from 'node:assert/strict';
import {launch} from './platform.mjs';
for(const colorProfile of ['srgb','hdr10','scrgb-linear']){
 const run=await launch(process.argv[2]||'dist',{colorProfile});
 try{
   const p=run.context.pages()[0];
   await p.goto('chrome-extension://'+run.id+'/player.html');
   const high=await p.evaluate(()=>matchMedia('(dynamic-range: high), (video-dynamic-range: high)').matches);
   await p.locator('#videoFile').setInputFiles('tests/.media/cinema.mkv');
   await p.waitForFunction(()=>+document.getElementById('timeline').value>1.5,null,{timeout:14000});
   await p.keyboard.press('KeyI');
   const output=await p.locator('#details dd').nth(4).textContent();
   const info=await p.locator('#hdr').evaluate(v=>{
     if(!v.srcObject)return v.hidden?'SDR canvas':'waiting';
     const f=new VideoFrame(v),q=v.getVideoPlaybackQuality();
     try{
       return {transfer:f.colorSpace.transfer,gamut:f.colorSpace.primaries,width:f.displayWidth,
         total:q.totalVideoFrames,dropped:q.droppedVideoFrames};
     }finally{f.close()}
   });
   console.log(JSON.stringify({colorProfile,high,output,info}));
   assert.equal(high,colorProfile!=='srgb','Browser did not expose the requested test display profile');
   if(high){
     assert.match(output,/浏览器 HDR/);
     assert.equal(info.transfer,'pq');assert.equal(info.gamut,'bt2020');
     assert.equal(info.width,3840);assert(info.total>25&&info.total>info.dropped);
   }else{
     assert.match(output,/浏览器 SDR/);assert.equal(info,'SDR canvas');
   }
 }finally{await run.close()}
}
