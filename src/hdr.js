// Only the presentation surface changes. VideoFrame.clone() shares the
// delivered frame, without a pixel readback, an encoder or a second decoder.
// The browser handles the colour conversion to the active display.
export function hdrTransfer(color,profile){
 if(profile===5||color?.primaries!=='bt2020')return '';
 return color.transfer==='pq'||color.transfer==='hlg'?color.transfer:'';
}
export class HdrSurface{
 constructor(video,show,restart){
   this.video=video;this.show=show;this.restart=restart;
   this.screen=matchMedia('(dynamic-range: high), (video-dynamic-range: high)');
   this.supported=!!(globalThis.MediaStreamTrackGenerator&&video.requestVideoFrameCallback);
   this.screen.addEventListener('change',()=>{
     this.failed=false;
     if(this.eligible&&this.supported&&!!this.pipe!==this.screen.matches)this.restart();
   });
 }
 get active(){return !!this.pipe?.ready}
 get pending(){return !!this.pipe&&!this.active}
 reset(){this.stop();this.failed=false;this.eligible=false}
 stop(){
   const s=this.pipe;
   if(!s)return;
   this.pipe=null;
   const v=this.video;
   clearTimeout(s.timer);
   if(s.first){cancelAnimationFrame(s.first);s.frame?.close()}
   if(s.callback)v.cancelVideoFrameCallback(s.callback);
   v.onerror=null;v.pause();v.srcObject=null;v.hidden=true;
   s.track.stop();
   void s.writer?.abort().catch(()=>{});
 }
 fail(s){
   if(this.pipe!==s)return;
   this.failed=true;
   queueMicrotask(()=>{if(this.pipe===s)this.restart()});
 }
 open(transfer,label,rotation){
   const v=this.video;
   const track=new MediaStreamTrackGenerator({kind:'video'});
   const s=this.pipe={track,transfer,label,rotation,ready:false,lastTime:-Infinity};
   s.writer=track.writable.getWriter();
   v.muted=true;v.playsInline=true;v.hidden=false;
   v.onerror=()=>this.fail(s);
   track.addEventListener('ended',()=>this.fail(s),{once:true});
   v.srcObject=new MediaStream([track]);
   void v.play().catch(()=>this.fail(s));
   s.timer=setTimeout(()=>this.fail(s),2000);
   return s;
 }
 check(s){
   if(s!==this.pipe)return;
   s.callback=0;
   s.lastPaint=performance.now();
   if(s.ready)return;
   // Wait for a presented frame and inspect the video's *output* tags.
   // A browser that silently converts to Rec.709 must stay on the SDR path.
   let first;
   try{
     first=new VideoFrame(this.video);
     if(hdrTransfer(first.colorSpace)!==s.transfer)return this.fail(s);
     clearTimeout(s.timer);s.ready=true;
     this.show(s);
   }catch{this.fail(s)}
   finally{first?.close()}
 }
 submit(frame,transfer,label,rotation){
   this.eligible=!!transfer;
   if(!transfer||!this.screen.matches||!this.supported||this.failed){
     if(this.pipe)this.stop();
     return false;
   }
   let copy;
   try{
     let s=this.pipe;
     if(s&&(s.transfer!==transfer||s.label!==label||s.rotation!==rotation||
           frame.timestamp<s.lastTime||frame.timestamp-s.lastTime>1000000)){
       this.stop();s=null;
     }
     s??=this.open(transfer,label,rotation);
     const v=this.video,now=performance.now();
     // Watch for a lost compositor while frames are still arriving. Paused
     // and background pages are not expected to deliver presentation ticks.
     if(!s.lastSubmit||now-s.lastSubmit>350||document.hidden)s.lastPaint=now;
     if((s.ready&&now-s.lastPaint>1600)||s.writer.desiredSize<=0){
       this.fail(s);return true;
     }
     s.lastSubmit=now;s.lastTime=frame.timestamp;
     if(!s.callback)s.callback=v.requestVideoFrameCallback(()=>this.check(s));
     copy=rotation?new VideoFrame(frame,{rotation}):frame.clone();
     if(rotation&&copy.rotation!==rotation){copy.close();this.fail(s);return true}
     // Setting srcObject attaches a MediaStream asynchronously. Let the
     // video element subscribe before sending a single paused first frame.
     const write=()=>{void s.writer.write(copy).catch(()=>{copy.close();this.fail(s)})};
     if(s.ready)write();
     else{
       s.frame=copy;
       s.first=requestAnimationFrame(()=>{
         s.first=0;s.frame=null;
         if(this.pipe===s)write();else copy.close();
       });
     }
     return true;
   }catch{
     copy?.close();
     if(this.pipe){this.fail(this.pipe);return true}
     this.failed=true;return false;
   }
 }
}
