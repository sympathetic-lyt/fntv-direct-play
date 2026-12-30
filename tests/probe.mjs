import { launch } from './platform.mjs';
import { createServer } from 'node:http';
import fs from 'node:fs';
const target='output/playwright/capability';
fs.mkdirSync(target,{recursive:true});
fs.writeFileSync(target+'/manifest.json',JSON.stringify({manifest_version:3,name:'Local capability test',version:'1',web_accessible_resources:[{resources:['frame.html'],matches:['http://player.test/*']}]}));
fs.writeFileSync(target+'/frame.html','<!doctype html><title>Local</title>');
const server=createServer((req,res)=>{res.end('<!doctype html><html><body>Local</body></html>')});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let run;
try {
 run=await launch(target);
 const {context,id}=run;
 const page=context.pages()[0];
 page.on('console',m=>console.log(m.text().slice(0,270)));
 const url='chrome-extension://'+id+'/frame.html';
 async function probe(frame) {
 console.log(await frame.evaluate(async()=>{
  const caps={secure:isSecureContext,host:location.protocol,video:typeof VideoDecoder,audio:typeof AudioDecoder, s:typeof MediaSource};
  for (let codec of ['hvc1.2.4.L153.B0','hev1.2.4.L153.B0','avc1.640028','vp09.00.41.08']){
   let val={};
   if(self.VideoDecoder)val.wc=(await VideoDecoder.isConfigSupported({codec,codedWidth:3840,codedHeight:1744,hardwareAcceleration:'prefer-hardware'})).supported;
   const contentType='video/mp4; codecs="'+codec+'"';
   val.mse=MediaSource.isTypeSupported(contentType);
   try{const {supported,powerEfficient}=await navigator.mediaCapabilities.decodingInfo({type:'media-source',video:{contentType,width:3840,height:1744,framerate:23.98,bitrate:15030000}});val.media={supported,powerEfficient}}catch{}
   caps[codec]=val;
  }
  return caps
 }));
 }
 await page.goto('http://player.test:'+server.address().port+'/v');
 await probe(page);
 const f=page.waitForEvent('framenavigated',{predicate:frame=>frame.url()===url,timeout:6000});
 await page.evaluate(link=>{const frame=document.createElement('iframe');frame.src=link;document.body.append(frame)},url);
 await probe(await f);
 await page.goto(url); await probe(page);
}finally{if(run)await run.close();server.close()}
