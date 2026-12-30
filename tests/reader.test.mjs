import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { localFile,MovieFile,readCaptions } from '../src/input.js';
import { readDoviContainer,RpuReader } from '../src/vision.js';
import { EncodedPacketSink } from 'mediabunny';
import {limitedBody} from '../src/transport.js';
const dir='tests/.media/';
const mediaPath=n=>path.resolve(/\.part$|^p5-audio/.test(n)?(process.env.FN_DOLBY_DIR||dir):dir,n);
const sample=(name,desc,run)=>test(desc,{skip:!fs.existsSync(mediaPath(name))},async()=>{
 const f=await localFile(new Blob([fs.readFileSync(mediaPath(name))]));
 try{await run(f)}finally{f.close()}
});
sample('cinema.mkv','4K 10-bit HEVC, 6 channel EAC3, two audio tracks, subtitle split across blocks',async f=>{
 const v=await f.input.getPrimaryVideoTrack(),a=await f.input.getAudioTracks();
 assert.equal(await v.getCodec(),'hevc');
 assert.equal(await v.getDisplayWidth(),3840);assert.equal(await v.getDisplayHeight(),1744);
 assert.equal((await v.getDecoderConfig()).colorSpace.transfer,'pq');
 assert.equal(a.length,2);
 assert.equal(await a[0].getCodec(),'eac3');assert.equal(await a[0].getNumberOfChannels(),6);
 assert.equal(await a[1].getCodec(),'aac');assert(f.bytes<f.size*.2);
 await f.read(0,9500000);
 assert.deepEqual(f.text.tracks[0].cues.map(c=>c.text),['本机播放测试 1','Local playback 2']);
});
sample('movie.mkv','seeking within MKV uses a key packet and does not read the whole file',async f=>{
 const v=await f.input.getPrimaryVideoTrack();
 const packet=await new EncodedPacketSink(v).getKeyPacket(22,{verifyKeyPackets:true});
 assert(packet.timestamp>19&&packet.timestamp<=22);
 assert(f.bytes<f.size*.7);assert.equal(packet.type,'key');
});
sample('control.mp4','MP4 control',async f=>{
 assert.equal((await (await f.input.getPrimaryVideoTrack()).getCodec()),'avc');
 assert.equal((await (await f.input.getPrimaryAudioTrack()).getCodec()),'aac');
});
for(const [name,profile] of [['test-05.part',5],['test-08-mapDynamic1000-81.part',8],['p5-audio.mkv',5]]){
 sample(name,'Dolby metadata and display order · '+name,async f=>{
  const video=await f.input.getPrimaryVideoTrack();assert.equal(await video.getCodec(),'hevc');
  if(name.endsWith('part'))assert.equal(f.vision.profile,profile);
  let count=0;const reader=new RpuReader();
  for await(const packet of new EncodedPacketSink(video).packets()){
    const v=reader.packet(packet.data);
    assert(v);assert.equal(v.p5,profile===5);
    assert.equal(v.curves.length,3);
    if(profile===5)assert.equal(v.offset[1],.5);
    if(++count===100)break;
  }
  assert.equal(count,100);
 });
}
test('safe range arithmetic, bounded cache and shared requests beyond 4 GiB',async()=>{
 const h=Uint8Array.of(0x1a,0x45,0xdf,0xa3,0,0,0,0);
 const calls=[];
 const f=new MovieFile(h,8100000123,async(a,b)=>{calls.push([a,b]);return new Uint8Array(b-a).fill(128)},0);
 try{
   await Promise.all([f.read(6200000101,6200000109),f.read(6200000101,6200000109)]);
   assert.equal(calls.length,1);assert(calls[0][0]>6000000000);
   assert.equal(f.calls,2);assert.equal(f.bytes,h.length+1024*1024);
   assert.equal((await f.read(f.size-500,f.size)).length,500);
   for(let i=0;i<35;i++)await f.read(2000000*i+100,2000000*i+200);
   assert(f.cache.size<=24);await assert.rejects(f.read(0,1e9));
   const count=f.calls;
   await f.read(68000100,68000200);assert.equal(f.calls,count);
   await f.read(6200000101,6200000109);assert.equal(f.calls,count+1);
   assert.equal(f.calls,calls.length+1);
   assert.equal(f.bytes,calls.reduce((total,[a,b])=>total+b-a,h.length));
 }finally{f.close()}
 assert.equal(f.cache.size,0);
});
test('bad or truncated subtitle and video responses fail closed',async()=>{
 await assert.rejects(limitedBody(new Response(new Uint8Array(100)),30));
 assert.equal((await limitedBody(new Response('ABC'),8)).length,3);
 assert.throws(()=>readCaptions(new TextEncoder().encode('nothing')));
 assert.equal(new RpuReader().packet(Uint8Array.from([255,255,255,255,124,1,25])),null);
 assert.deepEqual(readDoviContainer(new Uint8Array(24),'MP4'),{profile:0,compat:0});
});
