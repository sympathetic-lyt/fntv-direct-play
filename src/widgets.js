import {pictureWindow} from './picture.js';
import {detailsPanel} from './details.js';
import {siteVideo} from './site.js';

const popup='[data-player-popper-content="true"]';
const info='[data-fn-widget="header"] > div > :last-child .inline-flex';
const pip='[data-fn-widget="pip"]';
const audioName=/^(音频|音訊|Audio)$/i;
const textNode=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n};

// Keep fnOS in charge of opening, positioning, dismissing and navigating its
// own popovers. Replace only the choices which refer to the stopped stream.
export function nativeWidgets(root,signal,control,notice){
 const opts={capture:true,signal};
 const details=detailsPanel(root,signal,control),picture=pictureWindow(control,signal,notice);
 const video=siteVideo(),sheet=document.createElement('style');
 let model,closed=false;
 sheet.textContent=`
 [data-fn-track-list] > :not([data-fn-choices]){display:none!important}
 [data-fn-choices]{max-height:100%;overflow-y:auto;color:var(--semi-color-text-1,#ffffffc7);padding-top:4px}
 [data-fn-choices] button{box-sizing:border-box;width:100%;color:inherit;font:inherit;line-height:20px;text-align:left;display:flex;flex-direction:column;gap:1px;border:0;border-radius:6px;background:transparent;padding:6px 12px;cursor:pointer;margin:0 0 4px}
 [data-fn-choices] small{font-size:12px;opacity:.86;line-height:18px}
 [data-fn-choices] button:disabled{opacity:.45;cursor:default}
 [data-fn-choices] button:hover:enabled{background:var(--semi-color-fill-1,#ffffff19)}
 [data-fn-choices] button[aria-pressed="true"]{font-weight:600;color:var(--semi-color-primary,#007aff)}
 [data-fn-summary]{font-size:0!important;max-width:68%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 [data-fn-summary]::after{content:attr(data-fn-summary);font-size:12px}
 `;
 document.documentElement.append(sheet);
 function fit(){
   if(closed||!video)return;
   // Mirror only the numerical layout of the native video, including the
   // player's aspect ratio and rotation. Never relay arbitrary CSS or URLs.
   const s=video.style;
   const px=v=>/^\d+(?:\.\d+)?px$/.test(v)&&parseFloat(v)>0?v:'';
   const transform=/^(?:(?:scale|translate|rotate)\([-+.0-9,% degpx]+\)\s*)+$/.test(s.transform)?s.transform:'';
   control('fit',{width:px(s.width),height:px(s.height),transform,fit:s.objectFit==='fill'?'fill':'contain'});
 }
 let lastVisible;
 function toolbar(){
   const visible=!root.classList.contains('xgplayer-inactive');
   if(visible!==lastVisible){control('toolbar',visible);lastVisible=visible}
 }
 const barObserver=new MutationObserver(toolbar);
 barObserver.observe(root,{attributeFilter:['class']});
 const layout=new MutationObserver(fit);
 if(video)layout.observe(video,{attributeFilter:['style']});
 function choose(parent,kind){
   if(!parent)return;
   const previous=parent.querySelector(':scope > [data-fn-choices]');
   if(previous?.model===model)return;
   const box=document.createElement('div');
   box.dataset.fnChoices=kind;box.model=model;
   const current=kind==='audio'?model.audioIndex:model.captionIndex;
   model[kind].forEach(({label,disabled},i)=>{
     const b=document.createElement('button');b.type='button';b.disabled=disabled;
     b.setAttribute('aria-pressed',String(i===current));
     const parts=label.split(' · ');b.append(textNode('span',parts.shift()));
     if(parts.length)b.append(textNode('small',parts.join(' · ')));
     b.onclick=e=>{e.stopPropagation();if(i!==current)control(kind,i)};
     box.append(b);
   });
   parent.setAttribute('data-fn-track-list','');
   if(previous)previous.replaceWith(box);else parent.append(box);
 }
 function reconcile(){
   if(!model||closed)return;
   for(const panel of root.querySelectorAll(popup)){
     const title=panel.querySelector('h3');
     if(title&&/^(字幕|Subtitles?)$/i.test(title.textContent.trim())){
       const body=title.parentElement?.nextElementSibling;
       if(body&&(model.captions.length>1||body.querySelector('.group,[role=option]')))choose(body,'captions');
     }
     const groups=panel.querySelectorAll('.flex-col.gap-2.p-2');
     for(const group of groups){
       for(const row of group.querySelectorAll(':scope > .group')){
         const item=row.querySelector('.justify-between > :first-child');
         if(!item||!audioName.test(item.textContent.trim()))continue;
         const name=row.querySelector('.text-xs'),audio=model.audio[model.audioIndex];
         if(name&&audio)name.dataset.fnSummary=audio.label;
       }
       const head=group.firstElementChild?.firstElementChild;
       if(!head||!audioName.test(head.textContent.trim()))continue;
       const list=head.nextElementSibling?.querySelector('.ms-container > .flex-col');
       if(list)choose(list,'audio');
     }
   }
 }
 const observer=new MutationObserver(records=>{
   if(records.some(r=>r.target.closest?.(popup)||[...r.addedNodes].some(n=>n.matches?.(popup)||n.querySelector?.(popup))))reconcile();
 });
 observer.observe(root,{subtree:true,childList:true});
 // Let the original Add button open the OS chooser. Consume its selection
 // before fnOS's upload handler runs. Only text stays in the decoder frame.
 function localText(e){
   const input=e.target;
   if(closed||!input.matches?.('input[type="file"]'))return;
   const panel=input.closest(popup);
   if(!panel||!root.contains(panel)||!/^(字幕|Subtitles?)$/i.test(panel.querySelector('h3')?.textContent.trim()||''))return;
   e.preventDefault();e.stopImmediatePropagation();
   const file=input.files[0];input.value='';
   if(!file)return;
   if(!/\.(srt|ass|ssa|vtt)$/i.test(file.name))notice('本机直放支持 SRT、ASS、SSA 和 VTT 文字字幕。');
   else if(file.size>4194304)notice('请使用小于 4 MiB 的文字字幕。');
   else control('subFile',file);
 }
 for(const name of ['input','change'])window.addEventListener(name,localText,opts);
 window.addEventListener('click',e=>{
   if(!e.target.closest?.('.xgplayer[data-fn-surface]'))return;
   if(closed||!e.isTrusted)return;
   const t=e.target;
   let act;
   if(t.closest(info))act=details.toggle;
   else if(t.closest(pip))act=picture.toggle;
   if(act){e.preventDefault();e.stopImmediatePropagation();act()}
 },opts);
 function close(){
   if(closed)return;
   closed=true;barObserver.disconnect();layout.disconnect();observer.disconnect();details.close();picture.stop();sheet.remove();
   for(const n of root.querySelectorAll('[data-fn-summary]'))n.removeAttribute('data-fn-summary');
   for(const n of root.querySelectorAll('[data-fn-track-list]'))n.removeAttribute('data-fn-track-list');
   for(const n of root.querySelectorAll('[data-fn-choices]'))n.remove();
 }
 signal.addEventListener('abort',close,{once:true});
 return {close,view(msg){
   if(msg.pictureUnavailable){picture.stop();notice('未能生成画中画预览，已保留网页播放。');return}
   if(msg.picture){picture.draw(msg.picture);return}
   if(msg.catalog){model=msg.catalog;reconcile();fit();toolbar()}
   if(msg.stats)details.update(msg.stats);
   if(msg.clock)details.clock(msg.clock);
 }};
}
