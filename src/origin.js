// Match only a top-level web page under the supported /v prefix.
// Persist a normalized origin, never the path, query string or fragment.
export function webPage(href) {
  if (typeof href !== 'string') return null;
  try {
    const url = new URL(href);
    if (!['http:', 'https:'].includes(url.protocol) ||
        !url.hostname || url.username || url.password ||
        /[\s*]/.test(url.hostname) || !/^\/v(?:\/|$)/.test(url.pathname)) return null;
    return url.origin;
  } catch { return null; }
}

export const validOrigin = value =>
  typeof value === 'string' && value.length < 512 && webPage(value + '/v') === value;

// Read the previous single-site setting until the worker has migrated it.
// A saved list always wins, even if a legacy key has not been cleaned up.
export function savedOrigins(data) {
  const values = Object.hasOwn(data, 'servers') ? data.servers : [data.server];
  return Array.isArray(values) ? [...new Set(values.filter(validOrigin))] : [];
}

export async function boundSites() {
  return savedOrigins(await chrome.storage.local.get(['servers', 'server']));
}

export function hostPattern(origin) {
  if (!validOrigin(origin)) throw new Error('Invalid server address');
  const url = new URL(origin);
  // Host permissions include all ports. The worker and content script must
  // additionally check the actual origin before touching any page or file.
  return url.protocol + '//' + url.hostname + '/*';
}

export const SCRIPT_IDS = ['fntv-bridge','fntv-player'];
function pagePatterns(origin) {
  if (!validOrigin(origin)) throw new Error('Invalid server address');
  const url = new URL(origin);
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  const prefix = url.protocol + '//' + url.hostname + ':' + port + '/v';
  return [prefix, prefix+'/*', prefix+'?*'];
}
export function registration(origins) {
  const matches = [...new Set(origins)].flatMap(pagePatterns);
  if (!matches.length) return [];
  return SCRIPT_IDS.map((id,i)=>({
    id, matches,
    js: [i?'content.js':'adapter.js'], runAt: 'document_start', allFrames: false,
    world: i?'ISOLATED':'MAIN', persistAcrossSessions: true
  }));
}

export function acceptsPage(sender, origin) {
  return validOrigin(origin) && sender.frameId === 0 && Number.isInteger(sender.tab?.id) &&
    !!sender.documentId && sender.origin === origin && webPage(sender.url) === origin;
}
