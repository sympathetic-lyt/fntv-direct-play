import {outgoing} from './tracks.js';
import {delay} from './common.js';

// Only available on the verified player build. The two fnOS controls read
// their own per-tab selections on mount. Changing the playback arguments
// alone leaves the old menu highlighted and cannot re-enable a hidden track.
export function trackUI(lib){
 const {at:created,lr:audio,Vt:captions}=lib;
 if([created,audio?.get,audio?.set,audio?.clear,captions?.get,captions?.set,captions?.del].some(fn=>typeof fn!=='function'))return;
 return {created,audio,captions};
}

async function until(valid,ready){
 const stop=performance.now()+650;
 while(valid()){
   if(ready())return true;
   if(performance.now()>stop)return false;
   await delay(12);
 }
 return false;
}

export async function prepareNativeTracks(ui,p,catalog,selection,valid){
 const changed=outgoing(catalog,selection);
 const fields={},result={fields,missing:!!selection?.missing};
 if(!changed.audio&&!changed.subs)return result;
 if(!ui||!valid()||!p?.root?.isConnected||p.config?.mediaConfig?.media_guid!==catalog?.media)
   return {...result,missing:true};
 const controls=[];
 const attach=(key,name,method,store)=>{
   const track=changed[key];
   if(!track)return;
   const instance=p.plugins?.[name.toLowerCase()];
   if(!instance?.root?.firstElementChild||!p.root.contains(instance.root)||typeof instance[method]!=='function'){
     result.missing=true;return;
   }
   const field=key==='audio'?'audio_guid':'subtitle_guid';
   try{controls.push({name,instance,store,track,method,field,previous:store.get(),old:p.config.mediaConfig[field]})}
   catch{result.missing=true}
 };
 attach('audio','SettingsPlugin','setAudioGuid',ui.audio);
 attach('subs','SubtitlePlugin','setSubtitleGuid',ui.captions);
 if(!controls.length)return result;
 const live=()=>valid()&&p.root.isConnected&&p.config?.mediaConfig?.media_guid===catalog.media;
 const mount=(item,pluginInstance)=>ui.created({pluginName:item.name,pluginInstance});
 const restore=item=>{
   const {previous,store}=item;
   if(previous)store.set(previous);
   else if(store===ui.audio)store.clear();else store.del();
 };
 try{
   for(const item of controls)mount(item,null);
   if(!await until(live,()=>controls.every(item=>!item.instance.root.firstElementChild)))throw Error();
   for(const {track,store,field} of controls){
     const value={[field]:track.id};
     if(store===ui.audio&&track.index!=null)value.audio_index=track.index;
     store.set(value);
     if(store.get()?.[field]!==track.id)throw Error();
   }
   for(const item of controls)mount(item,item.instance);
   if(!await until(live,()=>controls.every(item=>item.instance.root.firstElementChild)))throw Error();
   // Allow the player's subtitle-enabled effect to run before it builds
   // the one new playback request. Do not start another NAS session here.
   await delay(0);
   if(!live())throw Error();
   for(const item of controls){
     const {instance,method,track,field,store}=item;
     if(store===ui.captions&&store.get()?.subtitle_guid===track.id)restore(item);
     instance[method](track.id);
     fields[field]=track.id;
   }
   return result;
 }catch{
   for(const item of controls){
     try{if(item.store.get()?.[item.field]===item.track.id)restore(item)}catch{}
     if(live()){
       try{
         if(item.instance[item.field]===item.track.id||p.config.mediaConfig[item.field]===item.track.id)
           item.instance[item.method](item.old);
       }catch{}
       try{mount(item,item.instance)}catch{}
     }
   }
   return {fields:{},missing:true};
 }
}
