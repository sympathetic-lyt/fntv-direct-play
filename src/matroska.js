// Text-only Matroska side reader. It visits EBML element boundaries in chunks
// already fetched by the demuxer. It never scans the NAS to find captions.
import {plainSubtitle} from './common.js';
const dec=new TextDecoder();
function vint(b,p,id=false){
 const first=b[p]; if(!first)return;
 const n=Math.clz32(first)-23;
 if(n>8||p+n>b.length||(id&&n>4))return;
 let value=id?first:(first & (255>>n));
 for(let i=1;i<n;i++)value=value*256+b[p+i];
 return {value,next:p+n};
}
function element(b,p){
 const id=vint(b,p,true);if(!id)return;
 const n=vint(b,id.next);if(!n)return;
 return {id:id.value,pos:n.next,end:n.next+n.value};
}
function* walk(b,p,end=b.length){
 while(p<end){
   const v=element(b,p);
   if(!v||v.end>end)break;
   yield v;p=v.end;
 }
}
function number(b,v){
 let x=0;if(v.end-v.pos>7)return 0;
 for(let p=v.pos;p<v.end;p++)x=x*256+b[p];
 return x;
}
const string=(b,v)=>dec.decode(b.subarray(v.pos,Math.min(v.end,v.pos+160))).replace(/\0/g,'');
export class MatroskaText{
 constructor(b){
   this.step=.001;this.tracks=[];this.audioIndices=[];this.anchor=0;this.tail=null;this.lastEnd=0;this.cursors=new Map();
   if(b[0]!==0x1a)return;
   try{
    const hdr=element(b,0),seg=element(b,hdr.end);
    if(seg.id!==0x18538067)return;
    for(const v of walk(b,seg.pos)){
      if(v.id===0x1549a966)for(const c of walk(b,v.pos,v.end)){
        if(c.id===0x2ad7b1)this.step=number(b,c)*1e-9;
      }
      if(v.id!==0x1654ae6b)continue;
      let stream=0;
      for(const t of walk(b,v.pos,v.end)){
        if(t.id!==0xae)continue;
        const f={index:stream++};
        for(const a of walk(b,t.pos,t.end)){
          if(a.id===0xd7)f.id=number(b,a);
          if(a.id===0x83)f.type=number(b,a);
          if(a.id===0x86)f.codec=string(b,a);
          if(a.id===0x22b59c||a.id===0x22b59d)f.lang=string(b,a);
          if(a.id===0x536e)f.title=string(b,a);
        }
        if(f.type===2)this.audioIndices.push(f.index);
        if(f.type===17&&f.id&&/^S_TEXT\/(?:UTF8|SSA|ASS|WEBVTT)$/.test(f.codec)&&this.tracks.length<24){
          f.cues=[];f.seen=new Set();this.tracks.push(f);
        }
      }
      this.anchor=v.end;
      break;
    }
    this.feed(0,b);
   }catch{this.tracks=[]}
 }
 feed(offset,u){
   if(!this.tracks.length)return;
   try {
    // Cues at the end of a large MKV often arrive between consecutive chunks.
    // Keep independent parser positions per boundary instead of losing the block
    // which started in the first 256 KiB.
    const cursor=this.cursors.get(offset);
    this.next=cursor?.next;this.tail=cursor?.tail;this.cluster=cursor?.cluster;
    this.lastEnd=this.expected=offset;
    let b=u,base=offset;
    if(this.tail&&this.lastEnd===offset){
     b=new Uint8Array(this.tail.length+u.length);
     b.set(this.tail);b.set(u,this.tail.length);base-=this.tail.length;
    }
    this.tail=null;this.lastEnd=offset+u.length;
    let p=this.next!=null&&this.next>=base?this.next-base:-1;
    if(this.next==null||offset!==this.expected){
       this.cluster=null;p=offset===0?this.anchor:-1;
    }
    this.expected=this.lastEnd;
    if(p<0)p=this.find(b);
    while(p>=0 && p<b.length){
     const v=element(b,p);
     if(!v){if(p<b.length-14){p=this.find(b,p+1);continue}break}
     if(v.id===0x1f43b675){this.cluster=null;p=v.pos;continue}
     if((v.id===0xe7||v.id===0xa0||v.id===0xa3)&&v.end>b.length&&v.end-p<65536)break;
     if(v.id===0xe7&&v.end<=b.length)this.cluster=number(b,v);
     if(this.cluster!=null&&v.end<=b.length){
      if(v.id===0xa0) {
        let block,ms=0;
        for(const a of walk(b,v.pos,v.end)){
          if(a.id===0xa1)block=a;
          if(a.id===0x9b)ms=number(b,a);
        }
        if(block)this.cue(b,block,ms);
      }
      if(v.id===0xa3)this.cue(b,v,0);
     }
     p=v.end;
    }
    this.next=p<0?null:base+p;
    if(p>=0&&p<b.length&&b.length-p<65536)this.tail=b.slice(p);
    this.cursors.set(this.lastEnd,{next:this.next,tail:this.tail,cluster:this.cluster});
    if(this.cursors.size>40)this.cursors.delete(this.cursors.keys().next().value);
   } catch {this.next=null;this.tail=null}
 }
 find(b,start=0){
   let p=start;
   while((p=b.indexOf(31,p))>=0){
     if(b[p+1]===67&&b[p+2]===182&&b[p+3]===117)return p;
     p++;
   }
   return -1;
 }
 cue(b,v,ms){
   const id=vint(b,v.pos);if(!id||id.next+3>=v.end||v.end-v.pos>50000)return;
   const t=this.tracks.find(t=>t.id===id.value);
   if(!t||t.cues.length>=25000)return;
   const off=(b[id.next]*256+b[id.next+1])<<16>>16;
   const from=(this.cluster+off)*this.step, to=from+(ms?ms*this.step:3);
   if(!(to>from))return;
   let text=dec.decode(b.subarray(id.next+3,v.end));
   if(/ASS|SSA/.test(t.codec))text=text.split(',').slice(8).join(',');
   text=plainSubtitle(text);
   const key=from+'|'+text;
   if(!text||t.seen.has(key))return;
   t.seen.add(key);
   const c={from,to,text};t.cues.push(c);
   if(t.cues.length>1&&t.cues.at(-2).from>from)t.cues.sort((a,b)=>a.from-b.from);
 }
}
