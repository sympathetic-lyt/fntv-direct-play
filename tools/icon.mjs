import {deflateSync,crc32} from 'node:zlib';
export function icon(size) {
 const u32=x=>{const b=Buffer.alloc(4);b.writeUInt32BE(x);return b};
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]);return Buffer.concat([u32(data.length),body,u32(crc32(body))])};
 const header=Buffer.concat([u32(size),u32(size),Buffer.from([8,6,0,0,0])]);
 const raw=Buffer.alloc((1+size*4)*size);
 const rect=(x,y,w,h,r)=>Math.hypot(Math.max(0,Math.abs(x)-w+r),Math.max(0,Math.abs(y)-h+r))<=r;
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  let green=0,total=0;
  for(let p=0;p<4;p++)for(let q=0;q<4;q++){
   const x=(i+(p+.5)/4)/size-.5,y=(j+(q+.5)/4)/size-.5;
   if(!rect(x,y,.49,.49,.145))continue;
   total++;
   if((rect(x,y+.035,.357,.257,.075)&&!rect(x,y+.035,.296,.196,.035))||
       (x>=-.075&&x<=.147&&Math.abs(y+.035)<(.147-x)*.615)||rect(x,y-.3,.135,.027,.025))green++;
  }
  const k=green/Math.max(1,total);const ix=j*(1+4*size)+4*i+1;
  raw[ix]=0+k*255;raw[ix+1]=102+k*153;raw[ix+2]=255;raw[ix+3]=Math.round(255*total/16);
 }
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
