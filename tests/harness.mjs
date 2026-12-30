import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve } from 'node:path';

// Headless Chromium has no operator to click the browser permission dialog.
// Change only the copy of the manifest, pre-granting reserved fixture hosts.
// The extension still has to verify the tab and bind through its popup.
export function withTestHosts(directory) {
  const out=resolve('output/playwright/fixture-'+process.pid);
  fs.mkdirSync(out,{recursive:true});
  fs.cpSync(directory,out,{recursive:true});
  const path=resolve(out,'manifest.json');
  const manifest=JSON.parse(fs.readFileSync(path,'utf8'));
  assert(!manifest.host_permissions);
  manifest.host_permissions=['http://player.test/*','https://player.test/*','https://second.test/*'];
  fs.writeFileSync(path,JSON.stringify(manifest,null,2)+'\n');
  return out;
}

// Open the actual extension popup document in a background tab to allow
// Playwright to operate it. The foreground tab is the synthetic NAS.
export async function openPopup(run,tab) {
  const popup=await run.context.newPage();
  await tab.bringToFront();
  popup.on('pageerror',e=>console.log('popup error',e.message));
  await popup.goto('chrome-extension://'+run.id+'/popup.html');
  await popup.waitForFunction(()=>!document.querySelector('#state').textContent.startsWith('正在检查'),null,{timeout:4000});
  return popup;
}
export async function bindFixture(run,base) {
  const tab=run.context.pages()[0];
  await tab.goto(base+'/v');
  const popup=await openPopup(run,tab);
  try {
    assert.equal(await popup.locator('#address').textContent(),base,await popup.locator('body').innerText());
    await popup.locator('#go').click({timeout:2000});
    await popup.waitForFunction(()=>document.querySelector('#go').textContent==='刷新并启用' ||
       !document.querySelector('#error').hidden,null,{timeout:4500});
    assert.equal(await popup.locator('#error').innerText(),'');
    assert((await popup.evaluate(async()=>(await chrome.storage.local.get('servers')).servers)).includes(base));
  } finally { await popup.close(); }
}
