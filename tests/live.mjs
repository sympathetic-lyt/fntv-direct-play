// Passive live verification. The owner performs every login and playback
// gesture. No page titles, raw links, form values, HAR files or screenshots.
import {launch} from './platform.mjs';
import {validOrigin} from '../src/origin.js';
const origin=process.env.FN_TEST_ORIGIN;
if(!validOrigin(origin))throw Error('Set FN_TEST_ORIGIN to a server origin only, without credentials, a path or query.');
const directory='dist';
const run=await launch(directory,{visible:true});
const ctx=run.context;
const sleep=n=>new Promise(r=>setTimeout(r,n));
const seen=new Set(),pages=new WeakSet(),frames=new WeakSet();
const start=performance.now();
const log=(...args)=>console.log(((performance.now()-start)/1000).toFixed(1),...args);
function once(s){if(!seen.has(s)){seen.add(s);log(s)}}
function observe(page){
 if(pages.has(page))return;
 pages.add(page);
 let first=false;
 page.on('response',r=>{
   const u=new URL(r.url());if(u.origin!==origin)return;
   const kind=u.pathname.match(/^\/v\/api\/v\d+\/(media\/range|play\/info|stream\/list|play\/play|play\/quit)(?:\/|$)/)?.[1];
   if(kind==='play/play')first=true;
   if(first&&/\.ts$|\.m4s$/.test(u.pathname)){log('first native segment',r.status());first=false}
   if(!kind)return;
   const s=kind+' HTTP '+r.status();
   if(kind==='play/play'||kind==='play/quit')log(s);else once(s);
 });
 page.on('framenavigated',async f=>{
   if(f.url()!=='chrome-extension://'+run.id+'/frame.html'||frames.has(f))return;
   frames.add(f);
   try{
     const session=await ctx.newCDPSession(f);
     session.on('Media.playerPropertiesChanged',({properties})=>{
       for(const p of properties)if(['kVideoDecoderName','kIsPlatformVideoDecoder'].includes(p.name)&&/^[a-zA-Z0-9_ -]+$/.test(p.value))
         once(p.name+' '+p.value);
     });
     await session.send('Media.enable');
   }catch{}
 });
}
async function measure(p){
 const path=new URL(p.url()).pathname;
 if(!path.startsWith('/v/video/'))return path.startsWith('/v/login')?'login':'library';
 const v=await p.evaluate(()=>{
   const el=document.querySelector('.trim-mc__video-player--root video');
   return [el?.readyState??null,el?.paused??null,Math.round(el?.currentTime??0),!!document.querySelector('[data-fn-mode]')];
 });
 const f=p.frames().find(x=>x.url()==='chrome-extension://'+run.id+'/frame.html');
 if(!f)return ['native',...v];
 const q=await f.evaluate(()=>{
   const id=name=>document.getElementById(name);
   const note=id('handoff');
   const msg=note&&!note.hidden;
   const running=msg&&note.getAnimations({subtree:true}).some(a=>a.animationName==='sweep'&&a.playState==='running');
   const state=msg?(running?'sweep':'waiting'):id('controls')?.hidden?'loading':id('play')?.title.startsWith('暂停')?'local play':'local pause';
   const sizes=[...document.querySelectorAll('#sources button span:first-child')].map(s=>/^\d{1,4}(p|K)$/.test(s.textContent)?s.textContent:'other');
   return [state,Math.round(+id('timeline')?.value||0),sizes.join(','),id('quality')?.hidden===false];
 });
 return [...q,...v.slice(0,3)];
}
ctx.on('page',observe);
try{
 const initial=ctx.pages()[0];observe(initial);
 await initial.goto(origin+'/v',{waitUntil:'domcontentloaded',timeout:30000}).catch(()=>{throw Error('Unable to open the selected server')});
 log('WINDOW_READY: Bind using the extension icon and log in yourself.');
 let last='',reported=0;
 while(ctx.pages().length){
   const page=ctx.pages().filter(p=>p.url().startsWith(origin+'/v')).at(-1);
   try{
     if(page){
       observe(page);
       const data=await measure(page);
       const key=typeof data==='string'?data:JSON.stringify(data.filter((_,i)=>data[0]==='native'?i!==3:i!==1&&i!==6));
       if(key!==last||Array.isArray(data)&&Date.now()-reported>8000){
         last=key;reported=Date.now();log(JSON.stringify(data));
       }
     }
   }catch{}
   await sleep(270);
 }
}finally{
 await run.close().catch(()=>{});
 console.log('TEMP_PROFILE_CLOSED');
}
