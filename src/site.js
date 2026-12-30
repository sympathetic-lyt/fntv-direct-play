import {getRoute,isId,clamp} from './common.js';

export const currentItem=()=>{
 const r=getRoute(location.pathname,location.hash);
 return r?.kind==='video'?r.id:'';
};
export function currentMedia(){
 const id=new URL(location.href).searchParams.get('media_guid');
 return isId(id)?id:'';
}
export const playerRoot='.trim-mc__video-player--root';
export function siteVideo(){
 return document.querySelector(playerRoot+' .xgplayer video')||
        document.querySelector(playerRoot+' video')||document.querySelector('.xgplayer video');
}
export function prefersLocal(){
 try{return localStorage.getItem('fn-direct:mode-v2')==='local'}catch{return false}
}
export function setMode(local){
 try{localStorage.setItem('fn-direct:mode-v2',local?'local':'native')}catch{}
}
export function position(s={}){
 return {at:clamp(s.at,0,30*86400),playing:s.playing===true,
   rate:clamp(s.rate||1,.5,2),muted:s.muted===true,volume:clamp(s.volume??.78,0,1)};
}
