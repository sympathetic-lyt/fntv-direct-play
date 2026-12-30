// Run from the project source directory (npm ci, then npm run build).
import {build} from 'esbuild';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));

const arg=process.argv[2];
if(!arg)throw Error('Expected the extracted third-party source directory or --test-bridge.');
const test=arg==='--test-bridge';
const root=resolve(test?'node_modules/@mediabunny/ac3':arg+'/ac3');
const bridge=resolve(root,test?'dist/modules/build/ac3.js':'build/ac3.js');
if(!fs.existsSync(bridge))throw Error('Build the bridge before bundling the worker.');
const outfile=resolve('output/rebuilt/ac3.worker.js');
await build({
  entryPoints:[resolve(root,'src/codec.worker.ts')],bundle:true,outfile,
  platform:'browser',format:'iife',target:'chrome130',charset:'utf8',legalComments:'inline',
  plugins:[{name:'local-ac3',setup(builder){
    builder.onResolve({filter:/^\.\.\/build\/ac3$/},()=>({path:bridge}));
    // The published precompiled test bridge uses CommonJS in a type:module
    // package. A fresh Emscripten build already has the correct ES export.
    if(test)builder.onLoad({filter:/ac3\.js$/},({path})=>{
      if(path!==bridge)return;
      const source=fs.readFileSync(path,'utf8');
      const contents=source.replace(/^Object\.defineProperty\(exports, "__esModule".*$/m,'')
        .replace('exports.default = Module;', 'export default Module;');
      return {contents,loader:'js'};
    });
  }}]
});
console.log('Worker written to output/rebuilt/ac3.worker.js');
