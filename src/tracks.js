import {isId} from './common.js';

export const NO_SUB='_no_display_';
const text=v=>typeof v==='string'?v.trim().slice(0,86):'';
const simple=v=>text(v).normalize('NFKC').toLowerCase().replace(/[\s._-]+/g,'');
const flag=v=>v===true||v===1||v==='1';
const langs=new Map([
 ['zh','zh zho chi chs cht cmn zhhans zhhant zhcn zhtw chinese mandarin 中文 汉语 国语 普通话 简体中文 繁体中文'],
 ['yue','yue zhhk cantonese 粤语 廣東話 广东话'],['en','en eng enus engb english 英文 英语'],
 ['ja','ja jpn japanese 日语 日文'],['ko','ko kor korean 韩语 韩文'],
 ['fr','fr fre fra french 法语'],['es','es spa spanish 西班牙语'],['de','de ger deu german 德语'],
 ['ru','ru rus russian 俄语'],['it','it ita italian 意大利语'],['pt','pt por portuguese 葡萄牙语'],
 ['','und unknown 未知 未定义 zxx mul']
].flatMap(([code,names])=>names.split(' ').map(n=>[n,code])));
const lang=v=>langs.get(simple(v))??simple(v);
const labels=new Map([['zh','中文'],['en','英语'],['ja','日语'],['ko','韩语'],['yue','粤语'],
 ['fr','法语'],['de','德语'],['es','西班牙语'],['ru','俄语'],['it','意大利语'],['pt','葡萄牙语']]);
export const languageLabel=v=>labels.get(lang(v))||(lang(v)?text(v):'');
const aliases={subrip:'srt','stext/utf8':'srt',utf8:'srt',webvtt:'vtt','stext/webvtt':'vtt',
   'stext/ass':'ass','stext/ssa':'ssa',ec3:'eac3',mp4a:'aac'};
const codec=v=>{
 const c=simple(v);
 return Object.hasOwn(aliases,c)?aliases[c]:c;
};
const streamIndex=v=>(Number.isInteger(v)||typeof v==='string'&&/^\d{1,5}$/.test(v))&&+v>=0&&+v<65536?+v:null;
const titleOf=v=>simple(v).replace(/[\[\]【】()]+/g,'');
function role(t){
 const name=simple(t.name);
 return [
   /commentary|解说|評論|评论|导评|導評/.test(name)||t.comment?'comment':'',
   /descriptive|audiodescription|口述|视障/.test(name)?'description':'',
   /forced|强制/.test(name)||t.forced?'forced':'',
   /听障|聽障|sdh/.test(name)||t.sdh?'sdh':'',
   /简体|簡體|chs|hans/.test(name+simple(t.lang))?'chs':'',
   /繁体|繁體|cht|hant/.test(name+simple(t.lang))?'cht':''
 ].join('/');
}
const compatible=(s,t)=>!lang(s.lang)||!lang(t.lang)||lang(s.lang)===lang(t.lang);
const sameFormat=(s,t)=>(!s.codec||!t.codec||codec(s.codec)===codec(t.codec))&&
  (!s.channels||!t.channels||s.channels===t.channels);

// A file's absolute stream index is independent of the native menu's sort
// order. Never interpret it as an index into another encode of the same film.
export function matchTrack(want,rows,sameFile){
 if(!want)return null;
 const unique=list=>list.length===1?list[0]:null;
 if(want.id){
   const exact=unique(rows.filter(t=>t.id===want.id));
   if(exact)return exact;
 }
 if(want.external)return null;
 const candidates=rows.filter(t=>!t.external&&compatible(want,t));
 if(sameFile&&streamIndex(want.index)!=null){
   // Different tracks may be assigned the same index by different demuxers.
   // Do not use the index if both titles identify conflicting editions.
   const indexed=candidates.filter(t=>streamIndex(t.index)===+want.index&&sameFormat(want,t)&&
     (!titleOf(want.name)||!titleOf(t.name)||role(want)===role(t)));
   const chosen=unique(indexed);
   if(chosen)return chosen;
 }
 const viable=candidates.filter(t=>role(want)===role(t)&&(!sameFile||sameFormat(want,t)));
 const title=titleOf(want.name);
 if(title){
   const named=viable.filter(t=>titleOf(t.name)===title);
   if(named.length)return unique(named);
 }
 const language=lang(want.lang);
 if(!language)return null;
 const same=viable.filter(t=>language===lang(t.lang));
 if(same.length!==1||title&&titleOf(same[0].name))return null;
 return same[0];
}

