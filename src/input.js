import {Input,CustomSource,MP4,MATROSKA,WEBM} from 'mediabunny';
import {identify,parseSubtitles} from './common.js';
import {MatroskaText} from './matroska.js';
import {readDoviContainer} from './vision.js';

export class Link {
 constructor(port,receive){
  this.port=port;
  this.requests=new Map();this.id=0;
  port.onmessage=e=>{
    const m=e.data||{};
    if(m.op==='meta'||m.op==='error'||m.op==='native'||m.op==='control')return receive(m);
    const r=this.requests.get(m.key);
    if(!r)return;
    clearTimeout(r.timer);
    this.requests.delete(m.key);
    if(m.error)r.reject(new Error(m.error));else r.resolve(m);
  };
 }
 ask(op,payload){
  return new Promise((resolve,reject)=>{
   const key=++this.id;
   const timer=setTimeout(()=>{this.requests.delete(key);reject(Error('读取超时，请检查连接并重试。'))},45000);
   this.requests.set(key,{resolve,reject,timer});
   this.port.postMessage({key,op,...payload});
  });
 }
 close(state={}){
  for(const q of this.requests.values()){
   clearTimeout(q.timer);q.reject(Error('已退出播放。'));
  }
  this.requests.clear();this.port.postMessage({op:'close',...state});this.port.close();
 }
}
const BLOCK=1024*1024;
export async function remoteFile(link,item){
 const init=await link.ask('open',{file:item.id});
 const read=async(start,end)=>new Uint8Array((await link.ask('read',{start,end,epoch:init.epoch})).data);
 return new MovieFile(new Uint8Array(init.data),init.total,read,item.dv);
}
// Use only a short header for missing stream metadata on alternate sources.
// Never read a second movie in full merely to construct the quality menu.
export async function probeHeader(link,item){
 const head=await link.ask('probe',{file:item.id});
 const file=new MovieFile(new Uint8Array(head.data),head.total,()=>Promise.reject(Error('缺少文件头信息。')),item.dv);
 try{
   const track=await file.input.getPrimaryVideoTrack();
   if(track){
     const width=await track.getCodedWidth(),height=await track.getCodedHeight(),codec=await track.getCodec();
     Object.assign(item,{width,height,codec,size:file.size});
   }
 }finally{file.close()}
}
export async function localFile(blob){
 const read=async(start,end)=>new Uint8Array(await blob.slice(start,end).arrayBuffer());
 return new MovieFile(await read(0,256*1024),blob.size,read,0);
}
export function readCaptions(data){
 let str=new TextDecoder().decode(data);
 if(str.includes('\uFFFD'))str=new TextDecoder('gb18030').decode(data);
 const cues=parseSubtitles(str);
 if(!cues.length)throw Error('没有读到文字字幕，请使用 SRT、VTT 或 ASS。');
 return cues;
}
export class MovieFile {
 constructor(head,size,range,dv){
   this.size=size;this.range=range;this.cache=new Map();
   this.dead=false;this.bytes=head.length;this.calls=1;
   this.format=identify(head);
   this.text=new MatroskaText(head);
   this.vision=readDoviContainer(head,this.format,dv);
   this.first=head;
   this.input=new Input({formats:[MATROSKA,WEBM,MP4],source:new CustomSource({
     getSize:()=>this.size,
     read:(a,b)=>this.read(a,b),
     dispose:()=>{this.dead=true;this.cache.clear()},
     maxCacheSize:6*BLOCK,prefetchProfile:'none',handleUnhandledError:e=>{if(!this.dead)this.lastError=e}
   })});
 }
 close(){this.dead=true;this.cache.clear();this.input.dispose()}
 async block(i){
   if(this.dead)throw Error('文件已关闭。');
   if(i===-1)return this.first;
   const key=this.first.length+i*BLOCK;
   let promise=this.cache.get(i);
   if(promise)this.cache.delete(i);
   else {
    const end=Math.min(this.size,key+BLOCK);
    promise=this.range(key,end).then(data=>{
      if(this.dead)throw Error('文件已关闭。');
      if(data.length!==end-key)throw Error('收到的片段不完整。');
      this.calls++;this.bytes+=data.length;
      this.text.feed(key,data);
      this.onBytes?.();
      return data;
    }).catch(err=>{this.cache.delete(i);throw err});
   }
   this.cache.set(i,promise);
   if(this.cache.size>24)this.cache.delete(this.cache.keys().next().value);
   return promise;
 }
 async read(a,b){
   if(a<0||b>this.size||a>=b||!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||b-a>64*BLOCK)
      throw Error('文件段大小异常，无法安全读取。');
   let pos=a,buf=null;
   while(pos<b){
     const i=pos<this.first.length?-1:Math.floor((pos-this.first.length)/BLOCK);
     const offset=i<0?pos:pos-this.first.length-i*BLOCK;
     const block=await this.block(i);
     const n=Math.min(block.length-offset,b-pos);
     if(n<=0)throw Error('文件段异常。');
     const view=block.subarray(offset,offset+n);
     if(pos===a && pos+n===b)return view;
     if(!buf)buf=new Uint8Array(b-a);
     buf.set(view,pos-a);
     pos+=n;
   }
   return buf;
 }
}
