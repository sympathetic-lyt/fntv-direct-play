// Force only the display capability signal. The decoder, generated track,
// compositor callbacks, VideoFrame tags, fallbacks and player are real.
// This is not a measurement of panel luminance or the monitor's HDR mode.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {launch} from './platform.mjs';
const run=await launch(resolve(process.argv[2]||'dist'));
try{
 const p=run.context.pages()[0],errors=[];
 if(process.env.FN_HDR_TRACE){
   const session=await run.context.newCDPSession(p);
   const proc=await run.context.browser().newBrowserCDPSession();
   const gpu=async()=>console.log('GPU instance',(await proc.send('SystemInfo.getProcessInfo')).processInfo.filter(x=>x.type==='GPU').map(x=>x.id));
   await gpu();
   session.on('Media.playerErrorsRaised',e=>{console.log('Media error',JSON.stringify(e).slice(0,640));void gpu()});
   session.on('Media.playerMessagesLogged',e=>{
     for(const msg of e.messages)if(/error|warn|failed|reset|loss|lost|D3D11/i.test(msg.message))console.log(msg.message.slice(0,190));
   });
   await session.send('Media.enable');
 }
 p.on('pageerror',e=>{console.log('page error',e.message);errors.push(e.message)});
 p.on('console',m=>{if(m.type()==='error')console.log('browser',m.text().slice(0,180))});
 p.setDefaultTimeout(6000);
 await p.addInitScript(()=>{
   const mm=window.matchMedia.bind(window),query=new EventTarget();
   query.matches=false;
   window.matchMedia=q=>q.includes('dynamic-range: high')?query:mm(q);
   window.displayHigh=v=>{query.matches=v;query.dispatchEvent(new Event('change'))};
   window.decodeStarts=0;window.maxLive=0;
   const live=new Set();
   window.VideoDecoder=class extends VideoDecoder{
     constructor(init){
       super({...init,error:e=>{live.delete(this);console.error('Decoder error',e.name,e.message);init.error(e)}});
       window.decodeStarts++;live.add(this);window.maxLive=Math.max(window.maxLive,live.size);
     }
     close(){live.delete(this);super.close()}
   };
   const play=HTMLVideoElement.prototype.play;
   HTMLVideoElement.prototype.play=function(){
     if(window.refuseVideo&&this.id==='hdr')return Promise.reject(Error('video test'));
     return play.call(this);
   };
 });
 const start=async(file,high,refuse=false)=>{
   await p.goto('chrome-extension://'+run.id+'/player.html');
   await p.evaluate(({high,refuse})=>{displayHigh(high);window.refuseVideo=refuse},{high,refuse});
   await p.locator('#videoFile').setInputFiles(file);
   await p.waitForFunction(()=>+document.querySelector('#timeline').value>.65,null,{timeout:12000});
 };
 const active=()=>p.waitForFunction(()=>{
   const h=document.querySelector('#hdr');
   return h.srcObject&&h.readyState>=2&&!h.hidden&&document.getElementById('image').hidden;
 });
 const sdr=()=>p.waitForFunction(()=>document.querySelector('#hdr').hidden&&
   !document.querySelector('#hdr').srcObject&&!document.querySelector('#image').hidden&&document.querySelector('#image').width>2);
 const frame=()=>p.evaluate(()=>{
   const v=document.querySelector('#hdr'),f=new VideoFrame(v);
   const o={transfer:f.colorSpace.transfer,primaries:f.colorSpace.primaries,width:f.displayWidth,format:f.format,
     pts:f.timestamp/1e6,position:+document.getElementById('timeline').value,decoders:window.decodeStarts,
     tracks:v.srcObject.getTracks().length,muted:v.muted,live:window.maxLive};
   f.close();return o;
 });
 const seek=at=>p.locator('#timeline').evaluate((el,at)=>{
   el.value=at;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'));
 },at);
 await start('tests/.media/cinema.mkv',false);
 await sdr();
 await p.evaluate(()=>displayHigh(true));await active();
 const first=await frame();
 assert.equal(first.transfer,'pq');assert.equal(first.primaries,'bt2020');
 assert.equal(first.width,3840);assert.equal(first.decoders,2);assert.equal(first.live,1);
 assert(first.muted&&first.tracks===1);
 const samples=await p.evaluate(()=>new Promise(resolve=>{
   const v=document.getElementById('hdr'),x=[];
   function read(t,meta){
     x.push({t,pts:meta.mediaTime,pos:+document.getElementById('timeline').value});
     if(x.length>=49)resolve(x);else v.requestVideoFrameCallback(read);
   }
   v.requestVideoFrameCallback(read);setTimeout(()=>resolve(x),3800);
 }));
 console.log('Interruptions [ms, frame time, position]',JSON.stringify(samples.flatMap((s,i)=>i&&s.t-samples[i-1].t>90?[[Math.round(s.t-samples[i-1].t),s.pts,s.pos]]:[])));
 assert.equal(samples.length,49);
 const fps=48000/(samples[48].t-samples[0].t),skew=Math.max(...samples.map(x=>Math.abs(x.pts-x.pos)));
 console.log('PQ actual frames',JSON.stringify(first),'fps',fps.toFixed(2),'max UI clock gap',skew.toFixed(3));
 const stable=samples.slice(6).map(s=>Math.abs(s.pts-s.pos)).sort((a,b)=>a-b);
 console.log('95th percentile media vs UI',stable[Math.floor(stable.length*.95)]);
 assert(fps>21&&fps<27,'Unexpected PQ presentation rate '+fps);
 assert(stable[Math.floor(stable.length*.95)]<.20&&skew<.30,'Frame lag after switching displays');
 await p.keyboard.press('KeyI');await p.locator('#details').getByText(/浏览器 HDR/).waitFor();
 await p.keyboard.press('KeyI');
 await p.keyboard.press('KeyK');await p.locator('#largePlay').waitFor();
 const paused=+await p.locator('#timeline').inputValue();
 await p.evaluate(()=>{window.oldTrack=document.getElementById('hdr').srcObject.getVideoTracks()[0];displayHigh(false)});
 await sdr();
 assert.equal(await p.evaluate(()=>oldTrack.readyState),'ended');
 await p.evaluate(()=>displayHigh(true));await active();
 const again=await frame();assert.equal(again.decoders,4);assert.equal(again.live,1);
 assert(Math.abs(again.pts-paused)<.1&&Math.abs(again.position-paused)<.05);
 await p.locator('#largePlay').waitFor();await p.keyboard.press('KeyK');
 await seek(6);
 await p.waitForFunction(()=>+document.querySelector('#timeline').value>6.2);
 await active();assert((await frame()).pts>=6);
 await seek(1);
 await p.waitForFunction(()=>+document.querySelector('#timeline').value<2);
 await active();await p.waitForTimeout(240);
 assert((await frame()).pts<2.5);
 const starts=await p.evaluate(()=>{
   document.getElementById('hdr').dispatchEvent(new Event('error'));
   return window.decodeStarts;
 });
 await sdr();
 const before=+await p.locator('#timeline').inputValue();
 await p.waitForFunction(at=>+document.querySelector('#timeline').value>at+.3,before);
 await sdr();
 assert.deepEqual(await p.evaluate(()=>[window.decodeStarts,window.maxLive]),[starts+1,1]);
 console.log('Display transitions, pause, resume, seek, lost video and automatic SDR recovery OK');
 await start('tests/.media/hlg.mkv',true);await active();
 const hlg=await frame();assert.equal(hlg.transfer,'hlg');assert.equal(hlg.primaries,'bt2020');
 console.log('HLG actual frame',JSON.stringify(hlg));
 await start('tests/.media/control.mp4',true);await sdr();
 await start('tests/.media/cinema.mkv',true,true);await sdr();
 await p.waitForFunction(()=>+document.querySelector('#timeline').value>1.4);
 console.log('SDR source and rejected HDR sink stay on the canvas OK');
 if(process.env.FN_DOLBY_DIR){
   const p5=resolve(process.env.FN_DOLBY_DIR,'p5-audio.mkv');
   if(fs.existsSync(p5)){
     await start(p5,true);
     await p.locator('#dovi').waitFor();
     assert.equal(await p.locator('#hdr').evaluate(el=>el.hidden&&!el.srcObject),true);
     console.log('Dolby Vision P5 retains SDR mapping OK');
   }
   const p8=resolve(process.env.FN_DOLBY_DIR,'test-08-mapDynamic1000-81.part');
   if(fs.existsSync(p8)){
     await start(p8,true);await active();
     const result=await frame();assert.equal(result.transfer,'pq');assert.equal(result.primaries,'bt2020');
     await p.keyboard.press('KeyI');await p.locator('#details').getByText(/P8.*HDR10.*浏览器 HDR/).waitFor();
     console.log('Dolby Vision P8.1 HDR10 base layer OK');
   }
 }
 assert.deepEqual(errors,[]);
}catch(error){
 console.log('Failed frame',await run.context.pages()[0].evaluate(()=>{
   const v=document.querySelector('#hdr'),main=document.querySelector('#image');
   return {t:document.querySelector('#timeline')?.value,video:v?.readyState,hidden:v?.hidden,src:!!v?.srcObject,
     canvas:main?.width,canvasHidden:main?.hidden,msg:document.querySelector('#status')?.textContent,mode:document.querySelector('#details dd:nth-of-type(5)')?.textContent};
 }));
 throw error;
}finally{await run.close()}
