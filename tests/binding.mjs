// No network or real permissions needed. The first pass loads the untouched
// release. The second pre-grants only reserved .test hosts in a temporary copy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {launch} from './platform.mjs';
import {withTestHosts,openPopup,bindFixture} from './harness.mjs';
import {html,code,lib,ui,mod} from './native-fixture.mjs';

const directory=resolve(process.argv[2]||'dist');
const first='http://player.test:48572', other='http://player.test:48573';
const second='https://second.test';
const episode='/v/video/demo_episode';
const out='output/playwright/'+(process.env.EDGE?'edge-':'chrome-');
const local=p=>p.getByRole('button',{name:'本机直放',exact:true});
const screenshot=(p,label)=>p.locator('body').screenshot({path:out+label+'.png',animations:'disabled'});
async function displayShot(p,cdp,scale,label){
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:344,height:600,deviceScaleFactor:scale,mobile:false});
  const clip=await p.evaluate(()=>({x:0,y:0,width:document.body.offsetWidth,height:document.body.offsetHeight,scale:1}));
  const {data}=await cdp.send('Page.captureScreenshot',{format:'png',clip});
  fs.writeFileSync(out+label+'.png',Buffer.from(data,'base64'));
  return data;
}
// Inspect the extension's own pixels at different desktop scales. The outer
// browser window and any OS-provided border are not part of this image.
async function checkPanel(p){
  const cdp=await p.context().newCDPSession(p);
  try{
    for(const scale of [1,1.25,1.5,1.75,2]){
      const shot=await displayShot(p,cdp,scale,'popup-'+scale);
      const check=await p.evaluate(async png=>{
        const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(png),ch=>ch.charCodeAt(0))],{type:'image/png'}));
        const {width,height}=bitmap,ctx=new OffscreenCanvas(width,height).getContext('2d');
        ctx.drawImage(bitmap,0,0);bitmap.close();
        const pixels=ctx.getImageData(0,0,width,height).data;
        let lightest=0;
        function inspect(x,y){
          const at=(y*width+x)*4;
          lightest=Math.max(lightest,pixels[at],pixels[at+1],pixels[at+2],255-pixels[at+3]);
        }
        for(let x=0;x<width;x++){inspect(x,0);inspect(x,height-1)}
        for(let y=0;y<height;y++){inspect(0,y);inspect(width-1,y)}
        const root=document.querySelector('#mode [data-fn-mode]').shadowRoot;
        const rail=root.querySelector('.rail').getBoundingClientRect();
        const thumb=root.querySelector('.thumb').getBoundingClientRect();
        const button=root.querySelector('[aria-pressed=true]').getBoundingClientRect();
        return {width,height,lightest,overflow:document.body.scrollWidth>innerWidth,
          rounded:parseFloat(getComputedStyle(document.querySelector('main')).borderRadius),
          dx:Math.abs(thumb.left+thumb.right-button.left-button.right)/2,
          dy:Math.abs(thumb.top+thumb.bottom-rail.top-rail.bottom)/2};
      },shot);
      assert(check.rounded>=12&&check.lightest<42&&!check.overflow,JSON.stringify(check));
      assert(Math.abs(check.width-344*scale)<1.01&&check.height<=320*scale,JSON.stringify(check));
      assert(check.dx<=.05&&check.dy<=.02,JSON.stringify(check));
    }
    console.log('Popup: dark edges, rounded panel, centered selector at five display scales');
  }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');await cdp.detach()}
}
async function setup(run){
  const page=run.context.pages()[0];
  page.setDefaultTimeout(4500);
  const api=[];
  await run.context.route(/^https?:/,route=>{
    const u=new URL(route.request().url());
    const js=body=>route.fulfill({contentType:'text/javascript',body});
    if(u.pathname.startsWith('/v/api/')){api.push(u.origin);return route.fulfill({json:{code:1}})}
    if(u.pathname===mod||u.pathname.endsWith('/unknown-module.js'))return js(code);
    if(u.pathname===ui)return js(lib);
    const body=u.pathname==='/v/unrelated'?'<title>Other app</title>':
      u.search==='?unknown'?html.replaceAll(mod,'/v/assets/unknown-module.js'):html;
    return route.fulfill({contentType:'text/html; charset=utf-8',body});
  });
  return {page,api};
}
async function noActivation(page,href){
  await page.goto(href);
  await page.waitForTimeout(230);
  assert.equal(await local(page).count(),0,'unexpected activation on '+href);
  assert.equal(await page.evaluate(()=>!!window[Symbol.for('fntv:bridge-v1')]),false,'unexpected MAIN world injection on '+href);
}
async function verifyRelease(){
  const run=await launch(directory);
  try{
    const {page,api}=await setup(run);
    await noActivation(page,first+episode);
    const popup=await openPopup(run,page);
    assert.deepEqual(await popup.evaluate(()=>chrome.scripting.getRegisteredContentScripts()),[]);
    assert.deepEqual(await popup.evaluate(()=>chrome.storage.local.get(null)),{});
    assert.deepEqual(await popup.evaluate(async()=>(await chrome.permissions.getAll()).origins),[]);
    await screenshot(popup,'unbound');
    // A plain tab cannot grant activeTab. Only a toolbar click can.
    assert(await popup.locator("#go").isHidden());
    const id=await popup.evaluate(async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0].id);
    assert.equal(await popup.evaluate(({id,first})=>chrome.runtime.sendMessage({type:'bind',tabId:id,origin:first}),{id,first}),false);
    await popup.close();
    // Standalone local playback works before a server has been selected.
    await page.goto('chrome-extension://'+run.id+'/player.html');
    await page.locator('#pick').waitFor();
    assert(await page.locator('#site').isHidden());
    await page.locator('#videoFile').setInputFiles('tests/.media/control.mp4');
    await page.waitForFunction(()=>+document.getElementById('timeline').value>.4);
    assert.deepEqual(api,[]);
    console.log('Unmodified release: no initial host grants, unauthorized bind rejected, local playback OK');
  }finally{await run.close()}
}
async function verifySites(){
  const run=await launch(withTestHosts(directory));
  try{
    const {page,api}=await setup(run);
    await page.goto(first+'/v/unrelated');
    let popup=await openPopup(run,page);
    assert(await popup.locator('#go').isHidden());
    await popup.close();
    await page.goto(first+episode);
    popup=await openPopup(run,page);
    await screenshot(popup,"before-bind");
    // Reject a synthetic permission prompt. Do not click any OS prompt.
    await popup.evaluate(()=>{chrome.permissions.request=async opts=>{window.requested=opts.origins;return false}});
    await popup.locator('#go').click({timeout:2000});
    await popup.locator('#error').waitFor({timeout:1500});
    assert.deepEqual(await popup.evaluate(()=>window.requested),['http://player.test/*']);
    assert.deepEqual(await popup.evaluate(()=>chrome.storage.local.get(null)),{});
    assert.deepEqual(await popup.evaluate(()=>chrome.scripting.getRegisteredContentScripts()),[]);
    await popup.close();
    await bindFixture(run,first);
    for(const url of [other+episode,'https://player.test:48572'+episode,'https://second.test'+episode,
        first+'/vault/video/demo_episode',first+'/v2/video/demo_episode'])await noActivation(page,url);
    await page.goto(first+episode+'?media_guid=fixture_video&other=discard#demo');
    await local(page).waitFor();
    popup=await openPopup(run,page);
    assert.equal(await popup.locator('#state').textContent(),'正在使用飞牛播放');
    assert.deepEqual(await popup.evaluate(()=>chrome.storage.local.get(null)),{servers:[first]});
    const native=popup.getByRole('button',{name:'飞牛播放',exact:true});
    assert.equal(await native.getAttribute('aria-pressed'),'true');
    assert(await popup.locator('.tool span:first-of-type').evaluateAll(nodes=>
      nodes.length===2&&nodes.every(node=>parseFloat(getComputedStyle(node).fontSize)>=14)));
    await checkPanel(popup);
    await screenshot(popup,'connected');
    await popup.locator('#diagnostics summary').click();
    await screenshot(popup,'diagnostics');
    await popup.close();

    // A forged frame on the correct host still lacks a one-use invitation.
    const frameUrl=await run.context.serviceWorkers()[0].evaluate(()=>chrome.runtime.getURL('frame.html'));
    await page.evaluate(url=>new Promise(done=>{
      const f=document.createElement('iframe');
      f.onload=()=>{
        const channel=new MessageChannel();
        channel.port1.onmessage=()=>window.injected=true;
        f.contentWindow.postMessage({type:'fn-local:start',ticket:'bogus'},'*',[channel.port2]);done();
      };
      f.src=url;document.body.append(f);
    }),frameUrl);
    await page.waitForTimeout(150);
    assert(!await page.evaluate(()=>window.injected));
    assert(await page.frames().at(-1).evaluate(()=>document.body.hidden));
    assert.deepEqual(api,[]);

    // A new frontend build must keep native playback available.
    await page.goto(first+episode+'?unknown');
    await local(page).click();
    await page.getByRole('status').filter({hasText:'版本与扩展不同'}).waitFor();
    assert.equal(await page.evaluate(()=>ops.quit),0);
    assert.equal(await page.locator('#fn-local-player').count(),0);
    await page.evaluate(()=>localStorage.setItem('fn-direct:mode-v2','local'));
    await page.reload();
    await page.getByRole('status').filter({hasText:'版本与扩展不同'}).waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem('fn-direct:mode-v2')),'native');
    assert.equal(await page.evaluate(()=>ops.quit),0);
    assert.equal(await page.locator('#fn-local-player').count(),0);
    assert.deepEqual(api,[]);
    console.log('Exact port, scheme, host, route, unrelated pages, invalid frame and unknown frontend OK');

    const old=await run.context.newPage();
    await old.goto(first+episode);await local(old).waitFor({timeout:4000});
    await page.bringToFront();
    await page.goto(other+episode);
    popup=await openPopup(run,page);
    assert.equal(await popup.locator('#go').innerText(),'绑定此站点');
    await screenshot(popup,'add-site');
    await popup.locator('#go').click();
    await popup.getByText('刷新并启用',{exact:true}).waitFor({timeout:2500});
    const settings=p=>p.evaluate(()=>chrome.storage.local.get(null));
    assert.deepEqual(await settings(popup),{servers:[first,other]});
    await popup.close();await page.reload();await local(page).waitFor();
    assert.equal(await local(old).count(),1);
    await old.reload();await local(old).waitFor();
    await noActivation(page,'http://player.test:48574'+episode);
    // A default port must not silently match a custom port on the same host.
    await page.goto(second+episode);
    popup=await openPopup(run,page);
    await popup.evaluate(()=>{chrome.permissions.request=async()=>false});
    await popup.locator('#go').click();
    await popup.locator('#error').waitFor({timeout:1500});
    assert.deepEqual(await settings(popup),{servers:[first,other]});
    await popup.close();
    popup=await openPopup(run,page);
    await popup.locator('#go').click();
    await popup.getByText('刷新并启用',{exact:true}).waitFor({timeout:2500});
    await popup.close();await page.reload();await local(page).waitFor();
    await noActivation(page,second+':9443'+episode);
    await page.goto(second+episode);await local(page).waitFor();
    popup=await openPopup(run,page);
    assert.deepEqual(await settings(popup),{servers:[first,other,second]});
    assert.equal(await popup.locator('#location').textContent(),'second.test');
    await popup.locator('#manage').click();
    assert.deepEqual(await popup.locator('.open').allTextContents(),[second,first,other]);
    assert.equal(await popup.locator('.current:visible').count(),1);
    const metrics=await run.context.newCDPSession(popup);
    await displayShot(popup,metrics,1.5,'sites-1.5');
    await metrics.send('Emulation.clearDeviceMetricsOverride');await metrics.detach();
    await screenshot(popup,'multiple');
    const row=site=>popup.locator('#sites li').filter({has:popup.getByRole('button',{name:site,exact:true})});
    const forget=async(site,count)=>{
      await row(site).locator('.forget').click();
      await row(site).locator('.confirm').click();
      await popup.waitForFunction(n=>document.querySelectorAll('#sites li').length===n,count,{timeout:2500});
    };
    await row(first).locator('.forget').click();
    await screenshot(popup,'confirm');
    await row(first).locator('.cancel').click();
    assert.deepEqual(await settings(popup),{servers:[first,other,second]});
    await popup.locator('#back').click();
    assert(await popup.getByRole('button',{name:'飞牛播放',exact:true}).isVisible());
    const localPage=await run.context.newPage();
    await localPage.goto('chrome-extension://'+run.id+'/player.html');
    await localPage.locator('#siteList').waitFor({timeout:3000});
    assert.deepEqual(await localPage.locator('#siteList option').allTextContents(),[first,other,second]);
    await localPage.locator('#siteList').selectOption(second);
    await page.bringToFront();
    await popup.locator('#manage').click();
    await forget(first,2);
    await local(old).waitFor({state:'detached',timeout:3000});
    assert.deepEqual(await settings(popup),{servers:[other,second]});
    assert.equal(await local(page).count(),1);
    assert.equal(await localPage.locator('#siteList').inputValue(),second);
    await noActivation(old,first+episode);
    await old.goto(other+episode);await local(old).waitFor({timeout:3000});
    await forget(second,1);
    await local(page).waitFor({state:'detached'});
    assert.equal(await local(old).count(),1);
    await localPage.locator('#siteList').waitFor({state:'hidden',timeout:2000});
    assert.equal(await localPage.locator('#siteList').inputValue(),other);
    await forget(other,0);
    await local(old).waitFor({state:'detached'});
    assert.deepEqual(await settings(popup),{});
    assert.deepEqual(await popup.evaluate(()=>chrome.scripting.getRegisteredContentScripts()),[]);
    await localPage.locator('#site').waitFor({state:'hidden',timeout:2000});
    await popup.close();await noActivation(page,second+episode);
    assert.deepEqual(api,[]);
    console.log('Multiple simultaneous sites, targeted removal, cancellation, distinct ports and HTTPS OK');
  }finally{await run.close()}
}
await verifyRelease();
await verifySites();
