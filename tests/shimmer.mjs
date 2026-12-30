import assert from 'node:assert/strict';

// Sample the actual composited glyphs. A running CSS timeline by itself cannot
// detect a static rendered label. Only use these crops with the synthetic page.
export async function verifySweep(page,note){
 const rect=await note.locator('b').boundingBox();
 assert(rect&&rect.width>100&&rect.height>10);
 const clip={x:Math.floor(rect.x),y:Math.floor(rect.y),width:Math.ceil(rect.width)+1,height:Math.ceil(rect.height)+1};
 const samples=[];
 const start=Date.now();
 do{
   const frame=await page.screenshot({clip,animations:'allow',timeout:3000});
   samples.push(frame.toString('base64'));
   await page.waitForTimeout(58);
 }while(Date.now()-start<2700);
 const pixels=await page.evaluate(async frames=>{
   const result=[];
   for(const frame of frames){
     const data=Uint8Array.from(atob(frame),c=>c.charCodeAt(0));
     const image=await createImageBitmap(new Blob([data],{type:'image/png'}));
     const {width,height}=image;
     const ctx=new OffscreenCanvas(width,height).getContext('2d');
     ctx.drawImage(image,0,0);image.close();
     const bytes=ctx.getImageData(0,0,width,height).data;
     // Average the ten brightest glyph pixels in each of eight strips.
     const strips=Array.from({length:8},()=>[]);
     for(let i=0;i<bytes.length;i+=4){
       const strip=Math.floor((i/4%width)*strips.length/width);
       strips[strip].push(.2126*bytes[i]+.7152*bytes[i+1]+.0722*bytes[i+2]);
     }
     result.push(strips.map(xs=>Math.round(xs.sort((a,b)=>b-a).slice(0,10).reduce((a,b)=>a+b,0)/10)));
   }
   return result;
 },samples);
 const peaks=pixels.map(row=>row.indexOf(Math.max(...row)));
 const spans=pixels[0].map((_,i)=>{
   const levels=pixels.map(row=>row[i]);
   return Math.max(...levels)-Math.min(...levels);
 });
 const left=peaks.findIndex(x=>x<=1);
 const mid=peaks.findIndex((x,i)=>i>left&&x>=3&&x<=4);
 const right=peaks.findIndex((x,i)=>i>mid&&x>=6);
 console.log('Shimmer pixels',pixels.length,'frames, peak positions',peaks.join(''),'min luminance change',Math.min(...spans));
 assert(spans.every(n=>n>=65),'highlight missing or static in one section of the rendered text');
 assert(left>=0&&mid>left&&right>mid,'no visible sweep from left to right');
}
