// Pitch-preserving time-scale modification (WSOLA) on decoded PCM.
// The synthesis clock advances at the sound card's normal rate. Only the
// nominal position of the next input grain moves at the requested speed.
const planes=(count,size)=>Array.from({length:count},()=>new Float32Array(size));

export class Tempo {
 constructor(buffer,rate){
   this.rate=rate;this.sr=buffer.sampleRate;this.channels=buffer.numberOfChannels;
   this.hop=Math.round(.016*this.sr);
   this.fade=Math.round(.012*this.sr);
   this.radius=Math.round(.012*this.sr);
   this.chunk=4*this.hop;
   this.stride=Math.max(1,Math.round(this.sr/12000));
   this.mix=Float32Array.from({length:this.fade},(_,i)=>.5-.5*Math.cos(Math.PI*i/(this.fade-1)));
   this.tail=planes(this.channels,this.fade);
   this.input=planes(this.channels,Math.ceil(this.chunk*rate)+this.hop+this.fade+2*this.radius+2);
   this.hasTail=false;this.frames=0;this.nodes=new Set();
 }

 // Build a bounded view spanning decoder packets. A true timestamp gap stays
 // silent. Packet boundaries rounded to milliseconds should still join exactly.
 read(queue,base,first){
   const input=this.input,size=input[0].length;
   for(const plane of input)plane.fill(0);
   let prior;
   for(const item of queue){
     const b=item.buffer;
     const pts=item.pcmAt??(Math.abs(item.time-prior)<.0015?prior:item.time);
     item.pcmAt=pts;prior=pts+b.duration;
     const offset=Math.round((pts-base)*this.sr)-first;
     if(offset>=size)break;
     if(offset+b.length<=0)continue;
     const start=Math.max(0,-offset),end=Math.min(b.length,size-offset);
     for(let c=0;c<Math.min(this.channels,b.numberOfChannels);c++){
       input[c].set(b.getChannelData(c).subarray(start,end),offset+start);
     }
   }
 }

 // Pick one waveform for matching, prioritizing dialogue on the centre
 // channel. Apply the same sample offset to every channel, even in 5.1.
 match(target,first){
   if(!this.hasTail)return target;
   const {tail,fade,radius,stride}=this;
   let loudest=1e-10,channel=-1;
   for(let c=0;c<tail.length;c++){
     let power=0;
     for(let i=0;i<fade;i+=stride)power+=tail[c][i]**2;
     if(tail.length>=5&&c===2)power*=4;
     if(tail.length>=6&&c===3)power*=.05;
     if(power>loudest){channel=c;loudest=power}
   }
   if(channel<0)return target;
   const prev=tail[channel],next=this.input[channel];
   const lo=Math.max(target-radius,-first),hi=target+radius;
   let best=target,score=-Infinity;
   const scan=(start,end,step,sampleStep)=>{
     let ref=0;
     for(let j=0;j<fade;j+=sampleStep)ref+=prev[j]**2;
     for(let i=start;i<=end;i+=step){
       let dot=0,power=0;
       for(let j=0;j<fade;j+=sampleStep){
         const x=next[i+j];dot+=prev[j]*x;power+=x*x;
       }
       // Favour a nearby match when several periods sound alike.
       const quality=dot/Math.sqrt(ref*power+1e-24)-.08*Math.abs(i-target)/radius;
       if(quality>score){best=i;score=quality}
     }
   };
   scan(lo,hi,stride,stride);
   score=-Infinity;
   scan(Math.max(lo,best-stride),Math.min(hi,best+stride),1,1);
   return best;
 }

 render(queue,base,out){
   const first=Math.round(this.frames*this.rate)-this.radius;
   this.read(queue,base,first);
   for(let o=0;o<out.length;o+=this.hop){
     // Never accumulate the match offsets: the A/V clock is absolute.
     const target=Math.round((this.frames+o)*this.rate)-first;
     const start=this.match(target,first);
     const count=Math.min(this.hop,out.length-o);
     for(let c=0;c<this.channels;c++){
       const src=this.input[c],dest=out.getChannelData(c),prev=this.tail[c];
       const blend=this.hasTail?Math.min(this.fade,count):0;
       for(let i=0;i<blend;i++)dest[o+i]=prev[i]+(src[start+i]-prev[i])*this.mix[i];
       if(count>blend)dest.set(src.subarray(start+blend,start+count),o+blend);
       prev.set(src.subarray(start+this.hop,start+this.hop+this.fade));
     }
     this.hasTail=true;
   }
   this.frames+=out.length;
 }

 schedule(ctx,gain,s,duration,now){
   const {rate,sr,hop,chunk,nodes}=this;
   // Keep the audio on the existing playback clock, also when the first
   // audio packet starts much later than the first video frame.
   const earliest=Math.max(0,now-s.clock,(s.audio[0].time-s.base)/rate);
   if(this.frames<Math.floor(earliest*sr)){
     this.frames=Math.floor(earliest*sr);this.hasTail=false;
   }
   // Wait for enough decoded samples for the correlation search. Never
   // ask the reader for extra data. Only pad the last partial grain at EOF.
   const available=Math.min(duration,s.audioThrough)-s.base;
   const guard=s.aDone?0:this.radius+hop+this.fade;
   const limit=Math.round((available*sr-guard)/rate);
   while(this.frames<limit){
     const when=s.clock+this.frames/sr;
     if(when>now+.35)break;
     let count=Math.min(chunk,limit-this.frames);
     if(!s.aDone)count-=count%hop;
     if(count<=0)break;
     const buffer=ctx.createBuffer(this.channels,count,sr);
     this.render(s.audio,s.base,buffer);
     const late=Math.max(0,ctx.currentTime-when);
     if(late>=buffer.duration)continue;
     const node=ctx.createBufferSource();
     node.buffer=buffer;node.connect(gain);nodes.add(node);
     node.onended=()=>{node.disconnect();nodes.delete(node)};
     node.start(when+late,late);
   }
 }
 stop(){
   for(const node of this.nodes){
     node.onended=null;node.stop();node.disconnect();
   }
   this.nodes.clear();
 }
}
