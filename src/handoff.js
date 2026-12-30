import {siteVideo} from './site.js';

// The paused element can still have a perfectly decodable frame from the
// *previous* HLS session. Wait for the new media before exposing the player.
export function watchNative(state,signal){
 const old=siteVideo(),src=old?.currentSrc;
 const life=new AbortController();
 let fresh=null,applied=null,seekingTo=null;
 const listener={capture:true,signal:life.signal};
 function onEvent(e){
   if(e.target!==siteVideo())return;
   const v=e.target;
   if(e.type==='loadedmetadata'){
     fresh=v;applied=null;
   }
   // Do not let the site's autoplay take over while the local frame is up.
   if(e.type==='play'&&!v.paused)v.pause();
 }
 for(const name of ['loadedmetadata','play'])document.addEventListener(name,onEvent,listener);
 function check(needsFresh){
   const v=siteVideo();
   if(!v)return false;
   if(needsFresh&&v===old&&v!==fresh&&v.currentSrc===src)return false;
   if(v.error)return true; // surface fnOS's own actionable error
   if(v.readyState<1||v.seeking)return false;
   if(v!==applied){
     applied=v;
     seekingTo=Number.isFinite(v.duration)?Math.min(state.at,Math.max(0,v.duration-.08)):state.at;
     if(Math.abs(v.currentTime-seekingTo)>.25){
       try{v.currentTime=seekingTo}catch{}
       return false;
     }
   }
   if(Math.abs(v.currentTime-seekingTo)>1.2)return false;
   return v.readyState>=(state.playing?3:2);
 }
 return {
   stop:()=>life.abort(),
   wait(needsFresh){
     return new Promise(resolve=>{
       const until=AbortSignal.any([signal,life.signal,AbortSignal.timeout(45000)]);
       let timer;
       const finish=()=>{clearInterval(timer);until.removeEventListener('abort',finish);life.abort();resolve()};
       const tick=()=>{if(until.aborted||check(needsFresh))finish()};
       if(until.aborted)return finish();
       until.addEventListener('abort',finish,{once:true});
       timer=setInterval(tick,65);
       tick();
     });
   }
 };
}
