export const isId = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{6,96}$/.test(v);
export const clamp = (n,min,max) => Math.min(max,Math.max(min,Number(n)||0));
export const delay = ms => new Promise(r=>setTimeout(r,ms));
// Both positions use the media timeline, including at non-default speeds.
// The end is already limited to contiguous packets, audio and end of file.
export function formatBufferTime(at,end){
 const ahead=end-at;
 return (Number.isFinite(ahead)&&ahead>0?ahead:0).toFixed(2)+' s';
}
export function getRoute(pathname,hash=''){
 const path=hash.startsWith('#/')?hash.slice(1).replace(/^\/v\//,'/').split('?')[0]:pathname.replace(/^\/v\//,'/');
 const m=path.match(/^\/(movie|tv\/episode|tv\/season|other|video)\/([^/]+)\/?$/);
 return m&&isId(m[2])?{kind:m[1],id:m[2]}:null;
}
const blocked = obj => obj && [false,0,'0'].includes(obj.can_play);
const dimension = n=>Number.isInteger(+n)&&n>0&&n<=65536?+n:0;
const list = v=>Array.isArray(v)?v:[];
const text = v=>typeof v==='string'?v.trim().slice(0,160):'';
export function normalizeInfo(info={},streams={},requestId){
 if(blocked(info)||blocked(info.item)) throw new Error('当前账号没有播放这部影片的权限。');
 const chosen=info.media_guid||info.mediaGuid;
 const files=[...list(streams.files||streams.file_streams)];
 if(!files.length&&isId(chosen))files.push({guid:chosen,file_name:'原片'});
 if(files.length&&files.every(blocked)) throw new Error('当前账号没有原片读取权限。');
 const rows=[], seen=new Set();
 const videos=list(streams.video_streams);
 for(const f of files){
   const id=f?.guid||f?.media_guid;
   if(!isId(id)||seen.has(id)||blocked(f)||isId(f.item_guid)&&f.item_guid!==requestId&&f.item_guid!==info.guid)continue;
   seen.add(id);
   const matches=videos.filter(v=>v?.media_guid===id&&!v.attached_pic);
   const video=matches.find(v=>v.guid===info.video_guid)||matches[0]||f.video_stream||list(f.video_streams)[0]||{};
   const dv=Number(video.dv_profile||video.dovi_profile||0);
   rows.push({id,name:text(f.file_name||f.name||f.title)||'版本 '+(rows.length+1),
     dv:dv>=4&&dv<=9?dv:0,codec:text(video.codec_name||f.video_codec).slice(0,18),
     width:dimension(video.width||video.coded_width||f.width),height:dimension(video.height||video.coded_height||f.height),
     bitrate:clamp(video.bit_rate||video.bitrate||f.bit_rate,0,1e10),size:clamp(f.size||f.file_size,0,Number.MAX_SAFE_INTEGER)});
 }
 if(!rows.length)throw new Error('没有获得可播放的原片。请刷新播放页后重试。');
 rows.sort((a,b)=>Number(b.id===chosen)-Number(a.id===chosen));
 const sub=list(streams.subtitle_streams).filter(s=>s&&[1,'1',true].includes(s.is_external??s.isExternal)&&
   !blocked(s)&&![1,'1',true].includes(s.disabled)&&![1,'1',true].includes(s.is_bitmap??s.isBitmap)&&isId(s.guid)&&
   /^(?:srt|subrip|webvtt|vtt|ass|ssa)$/i.test(s.format||s.codec_name||s.format_display)).slice(0,40)
   .map(s=>({id:s.guid,name:text(s.title||s.language||s.format)||'字幕',media:isId(s.media_guid??s.mediaGuid)?(s.media_guid??s.mediaGuid):null}));
 return {item:isId(info.guid)?info.guid:requestId,title:text(info.item?.title)||text(info.title)||'飞牛影视',
   files:rows.slice(0,30),resume:clamp(info.ts,0,30*86400),subtitles:sub};
}

export function validateRange(status,header,start,end,expectedSize){
 if(status===401||status===403)throw new Error('NAS 拒绝读取原片（HTTP '+status+'）。请确认已登录且账号有原片权限。');
 if(status===416)throw new Error('原文件大小可能已改变。请关闭播放器后重新打开。');
 if(status!==206)throw new Error('原片需要按段读取，服务器返回 HTTP '+status+'。已停止以免下载整片。');
 const m=/^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(header||'');
 const total=Number(m?.[3]);
 if(!m||!Number.isSafeInteger(total)||total<=start||+m[1]!==start||+m[2]!==Math.min(end,total)-1
        ||(expectedSize!==undefined&&expectedSize!==total)){
    throw new Error('NAS 返回的文件范围与请求不一致，已停止读取。');
 }
 return total;
}
export function identify(u8){
 const s=new TextDecoder().decode(u8.subarray(0,128)).trim();
 if(u8[0]===0x1a&&u8[1]===0x45&&u8[2]===0xdf&&u8[3]===0xa3)return 'MKV';
 if(['ftyp','moov','wide','free','mdat'].includes(String.fromCharCode(...u8.subarray(4,8))))return 'MP4';
 if(/^#EXTM3U|<MPD/i.test(s))throw new Error('收到的是流媒体播放列表，已停止。不使用 NAS 转码流。');
 if(/^[<{[]/.test(s))throw new Error('服务器返回了网页或接口信息，请重新登录飞牛并核对原片权限。');
 throw new Error('无法识别原文件。当前支持 MKV、MP4 和 WebM。');
}
export function clock(seconds=0){
 const n=Math.floor(Math.max(0,Number.isFinite(seconds)?seconds:0));
 const pad=v=>String(v).padStart(2,'0');
 return (n>=3600?Math.floor(n/3600)+':':'')+pad(Math.floor(n/60)%60)+':'+pad(n%60);
}
export function formatBytes(n){
 if(n>=2**30)return (n/2**30).toFixed(2)+' GiB';
 if(n>=2**20)return (n/2**20).toFixed(1)+' MiB';
 return Math.ceil(n/1024)+' KiB';
}
export const plainSubtitle = v=>v.replace(/\{\\[^}]*\}/g,'').replace(/<[^>]{1,100}>/g,'').replace(/\\[Nn]/g,'\n').replace(/\\h/g,' ').trim().slice(0,800);
const sec = v=>v.trim().replace(',','.').split(':').reduce((n,v)=>n*60+Number(v),0);
export function parseSubtitles(source){
 const raw=source.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
 const result=[];
 if(/^Dialogue\s*:/mi.test(raw)) {
    for(const l of raw.split('\n')){
     if(!/^Dialogue\s*:/i.test(l))continue;
     const parts=l.split(',');
     if(parts.length>=10)result.push({from:sec(parts[1]),to:sec(parts[2]),text:plainSubtitle(parts.slice(9).join(','))});
    }
 } else {
    for(const p of raw.split(/\n[ \t]*\n/)){
     const m=/(?:^|\n)\s*([\d:.,]+)\s+-->\s+([\d:.,]+)[^\n]*\n([\s\S]+)/.exec(p);
     if(m)result.push({from:sec(m[1]),to:sec(m[2]),text:plainSubtitle(m[3])});
    }
 }
 return result.filter(c=>c.text&&c.from>=0&&c.to>c.from&&Number.isFinite(c.to)).sort((a,b)=>a.from-b.from);
}
export function activeCue(cues,t){
 if(!cues.length)return '';
 let a=0,b=cues.length;
 while(a<b){const mid=(a+b)>>>1;if(cues[mid].from<=t)a=mid+1;else b=mid}
 const lines=[];
 for(let i=a-1;i>=Math.max(0,a-6);i--)if(cues[i].to>t)lines.unshift(cues[i].text);
 return lines.slice(-3).join('\n');
}
