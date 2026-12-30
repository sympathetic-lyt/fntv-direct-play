import fs from 'node:fs';
import {launch} from './platform.mjs';
import {validOrigin} from '../src/origin.js';
const origin=process.env.FN_TEST_ORIGIN;
if(!validOrigin(origin))throw Error('Set FN_TEST_ORIGIN to a server origin only, without credentials, a path or query.');
const local=fs.existsSync('dist/manifest.json');
const run = await launch(local?'dist':null);
try {
 const page = run.context.pages()[0];
 const files=new Set();
 const failures=[];
 page.on('response',res=>{
  const u=new URL(res.url());
  if(u.origin===origin&&u.pathname.startsWith('/v/assets/')&&u.pathname.endsWith('.js'))files.add(u.pathname.split('/').pop());
 });
 page.on('pageerror',e=>failures.push(e.name));
 await page.goto(origin+'/v',{waitUntil:'domcontentloaded',timeout:20000}).catch(()=>{throw Error('Unable to open the selected server')});
 await page.waitForTimeout(1900);
 if(new URL(page.url()).origin!==origin)throw Error('Page redirected to a different origin');
 console.log('Page loaded','errors',failures,'files',files.size);
 console.log(await page.evaluate(async()=>{
   const links=[...document.querySelectorAll('link[rel=modulepreload]')].map(a=>a.href);
   const asset=links.find(l=>l.includes('/v/assets/14a77ac952fc83b785b65592c335e16d-')&&l.startsWith(location.origin+'/'));
   if(!asset)return {asset:false};
   const m=await import(asset);
   return {asset:true,client:Object.values(m).some(n=>typeof n?.play?.info==='function'&&typeof n?.stream?.list==='function'),cookieEnabled:navigator.cookieEnabled};
 }));
 if(local) console.log('login has unexpected active overlay?',await page.locator('#fn-local-player').count());
} finally {await run.close()}
