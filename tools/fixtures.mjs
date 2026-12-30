import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const bundled = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
const exe = process.env.FFMPEG_PATH || (fs.existsSync(bundled) ? bundled : 'ffmpeg');
const dir = resolve('tests/.media');
fs.mkdirSync(dir, {recursive: true});
const sub = resolve(dir,'text.srt');
fs.writeFileSync(sub,'1\n00:00:00,300 --> 00:00:02,500\n本机播放测试 1\n\n2\n00:00:03,000 --> 00:00:06,500\nLocal playback 2\n');
function make(file, w, h, seconds, mode, multi=false) {
  const path=resolve(dir,file);
  if (fs.existsSync(path) && fs.statSync(path).size>1024) return;
  const hevc = mode!=='avc', transfer=({pq:'smpte2084',hlg:'arib-std-b67'})[mode];
  const options=['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size='+w+'x'+h+':rate=24000/1001',
      '-f','lavfi','-i','sine=frequency=440:sample_rate=48000'];
  if(multi) options.push('-f','lavfi','-i','sine=frequency=770:sample_rate=48000','-i',sub);
  options.push('-map','0:v','-map','1:a');
  if(multi) options.push('-map','2:a','-map','3:s','-c:s','srt','-metadata:s:s:0','language=chi');
  options.push('-t',String(seconds),'-threads','4','-c:v',hevc?'libx265':'libx264','-preset','ultrafast','-pix_fmt',hevc?'yuv420p10le':'yuv420p','-g','48','-crf','25');
  if (hevc) options.push('-x265-params','pools=4:frame-threads=2:log-level=error:keyint=48:scenecut=0:bframes=3'+(transfer?':colorprim=bt2020:transfer='+transfer+':colormatrix=bt2020nc':''));
  if (transfer) options.push('-color_primaries','bt2020','-color_trc',transfer,'-colorspace','bt2020nc');
  if(hevc) options.push('-c:a:0','eac3','-ac:a:0','6','-b:a:0','576k','-metadata:s:a:0','language=chi');
  else options.push('-c:a:0','aac','-ac:a:0','2','-b:a:0','128k');
  if (multi) options.push('-c:a:1','aac','-ac:a:1','2','-metadata:s:a:1','language=eng');
  if(file.endsWith('.mp4')) options.push('-movflags','+faststart');
  const p=spawnSync(exe,[...options,path],{stdio:'inherit',windowsHide:true,timeout:240000});
  if(p.status!==0){console.error('fixture failed',file,p.error);process.exit(1)}
  console.log(file,fs.statSync(path).size);
}
make('control.mp4',848,480,18,'avc');
make('fullhd.mp4',1920,872,10,'avc');
make('movie.mkv',1280,720,30,'hevc',true);
make('cinema.mkv',3840,1744,10,'pq',true);
make('hlg.mkv',1280,720,8,'hlg');
// A delayed first audio packet used to hold the entire playback clock at zero.
const late=resolve(dir,'late.mkv');
if(!fs.existsSync(late)){
  const movie=resolve(dir,'movie.mkv');
  const r=spawnSync(exe,['-hide_banner','-loglevel','error','-i',movie,'-itsoffset','3','-i',movie,
    '-map','0:v:0','-map','1:a:0','-t','10','-c','copy',late],{stdio:'inherit',windowsHide:true,timeout:30000});
  if(r.status!==0)throw Error('Unable to prepare delayed audio test');
}
