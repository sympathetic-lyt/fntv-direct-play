import {clamp} from './common.js';
import {position,siteVideo} from './site.js';

// Keep the live fnOS instance and its React controls. Only this instance gets
// an alternate playback clock. Never replace the browser's media prototypes.
export function bindNative(p,initial){
 const root=p?.root,plugins=p?.plugins;
 if(!root?.isConnected||!root.matches('.xgplayer')||!root.contains(siteVideo())||
    !plugins?.resolutionplugin?.root||!plugins.playplugin?.root||!plugins.progress||
    typeof p.emit!=='function'||!(initial?.duration>0))return null;
 const restore=[],life=new AbortController();
 let alive=true,broadcasting=false,initialized=false,seeking=false,lastTick=-1;
 let state={...position(initial),duration:initial.duration,buffered:initial.at,ended:false,loading:false};
 function patch(obj,key,descriptor){
   const old=Object.getOwnPropertyDescriptor(obj,key);
   if(old&&!old.configurable)throw Error('unavailable player property');
   Object.defineProperty(obj,key,{configurable:true,...descriptor});
   restore.push(()=>{if(old)Object.defineProperty(obj,key,old);else delete obj[key]});
 }
 const method=(obj,key,value)=>patch(obj,key,{writable:true,value});
 const property=(key,get,set=()=>{})=>patch(p,key,{get,set});
 // Only drive the native cache layer. Keep the original seek area, played
 // colour, chapter fragments and thumb. Do not signal a network progress
 // event to fnOS or change the underlying HTMLVideoElement.
 const progress=plugins.progress;
 function paintCache(){
   const end=state.buffered;
   if(!Number.isFinite(end))return;
   try{
     if(typeof progress.innerList?.update==='function'){
       progress.innerList.update({cached:end},state.duration);
     }else if(progress.root?.style){
       progress.root.style.setProperty('--fn-buffered',end/state.duration*100+'%');
     }
   }catch{/* An unrecognised progress skin must not interrupt playback. */}
 }
 function send(kind,value){
   if(!alive||broadcasting)return;
   document.dispatchEvent(new CustomEvent('fn-direct:control',{detail:JSON.stringify({kind,value})}));
 }
 function emit(type){
   if(!alive)return;
   broadcasting=true;
   try{p.emit(type,{player:p,media:p.video,eventName:type,currentTime:state.at,duration:state.duration,
     paused:!state.playing,ended:state.ended,volume:state.volume,muted:state.muted,playbackRate:state.rate})}
   finally{broadcasting=false}
 }
 function seek(value){
   if(!alive||broadcasting||!Number.isFinite(Number(value)))return;
   const at=clamp(+value,0,state.duration);
   state.at=at;state.buffered=at;seeking=true;paintCache();send('seek',at);emit('seeking');
 }
 function setting(name,value,min,max){
   if(broadcasting||!Number.isFinite(+value))return;
   const val=name==='muted'?!!value:clamp(+value,min,max);
   if(state[name]===val)return;
   state[name]=val;send(name,val);emit(name==='rate'?'ratechange':'volumechange');
 }
 function update(data){
   if(!alive||!root.isConnected||!(data?.duration>0))return;
   const first=!initialized,prev=state;
   state={...position(data),duration:clamp(data.duration,.01,30*86400),loading:!!data.loading,ended:!!data.ended};
   state.buffered=clamp(data.buffered,state.at,state.duration);
   initialized=true;
   if(first||prev.duration!==state.duration){
     emit('durationchange');emit('loadedmetadata');emit('loadeddata');emit('canplay');
     root.classList.remove('xgplayer-is-enter','xgplayer-nostart','not-allow-autoplay');
     p.focus?.();
   }
   if(seeking&&!state.loading){
     seeking=false;emit('seeked');
   }
   if(first||state.playing!==prev.playing||state.ended!==prev.ended||state.loading!==prev.loading){
     if(state.ended)emit('ended');
     else if(state.playing){emit('play');if(!state.loading)emit('playing')}
     else emit('pause');
     root.classList.toggle('xgplayer-pause',!state.playing);
     root.classList.toggle('xgplayer-is-ended',state.ended);
     if(!state.loading)root.classList.remove('xgplayer-isloading');
   }
   if(first||prev.muted!==state.muted||prev.volume!==state.volume)emit('volumechange');
   if(first||prev.rate!==state.rate)emit('ratechange');
   if(first||lastTick!==state.at){lastTick=state.at;emit('timeupdate')}
   if(first||prev.buffered!==state.buffered||prev.duration!==state.duration)paintCache();
 }
 function dispose(){
   if(!alive)return;
   alive=false;life.abort();
   for(const remove of restore.reverse())try{remove()}catch{}
 }
 try{
   const tag=(node,key,value)=>{
     if(!node)return;
     node.setAttribute(key,value);restore.push(()=>node.removeAttribute(key));
   };
   tag(root,'data-fn-surface','');
   if(typeof progress.innerList?.update!=='function'&&progress.root?.style)tag(progress.root,'data-fn-buffer','');
   restore.push(()=>{
     progress.root?.style?.removeProperty('--fn-buffered');
     if(typeof progress.onCacheUpdate==='function')progress.onCacheUpdate();
     else progress.innerList?.update?.({cached:0},state.duration);
   });
   for(const name of ['resolution','settings','subtitle','pip','header','playlist','playbackrate']){
     tag(plugins[name+'plugin']?.root,'data-fn-widget',name);
   }
   // The native history plug-in must not report local clock ticks to the NAS.
   if(plugins.recordplugin){
     method(plugins.recordplugin,'record',()=>{});
     if(plugins.recordplugin.postRecord)method(plugins.recordplugin,'postRecord',async()=>{});
   }
   // An empty native stream may finish an earlier autoplay attempt after
   // takeover. Its rejection must not hide the real controls or pause our file.
   const normalize=()=>{
     if(!alive)return;
     for(const cls of ['not-allow-autoplay','xgplayer-nostart','xgplayer-is-enter']){
       if(root.classList.contains(cls))root.classList.remove(cls);
     }
   };
   const visibility=new MutationObserver(normalize);
   visibility.observe(root,{attributes:true,attributeFilter:['class']});
   restore.push(()=>visibility.disconnect());normalize();
   method(p,'play',()=>{if(!broadcasting)send('play');return Promise.resolve()});
   method(p,'pause',()=>{
     if(root.classList.contains('not-allow-autoplay')){normalize();return}
     send('pause');
   });
   method(p,'replay',()=>send('replay'));
   method(p,'seek',seek);
   property('duration',()=>state.duration);
   property('currentTime',()=>state.at,seek);
   property('paused',()=>!state.playing);
   property('ended',()=>state.ended);
   property('seeking',()=>seeking);
   property('volume',()=>state.volume,v=>setting('volume',v,0,1));
   property('muted',()=>state.muted,v=>setting('muted',v,0,1));
   property('playbackRate',()=>state.rate,v=>setting('rate',v,.25,4));
   property('readyState',()=>state.loading?2:4);
   document.addEventListener('fn-direct:clock',e=>{
     if(typeof e.detail!=='string'||e.detail.length>480)return;
     try{update(JSON.parse(e.detail))}catch{/* A player being torn down may drop its listeners. */}
   },{signal:life.signal});
   return {dispose};
 }catch{dispose();return null}
}
