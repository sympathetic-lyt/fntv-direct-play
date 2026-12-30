import { EncodedPacketSink } from 'mediabunny';

// Presentation timestamps, not file offsets: a tail index or a new GOP can be
// fetched well before the intervening video. Never keep packet/frame data here.
const jitter=.002; // Matroska timestamps and durations can round separately.
export class PacketWindow{
 constructor(origin,fps){
   this.origin=origin;this.period=1/fps;this.spans=[];
 }
 add(packet){
   if(!packet||packet.isMetadataOnly)return;
   let start=packet.timestamp-this.origin;
   let end=start+(packet.duration>0?packet.duration:this.period);
   if(!Number.isFinite(start)||!Number.isFinite(end))return;
   // B pictures can arrive out of presentation order. Only join overlapping
   // or touching intervals, leaving genuine gaps until the missing data arrives.
   const a=this.spans;
   let i=0;
   while(i<a.length&&a[i].end+jitter<start)i++;
   if(i<a.length&&a[i].start<=end+jitter){
     const span=a[i];
     span.start=Math.min(span.start,start);
     span.end=Math.max(span.end,end);
     while(i+1<a.length&&a[i+1].start<=span.end+jitter){
       span.end=Math.max(span.end,a[i+1].end);
       a.splice(i+1,1);
     }
   }else{
     a.splice(i,0,{start,end});
     if(a.length>128)a.pop();
   }
 }
 endAt(at,duration,audioEnd=Infinity){
   while(this.spans.length&&this.spans[0].end<at)this.spans.shift();
   const span=this.spans[0];
   if(!span||span.start>at+jitter)return at;
   return Math.max(at,Math.min(span.end,audioEnd,duration));
 }
}

// Observe only the existing packets() iterator on this video track. The
// library calls getNextPacket as its own queue fills, even while decode waits.
// There is no second iterator, probe, or change to the library's read limits.
export class PlaybackSink extends EncodedPacketSink{
 constructor(track,window){
   super(track);this.window=window;
 }
 async getNextPacket(packet,options){
   const next=await super.getNextPacket(packet,options);
   this.window.add(next);
   return next;
 }
}
