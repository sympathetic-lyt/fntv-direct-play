import {watchNative} from './handoff.js';
import {bindNative} from './native.js';
import {resolveCatalog} from './tracks.js';
import {prepareNativeTracks,trackUI} from './native-tracks.js';
import {normalizeInfo,isId} from './common.js';
import {currentItem,currentMedia,position,siteVideo,prefersLocal} from './site.js';

// MAIN world. Reuse only first-party modules already declared by this web app.
// Never take a URL, playback link, access token, or media ID from a DOM event.
// Registered at document_start for the chosen origin (including port).
if(top===self && /^\/v(?:\/|$)/.test(location.pathname) && !window[Symbol.for('fntv:bridge-v1')]){
 window[Symbol.for('fntv:bridge-v1')]=true;
 let client,playerModule,active,loading,returning,confirmed=false;
 const preload=pattern=>[...document.querySelectorAll('link[rel="modulepreload"][href]')].find(el=>{
   const u=new URL(el.href);
   return u.origin===location.origin&&pattern.test(u.pathname)&&!u.search&&!u.hash&&!u.username&&!u.password;
 });
 async function findClient(){
   if(client)return client;
   const link=preload(/^\/v\/assets\/14a77ac952fc83b785b65592c335e16d-[\w-]+\.js$/);
   if(!link)return null;
   const loaded=await import(link.href);
   if(client)return client;
   client=Object.values(loaded).find(m=>m&&typeof m==='object'&&
     typeof m.play?.info==='function'&&typeof m.stream?.list==='function');
   if(client&&typeof client.play.play==='function')interceptStartup(client.play);
   return client;
 }
 async function nativePlayer(){
   if(!playerModule){
     const link=preload(/^\/v\/assets\/74c95604043427f0bee1d0e16bfa53af-[\w-]+\.js$/);
     if(link){
       const lib=await import(link.href).catch(()=>null);
       if(lib)playerModule={manager:lib.cn?.instManager,
         tracks:link.href.endsWith('-CcRWVcel.js')?trackUI(lib):null,
         streamInfo:link.href.endsWith('-CcRWVcel.js')?lib.Kr:null,
         // This named event exists on the checked build of the player only.
         regenerate:link.href.endsWith('-CcRWVcel.js')?lib.ut:null};
     }
   }
   const video=siteVideo(),id=currentItem();
   const matches=p=>video&&p?.root?.isConnected&&p.root.contains(video)&&
      (!p.config?.mediaConfig?.item_guid||p.config.mediaConfig.item_guid===id);
   return playerModule?.manager?.find?.(matches)||(matches(window.player)?window.player:null);
 }

 // When the user chose local playback previously, hold fnOS's *startup*
 // request for this video until the native mode is requested. Metadata,
 // file reads, other tabs, and all non-player pages stay untouched.
 function interceptStartup(play){
   const original=play.play;
   try{
     play.play=function(params,...rest){
       const a=active;
       if(!a||a.id!==currentItem()||!a.hold||!isId(params?.media_guid))
         return original.call(this,params,...rest);
       // This fnOS build renders its original controls on the no-link path.
       // No HLS URL is requested while the local engine owns playback.
       if(a.shell||(confirmed&&(!siteVideo()||!a.snapshot&&!siteVideo()?.currentSrc)&&document.querySelector('.trim-mc__video-player--root .size-full.bg-black')&&
          preload(/^\/v\/assets\/74c95604043427f0bee1d0e16bfa53af-CcRWVcel\.js$/))){
         a.shell=true;
         a.standby=document.querySelector('.trim-mc__video-player--root');
         a.standby?.setAttribute('data-fn-standby','');
         return Promise.resolve({code:0,data:{play_link:''}});
       }
       return new Promise((resolve,reject)=>{
         const resume=state=>{
           if(a.id!==currentItem()||!state){reject(new DOMException('已离开播放页。','AbortError'));return}
           // A failed player handshake must keep fnOS's own resume timestamp.
           const next=Number.isFinite(state.at)?{...params,startTimestamp:Math.floor(state.at)}:params;
           try{resolve(original.call(this,next,...rest))}catch(e){reject(e)}
         };
         a.waiters.push(resume);
       });
     };
   }catch{/* Frozen clients can still be stopped after the first frame. */}
 }
 function end(a,state=null){
   if(active!==a)return;
   active=null;
   if(!a)return;
   a.standby?.removeAttribute('data-fn-standby');
   a.bridge?.dispose();a.bridge=null;
   for(const resume of a.waiters.splice(0))resume(state);
 }
 function prepare(){
   if(loading||client)return;
   loading=findClient().catch(()=>null).finally(()=>loading=null);
 }
 function arm(){
   const id=currentItem();if(!id)return;
   if(active?.id===id)return;
   if(active)end(active);
   const v=siteVideo();
   const snapshot=v?position({at:v.currentTime,playing:!v.paused,volume:v.volume,rate:v.playbackRate,muted:v.muted}):null;
   active={id,hold:true,waiters:[],ready:false,stopped:false,snapshot};
   prepare();
 }
 document.addEventListener('fn-direct:arm',arm);
 // A warm, cached page can call play() before the worker finishes checking
 // site permission. Only hold that first request. Never read media, stop a
 // session or return an empty link until the isolated controller is ready.
 document.addEventListener('fn-direct:confirmed',()=>{confirmed=true},{once:true});
 if(currentItem()&&prefersLocal()){
   arm();
   const early=active;
   setTimeout(()=>{if(!confirmed && active===early)end(early,{})},2200);
 }
 document.addEventListener('fn-direct:cancel-start',()=>{
   if(active&&!active.ready&&!active.stopped&&active.id===currentItem()){
     end(active,{});
   }
 });
 document.addEventListener('fn-direct:leave',()=>{returning?.abort();end(active)});
 // Register early on reload and before client-side navigation. Use the
 // browser's own module map (no script download from another origin).
 if(document.readyState==='loading'){
   const observe=new MutationObserver(()=>{
     if(!preload(/^\/v\/assets\/14a77ac952fc83b785b65592c335e16d-[\w-]+\.js$/))return;
     observe.disconnect();prepare();
   });
   observe.observe(document,{childList:true,subtree:true});
   document.addEventListener('readystatechange',()=>{observe.disconnect();prepare()},{once:true});
 }else prepare();

 async function readInfo(a){
   const api=await findClient().catch(()=>null);
   if(!api)throw Error('本站的飞牛页面版本与扩展不同，请刷新播放页后重试。');
   const p=await nativePlayer();
   const media=currentMedia()||p?.config?.mediaConfig?.media_guid;
   const params={item_guid:a.id};
   if(isId(media))params.media_guid=media;
   const resp=await api.play.info(params).catch(()=>null),info=resp?.data;
   if(!info||Number(resp.code??0)!==0)
     throw Error('未取得播放信息，请检查是否已登录飞牛并有播放权限。');
   if([info,info.item].some(i=>[0,false,'0'].includes(i?.can_play)))throw Error('当前账号没有播放这部影片的权限。');
   const id=isId(info.guid)?info.guid:a.id;
   const reply=await api.stream.list({guid:id}).catch(()=>null);
   if(!reply?.data||Number(reply.code??0)!==0)throw Error('未取得本集的片源列表，请刷新播放页重试。');
   const meta=normalizeInfo(info,reply.data,a.id);
   if(meta.files.some(f=>f.id===media))meta.active=media;
   a.allowed=new Set(meta.files.map(f=>f.id));
   const current=(await nativePlayer())?.config?.mediaConfig;
   const file=[current?.media_guid,media,info.media_guid,meta.files[0].id].find(id=>a.allowed.has(id));
   if(active!==a||a.id!==currentItem())throw Error('播放页已改变。');
   const {catalog,extra}=await resolveCatalog(file,current?.media_guid===file?current:null,info,reply.data,
     history.state?.usr?.streamPlaybackData,playerModule?.streamInfo);
   if(active!==a||a.id!==currentItem())throw Error('播放页已改变。');
   a.catalog=catalog;
   if(extra?.subtitle_streams?.length){
     const more=normalizeInfo(info,{...reply.data,subtitle_streams:extra.subtitle_streams},a.id).subtitles;
     const ids=new Set(more.map(s=>s.id));
     meta.subtitles=[...more.map(s=>({...s,media:file})),
       ...meta.subtitles.filter(s=>!ids.has(s.id))].slice(0,40);
   }
   return {meta:{...meta,snapshot:a.snapshot,tracks:a.catalog}};
 }
 async function takeover(a,initial){
   if(!a.allowed)throw Error('播放页已改变，请重新选择。');
   if(a.ready)return {stopped:a.stopped,controls:!!a.bridge};
   let p=await nativePlayer();
   // On a fast LAN a cached file can yield a frame while React is still
   // assembling the controls. Wait only for the positively identified app.
   if(!a.snapshot&&playerModule?.regenerate&&document.querySelector('.trim-mc__video-player--root .size-full.bg-black')){
     const until=performance.now()+2500;
     while(!p?.plugins?.resolutionplugin?.root&&performance.now()<until&&active===a&&a.id===currentItem()){
       await new Promise(r=>setTimeout(r,40));p=await nativePlayer();
     }
   }
   const video=siteVideo();
   if(active!==a||a.id!==currentItem())throw Error('播放页已改变。');
   if(!p&&video?.currentSrc?.startsWith('blob:'))
      throw Error('未识别飞牛当前的播放会话，已保留飞牛播放。请刷新重试。');
   const media=p?.config?.mediaConfig?.media_guid;
   if(media&&!a.allowed.has(media))throw Error('当前播放的片源已改变，请重新选择。');
   const link=p?.config?.playLink;
   if(typeof link==='string'&&link&&!/^https?:/i.test(link)){
     if(typeof client?.play?.quit!=='function')throw Error('无法结束飞牛的转码会话，已保留飞牛播放。');
     const reply=await client.play.quit({req:'media.quit',reqid:'1234567890ABCDEF',playLink:link}).catch(()=>null);
     if(!reply||Number(reply.code??0)!==0)throw Error('飞牛未确认结束转码，已保留飞牛播放。');
     a.stopped=true;
   }
   if(active!==a||a.id!==currentItem())throw Error('播放页已改变。');
   video?.pause();
   const hls=p?.plugins?.hlsjsplugin?.hls;
   if(hls?.stopLoad){hls.stopLoad();a.hls=hls}
   a.ready=true;
   a.bridge=bindNative(p,initial);
   a.standby?.removeAttribute('data-fn-standby');
   return {stopped:a.stopped,controls:!!a.bridge};
 }
 async function restore(a,state){
   const data=position(state),at=data.at;
   const p=await nativePlayer();
   if(active!==a||a.id!==currentItem())return {reload:true};
   returning?.abort();
   if(state?.keepResume&&!a.ready){
     // No local frame took ownership. Release the untouched native request
     // before installing a watcher that would pause it or seek to zero.
     const reload=!!a.shell;
     end(a,{});
     return {reload,originalResume:true};
   }
   const life=returning=new AbortController();
   const watcher=watchNative(data,life.signal);
   const held=!!a.waiters.length;
   try{
     const hadControls=!!a.bridge;
     const valid=()=>active===a&&!life.signal.aborted&&a.id===currentItem();
     const ui=hadControls&&!held&&a.ready&&playerModule?.regenerate?playerModule.tracks:null;
     const tracks=await prepareNativeTracks(ui,p,a.catalog,state?.tracks,valid);
     if(!valid())return {reload:false};
     const newTracks=Object.keys(tracks.fields).length>0;
     end(a,data);
     // The native regenerate event is ignored until its first "canplay".
     // A blank shell cannot receive it, so start fnOS cleanly in that case.
     if(a.shell&&!hadControls)return {reload:true,originalResume:!a.ready};
     if(!held&&(a.stopped||a.shell||newTracks)){
       // Ask the native UI to rebuild its own session using its own settings.
       if(!p||typeof playerModule?.regenerate!=='function')return {reload:true};
       const media=p.config.mediaConfig||{};
       p.currentTime=at;
       playerModule.regenerate({resolution:media.resolution,bitrate:media.bitrate,...tracks.fields});
     }else if(!held&&a.hls)a.hls.startLoad(at);
     if(!held&&!siteVideo()&&a.ready)return {reload:true};
     if(a.ready||held)await watcher.wait(held||a.stopped||a.shell||newTracks);
     return {reload:false,trackWarning:tracks.missing};
   }catch{end(a,data);return {reload:true}}
   finally{watcher.stop();if(returning===life)returning=null}
 }
 document.addEventListener('fn-direct:detach-ui',()=>{
   active?.bridge?.dispose();if(active)active.bridge=null;
 });
 const ops={read:readInfo,ready:takeover,restore};
 for(const [op,handler] of Object.entries(ops)){
   document.addEventListener('fn-direct:'+op,async event=>{
     if(typeof event.detail!=='string'||event.detail.length>480)return;
     let req;
     try{req=JSON.parse(event.detail)}catch{return}
     if(!/^[a-f0-9]{32}$/.test(req?.tag))return;
     const a=active;
     if(!a||a.id!==currentItem())return;
     const respond=value=>document.dispatchEvent(new CustomEvent('fn-direct:result:'+req.tag,{detail:JSON.stringify(value)}));
     try{
       const result=await handler(a,req.state);
       if(a.id===currentItem())respond(result);
     }catch(e){
       const msg=String(e?.message||'');
       respond({error:/^[\u4e00-\u9fa5]/.test(msg)&&msg.length<110&&!msg.includes('/')?msg:'飞牛播放信息暂不可用，请刷新播放页。'});
     }
   });
 }
}
