// The site's <video> is paused during local playback. Only open a second
// canvas stream while Picture-in-Picture is actually requested. No media URL,
// credentials, or WebCodecs frame is exposed to the host page.
export function pictureWindow(control,signal,notice){
 let session=null;
 function stop(){
   const s=session;if(!s)return;
   session=null;clearTimeout(s.timer);s.life.abort();
   control('picture',false);
   if(document.pictureInPictureElement===s.video)void document.exitPictureInPicture().catch(()=>{});
   s.stream.getTracks().forEach(t=>t.stop());
   s.video.srcObject=null;
 }
 function error(s){
   if(s!==session)return;
   stop();if(!signal.aborted)notice('浏览器未能打开画中画，已保留网页播放。');
 }
 async function toggle(){
   if(session){stop();return}
   if(!document.pictureInPictureEnabled||!HTMLCanvasElement.prototype.captureStream){
     notice('当前浏览器不支持本机画中画。');return;
   }
   const video=document.createElement('video'),canvas=document.createElement('canvas');
   const life=new AbortController(),opts={signal:life.signal};
   video.playsInline=true;video.muted=true;
   const ctx=canvas.getContext('2d',{alpha:false});
   try{
     const stream=canvas.captureStream(0);
     const s=session={video,canvas,ctx,stream,life};
     s.timer=setTimeout(()=>error(s),4000);
     video.srcObject=stream;
     video.addEventListener('leavepictureinpicture',stop,opts);
     video.addEventListener('error',()=>error(s),opts);
     control('picture',true);
     await video.play();
     if(session!==s)return;
     await video.requestPictureInPicture();
     if(s===session)clearTimeout(s.timer);
     else if(document.pictureInPictureElement===video)await document.exitPictureInPicture();
   }catch{if(session?.video===video||!session&&!life.signal.aborted)error(session)}
 }
 function draw(image){
   const s=session;
   try{
     if(!s)return;
     const {canvas,ctx,stream}=s;
     if(canvas.width!==image.width||canvas.height!==image.height){
       canvas.width=image.width;canvas.height=image.height;
     }
     ctx.drawImage(image,0,0);
     stream.getVideoTracks()[0]?.requestFrame?.();
     control('picture','next');
   }catch{error(s)}
   finally{image.close()}
 }
 signal.addEventListener('abort',stop,{once:true});
 return {toggle,draw,stop};
}
