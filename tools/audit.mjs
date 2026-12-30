import fs from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {sourceFiles,runtimeFiles} from './files.mjs';
import {sha,workerHash} from './upstream.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const previews={
 'docs/bind.png':'2301278da548f1e956b99de75bd5b23964127bc05123ac2780ee68c9dd857506',
 'docs/popup.png':'9f9fb47f04e3020d3725a1f77c57ab6bd8de217a88339bd21f4bc2d3a181430d',
 'docs/sites.png':'16bed939edcb8f62f3f3b0bd3e74032cc955519ae4182668290cbb9c585b65be',
 'docs/menu-local.png':'1725120b09e69b71221bf5833d04fa99c3a01e3a7f413c2ff59db397326e382c',
 'docs/menu-native.png':'b574df3bbee5063fc0c3250b41808b06fe722575e0962adbf0c7c31eb868f4a6'
};
const risks=[
 ['private IPv4',/\b(?:192\.168|172\.(?:1[6-9]|2[0-9]|3[01])|10\.\d{1,3})\.\d{1,3}\.\d{1,3}\b/],
 ['home path',/(?:[a-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/]+|\/(?:home|Users)\/[a-z0-9_.-]+\/)/i],
 ['credential-bearing URL',/https?:\/\/[^/\s<>"']+:[^/\s<>"']+@/i],
 ['token literal',/(?:Trim-MC-token\s*=\s*[\w.-]{10,}|Bearer\s+[a-z\d_.~-]{16,}|(?:github_pat_|gh[pousr]_)[a-z\d_]{24,}|eyJ[a-z\d_-]{16,}\.eyJ[a-z\d_-]{10,}\.)/i],
 ['private key',/-----BEGIN (?:OPENSSH |EC |RSA )?PRIVATE KEY-----/],
 ['private media URL',/\/v\/(?:video|movie|tv\/(?:season|episode))\/[0-9a-f]{24,}/i],
 ['private configuration',/(?:api[_-]?key|password|access[_-]?token|secret)\s*[:=]\s*['"][^'"\s]{8,}['"]/i]
];
export function inspectText(name,body) {
  for(const [label,re] of risks)assert(!re.test(body),label+' in '+name);
}
function collect(dir,allowed) {
  const files=new Map();
  for(const name of allowed){
    const file=join(dir,name);
    assert(fs.lstatSync(file).isFile() && fs.realpathSync(file)===fs.realpathSync(dir)+
      (process.platform==='win32'?'\\':'/')+name.replaceAll('/',process.platform==='win32'?'\\':'/'),
    'Unsafe file: '+name);
    const bytes=fs.readFileSync(file);
    if(name in previews)assert.equal(sha(bytes),previews[name],'Review the updated public screenshot: '+name);
    else if(name==='ac3.worker.js')assert.equal(sha(bytes),workerHash,'Unexpected audio worker');
    else if(!name.endsWith('.png'))inspectText(name,bytes.toString('utf8'));
    assert(!files.has(name));files.set(name,bytes);
  }
  return files;
}
function tree(dir,ignored=new Set()){
  const entries=[];
  function walk(sub){
    for(const item of fs.readdirSync(join(dir,sub),{withFileTypes:true})){
      const name=sub+item.name;
      if(ignored.has(name))continue;
      assert(!item.isSymbolicLink(),'Symlink: '+name);
      if(item.isDirectory())walk(name+'/');else entries.push(name);
    }
  }
  walk('');
  return entries.sort();
}
export function audit(){
  const allowed=new Set(['.git','node_modules','output','dist','release','tests/.media']);
  assert.deepEqual(tree(root,allowed),sourceFiles,'Review the source file list before packaging.');
  assert.deepEqual(tree(join(root,'dist')),runtimeFiles,'Unexpected files in dist.');
  const source=collect(root,sourceFiles);
  const runtime=collect(join(root,'dist'),runtimeFiles);
  const pkg=JSON.parse(source.get('package.json'));
  const lock=JSON.parse(source.get('package-lock.json'));
  const manifest=JSON.parse(runtime.get('manifest.json'));
  assert.equal(pkg.license,'MIT');assert.equal(lock.version,pkg.version);
  assert.equal(manifest.version,pkg.extensionVersion);
  assert.equal(manifest.version_name,pkg.versionName??pkg.version);
  assert(!manifest.host_permissions&&!manifest.content_scripts);
  assert.deepEqual(manifest.permissions,['activeTab','scripting','storage']);
  assert.deepEqual(manifest.optional_host_permissions,['http://*/*','https://*/*']);
  assert.deepEqual(manifest.web_accessible_resources,[{
    resources:['frame.html'],matches:['http://*/*','https://*/*'],use_dynamic_url:true
  }]);
  for(const doc of ['LICENSE','使用说明.md','PRIVACY.md','THIRD_PARTY.md'])
    assert(runtime.get(doc).equals(source.get(doc)),'Stale '+doc);
  for(const [name,bytes] of runtime)if(name.endsWith('.js')||name.endsWith('.json')){
    assert(!/__FN_ORIGIN__|player\.test|second\.test|localhost:\d+|127\.0\.0\.1/.test(bytes.toString()),'Test or development configuration in '+name);
  }
  console.log('Audited',source.size,'source files and',runtime.size,'runtime files.');
  return {source,runtime,version:pkg.version};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))audit();