export function trackCatalog(media,config,info,streams){
 const selected=(key)=>{
   const raw=config?.[key]??(media===info.media_guid||!info.media_guid?info[key]:undefined);
   return isId(raw)?raw:null;
 };
 const audioId=selected('audio_guid'),subId=selected('subtitle_guid');
 const one=streams.file_stream?.guid===media||(streams.files||streams.file_streams)?.length===1;
 function rows(list,sub){
   const result=[],seen=new Set();
   for(const row of Array.isArray(list)?list:[]){
     const id=row?.guid,owner=row?.media_guid??row?.mediaGuid;
     if(!isId(id)||id===NO_SUB||seen.has(id)||flag(row.disabled)||[0,false,'0'].includes(row.can_play))continue;
     const external=sub&&flag(row.is_external??row.isExternal);
     if(owner?owner!==media:!one&&!external&&id!==(sub?subId:audioId))continue;
     if(sub&&(flag(row.is_bitmap??row.isBitmap)||row.url&&!external))continue;
     const format=codec(row.codec_name||row.format||row.format_display);
     if(sub&&format&&!['srt','ass','ssa','vtt'].includes(format))continue;
     seen.add(id);
     result.push({id,index:streamIndex(row.index),name:text(row.title||row.name),
       lang:text(row.language||row.lang).slice(0,24),codec:format.slice(0,24),
       channels:sub?0:streamIndex(row.channels)||0,external,
       forced:flag(row.forced??row.is_forced),sdh:flag(row.hearing_impaired),comment:flag(row.comment)});
     if(result.length>=64)break;
   }
   return result;
 }
 return {media,audioId,subId,audio:rows(streams.audio_streams,false),subs:rows(streams.subtitle_streams,true)};
}

// Some releases list files and their tracks separately. Only the active,
// already permitted file can supply missing track metadata.
export async function resolveCatalog(media,config,info,streams,cached,load){
 const catalog=trackCatalog(media,config,info,streams);
 const absent=(rows,id)=>id&&id!==NO_SUB&&!rows.some(t=>t.id===id);
 const unowned=list=>Array.isArray(list)&&list.some(t=>t&&!t.media_guid&&!t.mediaGuid);
 const grouped=(streams.files||streams.file_streams)?.length>1&&streams.file_stream?.guid!==media&&
   (unowned(streams.audio_streams)||unowned(streams.subtitle_streams));
 if(!grouped&&catalog.audio.length&&Array.isArray(streams.subtitle_streams)&&
   !absent(catalog.audio,catalog.audioId)&&!absent(catalog.subs,catalog.subId))return {catalog};
 const usable=data=>data?.file_stream?.guid===media&&![false,0,'0'].includes(data.file_stream.can_play)&&
   (Array.isArray(data.audio_streams)||Array.isArray(data.subtitle_streams));
 let extra=cached;
 if(!usable(extra)&&typeof load==='function'){
   let timer;
   try{
     const res=await Promise.race([load(media),new Promise(resolve=>{timer=setTimeout(resolve,1200)})]);
     if(res?.code===0)extra=res.data;
   }catch{/* Keep the permitted list if the optional metadata is unavailable. */}
   finally{clearTimeout(timer)}
 }
 if(!usable(extra))return {catalog};
 // A stale entry in navigation state must not undo a current denial.
 const allowed=key=>{
   const rows=Array.isArray(streams[key])?streams[key]:[];
   const denied=new Set(rows.filter(t=>t&&(flag(t.disabled)||[0,false,'0'].includes(t.can_play)||
     flag(t.is_bitmap??t.isBitmap))).map(t=>t.guid));
   if(Array.isArray(extra[key]))return extra[key].filter(t=>t&&!denied.has(t.guid)&&
     (t.media_guid??t.mediaGuid??media)===media);
 };
 const detail={file_stream:extra.file_stream,audio_streams:allowed('audio_streams'),subtitle_streams:allowed('subtitle_streams')};
 const exact=trackCatalog(media,config,info,detail);
 if(exact.audio.length)catalog.audio=exact.audio;
 if(exact.subs.length)catalog.subs=exact.subs;
 return {catalog,extra:detail};
}

// Only a bounded slot in the current page's own catalog can leave the frame.
// No track URL, uploaded file, arbitrary media ID, or subtitle text is forwarded.
export function outgoing(catalog,selection){
 const picks={};
 if(!catalog||!selection)return picks;
 for(const key of ['audio','subs']){
   const slot=selection[key];
   if(key==='subs'&&slot===-1){if(catalog.subId!==NO_SUB)picks.subs={id:NO_SUB};continue}
   if(!Number.isInteger(slot)||slot<0||slot>=catalog[key].length)continue;
   const track=catalog[key][slot];
   if(track.id!==(key==='audio'?catalog.audioId:catalog.subId))picks[key]=track;
 }
 return picks;
}
