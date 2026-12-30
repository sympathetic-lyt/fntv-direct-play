import {formatBufferTime} from './common.js';

// Local diagnostics use the same two-column layout and header position as
// fnOS. A stopped transcode session has no valid statistics to show here.
export function detailsPanel(root,signal,control){
 let box,fields,bufferValue,lastClock;
 const tooltip=document.createElement('style');
 // Reuse the exact snapshot that drives the native progress bar. Retain it
 // while closed so opening the panel during a long pause also works.
 function clock(data){
   lastClock=data;
   if(!bufferValue)return;
   const text=formatBufferTime(data.at,data.buffered);
   if(bufferValue.textContent!==text)bufferValue.textContent=text;
 }
 function close(){
   if(!box)return;
   tooltip.remove();box.remove();box=fields=bufferValue=null;control('info',false);
 }
 function toggle(){
   if(box)return close();
   box=document.createElement('div');
   box.dataset.fnDetails='';box.setAttribute('role','dialog');box.setAttribute('aria-label','播放详细信息');
   const shadow=box.attachShadow({mode:'open'});
   shadow.innerHTML=`<style>
    :host{position:absolute;z-index:8;right:min(20px,3vw);top:min(56px,9vh);width:min(560px,94vw);max-height:min(530px,76vh);padding:16px;overflow:auto;box-sizing:border-box;background:rgba(0,0,0,.78);border:1px solid #ffffff29;border-radius:24px;color:#ffffffc7;text-align:left;font:500 13px/20px "PingFang SC","Microsoft YaHei",system-ui,sans-serif;cursor:auto}
    button{border:0;background:none;color:inherit;padding:0;float:right;display:grid;place-items:center;width:24px;height:24px;cursor:pointer;border-radius:50%}button:hover{background:#ffffff1f;color:#fff}
    h3,h4{color:#fffffff2;font-size:14px;line-height:20px;font-weight:600;margin:18px 0 6px}h4{display:flex;align-items:center;gap:6px;margin:6px 0}
    svg{height:16px;width:16px}section{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}p{margin:0;overflow-wrap:anywhere}
    [data-buffer-time]{font-variant-numeric:tabular-nums}
    @media(max-width:460px){section{grid-template-columns:1fr} :host{border-radius:16px}}
   </style>
   <button type="button" aria-label="关闭播放信息"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m4 4 12 12 M16 4 4 16"/></svg></button>
   <p>播放类型　 本机直放</p><p data-value="source"></p>
   <h3>播放信息</h3>
   <section>
    <div><p>缓冲时长　 <span data-buffer-time>0.00 s</span></p><p data-value="dimensions"></p><p data-value="rate"></p><p data-value="codec"></p><p data-value="audio"></p><p data-value="channels"></p></div>
    <div><p>解码方式　 WebCodecs 硬件优先</p><p data-value="frames"></p><p data-value="dropped"></p><p data-value="bytes"></p><p data-value="requests"></p></div>
   </section>
   <h3>媒体源信息</h3>
   <p data-value="format"></p><p data-value="size"></p>
   <section>
    <div><h4><svg viewBox="0 0 20 20" fill="currentColor"><rect x="1" y="4" width="12" height="12" rx="2"/><path d="M14 8 19 5V15L14 12Z"/></svg>视频</h4><p data-value="codec"></p><p data-value="dimensions"></p><p data-value="mode"></p><p data-value="duration"></p></div>
    <div><h4><svg viewBox="0 0 20 20" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round"><rect x="2" y="2" width="16" height="16" rx="3"/><path d="M6 9v2m4-6v10m4-8v6"/></svg>音频</h4><p data-value="audio"></p><p data-value="channels"></p></div>
   </section>`;
   fields=shadow.querySelectorAll('[data-value]');
   bufferValue=shadow.querySelector('[data-buffer-time]');
   if(lastClock)clock(lastClock);
   shadow.querySelector('button').onclick=close;
   for(const event of ['pointerdown','mousedown','click','dblclick','wheel'])box.addEventListener(event,e=>e.stopPropagation());
   const id=root.querySelector('[data-fn-widget="header"] > div > :last-child .inline-flex')?.getAttribute('aria-describedby');
   if(id){
     tooltip.textContent='.semi-portal:has(#'+CSS.escape(id)+'[role="tooltip"]){display:none!important}';
     document.documentElement.append(tooltip);
   }
   root.append(box);control('info',true);
 }
 const names={source:'',dimensions:'分辨率',rate:'码率',frames:'显示帧率',codec:'视频编码',mode:'画面',audio:'音频编码',
   channels:'声道',format:'封装容器',size:'文件大小',duration:'时长',dropped:'跳帧',bytes:'累计读取',requests:'请求次数'};
 function update(stats){
   if(!box)return;
   for(const field of fields){
     const key=field.dataset.value,val=stats[key];
     field.hidden=val==null||val===''||key==='channels'&&!val;
     const text=(names[key]?names[key]+'　 ':'')+String(val??'');
     if(field.textContent!==text)field.textContent=text;
   }
 }
 document.addEventListener('keydown',e=>{
   if(e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.target.closest?.('input,textarea,select,[contenteditable=true]'))return;
   if(e.code==='KeyI'||e.key==='Escape'&&box){e.stopImmediatePropagation();e.preventDefault();toggle()}
 },{signal,capture:true});
 signal.addEventListener('abort',close,{once:true});
 return {toggle,close,update,clock};
}
