// The only web-accessible page is hidden until the expected parent and the
// extension worker confirm a fresh, tab-bound invitation. Never trust the DOM.
async function connect(event) {
  if (self === top || top !== parent || event.source !== parent ||
      event.data?.type !== 'fn-local:start' || !event.ports[0] ||
      typeof event.data.ticket !== 'string') return;
  const port = event.ports[0];
  try {
    const ok = await chrome.runtime.sendMessage({
      type:'accept', ticket:event.data.ticket, origin:event.origin
    });
    if (ok !== true) return port.close();
    removeEventListener('message', connect);
    const { attachPlayer } = await import('./player.js');
    attachPlayer(port, event.origin);
    document.body.hidden = false;
  } catch { port.close(); }
}
addEventListener('message', connect);
