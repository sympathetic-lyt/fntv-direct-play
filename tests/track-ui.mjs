// Synthetic native settings controls for the release test. No fnOS code.
export const trackLib=`
function store(){
 let value;
 const del=()=>{value=undefined};
 return {set:v=>value=v,get:()=>value,del,clear:del};
}
export const lr=store(),Vt=store();
export function at({pluginInstance,pluginName}){
 const node=window.fixture.plugins[pluginName.toLowerCase()].root;
 node.replaceChildren();
 if(!pluginInstance)return;
 node.append(document.createElement('span'));
 const audio=pluginName==='SettingsPlugin';
 const data=(audio?lr:Vt).get();
 if(!data)throw Error('missing selection');
 if(audio)window.ops.audioIndex=data.audio_index;
 else Vt.del();
}`;
export const sampleTracks={
 // Deliberately reverse the menu order relative to the physical file.
 audio_streams:[
   {media_guid:'fixture_video',guid:'track_en',index:2,language:'eng',codec_name:'aac',channels:2},
   {media_guid:'fixture_video',guid:'track_cn',index:1,language:'chi',codec_name:'eac3',channels:6}],
 subtitle_streams:[{media_guid:'fixture_video',guid:'text_cc',index:3,language:'chi',codec_name:'subrip'}]
};
export function setupTrackControls(){
 const p=window.fixture,config=p.config.mediaConfig;
 Object.assign(config,{audio_guid:'track_en',subtitle_guid:'text_cc'});
 const control=(id,method)=>{
   const root=document.createElement('div');
   root.append(document.createElement('span'));p.root.append(root);
   return {root,[method](value){this[id]=config[id]=value}};
 };
 p.plugins.settingsplugin=control('audio_guid','setAudioGuid');
 p.plugins.subtitleplugin=control('subtitle_guid','setSubtitleGuid');
}
