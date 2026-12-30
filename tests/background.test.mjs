import test from 'node:test';
import assert from 'node:assert/strict';
import {registration,hostPattern} from '../src/origin.js';

const id='fntv-fixture';
const first='http://player.test:48572', second='https://second.test';
const ext='chrome-extension://'+id+'/';
const popup={id,url:ext+'popup.html',frameId:0};
const page={id,frameId:0,tab:{id:11},documentId:'fixture',url:first+'/v/video/demo_episode',origin:first};
const frame={id,frameId:4,tab:{id:11},url:ext+'frame.html'};
const event=()=>({addListener(fn){this.run=fn}});
let seq=0;
async function mock(t){
  const grants=new Set(),data={},scripts=new Map();
  const tab={id:11,active:true,url:page.url};
  const tabs=new Map([[tab.id,tab]]);
  const api={
    tabs:{get:async id=>{assert(tabs.has(id));return tabs.get(id)},onRemoved:event()},
    runtime:{id,onInstalled:event(),onStartup:event(),onMessage:event()},
    permissions:{
      contains:async p=>grants.has(p.origins[0]),remove:async p=>grants.delete(p.origins[0]),onRemoved:event()
    },
    storage:{local:{get:async()=>({...data}),set:async value=>Object.assign(data,value),remove:async keys=>{for(const k of [keys].flat())delete data[k]}}},
    scripting:{
      getRegisteredContentScripts:async()=>[...scripts.values()],
      unregisterContentScripts:async args=>{for(const key of args.ids)scripts.delete(key)},
      registerContentScripts:async arr=>{for(const s of arr){assert(!scripts.has(s.id));scripts.set(s.id,s)}},
      updateContentScripts:async arr=>{for(const s of arr){assert(scripts.has(s.id));scripts.set(s.id,s)}}
    }
  };
  globalThis.chrome=api;
  t.after(()=>{delete globalThis.chrome});
  await import('../src/background.js?test='+(++seq));
  const send=(sender,type,data={})=>new Promise(resolve=>api.runtime.onMessage.run({type,...data},sender,resolve));
  const bind=async origin=>{
    tab.url=origin+'/v/video/demo_episode?media_guid=fixture_video';
    grants.add(hostPattern(origin));
    return send(popup,'bind',{origin,tabId:11});
  };
  return {api,tab,tabs,send,bind,scripts,grants,data};
}
test('Only popup can bind an active tab with the requested grant, no path is saved',async t=>{
  const {send,bind,data,grants,tab,scripts}=await mock(t);
  for(const sender of [page,frame,{...popup,id:'other'},{...popup,frameId:2}])
    assert.equal(await send(sender,'bind',{origin:first,tabId:11}),false);
  assert.equal(await send(popup,'bind',{origin:first,tabId:11}),false);
  tab.active=false;
  assert.equal(await bind(first),false);
  assert.equal(grants.size,0);
  tab.active=true;
  assert.equal((await bind(first)).ok,true);
  assert.deepEqual(data,{servers:[first]});assert.deepEqual([...scripts.values()],registration([first]));
  assert.equal((await send(page,'activate')).origin,first);
  assert.equal(await send({...page,origin:second},'activate'),false);
});
test('A frame can consume a single invitation only on its own tab and origin',async t=>{
  const {send,bind,api}=await mock(t);
  await bind(first);
  const ticket=(await send(page,'invite')).key;
  const accept=(sender=frame,origin=first)=>send(sender,'accept',{origin,ticket});
  assert.equal(await accept({...frame,tab:{id:13}}),false);
  assert.equal(await accept(frame,second),false);
  assert.equal(await accept({...frame,url:ext+'popup.html'}),false);
  assert.equal(await accept(),true);
  assert.equal(await accept(),false);
  const pending=await send(page,'invite');
  api.tabs.onRemoved.run(11);
  assert.equal(await send(frame,'accept',{origin:first,ticket:pending.key}),false);
});
const port='http://player.test:48573';
test('Bindings coexist, duplicate adds are idempotent and removal must be explicit',async t=>{
  const {send,bind,grants,data,scripts}=await mock(t);
  await bind(first);
  await bind(port);
  await bind(second);
  await bind(first);
  assert.deepEqual(data,{servers:[first,port,second]});
  assert.deepEqual([...scripts.values()],registration([first,port,second]));
  assert.deepEqual([...grants],[hostPattern(first),hostPattern(second)]);
  assert.equal((await send(page,'activate')).origin,first);
  assert.equal(await send(page,'forget',{origin:first}),false);
  assert.equal(await send(popup,'forget'),false);
  assert.equal(await send(popup,'forget',{origin:first+'/v'}),false);
  assert.equal(await send(popup,'forget',{origin:'https://other.test'}),false);
  assert.deepEqual(data,{servers:[first,port,second]});
  assert.deepEqual(await send(popup,'forget',{origin:first}),{ok:true,released:true});
  assert.deepEqual(data,{servers:[port,second]});
  assert.equal(await send(page,'invite'),false);
  assert.deepEqual([...grants],[hostPattern(first),hostPattern(second)]);
  assert.deepEqual([...scripts.values()],registration([port,second]));
  await send(popup,'forget',{origin:port});
  assert.deepEqual([...grants],[hostPattern(second)]);
  assert.deepEqual(data,{servers:[second]});
  await send(popup,'forget',{origin:second});
  assert.equal(grants.size,0);assert.equal(scripts.size,0);assert.deepEqual(data,{});
});
test('Browser restart repairs registration and permission revocation disables the site',async t=>{
  const {send,bind,api,grants,data,scripts}=await mock(t);
  await bind(first);scripts.clear();
  await api.runtime.onStartup.run();
  assert.deepEqual([...scripts.values()],registration([first]));
  grants.clear();
  assert.equal(await send(page,'invite'),false);
  await api.permissions.onRemoved.run();
  assert.deepEqual(data,{});assert.equal(scripts.size,0);
});
test('A failed add rolls back scripts, storage and the new permission',async t=>{
  const {api,bind,data,grants,scripts}=await mock(t);
  await bind(first);
  api.storage.local.set=async()=>{throw Error('write failure')};
  assert.equal(await bind(second),false);
  assert.deepEqual(data,{servers:[first]});
  assert.deepEqual([...grants],[hostPattern(first)]);
  assert.deepEqual([...scripts.values()],registration([first]));
});
test('Upgrade carries over only authorized beta 1 sites and handles an interrupted migration',async t=>{
  const {api,data,grants,scripts,send}=await mock(t);
  data.server=first;
  grants.add(hostPattern(first));
  assert.equal((await send(page,'activate')).origin,first);
  await api.runtime.onInstalled.run();
  assert.deepEqual(data,{servers:[first]});
  assert.deepEqual([...scripts.values()],registration([first]));
  data.server=second;
  await api.runtime.onStartup.run();
  assert.deepEqual(data,{servers:[first]});
  grants.clear();
  delete data.servers;
  data.server=first;
  await api.runtime.onInstalled.run();
  assert.deepEqual(data,{});assert.equal(scripts.size,0);
});
test('Revoking one host removes its ports while another scheme and another host remain',async t=>{
  const {api,data,grants,scripts,bind}=await mock(t);
  const https='https://player.test:48572';
  for(const site of [first,port,second,https])await bind(site);
  grants.delete(hostPattern(first));
  await api.permissions.onRemoved.run();
  assert.deepEqual(data,{servers:[second,https]});
  assert.deepEqual([...scripts.values()],registration([second,https]));
  scripts.delete('fntv-player');
  await api.runtime.onStartup.run();
  assert.deepEqual([...scripts.values()],registration([second,https]));
});
test('Two active tabs can bind concurrently, but invitations are origin-specific',async t=>{
  const {send,bind,tabs,data,grants}=await mock(t);
  tabs.set(12,{id:12,active:true,url:second+'/v'});
  grants.add(hostPattern(second));
  const add=async()=>send(popup,'bind',{origin:second,tabId:12});
  const concurrent=await Promise.all([bind(first),add()]);
  assert(concurrent.every(res=>res.ok));
  assert.deepEqual(data,{servers:[first,second]});
  const b={...page,origin:second,tab:{id:12},url:second+'/v'};
  const aKey=(await send(page,'invite')).key, bKey=(await send(b,'invite')).key;
  assert.equal(typeof aKey,'string');assert.equal(typeof bKey,'string');
  assert.equal(await send(frame,'accept',{origin:second,ticket:aKey}),false);
  assert.equal(await send(frame,'accept',{origin:first,ticket:bKey}),false);
  await send(popup,'forget',{origin:second});
  assert.equal(await send(frame,'accept',{origin:first,ticket:aKey}),true);
  await add();
  assert.equal(await send({...frame,tab:{id:12}},'accept',{origin:second,ticket:bKey}),false);
  const pending=(await send(page,'invite')).key;
  tabs.get(11).url=second+'/v';
  assert.equal(await send(frame,'accept',{origin:first,ticket:pending}),false);
});
test('Failed changes on a shared host leave other ports and tabs intact',async t=>{
  const {api,tab,bind,send,grants,scripts,data}=await mock(t);
  await bind(first);
  tab.active=false;
  assert.equal(await bind(port),false);
  assert.deepEqual([...grants],[hostPattern(first)]);
  tab.active=true;
  await bind(second);
  api.storage.local.set=async()=>{throw Error('write failure')};
  assert.equal(await send(popup,'forget',{origin:first}),false);
  assert.equal(await bind(port),false);
  assert.deepEqual([...grants],[hostPattern(first),hostPattern(second)]);
  assert.deepEqual(data,{servers:[first,second]});
  assert.deepEqual([...scripts.values()],registration([first,second]));
});
test('Failed permission cleanup after a removal cannot re-enable a removed site',async t=>{
  const {api,bind,data,send,scripts}=await mock(t);
  await bind(first);await bind(second);
  api.permissions.remove=async()=>{throw Error('policy')};
  assert.deepEqual(await send(popup,'forget',{origin:first}),{ok:true,released:false});
  await api.runtime.onStartup.run();
  assert.deepEqual(data,{servers:[second]});
  assert.deepEqual([...scripts.values()],registration([second]));
  assert.equal(await send(page,'activate'),false);
});
