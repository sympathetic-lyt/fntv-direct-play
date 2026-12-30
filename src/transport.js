import {isId, validateRange, identify} from './common.js';
import {webPage} from './origin.js';
let authorizedOrigin='';
export function grantReads(server) {
  authorizedOrigin = server && webPage(location.href) === server ? server : '';
}
const KiB=1024;
export const FIRST=256*KiB, CHUNK=1024*KiB;
export function requestSite(signal,op,state){
 if(signal.aborted)return Promise.reject(Error('播放已取消。'));
 const tag=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
 return new Promise((resolve,reject)=>{
   const event='fn-direct:result:'+tag;
   const finish=(err,val)=>{
     clearTimeout(timer);
     document.removeEventListener(event,onResult);
     signal.removeEventListener('abort',cancel);
     if(err)reject(err);else resolve(val);
   };
   const cancel=()=>finish(new Error('播放已取消。'));
   const timer=setTimeout(()=>finish(new Error('飞牛响应超时，请刷新播放页后再试。')),op==='restore'?50000:20000);
   const onResult=e=>{
     let msg;
     try {
       if(typeof e.detail!=='string'||e.detail.length>(op==='read'?131072:65536))throw Error();
       msg=JSON.parse(e.detail);
     } catch {return}
     if(msg?.error)return finish(new Error(String(msg.error).slice(0,100)));
     if(op!=='read')return finish(null,msg);
     const m=msg?.meta;
     if(m?.tracks&&(!isId(m.tracks.media)||['audio','subs'].some(k=>{
       const rows=m.tracks[k];
       return !Array.isArray(rows)||rows.length>64||rows.some(t=>!isId(t?.id));
     })))return finish(new Error('轨道信息格式有误，请刷新网页。'));
     if(!m||!isId(m.item)||!Array.isArray(m.files)||!m.files.length||m.files.length>30||m.files.some(f=>!isId(f?.id))
       ||!Array.isArray(m.subtitles)||m.subtitles.some(s=>!isId(s?.id)))return finish(new Error('影片信息格式有误，请刷新网页。'));
     finish(null,m);
   };
   signal.addEventListener('abort',cancel,{once:true});
   document.addEventListener(event,onResult);
   document.dispatchEvent(new CustomEvent('fn-direct:'+op,{detail:JSON.stringify({tag,state})}));
 });
}

