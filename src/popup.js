import { boundSites, webPage, hostPattern } from './origin.js';
import { createChooser } from './chooser.js';

const $=id=>document.getElementById(id);
const {version_name, version}=chrome.runtime.getManifest();
$('ver').textContent='扩展版本  '+(version_name || version);
$('file').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('player.html')});
function manage(show){
  $('saved').hidden=!show;
  $('home').hidden=show;
  $('error').hidden=true;
  if(!show)$('sites').querySelector('.forget[aria-expanded="true"]')?.click();
  $(show?'back':'manage').focus({preventScroll:true});
}
$('manage').onclick=()=>manage(true);
$('back').onclick=()=>manage(false);
const plans={
  login:['请登录飞牛影视','登录后打开影片，即可切换播放方式。'],
  home:['打开影片后即可直放','在播放器的清晰度菜单中选择「本机直放」。']
};
const cleanupHint='站点已解除。请到浏览器的扩展管理页检查剩余的主机权限。';

function report(title,hint,label,action) {
  $('message').hidden=false;
  $('mode').hidden=true;
  $('state').textContent=title;
  $('hint').textContent=hint;
  $('go').hidden=!label;
  $('go').textContent=label||'';
  $('go').onclick=()=>busy(action);
}
function playback(tab,origin,local) {
  $('state').textContent=local?'正在本机直放':'正在使用飞牛播放';
  $('message').hidden=true;
  const chooser=createChooser(local?'local':'native',mode=>busy(async()=>{
    try{
      const target=await chrome.tabs.get(tab.id);
      if(webPage(target.url)!==origin||!target.active)throw Error();
      const result=await chrome.tabs.sendMessage(tab.id,{type:mode==='local'?'start':'native'});
      if(!result?.status)throw Error();
      window.close();
    }catch(err){chooser.reset();throw err}
  }));
  $('mode').replaceChildren(chooser);
  $('mode').hidden=false;
}
function error(message) {
  $('error').textContent=message;
  $('error').hidden=false;
}
let working=false;
async function busy(action) {
  if(working)return;
  working=true;
  const buttons=document.querySelectorAll('#go,#sites button,#manage,#back');
  for(const button of buttons)button.disabled=true;
  $('error').hidden=true;
  try { await action(); }
  catch { error('操作未完成，请重新打开飞牛影视，再点扩展图标。'); }
  finally {
    working=false;
    for(const button of buttons)button.disabled=false;
  }
}
async function openSite(site) {
  if(!(await boundSites()).includes(site))return init();
  await chrome.tabs.create({url:site+'/v'});
}
function showSaved(sites,origin) {
  const current=sites.includes(origin);
  $('manage').hidden=!sites.length;
  if(!sites.length){$('saved').hidden=true;$('home').hidden=false}
  $('count').textContent=sites.length+' 个站点';
  $('led').className=current?'on':'';
  $('location').textContent=current?new URL(origin).host:sites.length?'已绑定 '+sites.length+' 个站点':'尚未绑定站点';
  $('location').title=current?origin:'';
  $('sites').replaceChildren();
  const ordered=current?[origin,...sites.filter(s=>s!==origin)]:sites;
  let clearPrompt;
  for(const site of ordered) {
    const row=$('siteRow').content.firstElementChild.cloneNode(true);
    const open=row.querySelector('.open'), forget=row.querySelector('.forget');
    const prompt=row.querySelector('.confirmation'),cancel=row.querySelector('.cancel');
    row.querySelector('.current').hidden=site!==origin;
    open.textContent=site;
    open.title='打开 '+site+'/v';
    open.onclick=()=>busy(()=>openSite(site));
    forget.setAttribute('aria-label','解除绑定 '+site);
    forget.onclick=()=>{
      const wasHidden=prompt.hidden;
      clearPrompt?.();
      if(!wasHidden)return;
      prompt.hidden=false;
      forget.setAttribute('aria-expanded','true');
      clearPrompt=()=>{
        prompt.hidden=true;
        forget.setAttribute('aria-expanded','false');
        clearPrompt=null;
      };
      cancel.focus();
      row.scrollIntoView({block:'nearest'});
    };
    cancel.onclick=()=>{clearPrompt?.();forget.focus()};
    row.querySelector('.confirm').onclick=()=>busy(async()=>{
      const reply=await chrome.runtime.sendMessage({type:'forget',origin:site});
      if(!reply?.ok)throw Error();
      await init();
      if(!reply.released)error(cleanupHint);
    });
    $('sites').append(row);
  }
  $('sites').scrollTop=0;
}
async function init(){
  // Unpacked extensions can pick up new popup files before the worker has
  // been reloaded. Never send a multi-site edit to a single-site worker.
  if(version!==__FN_BUILD_VERSION__){
    $('location').textContent='更新待启用';
    return report('扩展文件已更新','请先结束直放，在扩展管理页找到「飞牛 · 本机直放」，点「重新加载」，再刷新飞牛影视页面。',
      '打开扩展管理',()=>chrome.tabs.create({url:navigator.userAgent.includes('Edg/')?'edge://extensions/':'chrome://extensions/'}));
  }
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  const origin=webPage(tab?.url);
  const sites=await boundSites();
  showSaved(sites,origin);
  $('address').hidden=true;
  $('error').hidden=true;
  const refresh=()=>report('已绑定飞牛影视','刷新当前页后，在清晰度菜单选择「本机直放」。','刷新并启用', async()=>{
    const current=await chrome.tabs.get(tab.id);
    if(webPage(current.url)!==origin)throw Error();
    await chrome.tabs.reload(tab.id); window.close();
  });
  if(origin && sites.includes(origin) && await chrome.permissions.contains({origins:[hostPattern(origin)]})){
    const result=await chrome.tabs.sendMessage(tab.id,{type:'state'}).catch(()=>null);
    if(result?.status==='active'||result?.status==='video')return playback(tab,origin,result.status==='active');
    if(!Object.hasOwn(plans,result?.status))return refresh();
    return report(...plans[result.status]);
  }
  if(origin){
    // activeTab is transient. Probe only for public UI markers, not media,
    // cookies, account names, or the contents of the page.
    const [probe]=await chrome.scripting.executeScript({
      target:{tabId:tab.id},func:()=>({
        origin:location.origin,
        found:/飞牛影视|FnTV/i.test(document.title) ||
          !!document.querySelector('.trim-mc__video-player--root,link[rel="modulepreload"][href*="/v/assets/14a77ac952fc83b785b65592c335e16d-"]')
      })
    }).catch(()=>[]);
    if(probe?.result?.origin===origin && probe.result.found) {
      $('address').hidden=false;
      $('address').textContent=origin;
      $('led').className='';
      return report(sites.length?'添加飞牛影视站点':'绑定当前飞牛影视',
        sites.length?'确认授权后会保留已绑定的其他站点。':'仅为信任的主机授权，地址保存在此浏览器。',
        '绑定此站点',async()=>{
          if(!await chrome.permissions.request({origins:[hostPattern(origin)]}))
            return error('未获得授权，原设置已保留。');
          const reply=await chrome.runtime.sendMessage({type:'bind',origin,tabId:tab.id});
          if(!reply?.ok)throw Error();
          $('address').hidden=true;
          showSaved(await boundSites(),origin);
          refresh();
        });
    }
  }
  if(sites.length)return report('前往飞牛影视','要添加新地址，请在对应的飞牛影视页面点扩展图标。',
    sites.length===1?'打开飞牛影视':'选择站点',sites.length===1?()=>openSite(sites[0]):()=>manage(true));
  report('打开飞牛影视后绑定','在独立标签页打开飞牛影视（路径以 /v 开头），再点一次扩展图标。');
}

void init().catch(()=>error('无法读取当前页面，请在飞牛影视标签页中重试。'));
(async()=>{
  const config={codec:'hev1.2.4.L153.B0',codedWidth:3840,codedHeight:1744,hardwareAcceleration:'prefer-hardware'};
  const yes=self.VideoDecoder&&(await VideoDecoder.isConfigSupported(config).catch(()=>null))?.supported;
  $('hw').textContent=yes?'可请求硬件解码':'当前不可用';
  $('brief').textContent=yes?'4K HEVC 预检通过':'查看预检结果';
  if(!yes)$('hw').classList.add('no');
})();
