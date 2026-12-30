import {connectFrame,requestSite,grantReads} from './transport.js';
import {boundSites,webPage} from './origin.js';
import {watchQuality} from './action.js';
import {nativeWidgets} from './widgets.js';
import {currentItem,currentMedia,position,siteVideo,playerRoot,prefersLocal,setMode} from './site.js';

if(top===self && webPage(location.href)){
 chrome.runtime.sendMessage({type:'activate'}).then(reply=>{
   if(reply?.origin===webPage(location.href))enable(reply.origin);
 }).catch(()=>{ /* Browser or permission changed. Leave the native site intact. */ });
}

function enable(server){
 grantReads(server);
 const lifetime=new AbortController();
 const hooks={signal:lifetime.signal};
 let route='',page,modal,reset,previous='',restoring=false;
 const key='fn-direct:handoff-v2';
 const notify=op=>document.dispatchEvent(new Event('fn-direct:'+op));
 notify('confirmed');
 const here=()=>currentItem()?currentItem()+':'+currentMedia():'';
 function notice(text){
   const div=document.createElement('div');
   div.setAttribute('role','status');div.textContent=text;
   div.style.cssText='position:fixed;top:13%;left:50%;transform:translateX(-50%);padding:12px 18px;border-radius:10px;background:#101010ed;border:1px solid #fff3;color:#fff;font:14px/1.6 system-ui;z-index:2147483647;pointer-events:none;max-width:min(80vw,480px)';
   (document.fullscreenElement||document.documentElement).append(div);
   setTimeout(()=>div.remove(),6500);
 }
 function restorePosition(state){
   const signal=page.signal;
   const until=new AbortController(),life=AbortSignal.any([signal,until.signal]);
   const options={signal:life,capture:true};
   let last=null,done=false;
   function apply(v){
     if(!v||life.aborted||modal||v!==siteVideo())return;
     if(!state.playing&&!v.paused)v.pause();
     if(v.readyState<1)return;
     if(last!==v||!done){
       last=v;done=true;
       const at=Number.isFinite(v.duration)?Math.min(state.at,Math.max(0,v.duration-.08)):state.at;
       try{if(Math.abs(v.currentTime-at)>.35)v.currentTime=at}catch{}
       v.volume=state.volume;v.muted=state.muted;v.playbackRate=state.rate;
       if(state.playing&&v.paused)void v.play().catch(()=>{});
     }
   }
   const onEvent=e=>{
     if(e.target!==siteVideo())return;
     if(e.type==='loadedmetadata')done=false;
     apply(e.target);
   };
   for(const name of ['loadedmetadata','canplay','playing','play'])document.addEventListener(name,onEvent,options);
   for(const name of ['pointerdown','keydown'])document.addEventListener(name,()=>until.abort(),options);
   apply(siteVideo());
   const timer=setTimeout(()=>{
     if(life.aborted)return;
     until.abort();
   },15000);
   life.addEventListener('abort',()=>clearTimeout(timer),{once:true});
 }
 function reloadAt(state,noticeOnReturn=false){
   try{sessionStorage.setItem(key,JSON.stringify({route,state,noticeOnReturn,created:Date.now()}))}
   catch{if(prefersLocal())return notice('请手动刷新以恢复飞牛播放。')}
   location.reload();
 }
 function consumeReturn(){
   try{
     const value=JSON.parse(sessionStorage.getItem(key));
     sessionStorage.removeItem(key);
     if(value?.route===route&&Date.now()-value.created<60000){
       if(value.noticeOnReturn)notice('本机播放器未能启动，已切回飞牛播放。');
       return value.state?position(value.state):{originalResume:true};
     }
   }catch{}
 }
 function leavePlayer(){
   const canBack=previous.startsWith('/v')&&!previous.startsWith('/v/video/')||
       history.state?.idx>0||document.referrer.startsWith(location.origin+'/v/');
   if(canBack)history.back();else location.assign(location.origin+'/v');
 }
 function open(automatic=false){
   if(!route||route!==here()||modal||restoring||!document.documentElement)return;
   const video=siteVideo();
   const start=automatic?{automatic:true,playing:true}:{
     ...position({at:video?.currentTime,playing:video?!video.paused:true,volume:video?.volume,
       muted:video?.muted,rate:video?.playbackRate}),automatic:false};
   if(!video||automatic)delete start.at;
   const host=document.createElement('div'),root=host.attachShadow({mode:'open'});
   host.id='fn-local-player';host.style.display='contents';
   const style=document.createElement('style');
   style.textContent=`
     dialog{inset:0;position:fixed;border:0;padding:0;margin:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:transparent;overflow:hidden;color-scheme:dark}
     dialog::backdrop{background:transparent}
     iframe{display:block;width:100%;height:100%;border:0;visibility:hidden}
     dialog[data-connected]{background:black}
     dialog[data-connected] iframe{visibility:visible}
     dialog[data-inline]{position:absolute;width:100%;height:100%;z-index:1;pointer-events:none}
     dialog[data-inline] iframe{pointer-events:none}
     dialog[data-pending]::before{content:"正在启动本机直放…";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);border:1px solid #ffffff26;border-radius:12px;padding:13px 21px;background:#000c;color:white;font:500 15px/23px "Segoe UI","Microsoft YaHei",sans-serif}
   `;
   const dialog=document.createElement('dialog');
   dialog.setAttribute('aria-label','本机直放');
   const frame=document.createElement('iframe');
   const src=chrome.runtime.getURL('frame.html');
   const invitation=chrome.runtime.sendMessage({type:'invite'}).catch(()=>null);
   const controller=new AbortController(),signal=controller.signal,original=route;
   let port,widgets,connected=false,ready=false,closing=false,inline=false;
   const control=(kind,value)=>{if(connected&&!closing&&!signal.aborted)port.postMessage({op:'control',kind,value})};
   function layer(enabled){
     if(enabled===dialog.hasAttribute('data-inline'))return;
     dialog.close();
     if(enabled){
       dialog.dataset.inline='';frame.tabIndex=-1;dialog.show();frame.blur();
       if(document.activeElement===host)document.activeElement.blur();
     }
     else{delete dialog.dataset.inline;frame.removeAttribute('tabindex');dialog.showModal()}
   }
   function attach(){
     const target=document.querySelector('.xgplayer[data-fn-surface]');
     if(!target||!target.contains(siteVideo()))return false;
     try{
       if(host.parentNode!==target){
         if(typeof target.moveBefore!=='function')return false;
         target.moveBefore(host,null);
       }
       widgets=nativeWidgets(target,signal,control,notice);
       layer(true);
       return true;
     }catch{return false}
   }
   function onView(m){
     if(!inline||signal.aborted||closing){m.picture?.close();return}
     widgets?.view(m);
     if(m.clock)document.dispatchEvent(new CustomEvent('fn-direct:clock',{detail:JSON.stringify(m.clock)}));
     if(m.catalog)reset?.catalog?.(m.catalog);
     if(typeof m.overlay==='boolean')layer(!m.overlay);
   }
   document.addEventListener('fn-direct:control',e=>{
     if(!inline||typeof e.detail!=='string'||e.detail.length>220)return;
     try{
       const {kind,value}=JSON.parse(e.detail);
       if(['play','pause','seek','volume','muted','rate','replay'].includes(kind))control(kind,value);
     }catch{}
   },{signal});
   // A blocked extension iframe can fire load with a completely blank document.
   // Only the local player acknowledges the port. No NAS I/O is timed here.
   const pending=setTimeout(()=>dialog.dataset.pending='',350);
   const startup=setTimeout(()=>cancelStart(true),5000);
   function clearStartup(){
     clearTimeout(startup);clearTimeout(pending);delete dialog.dataset.pending;
   }
   signal.addEventListener('abort',clearStartup,{once:true});
   function cancelStart(failed=false){
     if(signal.aborted||connected||closing||original!==here())return;
     closing=true;
     setMode(false);
     const standby=automatic&&!!document.querySelector('.trim-mc__video-player--root[data-fn-standby]');
     notify('cancel-start');
     destroy();
     if(standby)return reloadAt(null,failed);
     if(video&&video===siteVideo()&&wasPlaying&&video.paused)void video.play().catch(()=>{});
     if(failed)notice('本机播放器未能启动，已切回飞牛播放。');
   }
   function destroy(){
     if(signal.aborted)return;
     controller.abort();dialog.close();host.remove();modal=null;reset?.();
   }
   async function close(msg={}){
     if(closing||signal.aborted)return;
     closing=true;
     if(msg.reason==='back'){
       notify('leave');destroy();leavePlayer();return;
     }
     if(inline){
       widgets?.close();reset?.catalog?.(null);layer(false);
       // Regeneration can replace the whole player during hand-off. Preserve
       // the current extension frame (and its shimmer) across that mutation.
       const keeper=document.fullscreenElement||document.documentElement;
       if(typeof keeper.moveBefore==='function'&&host.parentNode!==keeper){
         try{keeper.moveBefore(host,null)}catch{}
       }
     }
     const data=position(ready?msg:start);
     restoring=true;
     const keepResume=automatic&&!ready;
     setMode(false);
     try{
       const tracks=ready&&msg.reason==='native'?msg.tracks:undefined;
       const response=await requestSite(signal,'restore',{...data,tracks,keepResume});
       if(signal.aborted||original!==here())return;
       if(!msg.failed&&!response.reload&&msg.reason==='native'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
         const fade=dialog.animate([{opacity:1},{opacity:0}],{duration:150,easing:'ease-out',fill:'forwards'});
         await fade.finished.catch(()=>{});
         if(signal.aborted||original!==here())return;
       }
       destroy();
       if(response.reload)return reloadAt(response.originalResume||keepResume?null:data,!!msg.failed);
       if(!keepResume)restorePosition(data);
       else if(wasPlaying&&video===siteVideo()&&video.paused)void video.play().catch(()=>{});
       if(response.trackWarning)notice('部分音轨或字幕无法对应，已保留飞牛原来的选择。');
       if(msg.failed)notice(msg.error||'本机直放未能启动，已保留飞牛播放。');
     }catch{
       if(!signal.aborted&&original===here()){destroy();reloadAt(keepResume?null:data,!!msg.failed)}
     }finally{restoring=false}
   }
   async function handover(state){
     if(!ready){
       const response=await requestSite(signal,'ready',state);
       if(signal.aborted||closing)throw Error('播放已取消。');
       if(response.controls){
         inline=attach();
         if(!inline){notify('detach-ui');response.controls=false}
       }
       ready=true;setMode(true);host.dataset.ready='true';
       return response;
     }
     return {};
   }
   const switchBack=()=>connected?port.postMessage({op:'native'}):cancelStart();
   modal={destroy,frame,switchBack,control};
   const wasPlaying=video&&!video.paused;
   notify('arm');video?.pause();
   document.addEventListener('play',e=>{
     if(!closing&&e.target===siteVideo())e.target.pause();
   },{capture:true,signal});
   // A dynamic web-accessible URL resolves to the canonical extension
   // origin. An implicit 'src' policy would target the temporary UUID.
   const playerOrigin='chrome-extension://'+chrome.runtime.id;
   frame.title='本机直放';
   frame.allow='autoplay '+playerOrigin+'; fullscreen '+playerOrigin;
   frame.referrerPolicy='no-referrer';
   frame.addEventListener('error',()=>cancelStart(true),{once:true,signal});
   frame.addEventListener('load',async()=>{
     const ticket=(await invitation)?.key;
     if(signal.aborted||closing)return;
     if(!ticket)return cancelStart(true);
     const channel=new MessageChannel();port=channel.port1;
     signal.addEventListener('abort',()=>{if(!connected)port.close()},{once:true});
     port.onmessage=({data})=>{
       if(data?.op!=='connected'||signal.aborted||closing||connected||original!==here())return;
       clearStartup();connected=true;dialog.dataset.connected='';
       connectFrame(port,signal,{start,onClose:close,onReady:handover,onView});
       frame.focus({preventScroll:true});
     };
     try{frame.contentWindow.postMessage({type:'fn-local:start',ticket},playerOrigin,[channel.port2])}
     catch{channel.port2.close();cancelStart(true)}
   },{once:true,signal});
   frame.src=src;
   dialog.addEventListener('cancel',e=>{e.preventDefault();switchBack()});
   dialog.append(frame);root.append(style,dialog);
   // Keep the booting frame outside a previous episode's DOM until the
   // current player's identity is checked. moveBefore preserves its context.
   const initial=automatic&&document.documentElement.moveBefore?document.documentElement:video?.closest('.xgplayer');
   (initial||document.documentElement).append(host);dialog.showModal();
 }
 function sync(){
   const path=here();
   if(path===route&&page)return;
   if(!path)previous=location.pathname;
   if(page){page.abort();modal?.destroy();notify('leave')}
   restoring=false;
   route=path;page=new AbortController();
   if(!route)return;
   const returning=consumeReturn();
   reset=watchQuality(()=>open(false),page.signal,(kind,value)=>{
     if(kind==='native')modal?.switchBack();else modal?.control(kind,value);
   });
   if(returning){notify('cancel-start');if(!returning.originalResume)restorePosition(returning);return}
   if(prefersLocal()){
     notify('arm');
     // Wait for the authenticated player route, never cover a login screen.
     const signal=page.signal;
     const observer=new MutationObserver(check);
     function check(){
       if(!document.querySelector(playerRoot+',.xgplayer video'))return;
       observer.disconnect();
       if(!signal.aborted)open(true);
     }
     observer.observe(document,{subtree:true,childList:true});
     signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
     check();
   }
 }
 function leave(){
   page?.abort();page=null;modal?.destroy();notify('leave');
 }
 addEventListener('pagehide',leave,hooks);
 for(const event of ['pageshow','popstate','hashchange'])addEventListener(event,sync,hooks);
 window.navigation?.addEventListener('navigatesuccess',sync,hooks);
 const poll=setInterval(sync,750);sync();
 addEventListener('keydown',e=>{
   if(e.isTrusted&&e.altKey&&e.shiftKey&&e.code==='KeyP'&&route&&!e.repeat){
     e.preventDefault();if(modal)modal.switchBack();else open();
   }
 },{...hooks,capture:true});
 function receive(msg,sender,respond){
   if(sender.id!==chrome.runtime.id)return;
   sync();
   if(msg?.type==='start'&&route&&!modal)open();
   if(msg?.type==='native'&&modal)modal.switchBack();
   respond({status:modal?'active':route?'video':location.pathname.startsWith('/v/login')?'login':'home'});
 }
 chrome.runtime.onMessage.addListener(receive);
 function disable(){
   if(lifetime.signal.aborted)return;
   const playing=!!modal;
   grantReads('');lifetime.abort();clearInterval(poll);
   chrome.runtime.onMessage.removeListener(receive);
   chrome.storage.onChanged.removeListener(changed);
   leave();
   if(playing){
     setMode(false);
     // The native player may have already released its HLS session.
     location.reload();
   }
 }
 function changed(changes,area){
   if(area!=='local')return;
   if(changes.servers&&!changes.servers.newValue?.includes(server))disable();
   else if(changes.server)void verify();
 }
 async function verify(){
   if(!(await boundSites().catch(()=>[])).includes(server))disable();
 }
 chrome.storage.onChanged.addListener(changed);
 addEventListener('pageshow',e=>{if(e.persisted)void verify()},hooks);
 void verify();
}