// The user has already logged into the NAS. Restrict access to the two file
// routes below and reject redirects. No full URLs, cookies or tokens leave here.
async function localFile(id,kind,signal,range){
 if(!authorizedOrigin||webPage(location.href)!==authorizedOrigin||!isId(id))
   throw Error('站点或媒体编号不匹配。');
 const path=kind==='media'?'/v/api/v1/media/range/':'/v/api/v1/subtitle/dl/';
 const headers=new Headers();
 if(range)headers.set('Range',range);
 const token=document.cookie.match(/(?:^|;\s*)Trim-MC-token=([^;]+)/)?.[1];
 if(token && token.length<4096) {
   try{ headers.set('Authorization',decodeURIComponent(token)); }catch{}
 }
 try{
   return await fetch(location.origin+path+id,{method:'GET',headers,credentials:'same-origin',mode:'same-origin',
     redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal});
 }catch(e){
   if(signal.aborted)throw Error('读取已取消或超时，请检查与 NAS 的连接。');
   throw Error('无法读取 NAS 原片。请检查网络。跨站跳转的网盘资源不在支持范围内。');
 }
}
export async function limitedBody(resp,max){
 const size=Number(resp.headers.get('Content-Length'));
 if(size>max){await resp.body?.cancel();throw Error('原片分段体积异常。')}
 const reader=resp.body?.getReader();
 if(!reader)throw Error('服务器没有返回文件内容。');
 const data=new Uint8Array(max);
 let n=0;
 try{
   for(;;){
     const {done,value}=await reader.read();
     if(done) break;
     if(n+value.length>max)throw Error('收到的数据超出请求范围。');
     data.set(value,n);n+=value.length;
   }
 }catch(err){await reader.cancel().catch(()=>{});throw err}
 return n===max?data:data.slice(0,n);
}
export class SiteFile {
 constructor(id,parent){
   this.id=id;
   this.abort=new AbortController();
   this.signal=AbortSignal.any([parent,this.abort.signal]);
   this.total=undefined; this.etag=null; this.requests=0;this.bytes=0;
 }
 close(){this.abort.abort()}
 async read(start,end){
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=end||end-start>CHUNK
     ||(this.total!=null&&end>this.total))throw Error('读取范围不合法。');
   const signal=AbortSignal.any([this.signal,AbortSignal.timeout(40000)]);
   const r=await localFile(this.id,'media',signal,'bytes='+start+'-'+(end-1));
   let total;
   try {
     total=validateRange(r.status,r.headers.get('Content-Range'),start,end,this.total);
     if(/(?:mpegurl|dash\+xml|application\/json|text\/html)/i.test(r.headers.get('Content-Type')||''))
       throw Error('接口没有返回原始视频文件，已阻止播放。');
     const tag=r.headers.get('ETag');
     if(this.etag&&tag&&this.etag!==tag)throw Error('文件在播放期间发生变化，请重新打开。');
     if(tag)this.etag=tag;
   }catch(err){await r.body?.cancel().catch(()=>{});throw err}
   const len=Math.min(end,total)-start;
   const bytes=await limitedBody(r,len);
   if(bytes.length!==len)throw Error('NAS 返回的分段不完整，请重试。');
   if(!start)this.format=identify(bytes);
   this.total=total; this.bytes+=len;this.requests++;
   return bytes;
 }
}
export function connectFrame(port,signal,{start,onClose,onReady,onView}){
 let meta=null,file=null,epoch=0,inFlight=0;
 function send(msg,buffer){if(!signal.aborted)port.postMessage(msg,buffer?[buffer]:[])}
 const info=requestSite(signal,'read');
 info.then(m=>{
   meta=m;
   if(!start.automatic&&m.snapshot)Object.assign(start,m.snapshot);
   send({op:'meta',meta:{...meta,start}});
 },e=>send({op:'error',error:e.message,automatic:start.automatic}));
 port.onmessage=async e=>{
   const m=e.data;
   if(!m||signal.aborted)return;
   if(m.op==='close'){onClose(m);return}
   if(m.op==='view'){onView?.(m);return}
   if(!meta||!Number.isSafeInteger(m.key))return;
   const reply=(fields,buffer)=>send({key:m.key,...fields},buffer);
   try{
    if(m.op==='ready'){
      if(!file||!file.total)throw Error('尚未读取原片。');
      const state=await onReady(m.state);
      reply(state);
    } else if(m.op==='probe'){
      if(!meta.files.some(f=>f.id===m.file))throw Error('影片没有这个版本。');
      const probe=new SiteFile(m.file,signal);
      try{
        const data=await probe.read(0,FIRST);
        reply({data:data.buffer,total:probe.total},data.buffer);
      }finally{probe.close()}
    } else if(m.op==='open'){
      if(!meta.files.some(f=>f.id===m.file))throw Error('影片没有这个版本。');
      file?.close();
      const selected=file=new SiteFile(m.file,signal);
      const current=++epoch;
      const p=await selected.read(0,FIRST);
      if(selected!==file)throw Error('原片已切换。');
      reply({epoch:current,total:file.total,format:file.format,data:p.buffer},p.buffer);
    } else if(m.op==='read'){
      if(m.epoch!==epoch||!file||inFlight>=8)throw Error('分段请求已过期。');
      inFlight++;
      try{
        const data=await file.read(m.start,m.end);
        reply({data:data.buffer},data.buffer);
      }finally{inFlight--}
    } else if(m.op==='subtitle'){
      if(!meta.subtitles.some(s=>s.id===m.id))throw Error('未找到该字幕。');
      const r=await localFile(m.id,'subtitle',AbortSignal.any([signal,AbortSignal.timeout(15000)]));
      if(!r.ok){await r.body?.cancel();throw Error('飞牛无法提供该字幕。')}
      const data=await limitedBody(r,4*1024*KiB);
      reply({data:data.buffer},data.buffer);
    }
   } catch(err){reply({error:err?.message||'分段请求失败。'})}
 };
 signal.addEventListener('abort',()=>{file?.close();port.close()},{once:true});
}
