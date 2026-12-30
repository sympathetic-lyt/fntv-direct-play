import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptsPage,hostPattern,registration,savedOrigins,validOrigin,webPage} from '../src/origin.js';
import {rememberOriginal,selectOriginal} from '../src/qualities.js';

test('Binding retains only normalized origins, including LAN names and IPv6',()=>{
  for(const [input,expected] of [
    ['https://My-Server.TEST:443/v/login?token=not_a_secret#id','https://my-server.test'],
    ['http://player.test:48572/v/video/demo_episode?media_guid=fixture_video','http://player.test:48572'],
    ['http://localhost/v','http://localhost'],
    ['http://[::1]:3456/v/#/video/test123','http://[::1]:3456'],
    ['https://例子.test/v','https://xn--fsqu00a.test']
  ]) {
    assert.equal(webPage(input),expected);
    assert(validOrigin(expected));
  }
});
test('Unrelated routes, credentials, wildcards and non-web schemes cannot be bound',()=>{
  for(const bad of ['https://player.test/v2','https://usr@player.test/v',
    'https://*.test/v','http://player.test/v/../admin','chrome://extensions/v',
    'file:///v','data:text/plain,/v','https://player.test/watch','',null,undefined])
    assert.equal(webPage(bad),null,String(bad));
  for(const bad of ['https://player.test/v','https://player.test/','https://foo.test?x',
    'https://foo.test#hi','https://*.example.test','file://','*://player.test','http://player.test:80'])
    assert.throws(()=>hostPattern(bad));
});
test('Only a single host grant, with port-specific /v scripts at document start',()=>{
  assert.equal(hostPattern('http://player.test:48572'),'http://player.test/*');
  for(const url of ['http://player.test:48572','https://player.test','http://player.test','http://[::1]:8080']) {
    const u=new URL(url);
    const script=registration([url]);
    assert.deepEqual(script.map(s=>s.world),['MAIN','ISOLATED']);
    for(const s of script) {
      const prefix=u.protocol+'//'+u.hostname+':'+(u.port||(u.protocol==='https:'?'443':'80'))+'/v';
      assert.deepEqual(s.matches,[prefix,prefix+'/*',prefix+'?*']);
      assert.equal(s.runAt,'document_start');assert.equal(s.allFrames,false);
      assert(s.persistAcrossSessions);
    }
  }
});
test('Local bindings migrate a scalar, de-duplicate valid origins and never restore stale entries',()=>{
  const a='http://player.test:48572', b='https://second.test';
  assert.deepEqual(savedOrigins({server:a}),[a]);
  assert.deepEqual(savedOrigins({server:a,servers:[]}),[]);
  assert.deepEqual(savedOrigins({server:a,servers:[b,b,b+'/v','file://',null,'*']}),[b]);
  assert.deepEqual(savedOrigins({servers:'invalid',server:a}),[]);
  assert.deepEqual(registration([]),[]);
  assert.throws(()=>registration([a,b+'/v']));
  for(const script of registration([a,b,b]))assert.deepEqual(script.matches,
    [...registration([a])[0].matches,...registration([b])[0].matches]);
});
test('The isolated script must identify the correct top document and port',()=>{
  const origin='https://player.test:48572';
  const good={tab:{id:3},frameId:0,documentId:'demo',origin,url:origin+'/v/video/episode_1'};
  assert(acceptsPage(good,origin));
  for(const change of [{origin:'null'},{origin:'https://other.test'},{tab:null},{documentId:''},
    {frameId:1},{url:origin+'/vault'},{url:'https://player.test:48573/v/video/episode_1'},
    {url:'http://player.test:48572/v/video/episode_1'},{url:'https://sub.player.test:48572/v'}])
    assert.equal(acceptsPage({...good,...change},origin),false);
});
test('Same file IDs on two servers cannot reuse private quality preferences',async()=>{
  const storage=new Map();
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)
  }});
  try {
    const meta={item:'episode1',files:[{id:'file_A',width:3840},{id:'file_B',width:1920}]};
    const first='http://player.test:48572',second='http://player.test:48573';
    await rememberOriginal(meta,meta.files[1],first);
    const old=[...storage.values()][0];
    storage.clear();storage.set('fn-direct:quality-v2',old);
    assert.equal((await selectOriginal(meta,first)).id,'file_B');
    assert.equal((await selectOriginal(meta,second)).id,'file_A');
    await rememberOriginal(meta,meta.files[0],second);
    assert.equal((await selectOriginal(meta,first)).id,'file_B');
    await rememberOriginal(meta,meta.files[1],first);
    assert.equal((await selectOriginal(meta,second)).id,'file_A');
    assert.equal((await selectOriginal(meta,first)).id,'file_B');
    assert.doesNotMatch([...storage.entries()].join(''),/player\.test|48572|file_B|episode1/);
  }finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage}
});
