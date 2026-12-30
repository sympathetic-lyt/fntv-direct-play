import { acceptsPage, boundSites, hostPattern, registration, savedOrigins, SCRIPT_IDS, validOrigin, webPage } from './origin.js';

const grants = origin => ({ origins:[hostPattern(origin)] });
const registered = () => chrome.scripting.getRegisteredContentScripts({ids:SCRIPT_IDS});
// getURL(frame.html) returns the dynamic, public URL. The browser reports
// the canonical extension origin after navigation, including in MessageSender.
const extensionPage = (sender, file) =>
  sender.url === 'chrome-extension://' + chrome.runtime.id + '/' + file;

const permitted = origin => chrome.permissions.contains(grants(origin));
async function authorized(origins) {
  const granted = await Promise.all(origins.map(permitted));
  return origins.filter((_,i)=>granted[i]);
}

async function register(origins) {
  const config = registration(origins);
  const current = await registered();
  if (current.length && current.length!==config.length) {
    await chrome.scripting.unregisterContentScripts({ids:current.map(s=>s.id)});
  }
  if (!config.length) return;
  if (current.length===config.length) await chrome.scripting.updateContentScripts(config);
  else await chrome.scripting.registerContentScripts(config);
}

// Serialize edits and player handshakes so an origin cannot be removed in
// between checking a grant and issuing or consuming an invitation.
let queue = Promise.resolve();
const tickets = new Map();
function serial(fn) {
  const result = queue.then(fn);
  queue = result.catch(()=>{});
  return result;
}

// Chrome shares a host grant across ports. Revoke only after its last use.
async function release(origin, keep) {
  const pattern = hostPattern(origin);
  if (keep.some(site=>hostPattern(site)===pattern)) return true;
  try {
    if (await permitted(origin)) await chrome.permissions.remove(grants(origin));
    return !(await permitted(origin));
  } catch { return false; }
}

async function apply(data, next) {
  const previous = savedOrigins(data);
  try {
    await register(next);
    if (!next.length) {
      if ('server' in data || 'servers' in data) await chrome.storage.local.remove(['server','servers']);
    } else {
      if (JSON.stringify(next)!==JSON.stringify(data.servers)) await chrome.storage.local.set({servers:next});
      // Keep the old binding until its replacement is durable. Removal is
      // best-effort. A leftover scalar can never override the new list.
      if ('server' in data) await chrome.storage.local.remove('server').catch(()=>{});
    }
  } catch (error) {
    await register(await authorized(previous)).catch(()=>{});
    throw error;
  }
  for (const [id,ticket] of tickets) if (!next.includes(ticket.origin)) tickets.delete(id);
}

const settings = () => chrome.storage.local.get(['server','servers']);
async function configure({type, origin, tabId}) {
  if (!validOrigin(origin)) return false;
  const data = await settings();
  const previous = savedOrigins(data);
  const keep = await authorized(previous);
  if (type==='forget') {
    if (!previous.includes(origin)) return false;
    const next = keep.filter(site=>site!==origin);
    await apply(data,next);
    return {ok:true, released:await release(origin,next)};
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active || webPage(tab.url)!==origin || !await permitted(origin))
      throw Error('Page or permission changed');
    if (!keep.includes(origin)) keep.push(origin);
    await apply(data,keep);
    return {ok:true};
  } catch (error) {
    await release(origin,previous);
    throw error;
  }
}

function reconcile() {
  return serial(async()=>{
    const data = await settings();
    await apply(data,await authorized(savedOrigins(data)));
  });
}
chrome.runtime.onInstalled.addListener(reconcile);
chrome.runtime.onStartup.addListener(reconcile);
chrome.permissions.onRemoved.addListener(reconcile);
chrome.tabs.onRemoved.addListener(id=>tickets.delete(id));

async function handle(msg, sender) {
  if (sender.id !== chrome.runtime.id || !msg) return false;
  if (msg.type === 'bind' || msg.type === 'forget') {
    if (!extensionPage(sender,'popup.html') || sender.frameId > 0) return false;
    return configure(msg);
  }
  const tabId = sender.tab?.id;
  const origin = msg.type==='accept' ? msg.origin : sender.origin;
  if (!(await boundSites()).includes(origin) || !await permitted(origin)) return false;
  if (msg.type === 'accept') {
    if (!extensionPage(sender,'frame.html') || !(sender.frameId > 0) || !Number.isInteger(tabId)) return false;
    const invitation = tickets.get(tabId);
    if (!invitation || invitation.key !== msg.ticket || invitation.origin !== origin ||
        invitation.expires < Date.now()) return false;
    tickets.delete(tabId);
    const tab = await chrome.tabs.get(tabId);
    return webPage(tab.url) === origin;
  }
  if (!acceptsPage(sender,origin)) return false;
  if (msg.type === 'activate') return {origin};
  if (msg.type === 'invite') {
    const key = crypto.randomUUID();
    tickets.set(tabId,{key,origin,expires:Date.now()+6000});
    return {key};
  }
  return false;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  serial(()=>handle(msg,sender)).then(reply,()=>reply(false));
  return true;
});
