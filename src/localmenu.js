import {createChooser} from './chooser.js';
import {descriptions,resolution} from './qualities.js';

export function localMenu({native,change,panel,showUi}){
 const btn=document.getElementById('qualityBtn'),box=document.getElementById('quality');
 const list=document.getElementById('sources');
 const chooser=createChooser('local',mode=>{if(mode==='native')native()});
 document.getElementById('sourceMode').append(chooser);
 btn.hidden=false;
 let hideTimer,hovered=false;
 function place(){
   const r=btn.getBoundingClientRect();
   const x=Math.round(innerWidth-r.left-r.width/2-box.offsetWidth/2);
   box.style.right=Math.max(10,Math.min(x,innerWidth-box.offsetWidth-10))+'px';
 }
 function open(){
   clearTimeout(hideTimer);
   if(box.hidden)panel('quality');
   place();showUi();
 }
 function hide(){
   clearTimeout(hideTimer);
   hideTimer=setTimeout(()=>{
     if(!box.hidden&&!box.matches(':hover')&&!btn.matches(':hover')&&!box.matches(':focus-within'))panel(null);
   },260);
 }
 btn.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){hovered=box.hidden;open()}});
 btn.addEventListener('pointerleave',hide);
 box.addEventListener('pointerenter',()=>clearTimeout(hideTimer));
 box.addEventListener('pointerleave',hide);
 btn.onclick=()=>{
   if(!box.hidden&&!hovered)panel(null);else open();
   hovered=false;
 };
 btn.addEventListener('keydown',e=>{
   if(e.key!=='ArrowUp')return;
   e.stopPropagation();e.preventDefault();open();
   list.querySelector('[aria-pressed=true]')?.focus();
 });
 box.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();panel(null);btn.focus();return}
   if(e.key==='ArrowUp'||e.key==='ArrowDown'){
     e.preventDefault();e.stopPropagation();
     const items=[...list.children],i=items.indexOf(e.target);
     if(i===0&&e.key==='ArrowUp')chooser.shadowRoot.querySelector('button[aria-pressed=true]').focus();
     else items[(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus();
   }
 });
 window.addEventListener('resize',()=>{if(!box.hidden)place()});
 return (files,selected)=>{
   chooser.reset();
   btn.textContent=resolution(selected)||'原画';
   btn.title='本机直放 · '+btn.textContent;
   list.replaceChildren(...descriptions(files).map(({file,label,tooltip,detail,caption})=>{
     const b=document.createElement('button');b.type='button';b.title=tooltip;
     b.setAttribute('aria-pressed',String(file===selected));
     for(const text of [label,detail]){
       if(!text)continue;
       const span=document.createElement('span');span.textContent=text;b.append(span);
     }
     if(caption){
       const name=document.createElement('small');name.textContent=caption;b.append(name);
     }
     b.onclick=()=>{panel(null);if(file!==selected)change(file)};
     return b;
   }));
 };
}
