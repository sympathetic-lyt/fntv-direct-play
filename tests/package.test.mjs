import test from 'node:test';
import assert from 'node:assert/strict';
import {zip,verifyZip} from '../tools/zip.mjs';
import {inspectText} from '../tools/audit.mjs';

test('ZIP is repeatable, UTF-8 safe, verified and cannot write outside its root',()=>{
  const list=new Map([['docs/说明.md',Buffer.from('测试')],['LICENSE',Buffer.from('demo')]]);
  const file=zip(list);
  verifyZip(file,list);
  assert(file.equals(zip(new Map([...list].reverse()))));
  file[42]^=1;
  assert.throws(()=>verifyZip(file,list));
  for(const bad of ['../a','foo/../../a','C:/outside','/absolute','\\unsafe'])
    assert.throws(()=>zip(new Map([[bad,Buffer.alloc(0)]])));
});
test('Personal addresses, credential literals and session URLs fail the preflight',()=>{
  const values=[['192','168','7','9'].join('.'),'C:'+'/Users/'+'example/Downloads',
    'Bearer '+'x'.repeat(32),'Trim-MC-token='+'a'.repeat(36),
    'https://'+'demo'+':'+'demo'+'@nas.test/','/v/video/'+'f'.repeat(32)];
  for(const value of values)assert.throws(()=>inspectText('sample',value));
  inspectText('sample','http://player.test:48572/v/video/demo_episode');
});
