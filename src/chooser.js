// Used in both the native quality menu and the same-page decoder frame.
// Isolate styles from fnOS, tailwind resets and browser extension UI.
export function createChooser(initial,onSelect){
 const host=document.createElement('div');
 host.dataset.fnMode='';
 host.style.cssText='display:block;flex:0 0 auto;min-width:0;width:100%;color:#fff';
 const root=host.attachShadow({mode:'open'});
 const sheet=new CSSStyleSheet();
 sheet.replaceSync(
 ':host{font:500 14px/20px "PingFang SC","Microsoft YaHei",system-ui,sans-serif;user-select:none;text-align:left;--fn-blue:#0066ff}'+
 '*{box-sizing:border-box}section{border-bottom:1px solid rgba(255,255,255,.16);padding:6px 6px 14px}'+
 '.label{font-size:14px;line-height:20px;margin:0 0 11px;color:#fffffff2}'+
 '.rail{--inset:4px;padding:var(--inset);background:#ffffff1f;border-radius:9px;display:flex;height:40px;position:relative;isolation:isolate;touch-action:pan-y;cursor:pointer}'+
 // Equal transparent borders snap together at the browser's actual paint
 // scale, even where DPR includes another layer of device emulation. The
 // inner blue fill stretches into the remaining space, including odd heights.
 '.runner{position:absolute;display:grid;inset-block:0;border-block:var(--inset) solid transparent;left:var(--inset);width:calc(50% - var(--inset));z-index:-1;transform:translateX(var(--x));transition:transform .17s cubic-bezier(.2,.7,.25,1)}'+
 '.thumb{border-radius:7px;background:var(--fn-blue)}'+
 '.moving .runner{transition:none}button{display:grid;place-items:center;min-width:0;width:50%;font:inherit;letter-spacing:normal;text-shadow:none;cursor:pointer;background:none;border:0;border-radius:7px;outline-offset:1px;color:#ffffffb8;padding:0 0 1px;white-space:nowrap;transition:color .16s}'+
 'button[aria-pressed=true],button:hover,button:focus-visible{color:white}button:focus-visible{outline:2px solid #a1cbff}'+
 '@media(max-height:225px){section{padding-block:1px 4px}.label{margin-bottom:4px;line-height:17px}.rail{height:34px}}'+
 '@media(prefers-reduced-motion:reduce){.runner,button{transition:none}}');
 root.adoptedStyleSheets=[sheet];
 root.innerHTML='<section part="section"><div class="label" part="label">播放方式</div><div class="rail" part="rail" role="group" aria-label="播放方式">'+
 '<span class="runner" aria-hidden="true"><span class="thumb" part="thumb"></span></span><button type="button">本机直放</button><button type="button">飞牛播放</button></div></section>';
 const rail=root.querySelector('.rail'),buttons=[...root.querySelectorAll('button')];
 const modes=['local','native'];
 let current=modes.indexOf(initial),drag=null;
 function paint(index){
   rail.style.setProperty('--x',index*100+'%');
   buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===Math.round(index))));
 }
 function choose(i){
   paint(i);
   if(i===current)return;
   current=i;onSelect(modes[i]);
 }
 host.reset=(mode=initial)=>{current=modes.indexOf(mode);paint(current)};
 paint(current);
 // Leave a click on a button as a normal click for mouse, touch and keyboard.
 // Capture only after the pointer moves horizontally beyond the click slop.
 let ignoreClick=false;
 rail.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button!==0)return;
   ignoreClick=false;
   const r=rail.getBoundingClientRect();
   drag={id:e.pointerId,start:e.clientX,mid:r.left+r.width/2,width:r.width,active:false};
 });
 rail.addEventListener('pointermove',e=>{
   if(!drag||drag.id!==e.pointerId||!e.buttons)return;
   if(!drag.active){
     if(Math.abs(e.clientX-drag.start)<5)return;
     drag.active=true;
     rail.setPointerCapture(e.pointerId);rail.classList.add('moving');
   }
   paint(Math.min(1,Math.max(0,.5+2*(e.clientX-drag.mid)/drag.width)));
 });
 function finish(e){
   if(!drag||drag.id!==e.pointerId)return;
   const d=drag;drag=null;
   rail.classList.remove('moving');
   if(d.active&&e.type==='pointerup'){
     ignoreClick=true;choose(+(e.clientX>=d.mid));
   }else paint(current);
 }
 for(const type of ['pointerup','pointercancel','lostpointercapture'])rail.addEventListener(type,finish);
 rail.addEventListener('click',e=>{
   e.stopPropagation();
   const i=buttons.indexOf(e.target);
   if(i!==-1&&(!ignoreClick||!e.detail))choose(i);
   ignoreClick=false;
 });
 rail.addEventListener('keydown',e=>{
   if(['ArrowRight','ArrowLeft','End','Home'].includes(e.key)){
     e.preventDefault();e.stopPropagation();
     const i=+(e.key==='ArrowRight'||e.key==='End');
     buttons[i].focus({preventScroll:true});choose(i);
   }else if([' ','Enter'].includes(e.key))e.stopPropagation();
 });
 return host;
}
