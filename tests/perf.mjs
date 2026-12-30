// Use the same synthetic clip across builds, in an otherwise empty browser.
// Process CPU is CPU-seconds per wall-second, not total machine utilization.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {launch} from './platform.mjs';

const build=resolve(process.argv[2]||'dist'),rounds=Number(process.argv[3]||3);
assert(Number.isInteger(rounds)&&rounds>0&&rounds<=10);
const other=process.argv[4]?resolve(process.argv[4]):null;
const name=process.env.EDGE?'edge':'chrome';
const data=new Map();
async function measureBuild(build,n){
 const run=await launch(build);
 try{
 const {context,id}=run;
 const root=await context.browser().newBrowserCDPSession();
 const version=JSON.parse(fs.readFileSync(resolve(build,'manifest.json'),'utf8')).version_name;
 assert(/^[\w.-]+$/.test(version));
 if(!data.has(version))data.set(version,[]);
 const results=data.get(version);
 const page=context.pages()[0];
 const perf=await context.newCDPSession(page);
 await perf.send('Performance.enable');
 await page.addInitScript(()=>{
   // Hold the output path constant even when the test screen supports HDR.
   const mm=window.matchMedia.bind(window);
   window.matchMedia=q=>q.includes('dynamic-range: high')?Object.assign(new EventTarget(),{matches:false}):mm(q);
   const c=window.__counts={raf:0,polls:0,drawn:0,decoded:0,drawMs:0};
   const raf=window.requestAnimationFrame,timeout=window.setTimeout;
   window.requestAnimationFrame=fn=>raf(t=>{c.raf++;fn(t)});
   window.setTimeout=(fn,ms,...args)=>{
     if(ms===6||ms===35)c.polls++;
     return timeout(fn,ms,...args);
   };
   const draw=CanvasRenderingContext2D.prototype.drawImage;
   CanvasRenderingContext2D.prototype.drawImage=function(frame,...args){
     if(!(frame instanceof VideoFrame))return draw.apply(this,arguments);
     const t=performance.now();
     const result=draw.call(this,frame,...args);
     c.drawn++;c.drawMs+=performance.now()-t;
     return result;
   };
   window.VideoDecoder=class extends VideoDecoder{
     constructor(init){super({...init,output:frame=>{c.decoded++;init.output(frame)}})}
   };
 });
 const snapshot=async()=>{
   const {processInfo}=await root.send('SystemInfo.getProcessInfo');
   const {metrics}=await perf.send('Performance.getMetrics');
   const data=await page.evaluate(()=>({...window.__counts,position:+document.querySelector('#timeline').value}));
   return {processInfo,...Object.fromEntries(metrics.map(m=>[m.name,m.value])),...data};
 };
 async function measure(ms){
   const a=await snapshot();await page.waitForTimeout(ms);const b=await snapshot();
   const dt=b.Timestamp-a.Timestamp;
   const freq=k=>+((b[k]-a[k])/dt).toFixed(2);
   const processTime=type=>{
     let t=0;
     for(const x of a.processInfo){
       const y=b.processInfo.find(p=>p.id===x.id);
       if(y&&(!type||x.type===type))t+=y.cpuTime-x.cpuTime;
     }
     return +((t*1000)/dt).toFixed(1);
   };
   return {seconds:+dt.toFixed(2),advance:freq('position'),cpuMsPerSec:processTime(),rendererCpu:processTime('renderer'),gpuProcessCpu:processTime('GPU'),
     tasks:+(1000*(b.TaskDuration-a.TaskDuration)/dt).toFixed(1),
     raf:freq('raf'),polls:freq('polls'),decoded:freq('decoded'),drawn:freq('drawn'),drawMs:freq('drawMs'),
     heapMiB:+(b.JSHeapUsedSize/1048576).toFixed(1)};
 }
 const warmup=async()=>{
   await page.goto('chrome-extension://'+id+'/player.html');
   await page.locator('#videoFile').setInputFiles('tests/.media/cinema.mkv');
   await page.waitForFunction(()=>+document.getElementById('timeline').value>=3.5,null,{timeout:16000});
 };
 // Exercise the actual canvas, shader, audio worker and control fade in this
 // profile once before sampling sustained playback. This is a test only.
 await warmup();
 for(let i=0;i<n;i++){
   await page.goto('chrome-extension://'+id+'/player.html');
   await page.locator('#videoFile').setInputFiles('tests/.media/cinema.mkv');
   await page.waitForFunction(()=>+document.getElementById('timeline').value>=1.1,null,{timeout:14000});
   const playing=await measure(4900);
   await page.keyboard.press('Space');
   await page.locator('#largePlay').waitFor();
   const stopped=Number(await page.locator('#timeline').inputValue());
   assert(stopped>=5&&stopped<7.4,'Expected a mid-clip pause, got '+stopped);
   await page.waitForTimeout(650);
   const paused=await measure(2600);
   assert(playing.advance>.91&&playing.advance<1.1&&playing.drawn>21);
   assert.equal(paused.advance,0);
   results.push({playing,paused});
   console.log(name,version,results.length,JSON.stringify({playing,paused}));
 }
 fs.writeFileSync('output/playwright/'+name+'-perf-'+version+'.json',JSON.stringify(results,null,2));
 }finally{await run.close()}
}
if(other){
 // Alternate the order to reduce warm-cache and thermal bias. Only one
 // disposable browser runs at a time, using a new profile for each run.
 for(let i=0;i<rounds;i++)for(const path of i%2?[build,other]:[other,build])await measureBuild(path,1);
}else await measureBuild(build,rounds);
for(const [version,results] of data){
 const median=a=>{
   a.sort((x,y)=>x-y);
   return +((a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2).toFixed(2);
 };
 for(const phase of ['playing','paused']){
   const mid={};
   for(const key of Object.keys(results[0][phase]))mid[key]=median(results.map(x=>x[phase][key]));
   console.log('Median',name,version,phase,JSON.stringify(mid));
 }
}
