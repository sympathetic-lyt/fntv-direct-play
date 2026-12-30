import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getRoute,normalizeInfo,isId,validateRange,identify,clock,formatBytes,parseSubtitles,activeCue} from '../src/common.js';

test('Targets playable detail pages only',()=>{
 const id='demo0000000000000000000000000001';
 for(const [path,type] of [['movie','movie'],['tv/episode','tv/episode'],['other','other'],['tv/season','tv/season']]){
   assert.deepEqual(getRoute('/v/'+path+'/'+id+'/', ''), {kind:type,id});
 }
 assert.equal(getRoute('/v',''),null);
 assert.equal(getRoute('/v/login',''),null);
 assert.equal(getRoute('/v/movie/..',''),null);
 assert.equal(getRoute('/v/movie/abc/extra',''),null);
 assert.equal(getRoute('/v/video/'+id,'')?.kind,'video');
 assert.equal(isId('https://otherhost/'),false);
 assert.equal(isId('a&b'),false);
 assert.equal(getRoute('/v/','#/movie/'+id).id,id);
});
test('Media identifiers stay distinct from the movie id; obey visibility and play permissions',()=>{
 const src={guid:'item0011',media_guid:'media001',ts:77,item:{can_play:1,title:'夜航'}};
 const list={files:[{guid:'media002',file_name:'B.mkv'},{guid:'media001',file_name:'A.mkv'},{guid:'media003',can_play:0},{guid:'bad#id'}],video_streams:[{media_guid:'media001',codec_name:'hevc',dv_profile:8}]};
 const res=normalizeInfo(src,list,'item0011');
 assert.deepEqual(res.files.map(v=>v.id),['media001','media002']);
 assert.equal(res.resume,77);assert.equal(res.title,'夜航');assert.equal(res.files[0].dv,8);
 assert.throws(()=>normalizeInfo({item:{can_play:0},media_guid:'media001'},list,'item0011'),/权限/);
 assert.throws(()=>normalizeInfo(src,{files:[{guid:'media001',can_play:0}]},'item0011'),/权限/);
 assert.throws(()=>normalizeInfo({guid:'item0011'}, {},'item0011'),/原片/);
 assert.equal(normalizeInfo({guid:'item0011'},list,'item0011').files[0].id,'media002');
});
test('206 byte ranges must agree exactly, including files over 4 GiB',()=>{
 const end=7900000123;
 assert.equal(validateRange(206,'bytes 7900000100-7900000122/7900000123',7900000100,7900000200,end),end);
 for(const [status,cr] of [[200,null],[206,'bytes 90-200/300'],[206,'bytes 0-23/*'],[302,null],[403,null],[416,null]]){
   assert.throws(()=>validateRange(status,cr,0,24));
 }
 assert.throws(()=>validateRange(206,'bytes 0-23/99',0,24,98));
 assert.equal(identify(Uint8Array.from([0x1a,0x45,0xdf,0xa3,0,0,0,0])),'MKV');
 assert.equal(identify(new TextEncoder().encode('0000ftypisom')),'MP4');
 for(const v of ['#EXTM3U\n','<html>Oops</html>','{"code":403}','Bad data'])assert.throws(()=>identify(new TextEncoder().encode(v)));
});
test('Time, byte and subtitle formatting',()=>{
 assert.equal(clock(0),'00:00');assert.equal(clock(3661.98),'1:01:01');assert.equal(clock(-7),'00:00');assert.equal(formatBytes(1048576),'1.0 MiB');
 const c=parseSubtitles('\uFEFF1\r\n00:00:02,000 --> 00:00:04,500\r\n<i>你好</i>\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,000\r\n{\\an8}World');
 assert.equal(activeCue(c,2.5),'你好');assert.equal(activeCue(c,4.5),'');assert.equal(activeCue(c,5.1),'World');
 assert.equal(activeCue(parseSubtitles('WEBVTT\n\n00:02.000 --> 00:05.000 align:center\nHello'),3),'Hello');
});
