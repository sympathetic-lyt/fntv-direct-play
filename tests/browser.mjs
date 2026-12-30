import {setupNative,checkNative} from './native-ui.mjs';
import {installMeter} from './meter.mjs';
import {nativeMenu,localChoices} from './modes.mjs';
import {startupChecks} from './startup.mjs';
import assert from 'node:assert/strict';
import {mod,html,code,ui,lib} from './native-fixture.mjs';
import {launch} from './platform.mjs';
import {withTestHosts, bindFixture} from './harness.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createServer} from 'node:http';
const output='output/playwright';
const longRun=['long','end','mix','slow','samples','delay','4kEnd','cold'];
const base='http://player.test:48572';
const tests=process.argv.slice(2);
const names=tests.length?tests:['startup','modes','native-ui','basic','control','cinema','seek','p5','p8','refuse','playlist','rights','local','popup'];
const files={basic:'movie.mkv',control:'control.mp4',cinema:'cinema.mkv',seek:'movie.mkv',p5:'test-05.part',p8:'test-08-mapDynamic1000-81.part',refuse:'movie.mkv',playlist:'movie.mkv',rights:'movie.mkv',long:'movie.mkv'};
Object.assign(files,{mix:'p5-audio.mkv',end:'movie.mkv',slow:'movie.mkv',delay:'movie.mkv','4kEnd':'cinema.mkv',cold:'cinema.mkv',season:'movie.mkv',late:'late.mkv'});
let calls=[],errors=[],name='basic',failCount=0;const results=[];
const directoryFor=n=>['p5','p8','mix'].includes(n)?(process.env.FN_DOLBY_DIR||'tests/.media'):'tests/.media';
const mediaId=()=>('fileid1234'+name);
const server=createServer((req,res)=>{
 const url=new URL(req.url,base);
 const send=(type,data,status=200,extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',...extra});res.end(data)};
 const json=data=>send('application/json',JSON.stringify({code:0,data}));
 calls.push({url:url.pathname,range:req.headers.range});
 if(url.pathname===ui)return send('text/javascript',lib);
 if(url.pathname===mod)return send('text/javascript',code);
 if(url.pathname==='/v/api/v1/play/info')return json({guid:'movieid111',media_guid:mediaId(),ts:name==='season'?8:0,item:{title:'海岸线 · 片段测试',can_play:name==='rights'?0:1}});
 if(url.pathname==='/v/api/v1/stream/list/movieid111')return json({video_streams:[{media_guid:mediaId(),width:['modes','native-ui'].includes(name)?3840:1280,height:['modes','native-ui'].includes(name)?1744:720,codec_name:'hevc',bit_rate:15030000},{media_guid:'fileid5555',width:['modes','native-ui'].includes(name)?1920:848,height:['modes','native-ui'].includes(name)?872:480,codec_name:'h264',bit_rate:6600000}],files:[{guid:mediaId(),file_name:'原片.mkv',can_play:1},{guid:'fileid5555',file_name:'第二版.mp4'}],subtitle_streams:[{is_external:1,guid:'subti8888',format:'srt',language:'中文'}]});
 if(url.pathname==='/v/api/v1/subtitle/dl/subti8888')return send('text/plain',fs.readFileSync('tests/.media/text.srt'));
 if(url.pathname.startsWith('/v/api/v1/media/range/')){
   const file=path.resolve(directoryFor(name),url.pathname.endsWith('5555')?(['modes','native-ui'].includes(name)?'fullhd.mp4':'control.mp4'):['modes','native-ui'].includes(name)?'cinema.mkv':files[name]||'movie.mkv');
   if(!fs.existsSync(file))return send('text/plain','missing',404);
   if(!req.headers.cookie?.includes('local-fixture=yes'))return send('text/plain','login required',401);
   const size=fs.statSync(file).size;
   const m=req.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
   if(!m||name==='refuse')return send('text/plain','range ignored',200);
   const start=+m[1],end=Math.min(size-1,+m[2]);
   if(name==='playlist')return send('application/vnd.apple.mpegurl','#EXTM3U\n',206,{'Content-Range':'bytes '+start+'-'+end+'/'+size});
   res.writeHead(206,{'Content-Type':'application/octet-stream','Cache-Control':'no-store','Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+size,'Content-Length':end-start+1});
   const stream=fs.createReadStream(file,{start,end});res.once('close',()=>stream.destroy());
   if(name==='delay'||name==='slow')setTimeout(()=>stream.pipe(res),name==='slow'&&start===2359296?4600:85);else stream.pipe(res);
   return;
 }
 if(url.pathname.startsWith('/v/api/'))return send('text/plain','unexpected',404);
 return send('text/html; charset=utf-8',html,200,{'Set-Cookie':'local-fixture=yes; Path=/v; SameSite=Lax'});
});
await new Promise((r,j)=>server.once('error',j).listen(48572,'127.0.0.1',r));
let run;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const clean=(s)=>String(s).slice(0,360);
const edge=!!process.env.EDGE;
const label=edge?'edge-':'chrome-';
function shot(page,filename){return page.screenshot({path:output+'/'+label+filename+'.png',timeout:6000})}
async function status(f){
 return f.evaluate(()=>({title:document.title,display:document.getElementById('status')?.hidden,brief:document.querySelector('#brief')?.innerText,
 state:document.querySelector('#statusText')?.innerText,detail:document.querySelector('#explain')?.innerText,
 msg:document.querySelector('#toast')?.innerText,t:+document.querySelector('#timeline')?.value,subtitle:document.querySelector('#sub')?.innerText,
 audio:document.querySelector('#audio')?.value,tracks:[...document.querySelectorAll('#audio option')].map(t=>t.innerText),
 stats:[...document.querySelectorAll('dd')].map(e=>e.innerText)}));
}
async function started(f){
  await f.waitForFunction(()=>document.getElementById('controls')&&!document.getElementById('controls').hidden||document.getElementById('statusText')?.textContent.includes('未能'),null,{timeout:10000});
  await sleep(650);
  const s=await status(f);if(s.state?.includes('未能'))throw Error(s.detail);
  if(await f.locator('#action').isVisible())await f.locator('#action').click();
  await f.waitForFunction(()=>+document.getElementById('timeline')?.value>.30||document.getElementById('statusText')?.textContent.includes('未能'),null,{timeout:9500});
  if(+(await status(f)).t<.29)throw Error('did not advance');
}
try{
 run=await launch(withTestHosts(process.env.FN_BUILD||'dist'));
 const {context,id}=run;
 await bindFixture(run,base);
 console.log('Load extension',id);
 // This observer is installed only in the disposable fixture browser. It measures
 // samples actually submitted to Web Audio, not just decoded packet counts.
 await context.addInitScript(()=>{
   if(location.protocol!=='chrome-extension:'||!window.AudioBufferSourceNode)return;
   // This suite measures the SDR canvas. tests/hdr.mjs and tests/display.mjs
   // cover actual video presentation and automatic display selection.
   const mm=window.matchMedia.bind(window);
   window.matchMedia=q=>q.includes('dynamic-range: high')?Object.assign(new EventTarget(),{matches:false}):mm(q);
   const a=window.__testAudio={scheduled:0,audible:0,channels:0,peak:0,late:0,startedAt:0};
   const draw=CanvasRenderingContext2D.prototype.drawImage;
   const traces=window.__videoTimings=[];
   const Decoder=window.VideoDecoder;
   if(Decoder)window.VideoDecoder=class extends Decoder{
     constructor(init){
       super({...init,output:frame=>{
         window.__decodedPTS=frame.timestamp/1e6;
         init.output(frame);
       }});
     }
   };
   CanvasRenderingContext2D.prototype.drawImage=function(frame,...args){
     if(!(frame instanceof VideoFrame))return draw.apply(this,arguments);
     const t=performance.now(),pts=frame.timestamp/1e6;
     const v=draw.apply(this,arguments);
     traces.push({t,pts,cost:performance.now()-t});
     return v;
   };
   const prev=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     const b=this.buffer;
     if(b){
       let peak=0;
       for(let i=0;i<b.numberOfChannels;i++){
         const row=b.getChannelData(i);
         for(let j=0;j<row.length;j+=17)peak=Math.max(peak,Math.abs(row[j]));
       }
       if(a.scheduled===0)a.startedAt=performance.now();
       a.scheduled++;a.channels=b.numberOfChannels;
       if(peak>.0001)a.audible++;
       a.peak=Math.max(peak,a.peak);
       if(args[1]>.01)a.late++;
     }
     return prev.apply(this,args);
   };
 });
 for(const n of names){
  name=n;calls=[];errors=[];
  if(['p5','p8','mix'].includes(n)&&!fs.existsSync(path.resolve(directoryFor(n),files[n]))){console.log(n,'SKIP Dolby fixture missing');continue}
  const resetTab=await context.newPage();
  await resetTab.goto('chrome-extension://'+id+'/player.html');
  await resetTab.evaluate(()=>{
    for(const key of Object.keys(localStorage))if(/^fn-direct:(resume|quality-v[23])/.test(key))localStorage.removeItem(key);
  });
  await resetTab.close();
  const page=await context.newPage();let f=null;
  if(n==='native-ui')await page.addInitScript(installMeter);
  const decoders=new Set();
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>{console.log('PAGEERROR',clean(e.stack));errors.push(e.name)});
  page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log('console',clean(m.text()))});
  const attach=async(target)=>{
    try{
     const cdp=await context.newCDPSession(target);
     cdp.on('Media.playerPropertiesChanged',d=>{for(const p of d.properties){
       if(p.name==='kVideoDecoderName')decoders.add(p.value);
       if(p.name==='kIsPlatformVideoDecoder')decoders.add('platform='+p.value);
     }});
     cdp.on('Media.playerMessagesLogged',d=>{for(const p of d.messages){
        if(/using hevc main 10/i.test(p.message))decoders.add('HEVC Main10');
        if(/luid|adapter/i.test(p.message)&&['cold','4kEnd'].includes(n))console.log('Video adapter',clean(p.message));
     }});
     await cdp.send('Media.enable');
    }catch{}
  };
  await attach(page);
  page.on('framenavigated',frame=>{if(frame.url().startsWith('chrome-extension://'))void attach(frame)});
  try{
    if(n==='unsupported'){
      // Simulate a browser that rejects the actual stream configuration.
      await page.addInitScript(()=>{
        if(location.protocol==='chrome-extension:'&&window.VideoDecoder)
          VideoDecoder.isConfigSupported=async config=>({config,supported:false});
      });
      const url=base+'/v/video/movieid111?media_guid='+mediaId();
      for(const automatic of [false,true]){
        await page.goto(base+'/v');
        await page.evaluate(auto=>localStorage.setItem('fn-direct:mode-v2',auto?'local':'native'),automatic);
        await page.goto(url);
        if(!automatic)await page.getByRole('button',{name:'本机直放',exact:true}).click();
        await page.getByRole('status').filter({hasText:'硬件解码'}).waitFor({timeout:10000});
        assert.equal(await page.locator('#fn-local-player').count(),0);
        assert.equal(await page.evaluate(()=>ops.quit),0);
        assert.equal(await page.evaluate(()=>ops.start),1);
        assert.equal(await page.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'native');
        await page.waitForFunction(()=>!fixture.video.paused,null,{timeout:2000});
        if(automatic)assert.equal(await page.evaluate(()=>ops.seek),0);
      }
      assert.deepEqual(errors,[]);
      console.log('Unavailable decoder: manual and automatic return to native passed');
      continue;
    }
    if(n==='startup'){
      await startupChecks(page,base,mediaId(),calls);
      assert.deepEqual(errors,[]);continue;
    }
    if(n==='popup'){
     await page.goto('chrome-extension://'+id+'/popup.html');
     await page.getByRole('button',{name:'打开飞牛影视',exact:true}).waitFor();
     await page.locator('#diagnostics summary').click();
     await page.waitForFunction(()=>document.querySelector('#hw').textContent!=='检测中');
     await shot(page,'popup');
     assert.match(await page.locator('#hw').innerText(),/可请求/);console.log(n,'ok');continue;
    }
    if(n==='local'){
     await page.goto('chrome-extension://'+id+'/player.html');
     await page.locator('#pick').waitFor();await shot(page,'local');
     await page.locator('#videoFile').setInputFiles('tests/.media/movie.mkv');f=page;
    }else{
     await page.goto(base+'/v');
     await sleep(160);assert.equal(await page.locator('#fn-local-player').count(),0);
     if(n==='season')await page.goto(base+'/v/tv/season/season1234');
     else await page.evaluate(()=>history.pushState(null,'','/v/movie/movieid111'));
     const btn=page.getByRole('button',{name:'本机直放',exact:true});
     assert.equal(await btn.count(),0,'unexpected detail button');
     assert.equal(await page.locator('#fn-local-player').count(),0);
     await page.evaluate(async({id,n})=>{
       localStorage.removeItem('fn-direct:mode-v2');
       history.pushState({idx:1},'','/v/video/movieid111?media_guid='+id);
       await window.mount({media:id,at:n==='season'?8:['modes','native-ui'].includes(n)?2.5:0,paused:['modes','native-ui'].includes(n)});
     },{id:mediaId(),n});
     await btn.waitFor();
     if(n==='native-ui')await page.evaluate(setupNative);
     if(n==='modes')await nativeMenu(page,shot);
     else if(n==='season')await page.keyboard.press('Alt+Shift+P');
     else await btn.click();
     if(['refuse','playlist','rights'].includes(n)){
       const notice=page.getByRole('status');
       await notice.waitFor();
       const text=await notice.textContent();
       console.log(n,text);assert.match(text,n==='refuse'?/200/:n==='playlist'?/阻止/:/权限/);
       if(n==='rights')assert.equal(calls.some(c=>c.range),false);
       assert.equal(await page.evaluate(()=>ops.quit),0);
       assert.equal(await page.evaluate(()=>fixture.video.paused),false);
       assert.equal(await page.locator('#fn-local-player').count(),0);
       await shot(page,n);continue;
     }
     await page.locator('#fn-local-player iframe').waitFor();
     f=page.frameLocator('iframe');
     await f.locator('#stage').waitFor();
     f=page.frames().find(fr=>fr.url().startsWith('chrome-extension://'));
     assert(f);
     if(n==='native-ui'){await checkNative(page,f,shot);assert.deepEqual(errors,[]);continue}
     if(n==='modes'){await localChoices(page,f,shot,mediaId());assert.deepEqual(errors,[]);continue}
    }
    await started(f);await f.locator('#info').click();
    if(n==='cinema'){
      const lead=await f.evaluate(async()=>{
        const tl=document.querySelector('#timeline'),measurements=[];
        for(let i=0;i<24;i++){
          await new Promise(resolve=>setTimeout(resolve,140));
          const played=window.__videoTimings.at(-1).pts;
          const decoded=window.__decodedPTS-played;
          const total=parseFloat(tl.style.getPropertyValue('--buffered'))*tl.max/100-tl.value;
          const label=document.getElementById('bufferTime').textContent;
          measurements.push({decoded,queued:total-decoded,total,label});
        }
        return measurements;
      });
      const summary=key=>{
        const a=lead.map(row=>row[key]).sort((a,b)=>a-b);
        return [a[0],(a[11]+a[12])/2,a.at(-1)].map(v=>Number(v.toFixed(3)));
      };
      console.log('4K buffer seconds [min, median, max]',JSON.stringify({decoded:summary('decoded'),queued:summary('queued'),total:summary('total')}));
      assert(lead.every(row=>row.total>=0&&row.total<=2.1));
      assert(lead.every(row=>/^\d+\.\d{2} s$/.test(row.label)&&Math.abs(parseFloat(row.label)-row.total)<.006));
      await f.locator('#stats').screenshot({path:output+'/'+label+'buffer-stats.png'});
      assert(summary('total')[1]>.6&&summary('total')[1]>summary('decoded')[1]);
      await f.locator('#dismissInfo').click();await f.locator('#play').click();
      await f.locator('#scrub').screenshot({path:output+'/'+label+'buffer.png'});
      await f.locator('#play').click();await f.locator('#info').click();
    }
    if(n==='season'){
      assert((await status(f)).t>=8);
      const tl=f.locator('#timeline');
      await tl.evaluate(el=>{el.value=16;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))});
      await f.waitForFunction(()=>+document.getElementById('timeline').value>16.28);
      await f.locator('#back').click();
      await page.locator('#fn-local-player iframe').waitFor({state:'detached'});
      await page.goto(base+'/v/video/movieid111?media_guid='+mediaId());
      await page.frameLocator('iframe').locator('#stage').waitFor();
      f=page.frames().find(fr=>fr.url().startsWith('chrome-extension://'));
      await started(f);
      assert.equal(await page.evaluate(()=>ops.start),0,'auto-local must not issue play/play');
      assert((await status(f)).t>=16,'local resume lost after re-opening season');
      await f.locator('#info').click();
      assert.equal(calls.filter(c=>c.url==='/v/api/v1/play/info').length,2);
      console.log('Season launch, keyboard, native progress and local resume OK');
    }
    if(n==='late'){
      await f.waitForFunction(()=>+document.getElementById('timeline').value>3.25);
    }
    if(n==='seek'){
      await f.locator('#dismissInfo').click();await f.locator('#play').click();
      const t=(await status(f)).t;await sleep(350);assert.equal((await status(f)).t,t);
      await f.locator('#timeline').evaluate(el=>{el.value=21;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))});
      await f.waitForFunction(()=>{
        const tl=document.querySelector('#timeline');
        const end=parseFloat(tl.style.getPropertyValue('--buffered'))*tl.max/100;
        return +tl.value===21&&end>21&&end<24;
      });
      await sleep(750);await f.locator('#largePlay').click();
      await f.waitForFunction(()=>+document.getElementById('timeline').value>21.4);
      await f.locator('#settings').click();
      await f.locator('#audio').selectOption('1');
      await sleep(850);
      assert.equal((await status(f)).audio,'1');
      await f.locator('#settings').click();
      await f.locator('#subs').selectOption('rsubti8888');
      await sleep(400);
      await f.locator('#timeline').evaluate(el=>{el.value=6;el.dispatchEvent(new Event('change'))});
      await f.locator('#qualityBtn').click();
      await f.locator('#sources button').filter({hasText:'480p'}).click();
      await started(f);assert.match((await status(f)).brief,/H.264/);
      await f.locator('#info').click();
    }
    if(n==='basic'){
       await f.locator('#dismissInfo').click();await f.locator('#settings').click();
       await shot(page,'controls');
       await f.locator('#subs').selectOption('m0');
       await f.waitForFunction(()=>document.querySelector('#sub').textContent.length>0);
       await f.locator('#info').click();
    }
    if(n==='p5'||n==='p8'){
      await f.locator('#dismissInfo').click();
      await f.locator('#timeline').evaluate(el=>{el.value=9.5;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))});
      await f.waitForFunction(()=>+document.getElementById('timeline').value>9.7);
      await f.locator('#play').click();await f.locator('#stage').evaluate(el=>el.classList.add('immersive'));
      await shot(page,n+'-color');
      await f.locator('#stage').evaluate(el=>el.classList.remove('immersive'));
      await f.locator('#info').click();
    }
    if(longRun.includes(n)){
       if(n==='end'){
         await f.locator('#timeline').evaluate(el=>{el.value=27.3;el.dispatchEvent(new Event('input'))});
         assert.equal(await f.locator('#bufferTime').textContent(),'0.00 s');
         await f.locator('#timeline').evaluate(el=>el.dispatchEvent(new Event('change')));
         await f.waitForFunction(()=>document.getElementById('largePlay').hidden===false,null,{timeout:7500});
         assert((await status(f)).t>29.9);
         assert.equal(await f.locator('#bufferTime').textContent(),'0.00 s');
         await f.locator('#largePlay').click();await sleep(700);assert((await status(f)).t<3);
         // Clicking the video closes the panel. Check the value a viewer sees on reopening.
         await f.locator('#info').click();
         await f.locator('#bufferTime').waitFor({state:'visible'});
         await f.waitForFunction(()=>{
           const tl=document.getElementById('timeline');
           const ahead=parseFloat(tl.style.getPropertyValue('--buffered'))*tl.max/100-tl.value;
           return ahead>0&&Math.abs(parseFloat(document.getElementById('bufferTime').textContent)-ahead)<.006;
         });
         console.log('Buffer duration cleared on scrub and end, restored on replay');
       }
       if(n==='long'){
         await f.locator('#dismissInfo').click();await f.locator('#settings').click();
         await f.locator('#speed').selectOption('1.5');
         await f.locator('#mute').click();await sleep(360);await f.locator('#mute').click();
         await f.locator('#full').click();await sleep(350);
         assert(await f.evaluate(()=>!!document.fullscreenElement),'fullscreen failed');
         await f.locator('#full').click();await f.locator('#info').click();
       }
       if(n==='4kEnd'||n==='mix'||n==='slow'){
          const check=await f.evaluate(async()=>{
             const tl=document.getElementById('timeline'),t=()=>+tl.value;
             const start=t(),now=performance.now(),samples=[],ahead=[],labels=[];
             for(let i=0;i<16;i++){
               await new Promise(r=>setTimeout(r,500));samples.push(+t().toFixed(3));
               ahead.push(+(parseFloat(tl.style.getPropertyValue('--buffered'))*tl.max/100-t()).toFixed(3));
               labels.push(parseFloat(document.getElementById('bufferTime').textContent));
             }
             return {start,wall:(performance.now()-now)/1000,advance:t()-start,samples,ahead,labels};
          });
          console.log(n,'playback',check);
          assert(check.advance>=(n==='slow'?3:7.2));
          assert(check.ahead.every((sec,i)=>Math.abs(sec-check.labels[i])<=.0061));
          if(n==='slow'){
            assert(check.ahead.every(t=>t>=-.001&&t<2.1));
            assert(check.ahead.some(t=>t>.5));
          }
       }
    }
    await sleep(n==='cinema'?650:n==='cold'?3400:n==='long'?7200:longRun.includes(n)?200:1300);
    if(n==='cold'||n==='4kEnd'){
      const details=await f.evaluate(()=>{
        const v=window.__videoTimings;
        return v.filter((x,i)=>i<10||x.cost>17||(i&&x.pts-v[i-1].pts>.06)).map(x=>{
          const i=v.indexOf(x);
          return [i,Math.round(x.t-v[0].t),Math.round(x.pts*1000),Math.round(x.cost*10)/10];
        });
      });
      console.log('4K frames [index, wall ms, pts ms, draw ms]',JSON.stringify(details));
    }
    await shot(page,n);
    const s=await status(f);
    console.log('Test',n,'time',s.t.toFixed(2),'decode',[...decoders],'stats',s.stats,'calls',calls.filter(c=>c.range).length,'msg',s.msg);
    assert(s.display||s.state==='','loading or failed');
    assert(!s.state.includes('未能'));
    if(!['p5','p8'].includes(n)){
       assert.notEqual(s.audio,'-1');assert(parseInt(s.stats[9])>0,'no audio');
       const logs=await f.evaluate(()=>window.__testAudio);
       if(logs){console.log('Audio nodes',logs.scheduled,'non-silent',logs.audible,'channels',logs.channels,'peak',logs.peak.toFixed(4),'late',logs.late);assert(logs.audible>5,'No audio samples scheduled')}
    }
    if(n==='mix')assert.match(s.stats[4],/P5/);
    assert(!calls.some(c=>/play\/play|transcode|m3u8|\.ts\b/.test(c.url)));
    assert(calls.every(c=>!c.range||c.range.startsWith('bytes=')));
    if(n==='late')assert((await f.evaluate(()=>window.__testAudio.audible))>0);
    if(n!=='local'){
      await f.locator('#back').click();
      await page.locator('#fn-local-player iframe').waitFor({state:'detached'});
      await sleep(200);const before=calls.length;await sleep(330);assert.equal(calls.length,before);
      await page.evaluate(()=>history.pushState(null,'','/v/movie/movieid111'));
      await page.locator('#fn-local-player').waitFor({state:'detached'});
    }
    results.push({n,decoder:[...decoders],stats:s.stats,t:s.t,requests:calls.filter(c=>c.range).map(c=>c.range)});
    assert.deepEqual(errors,[]);
  }catch(e){
    console.log('FAILED',n,clean(e.stack),calls.slice(-4));
    if(f)console.log('state',await status(f).catch(()=>null));
    await shot(page,n+'-error').catch(()=>{});
    failCount++;
  }finally{await page.close()}
 }
}finally{
 if(run)await run.close();server.close();
 fs.writeFileSync(output+'/'+label+'results-'+(tests.join('-')||'all')+'.json',JSON.stringify(results,null,2));
}
if(failCount)process.exitCode=1;
