import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInfo} from '../src/common.js';
import {resolution,descriptions,preferredFile,rememberOriginal,selectOriginal} from '../src/qualities.js';

test('Cropped cinema formats are grouped by actual source dimensions, never by name',()=>{
 for(const [w,h,label] of [[3840,1744,'4K'],[4096,2160,'4K'],[1920,800,'1080p'],[1920,1080,'1080p'],
   [1280,536,'720p'],[854,480,'480p'],[720,576,'576p'],[0,0,''],[7680,4320,'8K']])
   assert.equal(resolution({width:w,height:h,name:'8K.mp4'}),label);
});
test('List contains only distinct authorized files for this episode, ordered by resolution',()=>{
 const info={guid:'episode1',media_guid:'small_01',ts:240};
 const result=normalizeInfo(info,{files:[
   {guid:'small_01'},{guid:'large_01'},{guid:'large_01'},{guid:'other_01',item_guid:'episode2'},
   {guid:'cannot_1',can_play:false}],
   video_streams:[{media_guid:'large_01',width:3840,height:1744,bit_rate:15030000,codec_name:'hevc'},
     {media_guid:'small_01',width:1920,height:872,bit_rate:6200000,codec_name:'h264'}]},'episode1');
 const items=descriptions(result.files);
 assert.deepEqual(items.map(v=>v.label),['4K','1080p']);
 assert.equal(items[0].detail,'HEVC · 15 Mbps');
 assert.equal(items[1].detail,'H.264 · 6.2 Mbps');
 assert.equal(preferredFile(result.files,{quality:'4K'}).id,'large_01');
 assert.equal(preferredFile(result.files,{exact:'small_01',quality:'4K'}).id,'small_01');
 assert.equal(preferredFile(result.files,{exact:'missing0',quality:'8K'}).id,'small_01');
});
test('Duplicate resolutions remain individually selectable and absent data does not invent choices',()=>{
 const rows=descriptions([{width:1920,codec:'h264',name:'A.mkv',size:2**30},
    {width:1920,codec:'HEVC',name:'B.mkv',size:2**31},{name:'unknown.mkv'}]);
 assert.deepEqual(rows.map(v=>v.label),['1080p','1080p','unknown.mkv']);
 assert.equal(rows[0].caption,'A.mkv');
 assert.equal(rows[1].detail,'HEVC · 2.00 GiB');
 assert.equal(rows[2].detail,'');
});
test('Local preference remembers the file per episode and the quality for a new episode without saving file names',async()=>{
 const storage=new Map();
 const prev=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:key=>storage.get(key),setItem:(key,v)=>storage.set(key,v)},configurable:true});
 try{
   const a={item:'episodeA',files:[{id:'source_A',width:3840},{id:'source_B',width:1920,name:'originalfile'}]};
   const b={item:'episodeB',files:[{id:'source_C',width:3840},{id:'source_D',width:1920}]};
   await rememberOriginal(a,a.files[1]);
   assert.equal((await selectOriginal(b)).id,'source_D');
   await rememberOriginal(b,b.files[0]);
   assert.equal((await selectOriginal(a)).id,'source_B');
   assert.doesNotMatch([...storage.values()].join(''),/source_|originalfile|episodeA/);
 }finally{if(prev)Object.defineProperty(globalThis,'localStorage',prev);else delete globalThis.localStorage}
});
