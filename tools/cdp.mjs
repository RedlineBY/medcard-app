// Мини-драйвер Chrome по CDP без puppeteer: навигация, JS, скриншоты, консоль.
// Chrome должен быть запущен с --remote-debugging-port=9333.
//
//   node tools/cdp.mjs shot <url> <file.png> [waitMs]
//   node tools/cdp.mjs eval <url> <file.js> [waitMs]
//
// Используется для ручной проверки экранов приложения.

import fs from 'node:fs';

const PORT = 9333;

async function connect() {
  const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('нет соединения с Chrome'));
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const listener of listeners) listener(msg);
    }
  };

  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

  return { send, listeners, ws };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(cdp, url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

  const send = (method, params = {}) => cdp.send(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Console.enable');

  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });

  const errors = [];
  cdp.listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(String(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  });

  await send('Page.navigate', { url });
  await sleep(2500);
  return { send, errors, close: () => send('Page.close') };
}

async function evalIn(page, expression) {
  const result = await page.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result?.value;
}

async function screenshot(page, file) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

const [command, url, target, waitArg] = process.argv.slice(2);
const wait = Number(waitArg) || 0;

const cdp = await connect();
const page = await openPage(cdp, url);
if (wait) await sleep(wait);

if (command === 'shot') {
  await screenshot(page, target);
  console.log('сохранено:', target, '| ошибок консоли:', page.errors.length);
  for (const error of page.errors.slice(0, 5)) console.log('  ERR:', error.slice(0, 160));
} else if (command === 'eval') {
  const code = fs.readFileSync(target, 'utf8');
  const result = await evalIn(page, code);
  console.log(JSON.stringify(result, null, 2));
  if (page.errors.length) console.log('ошибок консоли:', page.errors.length, page.errors.slice(0, 3));
}
process.exit(0);
