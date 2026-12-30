import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {audit} from './audit.mjs';
import {upstreamFiles,sha} from './upstream.mjs';
import {zip,verifyZip} from './zip.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
await import('./build.mjs');
const {source,runtime,version}=audit();
assert(/^\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(version));
const third=await upstreamFiles();
const out='release/v'+version;
const outputs=new Map();
for(const [label,entries] of [['extension',runtime],['source',source],['third-party-sources',third]]){
  const filename='fntv-direct-play-'+label+'-v'+version+'.zip';
  const data=zip(entries);
  verifyZip(data,entries);
  outputs.set(filename,data);
  console.log(filename,entries.size,'verified entries,',data.length,'bytes');
}
const sums=Array.from(outputs,([name,bytes])=>sha(bytes)+'  '+name+'\n').join('');
outputs.set('SHA256SUMS.txt',Buffer.from(sums));
fs.mkdirSync(out,{recursive:true});
for(const name of fs.readdirSync(out))assert(outputs.has(name),'Unexpected release asset: '+name);
for(const [name,bytes] of outputs){
  const path=join(out,name);
  if(fs.existsSync(path))assert(fs.lstatSync(path).isFile()&&fs.readFileSync(path).equals(bytes),
    'A different release already exists. Use a new version or archive the old folder.');
}
for(const [name,bytes] of outputs){
  const path=join(out,name);
  if(!fs.existsSync(path))fs.writeFileSync(path,bytes,{flag:'wx'});
  assert(fs.readFileSync(path).equals(bytes),'Verification failed: '+name);
}
console.log(sums);
