import test from 'node:test';
import assert from 'node:assert/strict';
import {trackCatalog,resolveCatalog,matchTrack,outgoing,NO_SUB} from '../src/tracks.js';
import {TrackSelection} from '../src/track-selection.js';
import {trackUI,prepareNativeTracks} from '../src/native-tracks.js';

const media='movie_a';
const a={guid:'track_cn',index:'1',language:'chi',channels:6,codec_name:'eac3',media_guid:media};
const b={guid:'track_en',index:2,language:'eng',channels:2,codec_name:'aac',media_guid:media};
const sub={guid:'cc_text',index:4,language:'chi',codec_name:'subrip',media_guid:media,is_external:'0'};
const ext={guid:'cc_outer',language:'en',format:'srt',media_guid:media,is_external:1};
const catalog=()=>trackCatalog(media,{audio_guid:b.guid,subtitle_guid:sub.guid},
  {media_guid:media,audio_guid:a.guid,subtitle_guid:NO_SUB},
  {audio_streams:[b,a],subtitle_streams:[ext,sub]});
const engine=()=>({audios:[
  {index:1,lang:'zho',channels:6,codec:'eac3',ok:true},
  {index:2,lang:'eng',channels:2,codec:'aac',ok:true}],
  file:{text:{tracks:[{lang:'zh',index:4,codec:'S_TEXT/UTF8'}]}},selected:0});

