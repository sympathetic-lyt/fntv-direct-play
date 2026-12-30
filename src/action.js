import {createChooser} from './chooser.js';

const popup='[data-player-popper-content="true"],.trim-ui__player--popover';
const group='[class~="flex-col"][class~="gap-2"],[class~="flex-col"][class~="p-2"]';

// Only touch the first page of the quality menu. React remains responsible
// for every original row, the automatic setting and the custom sub-page.
function qualityList(){
 for(const panel of document.querySelectorAll(popup)){
   for(const column of panel.querySelectorAll(group)){
     const header=[...column.children].find(n=>!n.hasAttribute('data-fn-mode'));
     if(!header)continue;
     const label=header.querySelector('.justify-between > :first-child')||header;
     if(/^视频质量$|^視頻品質$|^Video quality$/i.test(label.textContent.trim()))return column;
   }
 }
 return null;
}

export function watchQuality(onOpen,signal,control){
 let list,selector,refresh=0,model=null,nativeLabel=null;
 // fnOS normally gives its entire desktop app an 820px minimum width.
 // Confine the responsive override to the active video route and its controls.
 const responsive=document.createElement('style');
 function sizePlayer(){
   const scale=Math.min(1,Math.max(.25,(innerWidth-20)/670));
   responsive.textContent=`
     @media(max-width:819px){
       #root:has(.trim-mc__video-player--root .xgplayer){min-width:0!important}
       .trim-mc__video-player--root .xg-inner-controls > :is(.xg-left-grid,.xg-right-grid){zoom:${scale};align-content:center}
     }
     [data-player-popper-content=true]:has([data-fn-mode]) > :first-child{max-width:calc(100vw - 12px)}
     @media(max-height:260px){
       [data-player-popper-content=true]:has([data-fn-mode]) > :first-child{max-height:calc(100dvh - 74px);overflow:hidden}
       .trim-ui__player--popover:has([data-fn-mode]){background-color:rgba(6,6,7,.96)!important}
     }
   `;
 }
 sizePlayer();
 if(document.documentElement)document.documentElement.append(responsive);
 else document.addEventListener('readystatechange',()=>document.documentElement.append(responsive),{once:true,signal});
 window.addEventListener('resize',sizePlayer,{signal});
 signal.addEventListener('abort',()=>responsive.remove(),{once:true});
 const style=document.createElement('style');
 style.textContent=`
   .xgplayer[data-fn-surface] > :is(video,xg-enter,xg-loading,xg-poster,xg-start){opacity:0!important;pointer-events:none}
   .xgplayer[data-fn-surface] > #trim-ui__player-subtitle-mount-point-wrapper{visibility:hidden}
   .xgplayer[data-fn-surface] [data-fn-buffer] .xgplayer-progress-inner:only-child .xgplayer-progress-cache{width:var(--fn-buffered,0%)!important}
   [data-fn-quality] > :not([data-fn-mode]){display:none!important}
   [data-fn-widget="resolution"] span[data-fn-label]{font-size:0!important;display:inline-flex;align-items:center}
   [data-fn-widget="resolution"] span[data-fn-label]::after{content:attr(data-fn-label);font-size:16px;line-height:1.5}
 `;
 function paint(){
   if(!selector||!list)return;
   selector.reset(model?'local':'native');
   list.toggleAttribute('data-fn-quality',!!model);
   const root=selector.shadowRoot;
   root.querySelector('.originals')?.remove();
   if(!model)return;
   const box=document.createElement('div');box.className='originals';
   const sheet=document.createElement('style');
   sheet.textContent=`
    .originals{padding-top:8px;display:flex;flex-direction:column;gap:8px}
    .originals header{padding:6px 8px 14px 6px;border-bottom:1px solid #ffffff26;font-weight:500}
    .originals button{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:3px 10px;height:auto;padding:6px 8px 6px 12px;border-radius:6px;width:100%;color:inherit;text-align:left}
    .originals button span{overflow:hidden;text-overflow:ellipsis}
    .originals small{font-size:12px;opacity:.72;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex-basis:100%}
    .originals button:hover{background:#ffffff1a}
    .originals button[aria-pressed="true"]{font-weight:600;color:var(--semi-color-primary,#007aff)}
   `;
   const heading=document.createElement('header');heading.textContent='视频质量';box.append(sheet,heading);
   for(const f of model.files){
     const b=document.createElement('button');b.type='button';b.title=f.tooltip;
     b.setAttribute('aria-pressed',String(f.index===model.current));
     for(const value of [f.label,f.detail]){
       if(!value)continue;
       const text=document.createElement('span');text.textContent=value;b.append(text);
     }
     if(f.caption){const small=document.createElement('small');small.textContent=f.caption;b.append(small)}
     b.onclick=e=>{e.stopPropagation();if(f.index!==model.current)control('source',f.index)};
     box.append(b);
   }
   root.append(box);
 }
 function fit(){
   if(!list?.isConnected)return;
   const box=list.closest('[data-player-popper-content]')||list;
   // Some Semi builds calculate top before the extra row was rendered.
   // Shift only our own list if it would overlap the native progress bar.
   const margin=innerHeight<=260?72:64;
   list.style.maxHeight=Math.max(72,innerHeight-margin-12)+'px';
   list.style.overflowY='auto';
   // Measure only after reflow. The old height can be taller than the new
   // viewport when an open menu moves between screens or zoom levels.
   const rect=box.getBoundingClientRect();
   if(!rect.height)return;
   const root=list.closest('.trim-ui__player--popover')||box;
   const shift=parseFloat(root.style.getPropertyValue('--fn-shift'))||0;
   const delta=Math.min(Math.floor(rect.top+shift-2),Math.max(0,Math.ceil(rect.bottom+shift-innerHeight+margin)));
   if(delta!==shift){
     if(delta)root.style.setProperty('--fn-shift',delta+'px');
     else root.style.removeProperty('--fn-shift');
     root.style.translate=delta?'0 '+(-delta)+'px':'';
   }
 }
 function cleanup(){
   cancelAnimationFrame(refresh);
   if(list){
     const root=list.closest('.trim-ui__player--popover')||list.closest('[data-player-popper-content]')||list;
     if(root.style.getPropertyValue('--fn-shift')){root.style.removeProperty('--fn-shift');root.style.translate=''}
     list.style.removeProperty('max-height');list.style.removeProperty('overflow-y');
     list.removeAttribute('data-fn-quality');selector.remove();list=selector=null;
   }
 }
 function reconcile(){
   const next=qualityList();
   if(next===list&&selector?.parentElement===list)return;
   cleanup();
   if(!next||signal.aborted)return;
   list=next;
   selector=createChooser(model?'local':'native',mode=>{
     if(mode==='local')onOpen();else control?.('native');
   });
   list.prepend(selector);paint();
   refresh=requestAnimationFrame(fit);
 }
 // The popover is mounted on hover. Ignore progress ticks, time changes and
 // subtitle updates unless they can actually add/remove one of these nodes.
 const observer=new MutationObserver(records=>{
   if(list&&!list.isConnected)return reconcile();
   if(records.some(r=>r.target.nodeType===1&&r.target.closest(popup)||
     [...r.addedNodes].some(n=>n.nodeType===1&&(n.matches(popup)||n.querySelector(popup)))))reconcile();
 });
 observer.observe(document,{subtree:true,childList:true});
 const refit=()=>{cancelAnimationFrame(refresh);refresh=requestAnimationFrame(fit)};
 window.addEventListener('resize',refit,{signal});
 document.addEventListener('animationend',e=>{if(list&&e.target.contains?.(list))refit()},{signal,capture:true});
 signal.addEventListener('abort',()=>{observer.disconnect();cleanup();style.remove();nativeLabel?.removeAttribute('data-fn-label')},{once:true});
 reconcile();
 const reset=()=>selector?.reset('native');
 reset.catalog=data=>{
   model=data;
   nativeLabel?.removeAttribute('data-fn-label');
   if(data){
     if(!style.isConnected)document.documentElement.append(style);
     nativeLabel=document.querySelector('[data-fn-widget="resolution"] span');
     if(nativeLabel)nativeLabel.dataset.fnLabel=data.quality;
   }else style.remove();
   paint();
   cancelAnimationFrame(refresh);refresh=requestAnimationFrame(fit);
 };
 return reset;
}
