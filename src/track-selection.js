import {matchTrack,NO_SUB} from './tracks.js';

// Lives only for the current player. Keep the last deliberate choice across
// changes of source, never a fallback selected by the decoder.
export class TrackSelection {
 constructor(catalog,notice){
   this.catalog=catalog;
   this.notice=notice;
   this.picks={};
 }
 bind(engine,file,external){
   const track=this.catalog;
   this.file=file?.id;
   this.audio=engine.audios.map(({index,name,lang,channels,codec,ok},i)=>({index,name,lang,channels,codec,ok,value:i}));
   this.subs=engine.file.text.tracks.map((s,i)=>({index:s.index,name:s.title,lang:s.lang,codec:s.codec,value:'m'+i}));
   for(const s of external||[])if(!s.media||s.media===this.file)
     this.subs.push({external:true,id:s.id,value:'r'+s.id});
   const missing=[];
   const find=key=>{
     const pref=this.picks[key];
     if(pref?.choice)return pref.choice;
     const id=key==='audio'?track?.audioId:track?.subId;
     if(!pref&&(!id||id===NO_SUB))return;
     const from=pref?.row||track?.[key].find(t=>t.id===id);
     const to=matchTrack(from,this[key],this.file===(pref?.file||track?.media));
     if(!to||to.ok===false){
       missing.push(key==='audio'?'音轨':'字幕');
       return;
     }
     return to.value;
   };
   const audio=find('audio'),subs=find('subs');
   if(audio!=null)engine.selected=audio;
   if(missing.length)this.notice('当前片源没有可确认的对应'+missing.join('和')+'，请在播放器中选择。');
   return subs||'off';
 }
 select(key,value){
   const row=this[key]?.find(t=>t.value===value);
   if(row)this.picks[key]={row,file:this.file};
   else if((key==='audio'&&value===-1)||(key==='subs'&&['off','file'].includes(value)))this.picks[key]={choice:value};
 }
 // Send only deliberate changes. Unsupported or failed local tracks never
 // clear a working native selection. Computer-only subtitles never leave.
 parameters(){
   const slots={};
   for(const key of ['audio','subs']){
     const p=this.picks[key];if(!p)continue;
     if(p.choice==='file'||p.choice===-1)continue;
     if(p.choice==='off'){slots.subs=-1;continue}
     const targets=this.catalog?.[key]||[];
     const matched=matchTrack(p.row,targets,this.catalog?.media===p.file);
     if(matched)slots[key]=targets.indexOf(matched);
     else slots.missing=true;
   }
   return slots;
 }
}
