import fs from 'node:fs';
import { createServer } from 'node:http';
import {Input,BufferSource,EncodedPacketSink,MATROSKA,MP4} from 'mediabunny';
import { launch } from './platform.mjs';
let index=null,frames=[];
const server=createServer((req,res)=>{
 if(req.url==='/'){res.end('<!doctype html><title>local test</title>');return}
 if(req.url==='/config'){res.end(JSON.stringify(index));return}
 res.end(frames[+req.url.slice(1)]||Buffer.alloc(0));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let run;
try{
 run=await launch();
 const page=run.context.pages()[0];
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 const cdp=await run.context.newCDPSession(page);
 await cdp.send('Media.enable');
 cdp.on('Media.playerPropertiesChanged',data=>{const v=data.properties.filter(p=>/decoder/i.test(p.name));if(v.length)console.log('media',v)});
 cdp.on('Media.playerMessagesLogged',data=>{const v=data.messages.filter(p=>/decoder|d3d11|dav1d|h265/i.test(p.message));if(v.length)console.log('media',v.map(m=>m.message.slice(0,150)))});
 for(const name of ['movie.mkv','cinema.mkv','test-05.part','test-08-mapDynamic1000-81.part']){
   if(!fs.existsSync('tests/.media/'+name))continue;
   const b=fs.readFileSync('tests/.media/'+name);
   const loc=b.indexOf('dvhe');if(loc>0&&loc<5000)b.write('hev1',loc,4,'ascii');
   const input=new Input({source:new BufferSource(b),formats:[MATROSKA,MP4]});
   const t=await input.getPrimaryVideoTrack();
   const cfg=await t.getDecoderConfig();
   frames=[];index={...cfg,description:[...cfg.description],packets:[]};
   for await(const p of new EncodedPacketSink(t).packets()){
     index.packets.push({type:p.type,timestamp:Math.round(p.timestamp*1e6)});
     frames.push(p.data);if(frames.length===16)break;
   }
   input.dispose();
   console.log(name, await page.evaluate(async()=>{
    const {packets,description,...args}=await (await fetch('/config')).json();
    const result={codec:args.codec};let frame;
    const dec=new VideoDecoder({output:v=>{if(!frame)frame=v;else v.close()},error:e=>result.error=e.message});
    try{
     dec.configure({...args,hardwareAcceleration:'prefer-hardware',description:new Uint8Array(description)});
     let i=0; for(let packet of packets){
       const data=await (await fetch('/'+i++)).arrayBuffer();
       dec.decode(new EncodedVideoChunk({...packet,data}));
     }
     await dec.flush();
     if(frame){
       result.format=frame.format;
       result.color=frame.colorSpace.toJSON();
       const now=performance.now();
       try{const data=new Uint8Array(frame.allocationSize());result.layout=await frame.copyTo(data);result.pixels=[...data.slice(0,8)];result.ms=performance.now()-now;}catch(e){result.raw=e.message}
       result.gpu=!!navigator.gpu;
       frame.close();
     }
     dec.close();
    }catch(e){result.detail=e.message}
    return result;
   }));
 }
}finally{if(run)await run.close();server.close()}
