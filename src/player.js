import {clock,clamp,activeCue,formatBytes,formatBufferTime} from './common.js';
import {DirectEngine,audioName} from './engine.js';
import {CanvasRenderer} from './render.js';
import {localFile,remoteFile,Link,readCaptions,probeHeader} from './input.js';
import {fileKey,selectOriginal,rememberOriginal,descriptions,resolution} from './qualities.js';
import {localMenu} from './localmenu.js';
import {TrackSelection} from './track-selection.js';
import {languageLabel} from './tracks.js';
import {boundSites,validOrigin} from './origin.js';

const $=s=>document.getElementById(s);
const icons={
 cc:'<rect x="2" y="4" width="20" height="16" rx="3" stroke="none" fill="currentColor"/><path d="M10.5 10a2.8 2.8 0 1 0 0 4m7-4a2.8 2.8 0 1 0 0 4" stroke="#101010"/>',
 back:'<path d="M21 12H3m7-7-7 7 7 7"/>',
 play:'<path fill="currentColor" stroke="none" d="M6 3.9Q6 2 7.8 3l13 8q1.7 1 0 2l-13 8Q6 22 6 20z"/>',
 pause:'<path d="M8 5v14m8-14v14" stroke-width="4"/>',
 rew:'<path d="M6 6a9 9 0 1 1-2.6 10M6 2v5H1"/>',
 fwd:'<path d="M18 6a9 9 0 1 0 2.6 10M18 2v5h5"/>',
 close:'<path d="m5 5 14 14M19 5 5 19"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.2" stroke-width="2.4"/>',
 vol:'<path d="M3 9h4l5-4v14l-5-4H3zm13-1q3 4 0 8m3-11q6 7 0 14"/>',
 mute:'<path d="M3 9h4l5-4v14l-5-4H3zm13 1 5 5m0-5-5 5"/>',
 slider:'<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M10 1.6h4l.7 2.6 2.2 1.2 2.5-.7 2 3.5-1.9 1.9v3.8l1.9 1.9-2 3.5-2.5-.7-2.2 1.2-.7 2.6h-4l-.7-2.6-2.2-1.2-2.5.7-2-3.5 1.9-1.9v-3.8L2.6 8.2l2-3.5 2.5.7 2.2-1.2zM8.6 12a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0"/>',
 expand:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
 shrink:'<path d="M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4"/>'
};
const setIcon=(el,name)=>{
 const ten=['rew','fwd'].includes(name)?'<text x="12" y="16" font-size="9" stroke="none" fill="currentColor" text-anchor="middle" font-weight="600">10</text>':'';
 el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+ten+'</svg>';
};
document.querySelectorAll('[data-icon]').forEach(el=>setIcon(el,el.dataset.icon));
const embedded=window.parent!==window;
let serverScope='';
document.body.classList.toggle('embedded',embedded);
document.body.classList.toggle('fn-boot',embedded);
let committed=false,waiting=false,desired=true,lastAt=0,lastWants=true,probed=false;
const updateMenu=embedded?localMenu({
  native:()=>exit('native'),change:item=>openSource(item,{at:engine?.pos??lastAt,playing:engine?.wants??lastWants}),panel,showUi
}):null;
const renderer=new CanvasRenderer($('image'),$('dovi'),$('hdr'));
let link,meta,engine,choice,local,serial=0,sourceId='',currentSubs=[],subId=0;
let toastTimer,fadeTimer,clickTimer,frameLoop,touching=false,lastStats=0,saveTime=0,loadFailed=false,leaving=false;
let rate=1,volume=.78,muted=false,localSub=null,tracks,pendingTrackNotice='';
let nativeUi=false,lastClock=0,lastSent='',overlay=false,infoVisible=false;
let mini=null,miniQueued=false,lastMini=-1;
function pictureTick(e){
 if(!mini||miniQueued||e.displayed===lastMini||!e.session?.shown||renderer.hdr.pending||leaving)return;
 const canvas=renderer.surface;
 const width=canvas.videoWidth||canvas.width,height=canvas.videoHeight||canvas.height;
 if(!width||!height)return;
 const ratio=Math.min(1,960/width,640/height);
 const w=Math.max(2,Math.round(width*ratio)),h=Math.max(2,Math.round(height*ratio));
 if(mini.width!==w||mini.height!==h){mini.width=w;mini.height=h}
 let picture;
 try{
   mini.getContext('2d',{alpha:false}).drawImage(canvas,0,0,w,h);
   picture=mini.transferToImageBitmap();
   link.port.postMessage({op:'view',picture},[picture]);
   lastMini=e.displayed;miniQueued=true;
 }catch{
   picture?.close();mini=null;miniQueued=false;
   view({pictureUnavailable:true});
 }
}
function view(data){
 if(nativeUi&&!leaving)link.port.postMessage({op:'view',...data});
}
function nativeOverlay(active){
 if(!nativeUi||active===overlay)return;
 overlay=active;view({overlay});
}
function snapshot(e){
 return {at:e.pos,duration:e.duration,playing:waiting?desired:e.wants&&e.status!=='blocked',
   buffered:e.bufferedEnd,
   loading:['loading','buffering'].includes(e.status),ended:e.status==='ended',rate,volume,muted};
}
function syncClock(e,now){
 if(!nativeUi||!committed||waiting||now-lastClock<100)return;
 lastClock=now;
 const data=snapshot(e),str=JSON.stringify(data);
 if(str!==lastSent){lastSent=str;view({clock:data})}
}
function catalog(){
 if(!nativeUi||!meta||!engine||!choice)return;
 const options=el=>Array.from(el.options,o=>({label:o.textContent,disabled:o.disabled}));
 view({catalog:{
   quality:resolution(choice)||'原画',current:meta.files.indexOf(choice),
   files:descriptions(meta.files).map(({index,label,detail,caption,tooltip})=>({index,label,detail,caption,tooltip})),
   audio:options($('audio')),audioIndex:$('audio').selectedIndex,
   captions:options($('subs')),captionIndex:$('subs').selectedIndex
 }});
}
function control({kind,value}){
 if(!nativeUi||!engine||leaving)return;
 const e=engine;
 switch(kind){
   case 'play':if(!e.wants||e.status==='blocked')e.play();break;
   case 'pause':e.pause();break;
   case 'replay':e.begin(0,true);break;
   case 'seek':if(Number.isFinite(value))e.seek(clamp(value,0,e.duration));break;
   case 'rate':rate=clamp(value,.5,2);e.speed(rate);break;
   case 'volume':changeVolume(value,muted);break;
   case 'muted':changeVolume(volume,!!value);break;
   case 'source':{
     const item=Number.isInteger(value)&&meta.files[value];
     if(item&&item!==choice)void openSource(item,{at:e.pos,playing:e.wants});
     break;
   }
   case 'audio':case 'captions':{
     const el=$(kind==='audio'?'audio':'subs');
     if(Number.isInteger(value)&&el.options[value]&&!el.options[value].disabled){
       el.selectedIndex=value;el.dispatchEvent(new Event('change'));
     }
     break;
   }
   case 'info':infoVisible=!!value;if(infoVisible)stats();return;
   case 'subFile':void loadSubtitle(value);return;
   case 'picture':
     if(!value)mini=null;
     else if(value===true){mini=new OffscreenCanvas(2,2);lastMini=-1}
     miniQueued=false;pictureTick(e);return;
   case 'toolbar':document.body.classList.toggle('fn-bar',!!value);return;
   case 'fit':
     for(const canvas of [$('image'),$('dovi'),$('hdr')]){
       canvas.style.width=value?.width||'';canvas.style.height=value?.height||'';
       canvas.style.objectFit=value?.fit||'contain';canvas.style.transform=value?.transform||'';
     }
     return;
 }
 lastClock=0;lastSent='';
}
let fpsSamples=[],outFps=0,prevFrames=0,lastPositionUpdate=-Infinity,lastPosition=-1,lastBuffered=-1;
const slider=(el,v,m=1)=>{el.value=v;el.style.setProperty('--pct',clamp(v/m*100,0,100)+'%')};
function toast(s,long=false){
 clearTimeout(toastTimer);$('toast').textContent=s;$('toast').hidden=false;
 toastTimer=setTimeout(()=>$('toast').hidden=true,long?4600:1900);
}
function panel(id){
 for(const [p,b] of [['stats','info'],['options','settings'],['quality','qualityBtn']]){
  $(p).hidden=p!==id||!$(p).hidden;
  $(b).classList.toggle('chosen',!$(p).hidden);
 }
 $('qualityBtn').setAttribute('aria-expanded',String(!$('quality').hidden));
 if(nativeUi)nativeOverlay(!$('stats').hidden||!$('options').hidden||loadFailed);
 showUi();stats();
}
function showUi(){
 if(leaving)return;
 $('stage').classList.remove('immersive');clearTimeout(fadeTimer);
 fadeTimer=setTimeout(()=>{
   if(engine?.status==='playing'&&!touching&&$('stats').hidden&&$('options').hidden&&$('quality').hidden&&!$('controls').matches(':hover'))
     $('stage').classList.add('immersive');
 },2600);
}
function message(title,desc='',btn='',fn=null,showBack=false){
 $('status').hidden=!title;$('statusText').textContent=title;$('explain').textContent=desc;
 $('spin').hidden=!!btn||showBack;$('action').hidden=!btn;$('action').textContent=btn;
 $('action').onclick=fn;$('cancel').hidden=!showBack;
 $('cancel').textContent=embedded?'切回飞牛播放':'选择其他文件';
 if(nativeUi)nativeOverlay(!!(btn||showBack)||!$('stats').hidden);
 if(title)showUi();
}
function fail(e){
 document.body.classList.remove('fn-boot');
 loadFailed=true;
 const msg=String(e?.message||e||'未知错误');
 const safe=/[\u4e00-\u9fff]/.test(msg)&&!msg.includes('://')?msg.slice(0,190):'目前无法解码这个文件。请确认格式、片源完整性和浏览器图形加速。';
 if(embedded&&!committed&&link)return exit('failed',safe);
 if(engine?.session){lastAt=engine.pos;lastWants=engine.wants}
 resetBuffer();save();engine?.close();engine=null;renderer.clear();
 $('controls').hidden=!embedded||!choice;$('largePlay').hidden=true;
 $('brief').textContent='原片读取或解码失败';$('sub').textContent='';
 panel(null);
 message('本机直放未能继续',safe,choice||local?'重新尝试':'',()=>openSource(choice,{at:lastAt,playing:lastWants}),true);
}
function showHandoff(){
 const note=$('handoff'),label=note.querySelector('b'),text=label.textContent;
 // Animate the glyphs themselves, independently of the stopped video render loop.
 // Name the status once so screen readers don't announce individual characters.
 note.setAttribute('aria-label',text);label.setAttribute('aria-hidden','true');
 const chars=Array.from(text);
 label.replaceChildren(...chars.map((char,index)=>{
   const glyph=document.createElement('i');
   glyph.textContent=char;
   glyph.style.setProperty('--phase',String(index/(chars.length+2)-1));
   return glyph;
 }));
 note.hidden=false;
}
function exit(reason='back',error){
 if(leaving)return;
 if(!embedded){
   save();serial++;engine?.close();engine=null;local=null;choice=null;
   $('start').hidden=false;$('status').hidden=true;$('controls').hidden=true;$('largePlay').hidden=true;
   $('title').textContent='本机直放';$('brief').textContent='本地试播';$('sub').textContent='';
   $('back').hidden=true;$('info').hidden=true;panel(null);renderer.clear();
   if(document.fullscreenElement)void document.exitFullscreen();
   return;
 }
 const state={reason,failed:reason==='failed',error,at:engine?.session?engine.pos:lastAt,
    playing:engine?.session?engine.wants:lastWants,volume,muted,rate};
 if(reason==='native'){
   if(tracks&&committed&&!loadFailed){
     state.tracks=tracks.parameters();
     if(tracks.picks.audio?.choice===-1)state.muted=true;
   }
   panel(null);clearTimeout(clickTimer);clearTimeout(fadeTimer);clearTimeout(toastTimer);
   $('stage').classList.add('immersive');
   $('toast').hidden=true;$('status').hidden=true;showHandoff();
 }
 leaving=true;serial++;save();engine?.close();engine=null;
 cancelClock();link?.close(state);
}
function save(){
 if(!sourceId||!engine||!engine.duration||!engine.session)return;
 try{
    const data=JSON.parse(localStorage.getItem('fn-direct:resume')||'{}');
    const t=engine.pos;
    if(t>5&&t<engine.duration-6)data[sourceId]=[Math.round(t),Date.now()];
    else if(t>=engine.duration-6||t<3)data[sourceId]=[0,Date.now()];
    const entries=Object.entries(data).sort((a,b)=>b[1][1]-a[1][1]).slice(0,120);
    localStorage.setItem('fn-direct:resume',JSON.stringify(Object.fromEntries(entries)));
 }catch{}
}
async function resume(file,info,index){
 if(!file||!info)return 0;
 const id=await fileKey(serverScope+'|'+file.id);
 if(index!==serial)return 0;
 sourceId=id;
 try{
    const rec=JSON.parse(localStorage.getItem('fn-direct:resume')||'{}')[id];
    if(rec)return rec[0];
 }catch{}
 return info.resume;
}
function refreshSummary(){
 const e=engine;if(!e?.config)return;
 const bit=e.codec==='hevc'&&/^(?:hev1|hvc1)\.2\./.test(e.config.codec)?' 10-bit':'';
 const a=e.audio;
 $('brief').textContent=['本机直放',e.width+' × '+e.height,e.videoName+bit,a?audioName(a.codec):'无音轨'].join('   ·   ');
}
async function refreshOriginals(){
 if(probed||!meta)return;
 probed=true;
 for(const f of meta.files){
   if(leaving)return;
   if(f===choice||f.width&&f.height)continue;
   try{await probeHeader(link,f);if(!leaving){updateMenu(meta.files,choice);catalog()}}catch{/* Show file name until opened. */}
 }
}
async function firstFrame(e){
 if(!waiting||!e.session?.shown||leaving)return;
 waiting=false;
 const index=serial;
 try{
   if(!committed){
     const result=await link.ask('ready',{state:snapshot(e)});
     nativeUi=!!result.controls;
     document.body.classList.toggle('fn-inline',nativeUi);
     document.body.classList.remove('fn-boot');
   }
   if(index!==serial||leaving||e!==engine)return;
   committed=true;lastClock=0;lastSent='';catalog();
   if(pendingTrackNotice){toast(pendingTrackNotice,true);pendingTrackNotice=''}
   $('controls').hidden=false;
   $('largePlay').hidden=desired;
   void rememberOriginal(meta,choice,serverScope).catch(()=>{});
   void refreshOriginals();
   if(desired)e.play();
 }catch(err){if(index===serial&&!leaving)fail(err)}
}
function stateChanged(event,value){
 const e=engine;if(!e)return;
 if(event==='state'||event==='wake')wakeClock();
 if(event==='error'){fail(value);return}
 if(event==='soundError'){
   if(tracks)delete tracks.picks.audio;
   $('audio').value='-1';toast('此音轨解码失败，可在播放设置中切换音轨。',true);refreshSummary();catalog();return;
 }
 if(event!=='state')return;
 if(!touching&&e.session&&!e.session.running)showPosition(e);
 $('largePlay').hidden=value!=='paused'&&value!=='ended';
 if(value==='loading'||value==='buffering'){
    message(value==='loading'?'正在启动本机解码':'正在缓冲原片',local?'从本地文件读取':'通过 NAS 分段读取');
 }else if(value==='blocked'){
    if(nativeUi){e.pause();message('');toast('点击画面开始播放')}
    else message('画面已就绪','浏览器需要一次点击才能播放声音。','播放影片',()=>e.play());
 }else {
    message('');showUi();
    if(value==='ended')save();
 }
 setIcon($('play'),value==='playing'||value==='buffering'?'pause':'play');
 if(value==='paused'&&waiting&&e.session?.shown){
   $('largePlay').hidden=true;
   queueMicrotask(()=>firstFrame(e));
 }
 if(value==='playing')$('play').title='暂停（空格）';else $('play').title='播放（空格）';
}
function option(el,name,v,disabled=false){
 const o=new Option(name,String(v));o.disabled=disabled;el.add(o);
}
function initTracks(){
 const e=engine, sel=$('audio');sel.replaceChildren();
 e.audios.forEach((a,i)=>option(sel,a.label+(a.ok?'':'（暂不支持）'),i,!a.ok));
 option(sel,'关闭声音',-1);
 sel.value=String(e.selected);
 $('soundHint').textContent=e.audios.length&&!e.audio?'原片的音轨暂不支持，当前仅播放画面。':'音轨仅在本机处理。倍速播放时保留原音高。';
 if(e.audios.length&&!e.audio)toast('未找到可用的音轨，当前仅播放画面。',true);
 const cc=$('subs');cc.replaceChildren();option(cc,'关闭字幕','off');
 e.file.text.tracks.forEach((t,i)=>option(cc,(t.title||languageLabel(t.lang)||'轨道 '+(i+1))+' · 内封','m'+i));
 for(const s of meta?.subtitles||[])if(!s.media||s.media===choice?.id)option(cc,s.name+' · 外挂','r'+s.id);
 if(localSub)option(cc,'本地字幕','file');
}
async function setCaption(selected=false){
 const id=++subId;currentSubs=[];$('sub').textContent='';
 const v=$('subs').value;
 if(selected&&tracks)delete tracks.picks.subs;
 try{
   if(v[0]==='m')currentSubs=engine.file.text.tracks[+v.slice(1)].cues;
   if(v[0]==='r'){
     const r=await link.ask('subtitle',{id:v.slice(1)});if(id!==subId)return;
     currentSubs=readCaptions(r.data);
   }
   if(v==='file'&&localSub)currentSubs=localSub;
   if(selected)tracks?.select('subs',v);
 }catch(e){
   if(id!==subId||leaving)return;
   if(tracks)delete tracks.picks.subs;
   $('subs').value='off';toast(e.message,true);catalog();
 }
}
async function openSource(item,start={}){
 if(leaving)return;
 resetBuffer();
 const index=++serial;lastMini=-1;
 panel(null);waiting=false;touching=false;
 desired=start.playing!==false;
 lastAt=start.at??0;lastWants=desired;
 pendingTrackNotice='';
 save();sourceId='';choice=item||null;
 engine?.close();engine=null;renderer.clear();currentSubs=[];subId++;loadFailed=false;
 $('sub').textContent='';$('controls').hidden=true;$('start').hidden=true;
 $('largePlay').hidden=true;$('back').hidden=false;$('info').hidden=false;
 $('title').textContent=meta?.title||local?.name||'本机直放';
 $('brief').textContent=embedded?'正在确认文件范围':'本地试播';
 message('正在读取原片',embedded?'只读取播放所需的文件片段':'正在检查本机的解码能力');
 fpsSamples=[];prevFrames=0;outFps=0;lastStats=0;lastPositionUpdate=-Infinity;lastPosition=-1;
 try{
   const file=local?await localFile(local):await remoteFile(link,item);
   if(index!==serial){file.close();return}
   const player=engine=new DirectEngine(file,renderer,(event,data)=>{if(index===serial)stateChanged(event,data)});
   const [t]=await Promise.all([resume(item,meta,index),player.inspect()]);
   if(index!==serial)return;
   const at=Number.isFinite(start.at)?clamp(start.at,0,Math.max(0,player.duration-.08)):t>5&&t<player.duration-6?t:0;
   if(item){
     Object.assign(item,{width:player.width,height:player.height,codec:player.videoName,size:file.size});
     updateMenu(meta.files,item);
   }
   const caption=tracks?.bind(player,item,meta?.subtitles);
   refreshSummary();initTracks();
   if(caption&&caption!=='off'&&[...$('subs').options].some(opt=>opt.value===caption)){
     $('subs').value=caption;void setCaption();
   }
   $('timeline').max=player.duration;$('duration').textContent=clock(player.duration);
   $('controls').hidden=embedded;
   player.setVolume(volume,muted);player.rate=rate;showVolume();
   if(![...$('speed').options].some(o=>+o.value===rate))option($('speed'),String(rate),rate);
   $('speed').value=String(rate);
   waiting=embedded;
   player.begin(at,embedded?false:desired);
   if(at)toast('从 '+clock(at)+' 继续播放');
   if(player.audio?.codec==='eac3'||player.audio?.codec==='ac3')$('soundHint').textContent='此音轨在本机用内置解码器处理。倍速播放时保留原音高。';
   stats();
 }catch(e){if(index===serial)fail(e)}
}
function stats(){
 const e=engine;if(!e||!e.config)return;
 const a=e.audio,file=e.file;
 $('statSource').textContent=local?'本地文件 · 无网络请求':'NAS 原片 · 按需读取';
 const fields=[
  ['容器',file.format+' · '+formatBytes(file.size)],['视频',e.videoName+' · '+e.width+' × '+e.height],
  ['解码配置',e.config.codec],['视频路径','WebCodecs · 硬件优先'],
  ['画面',renderer.mode||'待解码'],
  ['音轨',a?audioName(a.codec)+' · '+a.channels+' 声道'+(['ac3','eac3'].includes(a.codec)?' · 本机 WASM':''):'关闭'],
  ['累计读取',formatBytes(file.bytes)+' · '+(local?file.calls+' 段':'请求次数 '+file.calls)],
  ['显示帧率',outFps.toFixed(1)+' fps'],['显示 / 跳过',e.displayed+' / '+e.dropped+' 帧'],
  ['已解码音频',e.audioCount+' 块'],['缓冲时长',formatBufferTime(lastPosition,lastBuffered)],
  ['本机进度',clock(e.pos)+' / '+clock(e.duration)]
 ];
 if(infoVisible)view({stats:{source:$('statSource').textContent,
   rate:choice?.bitrate?(choice.bitrate/1e6).toFixed(2)+' Mbps':'',
   duration:clock(e.duration),dimensions:e.width+' × '+e.height,codec:e.videoName,
   audio:a?audioName(a.codec):'关闭',channels:a?.channels||0,format:file.format,size:formatBytes(file.size),
   mode:renderer.mode,displayed:e.displayed,dropped:e.dropped,frames:outFps.toFixed(1)+' fps',
   bytes:formatBytes(file.bytes),requests:file.calls}});
 const dl=$('details');
 if(dl.childElementCount!==2*fields.length){
   dl.replaceChildren(...fields.flatMap(([key])=>{
     const label=document.createElement('dt');label.textContent=key;
     const value=document.createElement('dd');
     if(key==='缓冲时长')value.id='bufferTime';
     return [label,value];
   }));
 }
 fields.forEach(([,value],i)=>{
   const node=dl.children[i*2+1];
   if(node.textContent!==value)node.textContent=value;
 });
}
function showVolume(){
 const m=muted||volume<.001;slider($('volume'),m?0:volume);setIcon($('mute'),m?'mute':'vol');
 $('mute').title=m?'取消静音（M）':'静音（M）';
}
function changeVolume(v,m=false){
 volume=clamp(v,0,1);muted=m;
 engine?.setVolume(volume,m);showVolume();showUi();
}
function mute(){if(!volume)changeVolume(.55);else changeVolume(volume,!muted)}
function move(s){
 if(!engine?.session)return;
 engine.seek(engine.pos+s);showUi();toast((s<0?'−':'+')+Math.abs(s)+' 秒');
}
async function full(){
 try{if(document.fullscreenElement)await document.exitFullscreen();else await $('stage').requestFullscreen()}
 catch{toast('当前页面没有授予全屏权限。')}
}
document.addEventListener('fullscreenchange',()=>setIcon($('full'),document.fullscreenElement?'shrink':'expand'));
$('pick').onclick=()=>$('videoFile').click();
if(!embedded) {
  const list=$('siteList');
  const updateSite=async()=>{
    const sites=await boundSites();
    const previous=list.value;
    list.replaceChildren(...sites.map(site=>new Option(site,site)));
    if(sites.includes(previous))list.value=previous;
    list.hidden=sites.length<2;
    $('site').hidden=!sites.length;
  };
  $('site').onclick=async()=>{
    const site=list.value;
    if((await boundSites()).includes(site))chrome.tabs.create({url:site+'/v'});
  };
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&(changes.server||changes.servers))void updateSite();
  });
  void updateSite();
}
$('videoFile').onchange=e=>{
 const file=e.target.files[0];if(!file)return;e.target.value='';
 local=file;localSub=null;openSource();
};
$('loadSub').onclick=()=>$('subFile').click();
$('subFile').onchange=e=>{void loadSubtitle(e.target.files[0]);e.target.value=''};
async function loadSubtitle(f){
 if(!f)return;
 try{
  if(f.size>4*1024*1024)throw Error('请使用小于 4 MiB 的文字字幕。');
  localSub=readCaptions(await f.arrayBuffer());
  if(!$('subs').querySelector('[value=file]'))option($('subs'),'本地字幕','file');
  $('subs').value='file';await setCaption(true);catalog();toast(embedded?'电脑字幕仅在本机显示，切回飞牛后保留原字幕选择。':'字幕已载入');
 }catch(err){toast(err.message,true)}
}
function selectSetting(id){
 if(!engine?.session)return;
 if($('options').hidden)panel('options');
 const el=$(id);el.focus();
 try{el.showPicker()}catch{}
}
$('speedBtn').onclick=()=>selectSetting('speed');
$('captionBtn').onclick=()=>selectSetting('subs');
$('audio').onchange=e=>{
 const value=+e.target.value;
 tracks?.select('audio',value);
 engine?.setAudio(value);refreshSummary();panel(null);catalog();
};
$('subs').onchange=()=>{void setCaption(true);panel(null);catalog()};
$('speed').onchange=e=>{rate=+e.target.value;engine?.speed(rate);panel(null);toast(rate+' 倍速')};
$('settings').onclick=()=>panel('options');$('info').onclick=()=>{if(engine)panel('stats')};
$('dismissInfo').onclick=$('dismissOptions').onclick=()=>panel(null);
$('back').onclick=()=>exit();
$('cancel').onclick=()=>exit('native');
$('play').onclick=$('largePlay').onclick=()=>engine?.toggle();
$('rew').onclick=()=>move(-10);$('fwd').onclick=()=>move(10);
$('mute').onclick=mute;$('full').onclick=full;
$('volume').oninput=e=>changeVolume(+e.target.value);
const tl=$('timeline');
tl.addEventListener('input',()=>{
 touching=true;tl.style.removeProperty('--buffered');lastBuffered=-1;
 updateBufferTime();
 slider(tl,+tl.value,+tl.max);$('elapsed').textContent=clock(+tl.value);
});
tl.addEventListener('change',()=>{touching=false;engine?.seek(+tl.value)});
tl.addEventListener('pointercancel',()=>touching=false);
tl.addEventListener('pointermove',event=>{
 const r=tl.getBoundingClientRect();const ratio=clamp((event.clientX-r.left)/r.width,0,1);
 $('stamp').textContent=clock(+tl.max*ratio);$('stamp').style.left=clamp(100*ratio,4,96)+'%';$('stamp').hidden=false;
});
tl.addEventListener('pointerleave',()=>$('stamp').hidden=true);
$('stage').addEventListener('pointermove',showUi);
$('stage').addEventListener('pointerdown',e=>{if(!e.target.closest('aside,#info,#settings,#qualityBtn,#speedBtn,#captionBtn'))panel(null)});
$('stage').addEventListener('click',e=>{
 if(!engine||!['CANVAS','DIV'].includes(e.target.tagName)||!['image','dovi','stage'].includes(e.target.id))return;
 clearTimeout(clickTimer);if(e.detail<=1)clickTimer=setTimeout(()=>engine?.toggle(),230);
});
$('stage').addEventListener('dblclick',e=>{if(e.target.tagName==='CANVAS'){clearTimeout(clickTimer);void full()}});
window.addEventListener('keydown',e=>{
 if(leaving){e.preventDefault();return}
 if(e.altKey||e.metaKey||e.ctrlKey)return;
 if(e.key==='Escape'){
   if(!$('stats').hidden||!$('options').hidden||!$('quality').hidden)panel(null);else if(!document.fullscreenElement)exit();return;
 }
 if(!engine||waiting||e.target.tagName==='SELECT'||e.target.closest?.('#quality'))return;
 if(e.code==='Space'&&e.target.matches('button:focus-visible'))return;
 const a={Space:()=>engine.toggle(),KeyK:()=>engine.toggle(),ArrowLeft:()=>move(-10),ArrowRight:()=>move(10),
   ArrowUp:()=>changeVolume(volume+.05),ArrowDown:()=>changeVolume(volume-.05),KeyM:mute,KeyF:full,KeyI:()=>panel('stats')};
 if(a[e.code]){e.preventDefault();a[e.code]();showUi()}
});
function updateBufferTime(){
 if($('stats').hidden)return;
 const node=$('bufferTime'),text=formatBufferTime(lastPosition,lastBuffered);
 if(node&&node.textContent!==text)node.textContent=text;
}
function resetBuffer(){
 lastBuffered=-1;
 tl.style.removeProperty('--buffered');
 updateBufferTime();
 if(nativeUi&&engine?.duration) view({clock:{...snapshot(engine),at:lastAt,buffered:lastAt}});
}
function showPosition(e,now=performance.now()){
 lastPositionUpdate=now;lastPosition=e.pos;lastBuffered=e.bufferedEnd;
 slider(tl,e.pos,e.duration);
 tl.style.setProperty('--buffered',100*lastBuffered/e.duration+'%');
 updateBufferTime();
 const label=clock(e.pos);
 if($('elapsed').textContent!==label)$('elapsed').textContent=label;
}
function clockTick(){
 const e=engine;
 if(!e?.session)return;
 lastAt=e.pos;lastWants=waiting?desired:e.wants;
 e.tick();
 if(e!==engine||!e.session)return;
 const now=performance.now();
 syncClock(e,now);pictureTick(e);
 if(!touching&&now-lastPositionUpdate>=75&&(e.pos!==lastPosition||e.bufferedEnd!==lastBuffered))showPosition(e,now);
 const sub=activeCue(currentSubs,e.pos);
 if(sub!==$('sub').textContent)$('sub').textContent=sub;
 if(now-lastStats>400){
    const count=e.displayed;
    if(lastStats&&count>=prevFrames){fpsSamples.push((count-prevFrames)*1000/(now-lastStats));if(fpsSamples.length>5)fpsSamples.shift()}
    outFps=fpsSamples.reduce((x,y)=>x+y,0)/Math.max(1,fpsSamples.length);prevFrames=count;lastStats=now;
    if(infoVisible||!$('stats').hidden)stats();
 }
 if(now-saveTime>5000){saveTime=now;save()}
}
let animation,lastVsync=0,paintInterval=1000/60;
function cancelClock(){
 clearTimeout(frameLoop);cancelAnimationFrame(animation);
 frameLoop=animation=undefined;
}
function nextPaint(){frameLoop=undefined;animation=requestAnimationFrame(render)}
function wakeClock(){
 cancelClock();
 if(!engine?.session||leaving)return;
 if(document.hidden)frameLoop=setTimeout(render,0);
 else nextPaint();
}
function render(timestamp){
 frameLoop=animation=undefined;
 if(leaving)return;
 if(timestamp){
   // Estimate one monitor refresh from adjacent paints during startup. The
   // interval between movie frames can span several monitor refreshes.
   const delta=timestamp-lastVsync;
   if(delta>=3&&delta<paintInterval)paintInterval=delta;
   lastVsync=timestamp;
 }
 const now=performance.now();
 clockTick();
 const s=engine?.session;
 if(!s||leaving||animation!==undefined||frameLoop!==undefined)return;
 // A paused frame can still be receiving captions or preroll. Update the
 // indicators at low frequency and wake immediately for controls or seeks.
 if((s.shown&&!s.wants)||s.status==='blocked'){
   frameLoop=setTimeout(render,document.hidden?750:250);
 }else if(document.hidden){
   frameLoop=setTimeout(render,130);
 }else if(s.running&&s.frames.length){
   // Sleep for the early part of a frame on high-refresh displays. Leave
   // time for a full vsync and let rAF make the actual presentation decision.
   const remain=(s.frames[0].time-s.pos-.005)*1000/engine.rate-(performance.now()-now);
   if(remain>paintInterval+4)frameLoop=setTimeout(nextPaint,Math.min(38,remain-paintInterval-1));
   else nextPaint();
 }else nextPaint();
}
document.addEventListener('visibilitychange',wakeClock);
window.addEventListener('pagehide',()=>{save();engine?.close();engine=null;cancelClock();renderer.clear()});
if(!embedded){
 $('start').hidden=false;$('status').hidden=true;$('back').hidden=true;$('info').hidden=true;
 $('brief').textContent='本地试播';
}
export function attachPlayer(port,origin){
  if(!embedded||!validOrigin(origin)||link)return;
  serverScope=origin;
  link=new Link(port,evt=>{
    if(evt.op==='native')return exit('native');
    if(evt.op==='control')return control(evt);
    if(evt.error){
      if(evt.automatic)meta={start:{automatic:true}};
      return fail(evt.error);
    }
    meta=evt.meta;
    tracks=new TrackSelection(meta.tracks,msg=>{pendingTrackNotice=msg});
    const start=meta.start||{};
    volume=clamp(start.volume??volume,0,1);muted=!!start.muted;rate=clamp(start.rate||1,.5,2);
    selectOriginal(meta,serverScope).catch(()=>meta.files[0]).then(item=>openSource(item,start));
  });
  port.postMessage({op:'connected'});
}
