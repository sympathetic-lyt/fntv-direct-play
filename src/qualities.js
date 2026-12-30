import {formatBytes} from './common.js';

// A cropped 3840 × 1744 master is still a 4K source. Match the long edge
// before using the height. Never infer a resolution from a file name.
export function resolution({width:w=0,height:h=0}){
 if(w&&h&&h>w)[w,h]=[h,w];
 if(w>=7500||h===4320)return '8K';
 if(w>=3700||h===2160)return '4K';
 if(w===2560||h===1440)return '1440p';
 if(w===1920||w===2048||h===1080||h===1088)return '1080p';
 if(w===1280||h===720)return '720p';
 if(h)return h+'p';
 return ({960:'540p',854:'480p',640:'360p'})[w]||'';
}
export function descriptions(files){
 const rows=files.map((file,index)=>{
   const res=resolution(file);
   const {name,width,height,bitrate,size}=file;
   const pixels=width&&height?width+' × '+height:'';
   const codec=({AVC:'H.264',H264:'H.264',H265:'HEVC'})[file.codec?.toUpperCase()]||file.codec?.toUpperCase()||'';
   const mbps=bitrate>=10000?(bitrate/1e6).toFixed(bitrate>=1e7?0:1).replace(/\.0$/,'')+' Mbps':'';
   const space=size?formatBytes(size):'';
   const detail=[codec,mbps||space||pixels].filter(Boolean).join(' · ');
   return {file,label:res||name,detail,space,tooltip:[name,pixels,codec,mbps,space].filter(Boolean).join(' · '),
     score:Math.max(width||0,(height||0)*16/9),index};
 }).sort((a,b)=>b.score-a.score||a.index-b.index);
 for(const row of rows){
   const same=rows.filter(other=>other.label===row.label);
   if(same.length>1){
     if(row.space&&!row.detail.includes(row.space))row.detail=[row.detail,row.space].filter(Boolean).join(' · ');
     row.caption=row.file.name;
     if(same.filter(r=>r.file.name===row.caption).length>1)row.caption='版本 '+(same.indexOf(row)+1)+' · '+row.caption;
   }
 }
 return rows;
}

export function preferredFile(files,{exact,quality,active}={}){
 return files.find(f=>f.id===exact)||
   (quality&&files.find(f=>resolution(f)===quality))||
   files.find(f=>f.id===active)||files[0];
}

async function key(s){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
 return Array.from(new Uint8Array(hash).slice(0,12),x=>x.toString(16).padStart(2,'0')).join('');
}
export const fileKey=key;
const prefs=scope=>'fn-direct:quality-v3:'+scope;
function preferences(scope){
 try{
   const data=JSON.parse(localStorage.getItem(prefs(scope))??localStorage.getItem('fn-direct:quality-v2'));
   if(data?.scope===scope&&Array.isArray(data?.items))return data;
 }catch{}
 return {items:[]};
}
// Store only opaque IDs and the last source resolution, never a film title,
// a file name, its URL, or anything that grants access to the NAS.
export async function selectOriginal(meta,server=''){
 const state=preferences(await key(server)), item=await key(meta.item);
 const last=state.items.find(row=>row?.[0]===item);
 if(last)for(const f of meta.files)if(await key(f.id)===last[1])return f;
 return preferredFile(meta.files,{quality:state.quality,active:meta.active});
}
export async function rememberOriginal(meta,file,server=''){
 const [item,id]=await Promise.all([key(meta.item),key(file.id)]);
 const scope=await key(server);
 const {items}=preferences(scope);
 try{localStorage.setItem(prefs(scope),JSON.stringify({scope,quality:resolution(file),items:[[item,id],...items.filter(r=>r?.[0]!==item).slice(0,119)]}))}catch{}
}