test('read the active session ahead of old server defaults, not the menu order',()=>{
 const c=catalog(),s=new TrackSelection(c,assert.fail),e=engine();
 assert.equal(s.bind(e,{id:media},[{id:ext.guid}]),'m0');
 assert.equal(e.selected,1);
 assert.deepEqual(s.parameters(),{});
 s.select('audio',0);s.select('subs','r'+ext.guid);
 assert.deepEqual(s.parameters(),{audio:1,subs:0});
 const picked=outgoing(c,s.parameters());
 assert.equal(picked.audio.id,a.guid);assert.equal(picked.subs.id,ext.guid);
 s.select('subs','off');
 assert.equal(outgoing(c,s.parameters()).subs.id,NO_SUB);
 s.select('subs','file');
 assert.deepEqual(s.parameters(),{audio:1});
 s.select('audio',-1);
 assert.deepEqual(s.parameters(),{});
});
test('exact external subtitle follows only its own file, disabled remains off',()=>{
 const c=catalog(),notices=[];
 c.subId=ext.guid;
 const s=new TrackSelection(c,t=>notices.push(t));
 assert.equal(s.bind(engine(),{id:media},[{id:ext.guid,media}]),'r'+ext.guid);
 assert.equal(s.bind(engine(),{id:'movie_b'},[{id:ext.guid,media}]),'off');
 assert.equal(notices.length,1);
 c.subId=NO_SUB;
 assert.equal(s.bind(engine(),{id:media},[{id:ext.guid,media}]),'off');
 assert.deepEqual(s.parameters(),{});
});
test('ambiguous titles, forced text and commentary are not interchangeable',()=>{
 const main={index:2,lang:'eng',name:'Original'},director={index:3,lang:'en',name:'Commentary'};
 assert.equal(matchTrack({lang:'en'},[main,director],false),main);
 assert.equal(matchTrack({lang:'en'},[director],false),null);
 assert.equal(matchTrack(main,[{...director,index:2}],true),null);
 assert.equal(matchTrack({lang:'zh'},[{lang:'chi',forced:true}],false),null);
 assert.equal(matchTrack({lang:'chi',name:'简体'},[{lang:'chi',name:'繁体'}],false),null);
 const same=[{...main},{...main,index:3}];
 assert.equal(matchTrack(main,same,false),null);
 assert.equal(matchTrack(main,same,true),same[0]);
 assert.equal(matchTrack({index:2,lang:'jpn'},[main],true),null);
 assert.equal(matchTrack({lang:'und'},[{lang:'und'}],false),null);
});
test('quality changes match language across encodes, not the previous ordinal',()=>{
 const c=catalog(),s=new TrackSelection(c,assert.fail);
 const f=engine();
 s.bind(f,{id:media},[]);
 s.select('audio',0);s.select('subs','off');
 const alt=engine();alt.audios=[{...alt.audios[1],index:1},{...alt.audios[0],codec:'aac',channels:2,index:2}];
 assert.equal(s.bind(alt,{id:'movie_b'},[]),'off');assert.equal(alt.selected,1);
 s.select('audio',0);assert.deepEqual(s.parameters(),{audio:0,subs:-1});
 assert.deepEqual(outgoing(c,s.parameters()),{subs:{id:NO_SUB}});
});
test('unsupported selections do not overwrite the native track with a fallback',()=>{
 const c=catalog(),notices=[];
 const s=new TrackSelection(c,t=>notices.push(t)),e=engine();
 e.audios[1].ok=false;e.file.text.tracks=[];
 assert.equal(s.bind(e,{id:media},[]),'off');assert.equal(e.selected,0);
 assert.deepEqual(s.parameters(),{});assert.match(notices[0],/音轨和字幕/);
});
test('invalid identifiers, wrong file, denied tracks, bitmap and arbitrary slot values are rejected',()=>{
 const c=trackCatalog(media,{}, {media_guid:media,audio_guid:b.guid}, {
   audio_streams:[b,b,{...a,media_guid:'movie_b'},{...a,can_play:0},{...a,guid:'https://invalid'}],
   subtitle_streams:[{...sub,is_bitmap:1},{...ext,media_guid:'movie_c'},{...ext,disabled:true}]});
 assert.equal(c.audio.length,1);assert.deepEqual(c.subs,[]);
 for(const x of ['0',null,{},-9,999,0.42,'_no_display_'])assert.deepEqual(outgoing(c,{audio:x,subs:x}),{});
 assert.deepEqual(outgoing(c,{audio:0}),{});
 assert.equal(trackUI({at(){}}),undefined);
});
test('a per-file catalog supplements a file-only list and never another file or an explicit denial',async()=>{
 const streams={files:[{guid:media},{guid:'movie_b'}],audio_streams:[{...b,can_play:0}]};
 const detail={file_stream:{guid:media},audio_streams:[a,b],subtitle_streams:[ext,sub]};
 const from=async(cached,load)=>resolveCatalog(media,{}, {},streams,cached,load);
 const cached=await from(detail,()=>{throw Error('unneeded')});
 assert.deepEqual(cached.catalog.audio.map(t=>t.id),[a.guid]);
 assert.deepEqual(cached.catalog.subs.map(t=>t.id),[ext.guid,sub.guid]);
 const wrong={...detail,file_stream:{guid:'movie_b'}};
 let n=0;
 const loaded=await from(wrong,async file=>{n++;return {code:0,data:file===media?detail:wrong}});
 assert.equal(n,1);assert.deepEqual(loaded.catalog,cached.catalog);
 assert.deepEqual((await from(null,async()=>({code:0,data:wrong}))).catalog.subs,[]);
 assert.deepEqual((await from(null,async()=>({code:0,data:{...detail,file_stream:{guid:media,can_play:0}}}))).catalog.audio,[]);
 assert.deepEqual((await from(null,async()=>{throw Error('unavailable')})).catalog.audio,[]);
 const full=await resolveCatalog(media,{}, {},detail,null,()=>{n++});
 assert.equal(n,1);assert.equal(full.catalog.audio.length,2);
});
test('a failed native handoff puts both menus back and removes the pending cache',async()=>{
 const controls={};
 const settings={media_guid:media,audio_guid:b.guid,subtitle_guid:sub.guid};
 const p={plugins:controls,root:{isConnected:true,contains:()=>true},config:{mediaConfig:settings}};
 const store=()=>{let value;return {get:()=>value,set:v=>value=v,clear:()=>value=undefined,del:()=>value=undefined}};
 const ui={audio:store(),captions:store(),created:({pluginName,pluginInstance})=>{
   controls[pluginName.toLowerCase()].root.firstElementChild=!!pluginInstance;
 }};
 ui.audio.set({audio_guid:b.guid});
 controls.settingsplugin={root:{firstElementChild:true},setAudioGuid:v=>settings.audio_guid=v};
 controls.subtitleplugin={root:{firstElementChild:true},setSubtitleGuid:v=>{if(v===NO_SUB)throw Error();settings.subtitle_guid=v}};
 const state=await prepareNativeTracks(ui,p,catalog(),{audio:1,subs:-1},()=>true);
 assert.deepEqual(state,{fields:{},missing:true});
 assert.equal(settings.audio_guid,b.guid);assert.equal(settings.subtitle_guid,sub.guid);
 assert.deepEqual(ui.audio.get(),{audio_guid:b.guid});assert.equal(ui.captions.get(),undefined);
 assert(Object.values(controls).every(c=>c.root.firstElementChild));
});
test('an incompatible or stale player is left alone',async()=>{
 for(const current of [true,false]){
   const result=await prepareNativeTracks(null,null,catalog(),{audio:1,subs:-1},()=>current);
   assert.deepEqual(result,{fields:{},missing:true});
 }
});
