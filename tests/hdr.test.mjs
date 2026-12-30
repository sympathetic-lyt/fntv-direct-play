import test from 'node:test';
import assert from 'node:assert/strict';
import {HdrSurface,hdrTransfer} from '../src/hdr.js';

const pq={primaries:'bt2020',transfer:'pq'};
test('Only actual BT.2020 PQ and HLG frames enter the HDR surface',()=>{
  assert.equal(hdrTransfer(pq),'pq');
  assert.equal(hdrTransfer(pq,8),'pq');
  assert.equal(hdrTransfer({...pq,transfer:'hlg'},7),'hlg');
  assert.equal(hdrTransfer(pq,5),'');
  assert.equal(hdrTransfer({...pq,primaries:'bt709'}),'');
  for(const transfer of ['bt709','linear','iec61966-2-1',null])assert.equal(hdrTransfer({...pq,transfer}),'');
  assert.equal(hdrTransfer(null),'');
});

test('SDR and browsers missing a generator do not touch the decoded frame or restart',t=>{
  const screen=Object.assign(new EventTarget(),{matches:false});
  t.after(()=>delete globalThis.matchMedia);
  globalThis.matchMedia=()=>screen;
  const never=()=>assert.fail('unexpected HDR action');
  const surface=new HdrSurface({requestVideoFrameCallback:never},never,never);
  const frame={clone:never};
  assert.equal(surface.submit(frame,'pq'),false);
  screen.matches=true;screen.dispatchEvent(new Event('change'));
  assert.equal(surface.submit(frame,'pq'),false);
  assert.equal(surface.submit(frame,''),false);
  assert(!surface.active&&!surface.pending);
});

test('Stale HDR failures cannot restart a later seek or a replacement file',async t=>{
  t.after(()=>delete globalThis.matchMedia);
  globalThis.matchMedia=()=>new EventTarget();
  let count=0;
  const surface=new HdrSurface({},()=>{},()=>count++);
  const old=surface.pipe={};
  surface.fail(old);
  const latest=surface.pipe={ready:true};
  await Promise.resolve();
  assert.equal(count,0);
  surface.fail(old);
  assert.equal(surface.pipe,latest);
  surface.fail(latest);
  await Promise.resolve();
  assert.equal(count,1);
});
