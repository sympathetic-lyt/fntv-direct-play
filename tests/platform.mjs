import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
export async function launch(extension, options={}) {
  const exe = process.env.CHROME_PATH || (process.env.EDGE ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'C:/Program Files/Google/Chrome/Application/chrome.exe');
  if(!fs.existsSync(exe))throw Error('Set CHROME_PATH to the path of your desktop Chromium browser.');
  const output=resolve('output/playwright');
  fs.mkdirSync(output,{recursive:true});
  const folder=fs.mkdtempSync(resolve(output,'tmp-browser-'));
  const userDataDir=resolve(folder,'profile');
  const flags=['--enable-unsafe-extension-debugging','--disable-background-networking','--no-default-browser-check','--disable-default-apps','--no-first-run','--disable-sync','--disable-breakpad','--disable-component-update','--no-proxy-server','--mute-audio','--enable-gpu','--window-size=1420,880','--host-resolver-rules=MAP player.test 127.0.0.1,EXCLUDE localhost'];
  if(options.autoplay) flags.push('--autoplay-policy=no-user-gesture-required');
  if(!options.visible&&['srgb','hdr10','scrgb-linear'].includes(options.colorProfile)){
    flags.push('--force-color-profile='+options.colorProfile);
  }
  if(options.visible){
    for(const f of ['--mute-audio','--host-resolver-rules=MAP player.test 127.0.0.1,EXCLUDE localhost','--disable-background-networking']){
     const index=flags.indexOf(f);if(index>=0)flags.splice(index,1);
    }
    flags.push('--disable-save-password-bubble');
  }
  const context=await chromium.launchPersistentContext(userDataDir,{
    executablePath:exe,headless:!options.visible,ignoreDefaultArgs:['--disable-extensions','--disable-gpu','--disable-software-rasterizer','--enable-unsafe-swiftshader','--no-sandbox'],chromiumSandbox:true,
    args:flags,viewport:options.visible||options.nativeWindow?null:{width:1360,height:780},locale:'zh-CN',timeout:26000,
  });
  let id;
  try {
    const session=await context.browser().newBrowserCDPSession();
    const {gpu}=await session.send('SystemInfo.getInfo');
    console.log('GPU video decode / WebGL',gpu.featureStatus.video_decode,gpu.featureStatus.webgl);
    if(extension) {
      const result=await session.send('Extensions.loadUnpacked',{path:resolve(extension)});
      id=result.id;
    }
    await session.detach();
  } catch(e) { await context.close(); throw e }
  // Only remove our own temporary test profile, created in this run.
  const close=async()=>{await context.close(); if(folder.startsWith(output+'\\tmp-browser-')||folder.startsWith(output+'/tmp-browser-')) {try{fs.rmSync(folder,{recursive:true,force:true,maxRetries:3})}catch{}}};
  return {context,id,close};
}
