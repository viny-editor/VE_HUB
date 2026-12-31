// Base dos testes de layout: abre o Hub num Chrome sem janela, em modo de demonstração
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import os from 'node:os';
import { fileURLToPath } from 'node:url';
export const ROOT = process.env.ROOT || fileURLToPath(new URL('../../client', import.meta.url));
// qualquer Chrome serve; CHROME=/caminho/do/chrome-headless-shell para usar outro
const CH = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(f => f && fs.existsSync(f));
// serve o client como o Premiere o veria: sem :has() (Chrome 99) e com Parent e Track dentro da TOOLS
export async function server() {
  const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
  const s = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    let b; try { b = fs.readFileSync(f); } catch { r.writeHead(404); return r.end(); }
    if (f.endsWith('.css')) b = b.toString().replace(/[^{}]*:has\([^{}]*\{[^{}]*\}/g, '');
    if (/tabs\/(parent|track)\/(parent|track)\.js$/.test(f)) b = b.toString().replace(/if \(VE\.DEMO \|\| VE\.UXP[^)]*\) return;/,
      "VE = Object.assign({}, VE, { node: { path: { join: function () { return 'x'; } }, fs: {} }, loadJSON: function (a, d) { return d; }, saveJSON: function () {} });").replace(/^\(function \(\) \{/m, '(function () { var VE = window.VE;');
    r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(b);
  });
  await new Promise(k => s.listen(0, '127.0.0.1', k));
  return { url: 'http://127.0.0.1:' + s.address().port + '/', close: () => s.close() };
}
export async function browser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-layout-'));
  const p = spawn(CH, ['--headless=new', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--hide-scrollbars=false', '--force-device-scale-factor=1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise(k => { let t = ''; p.stderr.on('data', d => { t += d; const m = /ws:\/\/\S+/.exec(t); if (m) k(m[0]); }); });
  const port = new URL(ws).port;
  return { page: async () => {
      const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      const w = new WebSocket(t.webSocketDebuggerUrl); await new Promise(k => w.onopen = k);
      let n = 0; const wait = {}, logs = [];
      w.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { wait[d.id](d); delete wait[d.id]; } else if (d.method === 'Runtime.exceptionThrown') logs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
      const send = (method, params = {}) => new Promise(k => { wait[++n] = k; w.send(JSON.stringify({ id: n, method, params })); });
      await send('Runtime.enable'); await send('Page.enable');
      const js = async e => { const d = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description); return d.result?.result?.value; };
      return { send, js, logs, size: (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
        go: async u => { await send('Page.navigate', { url: u }); for (let i = 0; i < 100; i++) { await new Promise(k => setTimeout(k, 50)); if (await js("document.readyState==='complete' && !!document.querySelector('.hubtabs button')")) return; } },
        shot: async (f) => { const d = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(f, Buffer.from(d.result.data, 'base64')); } };
    }, close: () => new Promise(k => { p.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* pasta temporária: o sistema limpa depois */ } k(); }); p.kill(); }) };
}
export const VIEWS = ['binds', 'download', 'download+trecho', 'assets', 'watch', 'curves', 'tools/beat', 'tools/bounce', 'tools/text', 'tools/count', 'tools/cap', 'tools/scale', 'tools/parent', 'tools/track', 'autocut', 'time'];
const JAN = { busca: "document.querySelector('.page-binds .toolrow .icon').click()", menu: "document.querySelector('.page-binds .panel-bar .link').click()", nome: "[...document.querySelectorAll('.page-binds .chips button')].pop().click()", discord: "document.querySelector('#dcordBox').hidden=false", opcoes: "document.querySelector('.page-binds .more').click()" };
export const JANELAS = Object.keys(JAN).map(k => 'janela/' + k);
const fecha = "document.querySelectorAll('.overlay').forEach(o=>o.hidden=true);document.querySelector('#modal').hidden=true;document.body.click();";
export const open = v => v.startsWith('janela/') ? `(async()=>{${fecha}VE.open('binds');${JAN[v.slice(7)]};await new Promise(r=>setTimeout(r,120));return ''})()` : `(async()=>{const [t,s]='${v}'.split(/[\\/+]/);VE.open(t);const p=document.querySelector('.page-'+t);if(s==='trecho'){const b=p.querySelector('[data-r=useRange]');if(!b.classList.contains('on'))b.click()}else if(t==='download'){const b=p.querySelector('[data-r=useRange]');if(b.classList.contains('on'))b.click()}else if(s){const b=p.querySelector('[data-s='+s+']');if(!b)return 'sem '+s;b.click();
 if(s==='track'){p.querySelector('[data-r=view]').hidden=false;p.querySelector('[data-r=use]').hidden=false;const m=p.querySelector('[data-do=monitor]');if(m)m.hidden=false}}await 0;return ''})()`;
