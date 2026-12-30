import {createHash} from 'node:crypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';

export const ffmpeg='60a2818f76dcd1fee3155b1791304af104a0fc1b';
const digest='50cac4cd224ec15e613b2180e654466a2ee25f86dde77c88228b80cda69f7351';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const workerHash='48df474d2ad7486d7a9b35e279d5b05b83f32e74730786be76c4e7c9396bf72f';
const ac3='node_modules/@mediabunny/ac3';
const patch='patches/ffmpeg-ac3-encoder-audio-frame-queue.patch';
function check(file,hash) {
  assert.equal(sha(fs.readFileSync(file)),hash,'Unexpected upstream file: '+file);
}

export async function upstreamFiles(){
  const cache='output/upstream/ffmpeg.tar.gz';
  fs.mkdirSync('output/upstream',{recursive:true});
  if(!fs.existsSync(cache)){
    const url='https://codeload.github.com/FFmpeg/FFmpeg/tar.gz/'+ffmpeg;
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(120000)});
    if(!response.ok)throw Error('FFmpeg source unavailable: HTTP '+response.status);
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(sha(bytes),digest,'FFmpeg archive changed. Verify the source before updating its checksum.');
    fs.writeFileSync(cache,bytes,{flag:'wx'});
  }
  check(cache,digest);
  check(ac3+'/src/bridge.c','b05e82473a0a004c6068fbe9f43d1ad13f0962838d4c139774620e0d952d1d88');
  check(ac3+'/'+patch,'85010a8f0c1d8895e871dd2bb487391110c7e8ec4d1379292753c961588423c3');
  check('dist/ac3.worker.js',workerHash);
  const ff=fs.readFileSync(cache);
  const tar=gunzipSync(ff,{maxOutputLength:192*1024*1024});
  for(const path of ['configure','libavcodec/ac3dec.c','libavutil/avutil.h','COPYING.LGPLv2.1'])
    assert(tar.includes('FFmpeg-'+ffmpeg+'/'+path),'Incomplete FFmpeg archive');
  const files=new Map([['FFmpeg-'+ffmpeg+'.tar.gz',ff]]);
  for(const [name,root] of [['ac3',ac3],['mediabunny','node_modules/mediabunny']]){
    assert.equal(JSON.parse(fs.readFileSync(root+'/package.json')).version,'1.66.8');
    const entries=['LICENSE','README.md','package.json'];
    if(name==='ac3')entries.push(patch,'licenses/ffmpeg/COPYING.LGPLv2.1','licenses/ffmpeg/LICENSE.md');
    for(const raw of fs.readdirSync(root+'/src',{recursive:true})){
      const file=raw.replaceAll('\\','/');
      const info=fs.lstatSync(root+'/src/'+file);
      if(info.isDirectory())continue;
      assert(info.isFile() && /\.(?:c|ts|json)$/.test(file));
      entries.push('src/'+file);
    }
    for(const path of entries)files.set(name+'/'+path,fs.readFileSync(root+'/'+path));
  }
  for(const name of ['tools/rebuild-audio.sh','tools/relink.mjs','THIRD_PARTY.md','docs/音频组件.md','LICENSE'])
    files.set(name,fs.readFileSync(name));
  return files;
}
