import test from 'node:test';
import assert from 'node:assert/strict';
import {Tempo} from '../src/tempo.js';

function pcm(numberOfChannels,length,sampleRate){
 const planes=Array.from({length:numberOfChannels},()=>new Float32Array(length));
 return {sampleRate,numberOfChannels,length,duration:length/sampleRate,getChannelData:c=>planes[c]};
}
function tone(sr,base,seconds,channels=2){
 const queue=[];
 for(let i=0;i<sr*seconds;i+=1024){
   const b=pcm(channels,Math.min(sr*seconds-i,1024),sr);
   for(let j=0;j<b.length;j++){
     const v=.3*Math.sin(2*Math.PI*(i+j)*173/sr);
     b.getChannelData(0)[j]=v;b.getChannelData(1)[j]=-v;
     if(channels>=5)b.getChannelData(2)[j]=2*v;
   }
   // Deliberately reproduce millisecond timestamps and fractional packet durations.
   queue.push({buffer:b,time:base+Math.round(1000*i/sr)/1000});
 }
 return queue;
}
for(const [sr,channels,speed] of [[44100,2,.5],[44100,2,1.625],[48000,6,1.5],[48000,6,2]]){
 test('WSOLA preserves pitch and channel phase at '+sr+' Hz, '+speed+'x',()=>{
   const base=7198.123,q=tone(sr,base,3,channels);
   const p=new Tempo(q[0].buffer,speed);
   let prev=0,crossings=0,maxJump=0;
   while(p.frames<sr){
     const b=pcm(channels,p.chunk,sr);
     p.render(q,base,b);
     for(let i=0;i<b.length;i++){
       const v=b.getChannelData(0)[i];
       assert(Math.abs(v+b.getChannelData(1)[i])<1e-7);
       if(channels>2){
         assert(Math.abs(v*2-b.getChannelData(2)[i])<1e-7);
         assert.equal(b.getChannelData(3)[i],0);
       }
       if(v>0&&prev<=0)crossings++;
       maxJump=Math.max(maxJump,Math.abs(v-prev));prev=v;
     }
   }
   assert(Math.abs(crossings*sr/p.frames-173)<1.5);
   assert(maxJump<.012,'click between grains or packets');
 });
}

test('Gaps stay silent and quiet channels cannot generate non-finite output',()=>{
 const q=tone(48000,0,1).filter(item=>item.time<.18||item.time>.68);
 const p=new Tempo(q[0].buffer,1.25);
 while(p.frames<30000){
   const b=pcm(2,p.chunk,48000);
   const pos=p.frames*1.25/48000;
   p.render(q,0,b);
   if(pos>.3&&pos<.55)assert(b.getChannelData(0).every(x=>x===0));
   if(pos>.72)assert(b.getChannelData(0).some(x=>Math.abs(x)>.25));
 }
});

test('Output clock skips a late start, handles the last partial grain, and cancels old nodes',()=>{
 const sr=48000,base=112.375,rate=1.75;
 const q=tone(sr,base+2,1),p=new Tempo(q[0].buffer,rate),nodes=[];
 const s={audio:q,clock:4,base,audioThrough:base+3,aDone:true};
 const ctx={currentTime:4,createBuffer:pcm,createBufferSource(){
   const node={connect(){},disconnect(){this.gone=true},stop(){this.stopped=true},
     start(when,offset){this.startAt=when;this.offset=offset;nodes.push(this)}};
   return node;
 }};
 p.schedule(ctx,{},s,base+3,4);assert.equal(nodes.length,0);
 for(let i=0;i<=18;i++){
   ctx.currentTime=4+i*.1;p.schedule(ctx,{},s,base+3,ctx.currentTime);
 }
 assert(nodes.length>3);
 assert(Math.abs(nodes[0].startAt-4-2/rate)<1/sr);
 for(let i=1;i<nodes.length;i++){
   const prior=nodes[i-1];
   assert(Math.abs(nodes[i].startAt-prior.startAt-prior.buffer.duration)<1e-8);
   assert.equal(nodes[i].offset,0);
 }
 const end=nodes.at(-1);
 assert(Math.abs(end.startAt+end.buffer.duration-4-3/rate)<1/sr);
 nodes[0].onended();assert(nodes[0].gone);
 p.stop();assert.equal(p.nodes.size,0);
 assert(nodes.slice(1).every(n=>n.stopped&&n.gone));
});
