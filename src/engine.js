import { EncodedPacketSink,AudioBufferSink } from 'mediabunny';
import { registerAc3Decoder } from '@mediabunny/ac3';
import { clamp,delay } from './common.js';
import { RpuReader } from './vision.js';
import { languageLabel } from './tracks.js';
import { PacketWindow,PlaybackSink } from './buffer.js';
import { Tempo } from './tempo.js';

globalThis[Symbol.for('@mediabunny/ac3:workerUrl')]=chrome.runtime.getURL('ac3.worker.js');
registerAc3Decoder();
export const audioName=c=>({eac3:'EAC3',ac3:'AC3',aac:'AAC',opus:'Opus',flac:'FLAC',mp3:'MP3',vorbis:'Vorbis'}[c]||c?.toUpperCase()||'未知编码');
const videoName=c=>({avc:'H.264',hevc:'HEVC',av1:'AV1',vp9:'VP9',vp8:'VP8'}[c]||c?.toUpperCase()||'未知编码');
// Each session has one producer per track. Wake a full queue when a consumer
// actually frees room, or when the session is cancelled, even while paused.
function waitForRoom(s,slot,ready){
 return new Promise(resolve=>{
   s[slot]=()=>{
     if(!s.cancelled&&!ready())return;
     s[slot]=null;resolve();
   };
   s[slot]();
 });
}
const sec=()=>performance.now()/1000;
export class DirectEngine{
 constructor(file,renderer,notify){
   this.file=file;this.input=file.input;this.renderer=renderer;this.notify=notify;
   this.ctx=null;this.gain=null;this.session=null;this.audios=[];
   this.video=null;this.duration=0;this.rotation=0;this.origin=0;
   this.displayed=0;this.dropped=0;this.audioCount=0;
   this.selected=-1;this.volume=0.78;this.muted=false;this.rate=1;
   this.closed=false;
   renderer.onMode=()=>{if(renderer.hdr.active&&this.session)this.notify('wake')};
   renderer.onRestart=()=>{
     const s=this.session;
     if(!s||s.status==='ended'||!this.active(s))return;
     // Release the decoder's D3D surfaces before changing presentation paths.
     // Resume in place, retaining the selected audio, rate and play state.
     this.begin(s.pos,s.wants);
   };
 }
 async inspect(){
   const input=this.input;
   const video=this.video=await input.getPrimaryVideoTrack();
   if(!video)throw Error('原片中没有找到视频轨。');
   const vc=await video.getCodec();
   const config=await video.getDecoderConfig();
   if(!vc||!config)throw Error('浏览器无法识别原片中的视频编码。');
   if(!self.VideoDecoder)throw Error('浏览器没有提供 WebCodecs，请用新版 Chrome 或 Edge 并启用图形加速。');
   this.codec=vc;this.videoName=videoName(vc);
   this.config={...config,hardwareAcceleration:'prefer-hardware'};
   // Report the original video dimensions. The display ratio may round one
   // dimension up, so keep it separate from the size used by the renderer.
   this.width=config.codedWidth||await video.getCodedWidth();
   this.height=config.codedHeight||await video.getCodedHeight();
   this.rotation=await video.getRotation();
   const check=await VideoDecoder.isConfigSupported(this.config).catch(()=>null);
   if(!check?.supported)throw Error('浏览器没有接受 '+this.videoName+' 的硬件解码请求。请打开图形加速并重启浏览器。未向 NAS 请求转码。');
   this.nalSize=vc==='hevc'&&config.description?.length>=22?(config.description[21]&3)+1:4;
   const audioTracks=await input.getAudioTracks();
   this.audios=await Promise.all(audioTracks.map(async(t,i)=>{
      const codec=await t.getCodec();
      const ok=!!codec&&await t.canDecode().catch(()=>false);
      const lang=await t.getLanguageCode()||'und',name=await t.getName()||'';
      const channels=await t.getNumberOfChannels();
      const label='音轨 '+(i+1)+' · '+[name||languageLabel(lang),audioName(codec),channels+' 声道'].filter(Boolean).join(' · ');
      const index=this.file.text.audioIndices?.length===audioTracks.length?this.file.text.audioIndices[i]:t.id-1;
      return {t,codec,ok,channels,label,index,name,lang};
   }));
   this.selected=this.audios.findIndex(a=>a.ok);
   const first=await video.getFirstTimestamp();
   this.origin=Number.isFinite(first)?first:0;
   let duration=await input.getDurationFromMetadata();
   if(!duration&&this.file.size<=32*1024*1024)duration=await input.computeDuration();
   if(!Number.isFinite(duration)||duration<=0)throw Error('原片缺少时长或索引，请使用有完整索引的 MKV / MP4。');
   this.duration=Math.max(0.01,duration-this.origin);
   if(vc==='hevc'){
     const firstPacket=await new EncodedPacketSink(video).getFirstPacket();
     if(firstPacket){
       const info=new RpuReader(this.nalSize).packet(firstPacket.data);
       if(info?.p5)this.file.vision.profile=5;
       if(this.file.vision.profile===5) {
         this.config.colorSpace={fullRange:true,primaries:'bt709',matrix:'bt709',transfer:'bt709'};
       }
     }
   }
   this.nominal=(await video.computePacketStats(32).catch(()=>null))?.averagePacketRate||24;
   this.nominal=clamp(this.nominal,1,240);
   if(this.closed)return;
   this.notify('ready');
 }
 sound(){
   if(this.ctx||this.selected<0||this.closed)return;
   this.ctx=new AudioContext({latencyHint:'playback'});
   this.gain=this.ctx.createGain();
   this.gain.gain.value=this.muted?0:this.volume;
   this.gain.connect(this.ctx.destination);
 }
 trySound(){
   if(this.selected<0)return;
   this.sound();
   if(this.ctx.state!=='running'||this.suspending){
     void this.ctx.resume().then(()=>this.tick()).catch(()=>{if(!this.closed)this.notify('blocked')});
   }
 }
 restSound(){
   const ctx=this.ctx;
   if(!ctx||this.suspending||ctx.state!=='running')return;
   this.suspending=true;
   void ctx.suspend().catch(()=>{}).finally(()=>{
     this.suspending=false;
     if(!this.closed&&this.wants&&this.selected>=0&&ctx.state==='suspended')this.trySound();
   });
 }
 get audio(){return this.audios[this.selected]}
 get pos(){return this.session?.pos??0}
 get bufferedEnd(){
   const s=this.session;
   return s?s.packets.endAt(s.pos,this.duration,s.aDone?Infinity:s.audioThrough):0;
 }
 get wants(){return !!this.session?.wants}
 get status(){return this.session?.status||'opening'}
 time(){return this.selected>=0&&this.ctx?this.ctx.currentTime:sec()}
 active(s){return this.session===s&&!s.cancelled&&!this.closed}
 statusChange(s,status){
   if(!this.active(s)||s.status===status)return;
   s.status=status;this.notify('state',status);
 }
 stopNodes(s){
   s.tempo?.stop();s.tempo=null;
   for(const item of s.audio){
     if(item.node){try{item.node.stop();item.node.disconnect()}catch{}item.node=null}
   }
 }
 cancel(){
    const s=this.session;if(!s)return;
    s.cancelled=true;
    s.videoReady?.();s.audioReady?.();
    this.stopNodes(s);
    if(s.decoder&&s.decoder.state!=='closed')s.decoder.close();
    for(const f of s.frames)f.frame.close();
    this.renderer.hdr.stop();
    s.frames=[];s.audio=[];this.session=null;
 }
 begin(at=0,wants=true){
   if(this.closed||!this.config)return;
   this.cancel();
   const start=clamp(at,0,Math.max(0,this.duration-0.08));
   const s=this.session={start,pos:start,wants,running:false,status:'',frames:[],audio:[],vDone:false,aDone:this.selected<0,
      packets:new PacketWindow(this.origin,this.nominal),
      shown:false,renderedAt:start,clock:0,base:start,primeSince:null,audioThrough:start,lastChange:sec(),cancelled:false};
   this.statusChange(s,'loading');
   if(wants&&this.selected>=0)this.trySound();else this.restSound();
   this.videoPump(s).catch(e=>this.fail(s,e));
   if(this.selected>=0)this.audioPump(s,this.audio).catch(e=>this.audioFailure(s,e));
   this.tick();
 }
 fail(s,e){
   if(!this.active(s))return;
   const msg=e?.message||'本机解码中断。';
   this.cancel();this.notify('error',msg);
 }
 audioFailure(s,e){
   if(!this.active(s))return;
   this.stopNodes(s);this.selected=-1;
   this.notify('soundError',e?.message);
   this.begin(s.pos,s.wants);
 }
 async videoPump(s){
   const sink=new PlaybackSink(this.video,s.packets);
   const target=s.start+this.origin;
   const key=(await sink.getKeyPacket(target,{verifyKeyPackets:true}))||await sink.getFirstKeyPacket();
   if(!this.active(s))return;
   if(!key)throw Error('找不到可用于开始播放的关键帧。');
   const rp=new RpuReader(this.nalSize);
   const dv=new Map();
   const active=()=>this.active(s);
   const output=frame=>{
      const time=frame.timestamp/1e6-this.origin;
      const meta=dv.get(frame.timestamp);
      dv.delete(frame.timestamp);
      if(!active()||time<s.start-1/this.nominal){frame.close();return}
      s.frames.push({frame,time,meta});s.lastChange=sec();
   };
   const decoder=s.decoder=new VideoDecoder({output,error:()=>{
     if(!active())return;
     if(this.renderer.hdr.pipe){this.renderer.hdr.fail(this.renderer.hdr.pipe);return}
     this.fail(s,Error('浏览器无法保持 '+this.videoName+' 硬件解码，请检查图形加速和驱动。没有启用 NAS 转码。'));
   }});
   decoder.ondequeue=()=>s.videoReady?.();
   decoder.configure(this.config);
   const isHevc=this.codec==='hevc';
   let leading=isHevc&&key.timestamp>this.origin+0.01;
   s.packets.add(key);
   const iter=sink.packets(key);
   try{
     for await(const packet of iter){
       if(!active())break;
       if(leading&&packet.timestamp<key.timestamp)continue;
       if(packet.timestamp>key.timestamp)leading=false;
       if(s.frames.length>=5||decoder.decodeQueueSize>6)
         await waitForRoom(s,'videoReady',()=>s.frames.length<5&&decoder.decodeQueueSize<=6);
       if(!active())break;
       if(isHevc&&(this.file.vision.profile===5||!s.shown)){
         const rpu=rp.packet(packet.data);
         if(rpu?.p5){
           this.file.vision.profile=5;
           dv.set(packet.microsecondTimestamp,rpu);
           if(dv.size>128)dv.delete(dv.keys().next().value);
         }
       }
       decoder.decode(packet.toEncodedVideoChunk());
       if(decoder.decodeQueueSize>=6)await delay(0);
     }
     if(active()){
       await decoder.flush();
       s.vDone=true;
       if(!s.shown&&!s.frames.length)throw Error('这个时间点没有可显示的视频帧。');
     }
   }finally{
     if(decoder.state!=='closed')decoder.close();
     s.decoder=null;
   }
 }
 async audioPump(s,track){
   const sink=new AudioBufferSink(track.t);
   const active=()=>this.active(s);
   for await(const item of sink.buffers(s.start+this.origin)){
     if(!active())break;
     const time=item.timestamp-this.origin;
     if(time+item.buffer.duration<=s.start)continue;
     // Keep one future buffer for tracks that begin after a silent lead-in.
     // Waiting for playback to start before queueing it would deadlock startup.
     if(s.audio.length&&(s.audio.length>160||time>s.pos+2.0*this.rate)){
       await waitForRoom(s,'audioReady',()=>!s.audio.length||(s.audio.length<140&&time<=s.pos+1.7*this.rate));
     }
     if(!active())break;
     this.audioCount++;
     s.audio.push({buffer:item.buffer,time,end:time+item.buffer.duration,node:null});
     s.audioThrough=Math.max(s.audioThrough,time+item.buffer.duration);
     s.lastChange=sec();
   }
   s.aDone=true;
 }
 schedule(s){
   if(!this.ctx||this.selected<0||!s.running)return;
   const now=this.ctx.currentTime;
   if(now<s.nextSchedule)return;
   s.nextSchedule=now+.025;
   while(s.audio.length&&s.audio[0].end<s.pos-0.03){
     const item=s.audio.shift();if(item.node)item.node.disconnect();
   }
   s.audioReady?.();
   if(this.rate!==1){
     if(s.audio.length){
       s.tempo??=new Tempo(s.audio[0].buffer,this.rate);
       s.tempo.schedule(this.ctx,this.gain,s,this.duration,now);
     }
     return;
   }
   for(const item of s.audio){
     if(item.node||item.end<=s.pos)continue;
     const when=s.clock+(item.time-s.base);
     if(when>now+0.7)break;
     const offset=Math.max(0,now-when);
     if(offset>=item.buffer.duration)continue;
     const node=this.ctx.createBufferSource();item.node=node;
     node.buffer=item.buffer;
     node.connect(this.gain);
     node.start(Math.max(now,when),offset);
   }
 }
 show(s,f){
   try{
     this.renderer.draw(f.frame,f.meta,this.file.vision,this.rotation);
     s.renderedAt=f.time;s.shown=true;this.displayed++;
   }finally {f.frame.close()}
 }
 tick(){
   const s=this.session;if(!s||!this.active(s)||s.status==='ended')return;
   try{
     if(!s.shown&&s.frames.length){
       this.show(s,s.frames.shift());
       s.videoReady?.();
       // Drawing a 4K HDR frame can return before the GPU has presented it.
       // Allow the compositor to prepare it before starting Web Audio, so a
       // cold shader pipeline cannot run the video clock ahead of the picture.
       s.firstPaintReady=false;s.firstPaintStart=sec();
       let paints=(this.width>=3000||this.file.vision.profile)?5:2;
       const painted=()=>{
         if(!this.active(s))return;
         if(--paints>0)requestAnimationFrame(painted);
         else s.firstPaintReady=true;
       };
       requestAnimationFrame(painted);
     }
     if(this.renderer.hdr.pending)return;
     if(!s.wants){
       if(s.shown)this.statusChange(s,'paused');
       else if(sec()-s.lastChange>40)this.fail(s,Error('原片第一帧读取超时，请检查 NAS 连接。'));
       return;
     }
     if(!s.running){
       const now=sec();
       if(!s.shown||(!s.vDone&&!s.frames.length)||(!s.aDone&&!s.audio.length)){
         if(now-s.lastChange>40)this.fail(s,Error('等待原片数据超时，请检查 NAS 连接。'));
         return;
       }
       // Prime the decoder before starting the shared playback clock. Cap this
       // extra wait so a short clip or a sparse track can still start normally.
       if(!s.firstPaintReady&&!document.hidden&&now-s.firstPaintStart<1)return;
       s.primeSince??=now;
       if(now-s.primeSince<.5 && ((!s.vDone&&s.frames.length<3)||
          (!s.aDone&&s.audioThrough<s.pos+.32*this.rate)))return;
       if(this.selected>=0&&this.ctx?.state!=='running'){
         // A suspended AudioContext resumes asynchronously after a user click.
         if(now-s.primeSince<.3)return;
         this.statusChange(s,'blocked');return;
       }
       s.clock=this.time()+.08;s.base=s.pos;s.running=true;
       this.statusChange(s,'playing');
     }
     const now=this.time();
     const pos=clamp(s.base+Math.max(0,now-s.clock)*this.rate,0,this.duration);
     if((!s.vDone&&!s.frames.length&&pos>s.renderedAt+Math.max(.23,3/this.nominal))
        ||(!s.aDone&&pos>s.audioThrough+.105)){
        this.freeze(s);this.statusChange(s,'buffering');s.lastChange=sec();return;
     }
     s.pos=pos;this.schedule(s);
     let latest;
     while(s.frames.length&&s.frames[0].time<=pos+.005){
       if(latest){latest.frame.close();this.dropped++}
       latest=s.frames.shift();
     }
     if(latest){this.show(s,latest);s.videoReady?.()}
     if(pos>=this.duration-.001||(s.vDone&&!s.frames.length&&s.aDone&&!s.audio.length&&pos>s.renderedAt+.15)){
       this.freeze(s);s.pos=this.duration;s.wants=false;this.restSound();this.statusChange(s,'ended');
     }
   }catch(e){this.fail(s,e)}
 }
 freeze(s){s.running=false;s.primeSince=null;s.nextSchedule=0;this.stopNodes(s)}
 pause(){
  const s=this.session;
  if(!s||s.status==='ended')return;
  this.freeze(s);s.wants=false;this.restSound();
  if(s.shown&&!this.renderer.hdr.pending)this.statusChange(s,'paused');
 }
 play(){
  const s=this.session;
  if(!s||s.status==='ended'){this.begin(0,true);return}
  s.wants=true;this.trySound();s.lastChange=sec();this.notify('wake');this.tick();
 }
 seek(t){this.begin(t,this.wants&&this.status!=='ended')}
 toggle(){if(!this.wants||this.status==='blocked')this.play();else this.pause()}
 setAudio(index){
   if(index!==-1&&!this.audios[index]?.ok)return;
   const {pos,wants}=this;
   this.selected=index;this.begin(pos,wants);
 }
 speed(rate){
  if(this.session)this.freeze(this.session);
  this.rate=clamp(rate,.5,2);this.session?.audioReady?.();this.notify('wake');this.tick();
 }
 setVolume(v,mute=false){
   this.volume=clamp(v,0,1);this.muted=mute;
   if(this.gain)this.gain.gain.setTargetAtTime(mute?0:this.volume,this.ctx.currentTime,.015);
 }
 close(){
   this.closed=true;this.cancel();
   this.renderer.onRestart=this.renderer.onMode=null;
   if(this.ctx)void this.ctx.close().catch(()=>{});
   this.file.close();
 }
}
