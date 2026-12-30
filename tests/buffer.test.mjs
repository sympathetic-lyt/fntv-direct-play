import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {EncodedPacketSink} from 'mediabunny';
import {PacketWindow,PlaybackSink} from '../src/buffer.js';
import {localFile} from '../src/input.js';
import {formatBufferTime} from '../src/common.js';

test('playback details report continuous media seconds, never the absolute end or a negative value',()=>{
 assert.equal(formatBufferTime(2337,2338.99),'1.99 s');
 assert.equal(formatBufferTime(0,2),'2.00 s');
 assert.equal(formatBufferTime(4.25,4.375),'0.13 s');
 assert.equal(formatBufferTime(31,31.003),'0.00 s');
 assert.equal(formatBufferTime(31,31),'0.00 s');
 for(const end of [-1,3,NaN,undefined,Infinity])assert.equal(formatBufferTime(31,end),'0.00 s');
});

test('buffer covers only contiguous presentation times and counts decoded packets once',()=>{
 const w=new PacketWindow(8,25);
 const packet=(t,d=.04)=>w.add({timestamp:t+8,duration:d});
 packet(0);packet(.12);packet(.08);
 assert(Math.abs(w.endAt(0,90)-.04)<1e-6);
 packet(.04);packet(.04);packet(.16,0);
 assert(Math.abs(w.endAt(0,90)-.2)<1e-6);
 assert.equal(w.endAt(.05,90,.13),.13);
 assert.equal(formatBufferTime(.05,w.endAt(.05,90,.13)),'0.08 s');
 assert.equal(w.endAt(.05,90,.01),.05);
 assert.equal(w.endAt(.15,.17),.17);
 packet(1,.2);
 assert.equal(w.endAt(.25,90),.25);
 assert(Math.abs(w.endAt(1,90)-1.2)<1e-6);
});
test('metadata, stale reads after a seek and sparse timestamps cannot inflate the bar',()=>{
 const old=new PacketWindow(0,24),fresh=new PacketWindow(0,24);
 old.add({timestamp:41,duration:1});
 fresh.add({timestamp:41,duration:1,isMetadataOnly:true});
 fresh.add({timestamp:NaN,duration:1});
 assert.equal(fresh.endAt(41,80),41);
 for(let i=0;i<1000;i++)fresh.add({timestamp:42+i,duration:.1});
 assert(fresh.spans.length<=128);
 fresh.add({timestamp:41,duration:.05});
 assert.equal(fresh.endAt(41,80),41.05);
});

// Same iterator, same amount consumed, with and without the timestamp observer.
// Wait for the library's internal producer to fill its normal packet queue.
for(const [name,at] of [['cinema.mkv',0],['movie.mkv',21],['control.mp4',7]]){
 const file='tests/.media/'+name;
 test('no extra range requests or data while measuring '+name,{skip:!fs.existsSync(file)},async()=>{
   const blob=new Blob([fs.readFileSync(file)]);
   async function run(measure){
     const f=await localFile(blob),ranges=[],read=f.range;
     f.range=async(a,b)=>{ranges.push([a,b]);return read(a,b)};
     try{
       const track=await f.input.getPrimaryVideoTrack(),origin=await track.getFirstTimestamp();
       const w=new PacketWindow(origin,24);
       const sink=measure?new PlaybackSink(track,w):new EncodedPacketSink(track);
       const key=await sink.getKeyPacket(at+origin,{verifyKeyPackets:true});
       if(measure)w.add(key);
       const iter=sink.packets(key),timestamps=[];
       try{
         // Consume one partial GOP after the seek target, then leave it paused.
         do{timestamps.push((await iter.next()).value.timestamp-origin)}while(timestamps.at(-1)<at+.4);
         await new Promise(resolve=>setTimeout(resolve,100));
         const before=[f.calls,f.bytes];
         if(measure){
           for(let i=0;i<1000;i++)assert(w.endAt(at,100)>at+.75);
           assert.deepEqual([f.calls,f.bytes],before);
         }
         return {timestamps,ranges,bytes:f.bytes,calls:f.calls};
       }finally{await iter.return()}
     }finally{f.close()}
   }
   const original=await run(false),observed=await run(true);
   assert.deepEqual(observed,original);
   console.log(name,observed.calls,'reads,',observed.bytes,'bytes, identical ranges and packets');
 });
}
