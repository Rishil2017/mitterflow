// Minimal Chrome DevTools Protocol client for driving a Mitterflow dev/packaged build launched with
// --remote-debugging-port=<port>. Test tooling only; never shipped.
//
// Usage:
//   node tests/e2e/cdp.mjs <port> list
//   node tests/e2e/cdp.mjs <port> eval <urlSubstring> "<js expression>"
//   node tests/e2e/cdp.mjs <port> shot <urlSubstring> <out.png>

const [port, cmd, match, arg] = process.argv.slice(2);

async function targets() {
  const res = await fetch(`http://127.0.0.1:${port}/json`);
  return res.json();
}

async function session(urlPart) {
  const list = await targets();
  const t = list.find((x) => x.type === 'page' && x.url.includes(urlPart));
  if (!t) throw new Error(`no page matching ${urlPart}: ${list.map((x) => x.url).join(', ')}`);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  return { send, close: () => ws.close() };
}

if (cmd === 'list') {
  for (const t of await targets()) console.log(t.type, t.url);
} else if (cmd === 'eval') {
  const s = await session(match);
  const r = await s.send('Runtime.evaluate', { expression: arg, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(r.result?.result?.value ?? r.result, null, 1));
  s.close();
} else if (cmd === 'shot') {
  const s = await session(match);
  const r = await s.send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(arg, Buffer.from(r.result.data, 'base64'));
  console.log('saved', arg);
  s.close();
}
