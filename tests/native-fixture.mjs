// Minimal public UI contract. All player state and all media are synthetic.
export const mod='/v/assets/14a77ac952fc83b785b65592c335e16d-LOCAL123.js';
export const ui='/v/assets/74c95604043427f0bee1d0e16bfa53af-CcRWVcel.js';
export const code=`
const get=async(url,p)=>fetch(url,p?{method:'POST',body:JSON.stringify(p)}:{}).then(r=>r.json());
export const o={play:{
 info:p=>get('/v/api/v1/play/info',p),
 play:async p=>{window.ops.start++;if(window.slowNative)await new Promise(r=>setTimeout(r,window.slowNative));return {code:0,data:{play_link:'sample-play-session'}}},
 quit:async p=>{
   if(p.playLink!=='sample-play-session')throw Error('wrong session');
   window.ops.quit++;return {code:window.refuseQuit?1:0}
 }
},stream:{list:({guid})=>get('/v/api/v1/stream/list/'+guid)}};
`;
export const lib=`
export const cn={instManager:{find:f=>window.fixture&&f(window.fixture)?window.fixture:null}};
export function ut(fields){
 if(!window.fixture)throw Error();
 window.ops.trackFields=fields;
 window.ops.regenerate++;
 window.startFixture();
}`;
export const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>飞牛影视 · 模拟播放页</title>
<link rel="modulepreload" href="${mod}"><link rel="modulepreload" href="${ui}">
<style>
body{margin:0;background:#090a0c;color:#fff;font:500 14px/20px "Microsoft YaHei UI",system-ui,sans-serif}
*{box-sizing:border-box}
video{display:block;position:absolute;width:100%;height:100%;background:linear-gradient(0deg,black,transparent 21%,transparent 85%,black),radial-gradient(ellipse at 82% 50%,#5c453b,transparent 48%),linear-gradient(125deg,#183141 10%,#315260 38%,#171c24 60%,#283134)}
.xgplayer{position:fixed;inset:0}#bar{position:absolute;right:10px;left:10px;bottom:0;height:62px;display:flex;align-items:center;gap:22px;font-size:16px;color:#ffffffc9;border-top:3px solid #ffffff42}
#bar:before{content:"";position:absolute;top:-3px;left:0;width:54%;border-top:3px solid #327adc}
#bar>span:first-child{flex:1;font-size:14px}
#open{color:white;cursor:pointer}
#fixtureTitle{position:absolute;left:20px;top:24px;font-size:20px}
.trim-ui__player--popover{position:fixed;bottom:64px;right:100px;background:#000b;border:1px solid #ffffff29;border-radius:12px;backdrop-filter:blur(7px)}
.flex{display:flex}.flex-col{flex-direction:column}.gap-2{gap:8px}.p-2{padding:8px}.justify-between{justify-content:space-between}.w-full{width:100%}
.heading{padding:6px 6px 14px;border-bottom:1px solid #ffffff29;cursor:pointer}
.heading .sub{color:#fffc}
.option{padding:6px 12px;border-radius:6px;cursor:pointer;min-height:32px}
.option:hover{background:#ffffff1c}
.selected{color:#0083ff}
@media(max-width:600px){.trim-ui__player--popover{right:10px}}
</style></head><body>
<script type="module">
import {o} from '${mod}';
import '${ui}';
window.ops={start:0,quit:0,regenerate:0,stop:0,seek:0};
window.quality=localStorage.getItem('nativeFixtureQuality')||'原画';
window.menu=function(name='视频质量'){
 const other=name!=='视频质量';
 const heading='<div class="heading"><div class="flex items-center"><div class="group flex w-full justify-between"><div>'+name+'</div><div class="sub">'+(other?'返回':'自定义  〉')+'</div></div></div></div>';
 const rows=other?['返回'] : ['原画','1080p','720p','540p','480p','360p','自动'];
 document.getElementById('list').innerHTML=heading+rows.map(x=>'<div class="option group flex justify-between '+(window.quality===x?'selected':'')+'"><span>'+x+'</span>'+(x==='原画'?'<span>4K 15Mbps</span>':'')+'</div>').join('');
 document.querySelector('.heading').onclick=()=>menu(other?'视频质量':'自定义');
 document.querySelectorAll('.option').forEach(el=>el.onclick=()=>{
   if(!other){window.quality=el.firstChild.textContent;localStorage.setItem('nativeFixtureQuality',window.quality)}
   menu()
 });
};
window.mount=async function({media='fixture_video',at=0,paused=false,raw=false}={}){
 const id=location.pathname.split('/').at(-1);
 document.body.innerHTML='<div class="trim-mc__video-player--root"><div class="xgplayer"><video></video><div id="fixtureTitle">←　海岸线　·　第 2 集</div><div id="bar"><span>▶　　↶　↷　12:24 / 00:24:48</span><span>倍速</span><span>选集</span><span id="open">原画</span><span>CC　 ⚙　　 ◧　　 ⛶</span></div></div><div id="trim-ui__player-shared-mount-point-wrapper"><div class="trim-ui__player--popover"><div data-player-popper-content="true"><div class="w-[320px]" style="width:min(320px,90vw)"><div class="h-full"><div id="list" class="flex flex-col gap-2 p-2 text-white"></div></div></div></div></div></div></div>';
 const v=document.querySelector('video');
 let t=at,stopped=paused;
 v.pause=()=>{stopped=true};
 v.play=async()=>{stopped=false;v.dispatchEvent(new Event('play'))};
 Object.defineProperties(v,{currentTime:{get:()=>t,set:n=>{t=n;ops.seek++}},paused:{get:()=>stopped},readyState:{get:()=>4},duration:{get:()=>3600}});
 const p=window.fixture={root:document.querySelector('.xgplayer'),video:v,
  get currentTime(){return v.currentTime},set currentTime(n){v.currentTime=n},
  config:{playLink:'',mediaConfig:{item_guid:id,media_guid:media}},
  plugins:raw?{}:{hlsjsplugin:{hls:{stopLoad(){ops.stop++},startLoad(){ops.resume=true}}}}};
 document.getElementById('open').onmouseenter=()=>menu();
 menu();
 window.startFixture=async()=>{
   const result=await o.play.play({media_guid:media,startTimestamp:t});
   p.config.playLink=result.data.play_link;
   setTimeout(()=>{v.dispatchEvent(new Event('loadedmetadata'));v.dispatchEvent(new Event('canplay'));if(!paused)v.play()},30)
 };
 if(!raw)try{await startFixture()}catch(e){if(e.name!=='AbortError')throw e}
};
if(location.search.includes('emptyShell=1')&&localStorage.getItem('fn-direct:mode-v2')==='local'){
 document.body.insertAdjacentHTML('beforeend','<div class="trim-mc__video-player--root"><div class="size-full bg-black"></div></div>');
 setTimeout(async()=>{
   const reply=await o.play.play({media_guid:new URL(location.href).searchParams.get('media_guid')});
   if(reply.data.play_link==='')document.querySelector('.size-full').innerHTML='<div class="xgplayer"><video></video></div>';
 },50);
}else if(location.pathname.includes('/v/video/'))void mount({media:new URL(location.href).searchParams.get('media_guid')||'fixture_video'});
else document.body.insertAdjacentHTML('beforeend','<h1>影片详情</h1>');
</script></body></html>`;
