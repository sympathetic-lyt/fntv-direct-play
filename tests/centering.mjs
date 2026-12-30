import fs from 'node:fs';
import assert from 'node:assert/strict';
import {launch} from './platform.mjs';

// Inspect actual rasterized insets as well as CSS geometry. Resize one open
// menu so stale device-pixel calculations cannot hide behind remounting it.
const run=await launch(null);
try{
 const page=run.context.pages()[0],cdp=await run.context.newCDPSession(page);
 const source=fs.readFileSync('src/chooser.js','utf8').replace('export function','function');
 await page.setContent('<style>body{margin:0;background:#000;width:320px}main{padding:8px}aside{width:238.5px;margin:5.375px 8px}</style><main></main><aside></aside>');
 await page.addScriptTag({content:source+'\ndocument.querySelector("main").append(createChooser("native",()=>{}));document.querySelector("aside").append(createChooser("local",()=>{}))'});
 const results=[];
 for(const kind of ['density','zoom'])for(const scale of [.25,.33,.5,.625,.67,.75,.8,.9,1,1.1,1.2,1.25,1.3333,1.375,1.5,1.65,1.75,1.875,2,2.25,2.5,2.625,3,3.75,4,5,1.5,1]){
   const zoom=kind==='zoom'?scale:1,dpr=kind==='density'?scale:1;
   await cdp.send('Emulation.setDeviceMetricsOverride',{width:Math.max(341,Math.round(1660/dpr)),height:Math.max(250,Math.round(1100/dpr)),deviceScaleFactor:dpr,mobile:false});
   await page.evaluate(zoom=>document.body.style.zoom=zoom,zoom);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
   const rects=await page.evaluate(()=>[...document.querySelectorAll('[data-fn-mode]')].map(node=>{
     const q=node.shadowRoot,rail=q.querySelector('.rail').getBoundingClientRect(),b=q.querySelector('.thumb').getBoundingClientRect();
     const btn=q.querySelector('[aria-pressed="true"]').getBoundingClientRect();
     return {x:b.left+15*Number(document.body.style.zoom),top:rail.top,bottom:rail.bottom,
       dx:Math.abs(btn.left+btn.right-b.left-b.right)/2,dy:Math.abs(b.top+b.bottom-rail.top-rail.bottom)/2};
   }));
   const {data}=await cdp.send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:Math.ceil(320*zoom),height:Math.ceil(214*zoom),scale:1}});
   const {width,insets}=await page.evaluate(async({data,rects})=>{
     const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'}));
     const {width,height}=image,c=new OffscreenCanvas(width,height).getContext('2d');
     c.drawImage(image,0,0);image.close();
     const pixels=c.getImageData(0,0,width,height).data;
     return {width,insets:rects.map(({x,top,bottom})=>{
       // The grey track is (31,31,31) over black. Blue has no red.
       // Sum coverage, counting an antialiased half pixel as half a pixel.
       let a=0,b=0;const s=devicePixelRatio;
       for(let y=Math.max(0,Math.floor((top-3)*s));y<Math.min(height,Math.ceil((bottom+3)*s));y++){
         const k=(y*width+Math.floor(x*s))*4;
         if(pixels[k]>31)continue; // Ignore the heading at very small zoom.
         if(y<(top+bottom)*s/2)a+=pixels[k]/31;else b+=pixels[k]/31;
       }
       return [+a.toFixed(2),+b.toFixed(2)];
     })};
   },{data,rects});
   assert(Math.abs(width-320*scale)<1.01,'The capture must be in physical pixels');
   results.push({kind,scale,insets});
   for(const {dx,dy} of rects){assert(dx<=.04&&dy<=.01,JSON.stringify({scale,dx,dy}))}
   if(kind==='zoom'&&[.8,1,1.25,1.5,1.75,2].includes(scale))fs.writeFileSync('output/playwright/center-'+scale+'.png',Buffer.from(data,'base64'));
 }
 const bad=results.filter(r=>r.insets.some(([a,b])=>Math.abs(a-b)>.15||a<.8||Math.abs(a-4*r.scale)>1.1));
 console.log(results.length,'density and zoom cases, both sides, mismatched insets',JSON.stringify(bad));
 assert.equal(bad.length,0);
}finally{await run.close()}
