// Container and HEVC side-data reader. Only plain, non-encrypted input is used.
// dvhe/dvh1 sample descriptions carry a HEVC base layer; normalize the local
// copy of that sample entry only. Media bytes on the NAS are never changed.
function match(b,p,s){
 for(let k=0;k<s.length;k++)if(b[p+k]!==s.charCodeAt(k))return false;
 return true;
}
const uint=(b,p,n)=>{let v=0;for(let k=0;k<n;k++)v=256*v+b[p+k];return v};
export function readDoviContainer(b,format,dv=0){
 const r={profile:dv||0,compat:0};
 let entry=-1;
 for(let i=0;i+12<b.length;i++){
   if(b[i]!==100)continue;
   if(format==='MP4'&&(match(b,i,'dvhe')||match(b,i,'dvh1'))&&i>=4&&uint(b,i-4,4)>=86&&uint(b,i-4,4)<65536
       &&match(b,i+4,'\0\0\0\0\0\0')&&i>=16&&match(b,i-16,'stsd'))entry=i;
   if(!match(b,i,'dvcC')&&!match(b,i,'dvvC')&&!match(b,i,'dvwC'))continue;
   let p=i+4;
   if(format==='MKV'){
     const until=Math.min(b.length-8,i+256);
     while(p<until&&!(b[p]===65&&b[p+1]===237))p++;
     if(p>=until)continue;
     p+=2;
     const bytes=Math.clz32(b[p])-23;
     if(bytes<1||bytes>4)continue;
     p+=bytes;
   }else if(i<4||uint(b,i-4,4)<12||uint(b,i-4,4)>256)continue;
   if(b[p]!==1)continue;
   const profile=b[p+2]>>1;
   if(profile!==5&&profile!==7&&profile!==8&&profile!==9)continue;
   r.profile=profile;r.compat=b[p+4]>>4;
   if(entry>=0&&i>entry&&i<entry+uint(b,entry-4,4)){
     b.set(new TextEncoder().encode(match(b,entry,'dvhe')?'hev1':'hvc1'),entry);
   }
   break;
 }
 return r;
}
class Bits {
 constructor(nal){
   this.b=new Uint8Array(nal.length);this.p=0;
   let out=0,zeros=0;
   for(let i=3;i<nal.length;i++){
     if(zeros>=2&&nal[i]===3){zeros=0;continue}
     zeros=nal[i]===0?zeros+1:0;
     this.b[out++]=nal[i];
   }
   this.len=out*8;
 }
 read(n){
   if(n<0||n>32||this.p+n>this.len)throw Error('RPU 长度错误');
   let v=0;
   while(n>0){
     const bits=Math.min(n,8-(this.p&7));
     v=v*2**bits+(this.b[this.p>>3]>>(8-bits-(this.p&7))&((1<<bits)-1));
     n-=bits;this.p+=bits;
   }
   return v;
 }
 ue(){let n=0;while(this.read(1)===0)if(++n>29)throw Error('RPU 范围错误');return 2**n-1+this.read(n)}
 se(){const k=this.ue();return k%2?(k+1)/2:-k/2}
 s16(){const u=this.read(16);return u>32767?u-65536:u}
}
const many=(size,fn)=>Array.from({length:size},fn);
function parseMapping(bits,head){
 const {depth,precision,float}=head;
 const read=n=>bits.read(n),ue=()=>bits.ue();
 const coef=()=>{
   if(!float)return bits.se()+read(precision)/(2**precision);
   const floats=new DataView(new ArrayBuffer(4));floats.setUint32(0,read(32));
   const x=floats.getFloat32(0);if(!Number.isFinite(x))throw Error('RPU 参数错误');return x;
 };
 const id=ue();ue();ue();
 const channels=many(3,()=>{
   const n=ue()+2;if(n>9)throw Error('RPU 控制点过多');
   let x=0;
   const pivots=many(n,()=>{x+=read(depth);return x/(2**depth-1)});
   return {pivots,segments:[]};
 });
 ue();ue();
 for(const c of channels)for(let j=1;j<c.pivots.length;j++){
   const mode=ue();
   if(mode===0){
     const order=ue()+1;
     if(order>2||(order===1&&read(1)))throw Error('RPU 曲线不支持');
     c.segments.push({polynomial:many(order+1,coef)});
   }else if(mode===1){
     const order=read(2)+1;if(order>3)throw Error('RPU 矩阵阶数不支持');
     c.segments.push({constant:coef(),mmr:many(order,()=>many(7,coef))});
   }else throw Error('RPU 模式不支持');
 }
 return {id,channels};
}
export class RpuReader {
 constructor(size=4){
   this.size=size;this.reset();
 }
 reset(){this.last=null;this.head=null;this.maps=new Map();this.color=null}
 packet(b){
   let p=0;
   while(p+this.size+2<b.length){
     const n=uint(b,p,this.size);p+=this.size;
     if(n<2||p+n>b.length)break;
     if((b[p]>>1&63)===62&&b[p+2]===25&&n<=16384){
       try{return this.unit(b.subarray(p,p+n))}catch{return this.last}
     }
     p+=n;
   }
   return this.last;
 }
 unit(nal){
   const b=new Bits(nal),read=n=>b.read(n),ue=()=>b.ue();
   if(read(6)!==2)return null;
   const fmt=read(11),profile=read(4);
   read(4);
   if(read(1)){
    read(1);
    const kind=read(2);
    const precision=kind?32:ue();read(2);const full=read(1);
    if((fmt&0x700)!==0||kind>1||precision>32)return null;
    const depth=ue()+8;ue();ue();
    if(depth>16)return null;
    read(1);const compressed=read(3);read(1);
    const noResidual=read(1);
    this.head={depth,precision,float:kind===1,full,profile,compressed,noResidual};
   }
   if(!this.head||!this.head.noResidual||this.head.compressed>1)return null;
   const hasColor=read(1),reuse=read(1);
   const mapping=reuse?this.maps.get(ue()):parseMapping(b,this.head);
   if(!mapping||mapping.id>15)return null;
   this.maps.set(mapping.id,mapping);
   if(hasColor){
     ue();ue();ue();
     if(!this.head.compressed){
       const nonlinear=many(9,()=>b.s16()/8192);
       const offset=many(3,()=>read(32)/2**28);
       const linear=many(9,()=>b.s16()/16384);
       this.color={nonlinear,offset,linear};
     }
   }
   if(!this.color)return null;
   this.last={curves:mapping.channels,...this.color,p5:this.head.profile===0&&this.head.full===1};
   return this.last;
 }
}
