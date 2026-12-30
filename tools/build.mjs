import {build} from 'esbuild';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {icon} from './icon.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const out=resolve('dist');
fs.mkdirSync(join(out,'licenses'),{recursive:true});
const {version:ver,extensionVersion,versionName=ver}=JSON.parse(fs.readFileSync('package.json','utf8'));
if(!/^\d+(?:\.\d+){1,3}$/.test(extensionVersion))throw Error('Set a numeric extensionVersion.');
const copy=(from,to=from)=>fs.copyFileSync(from,join(out,to));
const write=(file,body)=>fs.writeFileSync(join(out,file),body);
const common={outdir:out,platform:'browser',bundle:true,charset:'utf8',target:'chrome130',minify:false,legalComments:'inline'};
await build({...common,entryPoints:['src/content.js','src/adapter.js','src/background.js'],format:'iife'});
await build({...common,entryPoints:['src/popup.js','src/player.js'],format:'esm',minifyWhitespace:true,
  define:{__FN_BUILD_VERSION__:JSON.stringify(extensionVersion)},
  banner:{js:'/*! FnTV Direct Play – MIT. Media components: see THIRD_PARTY.md and licenses/. */'}});
for(const file of ['player.html','player.css','popup.html','popup.css','frame.js'])copy('src/'+file,file);
const frame=fs.readFileSync('src/player.html','utf8')
  .replace('<body>','<body hidden>')
  .replace('src="player.js"','src="frame.js"');
write('frame.html',frame);
for(const doc of ['LICENSE','使用说明.md','PRIVACY.md','THIRD_PARTY.md'])copy(doc);
const ac3='node_modules/@mediabunny/ac3/';
copy(ac3+'dist/bundles/mediabunny-ac3.worker.js','ac3.worker.js');
copy('node_modules/mediabunny/LICENSE','licenses/Mediabunny-MPL-2.0.txt');
copy(ac3+'LICENSE','licenses/AC3-MPL-2.0.txt');
copy(ac3+'licenses/ffmpeg/COPYING.LGPLv2.1','licenses/FFmpeg-LGPL-2.1.txt');
copy(ac3+'licenses/ffmpeg/LICENSE.md','licenses/FFmpeg-LICENSE.md');
copy(ac3+'README.md','licenses/AC3-BUILD.md');
copy(ac3+'src/bridge.c','licenses/bridge.c');
copy(ac3+'patches/ffmpeg-ac3-encoder-audio-frame-queue.patch','licenses/ffmpeg-ac3-encoder-audio-frame-queue.patch');
const icons={};
for(const size of [16,32,48,128]){
  const name='icon'+size+'.png';icons[size]=name;write(name,icon(size));
}
const patterns=['http://*/*','https://*/*'];
const manifest={
 manifest_version:3,name:'飞牛 · 本机直放',version:extensionVersion,version_name:versionName,
 minimum_chrome_version:'130',
 description:'在飞牛影视的清晰度菜单切换本机直放与飞牛播放。按实际片源读取原片，用浏览器解码视频及 AC3 / EAC3 音轨。非官方扩展。',
 icons,action:{default_title:'飞牛 · 本机直放',default_icon:icons,default_popup:'popup.html'},
 permissions:['activeTab','scripting','storage'],
 optional_host_permissions:patterns,
 background:{service_worker:'background.js'},
 web_accessible_resources:[{resources:['frame.html'],matches:patterns,use_dynamic_url:true}],
 content_security_policy:{extension_pages:"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; object-src 'none'; img-src 'self' data:; style-src 'self'; base-uri 'none'; frame-ancestors http: https:;"}
};
write('manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log('Built',ver,out);
