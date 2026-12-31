/* VE_HUB — núcleo do hub de plugins Viny Edits.
 *
 * Cada aba é um módulo em client/tabs/<nome>/<nome>.js que chama:
 *
 *   VE.tab({
 *     id: 'binds',            // único, minúsculo
 *     label: 'BINDS',         // texto da aba
 *     html: '<div>...</div>', // conteúdo da página (use data-r="nome" em vez de id)
 *     init: function (ui) {}, // roda uma vez; ui.r('nome') acha elementos da página
 *     show: function (ui) {}  // opcional: roda sempre que a aba é aberta
 *   });
 *
 * VE.tool({...}) recebe o mesmo, mas a ferramenta aparece como um botão dentro da aba TOOLS.
 *
 * ui.status(msg, 'ok'|'err'|'work')  mensagem da aba
 * ui.badge('12')                     contador ao lado do nome da aba
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var cep = window.__adobe_cep__;
  var UXP = window.VE_UXP || null;           // painel UXP: core/uxp.js faz o papel do Node
  var DEMO = typeof require !== 'function'; // aberto num navegador comum: só pré-visualização

  var node = {}, EXT_DIR = '', HOME = '', WIN = false;
  if (!DEMO) {
    node.fs = require('fs');
    node.path = require('path');
    node.os = require('os');
    node.cp = require('child_process');
    WIN = process.platform === 'win32';
    // no Windows o endereço vem como /C:/...
    EXT_DIR = UXP ? UXP.ext : node.path.resolve(node.path.dirname(decodeURIComponent(location.pathname).replace(/^\/([A-Za-z]:)/, '$1')), '..');
    HOME = node.os.homedir();
  }

  // No CEP o setTimeout e o setInterval da página são os do Node e sobrevivem ao recarregar: a página antiga
  // seguia trabalhando escondida, e cada recarga (janela separada, duplo clique na versão) somava mais uma. Aqui param todos quando a página sai.
  if (cep && !DEMO && !UXP && !window.VE_APP) (function () {
    var live = new Set(), gone = false, stop = window.clearTimeout;
    ['setTimeout', 'setInterval'].forEach(function (name) {
      var start = window[name];
      window[name] = function (fn, ms) {
        if (gone) return 0;
        var args = [].slice.call(arguments, 2);
        var id = start(function () { if (name === 'setTimeout') live.delete(id); fn.apply(null, args); }, ms);
        live.add(id);
        return id;
      };
    });
    window.clearTimeout = window.clearInterval = function (id) { live.delete(id); stop(id); };
    window.addEventListener('unload', function () { gone = true; live.forEach(function (id) { stop(id); }); live.clear(); });
  })();

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // pasta de dados em ~/Library/Application Support/<nome>
  function dataDir(name) {
    if (DEMO) return '';
    var d = WIN ? node.path.join(process.env.APPDATA || node.path.join(HOME, 'AppData', 'Roaming'), name)
      : node.path.join(HOME, 'Library', 'Application Support', name);
    node.fs.mkdirSync(d, { recursive: true });
    return d;
  }
  function loadJSON(file, def) {
    if (DEMO) return def;
    try { return JSON.parse(node.fs.readFileSync(file, 'utf8')); } catch (e) { return def; }
  }
  function saveJSON(file, data) {
    if (DEMO) return;
    var tmp = file + '.' + Date.now().toString(36) + '.tmp';
    node.fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    node.fs.renameSync(tmp, file);
  }

  // ExtendScript
  // O motor de script do Premiere é um só para todos os painéis: enquanto um script (nosso ou de outra
  // extensão) não termina, nenhuma chamada volta. Passados SLOW ms o Hub avisa; respondeu, o aviso sai.
  var SLOW = 15000, late = 0, slowSubs = [];
  function slowChanged() {
    var slow = late > 0, box = $('stuck');
    if (box) box.hidden = !slow;
    if ($('dot')) $('dot').classList.toggle('off', slow);
    if ($('conn')) $('conn').textContent = slow ? 'SEM RESPOSTA' : 'ONLINE';
    slowSubs.forEach(function (f) { f(slow); });
  }
  function onSlow(f) { slowSubs.push(f); f(late > 0); }
  function jsx(code) {
    if (DEMO) return Promise.resolve('');
    return new Promise(function (res) {
      var isLate = false, timer = setTimeout(function () { isLate = true; if (++late === 1) slowChanged(); }, SLOW);
      cep.evalScript(code, function (out) {
        clearTimeout(timer);
        if (isLate && --late === 0) slowChanged();
        res(out);
      });
    });
  }
  // chama uma função do host.jsx com argumentos JS e devolve o JSON já lido
  function call(fn) {
    var args = Array.prototype.slice.call(arguments, 1).map(function (a) { return JSON.stringify(a); });
    return jsx(fn + '(' + args.join(',') + ')').then(function (out) {
      try { return JSON.parse(out); } catch (e) { return { ok: false, error: out || 'Sem resposta do Premiere.' }; }
    });
  }
  // caminho do projeto aberto. Várias abas conferem de tempos em tempos: uma pergunta ao Premiere serve para todas
  var proj = { at: 0, path: '', wait: null };
  function project() {
    if (proj.wait) return proj.wait;
    if (Date.now() - proj.at < 3500) return Promise.resolve(proj.path);
    proj.wait = jsx('vh_projectPath()').then(function (p) {
      proj = { at: Date.now(), path: /^EvalScript/.test(p) ? '' : String(p || ''), wait: null };
      return proj.path;
    });
    return proj.wait;
  }
  // roda um programa do sistema (sem shell)
  function run(file, args, opts) {
    return new Promise(function (res, rej) {
      if (DEMO) return res('');
      node.cp.execFile(file, args || [], Object.assign({ timeout: 15000 }, opts || {}), function (err, out, errOut) {
        if (err) return rej(new Error((errOut || err.message || '').trim()));
        res(String(out || '').trim());
      });
    });
  }

  // tira o foco do painel para os atalhos irem para o Premiere
  function releaseFocus() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    var s = window.getSelection && window.getSelection();
    if (s) s.removeAllRanges();
    if (window.VE_APP) window.VE_APP.post({ t: 'release' });
  }

  function askName(title, value, info) {
    return new Promise(function (res) {
      var m = $('modal'), f = $('nameForm'), inp = $('nameInput');
      $('modalTitle').textContent = title;
      $('modalInfo').textContent = info || '';
      inp.value = value || '';
      m.hidden = false;
      inp.focus(); inp.select();
      function done(v) {
        m.hidden = true;
        f.onsubmit = null; $('cancel').onclick = null; inp.onkeydown = null;
        releaseFocus();
        res(v);
      }
      f.onsubmit = function (e) { e.preventDefault(); done(inp.value.trim()); };
      $('cancel').onclick = function () { done(null); };
      inp.onkeydown = function (e) { if (e.key === 'Escape') done(null); };
    });
  }

  // ---------- abas ----------
  var tabs = [], current = null;
  var HUB_FILE = DEMO ? '' : node.path.join(dataDir('VE_HUB'), 'hub.json');
  var hub = loadJSON(HUB_FILE, { tab: '' });

  // lê ou grava uma opção geral do Hub (hub.json)
  // relê antes de gravar: com a janela separada aberta, o painel e ela mexem no mesmo arquivo
  function hubPref(k, v) { if (v !== undefined) { hub = loadJSON(HUB_FILE, hub); hub[k] = v; saveJSON(HUB_FILE, hub); } return hub[k]; }

  function tab(def) { tabs.push(def); }
  // ferramentas que moram na aba TOOLS (ex.: Parent e Track): quem desenha é o tools.js
  var tools = [];
  function tool(def) { tools.push(def); }
  // barra fixa no rodapé, visível em todas as abas
  var docks = [];
  function dock(def) { docks.push(def); }
  function startDocks() {
    docks.forEach(function (def) {
      var el = $('dock');
      el.innerHTML = def.html;
      var ui = { page: el, r: function (n) { return el.querySelector('[data-r="' + n + '"]'); },
        status: function (msg, kind) { var m = el.querySelector('[data-r="msg"]'); m.textContent = msg || ''; m.title = msg || ''; m.className = 'msg' + (kind ? ' ' + kind : ''); } };
      try { def.init(ui); } catch (e) { console.error(e); }
    });
  }

  function makeUI(def, page, btn) {
    return {
      page: page,
      r: function (name) { return page.querySelector('[data-r="' + name + '"]'); },
      all: function (sel) { return page.querySelectorAll(sel); },
      status: function (msg, kind) {
        var s = page.querySelector('[data-r="msg"]');
        if (!s) return;
        s.textContent = msg;
        s.title = msg;
        s.className = 'msg' + (kind ? ' ' + kind : '');
      },
      badge: function (text) { btn.querySelector('b').textContent = text ? '[' + text + ']' : ''; },
      tone: function (t) { btn.classList.toggle('tone-on', t === 'on'); btn.classList.toggle('tone-bad', t === 'bad'); },      // bolinha no nome da aba (painel baixo)
      foot: function (text) { if (current === def.id) $('foot').textContent = text || ''; def._foot = text || ''; }
    };
  }

  function open(id) {
    var def = tabs.filter(function (t) { return t.id === id; })[0] || tabs[0];
    if (!def) return;
    current = def.id;
    tabs.forEach(function (t) {
      t._btn.classList.toggle('active', t === def);
      t._page.hidden = t !== def;
    });
    $('foot').textContent = def._foot || '';
    if (!def._ready) {
      def._ready = true;
      try { def.init && def.init(def._ui); } catch (e) { def._ui.status(String(e.message || e), 'err'); console.error(e); }
    }
    if (def.show) def.show(def._ui);
    if (hub.tab !== def.id) hubPref('tab', def.id);
    releaseFocus();
  }

  // dica própria ao passar o mouse: o Premiere não mostra o title dos painéis
  function tooltips() {
    var tip = document.createElement('div'), timer, cur = null;
    tip.id = 'tip'; tip.hidden = true;
    document.body.appendChild(tip);
    function hide() { clearTimeout(timer); cur = null; tip.hidden = true; }
    document.addEventListener('mouseover', function (e) {
      var el = e.target.closest && e.target.closest('[title],[data-tip]');
      if (el === cur) return;
      hide();
      if (!el) return;
      cur = el;
      timer = setTimeout(function () {
        if (el.getAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
        var text = el.dataset.tip;
        if (!text || !el.isConnected) return;
        var cut = text.indexOf(' — ');
        tip.innerHTML = cut < 0 ? esc(text) : '<b>' + esc(text.slice(0, cut)) + '</b>' + esc(text.slice(cut + 3));
        tip.hidden = false;
        var box = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
        tip.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, box.left + box.width / 2 - w / 2)) + 'px';
        tip.style.top = (box.top - h - 6 > 4 ? box.top - h - 6 : box.bottom + 6) + 'px';
      }, 150);
    });
    document.addEventListener('mousedown', hide);
    document.addEventListener('mouseleave', hide);
    window.addEventListener('blur', hide);
  }

  function start() {
    window.VE.startLang();
    if (window.VE.OUT) return window.VE.showOut();      // o Hub está na janela separada
    var nav = $('hubtabs'), pages = $('pages');
    tabs.forEach(function (def) {
      var btn = document.createElement('button');
      btn.innerHTML = esc(def.label) + ' <b></b>';
      btn.addEventListener('click', function () { open(def.id); });
      nav.appendChild(btn);
      var page = document.createElement('section');
      page.className = 'page page-' + def.id;
      page.hidden = true;
      page.innerHTML = def.html || '';
      pages.appendChild(page);
      def._btn = btn; def._page = page; def._ui = makeUI(def, page, btn);
    });
    // abas com contador ou trabalho em segundo plano iniciam já (ex.: fila de downloads)
    tabs.forEach(function (def) {
      if (def.eager) { def._ready = true; try { def.init(def._ui); } catch (e) { console.error(e); } }
    });
    startDocks();
    tooltips();
    open(hub.tab);

    // duplo clique na versão: recarrega o ExtendScript e o painel (útil durante testes)
    document.querySelector('.ver').addEventListener('dblclick', function () {
      if (DEMO) return location.reload();
      var file = node.path.join(EXT_DIR, 'host', 'host.jsx').replace(/\\/g, '/');
      if (UXP) return location.reload();
      cep.evalScript('$.evalFile(' + JSON.stringify(file) + ')', function () { location.reload(); });
    });
    document.addEventListener('mouseup', function (e) {
      var b = e.target.closest && e.target.closest('button');
      if (b) b.blur();
    });
    showUpdate();
    setTimeout(checkUpdate, 3000);
    jsx('vb_hostVersion()').then(function (v) {
      if (v) $('host').textContent = 'PPRO ' + v.split('.').slice(0, 2).join('.');
      if (DEMO) { $('host').textContent = 'PREVIEW'; $('dot').classList.add('off'); $('conn').textContent = 'OFFLINE'; }
    });
  }

  // ---------- aviso de versão nova ----------
  // Lê a última Release do GitHub (uma vez por dia). Vazio = não procura.
  var GITHUB_REPO = 'viny-editor/VE_HUB';
  function versionOf() {
    var m = /ExtensionBundleVersion="([^"]+)"/.exec(DEMO ? '' : node.fs.readFileSync(node.path.join(EXT_DIR, 'CSXS', 'manifest.xml'), 'utf8'));
    return m ? m[1] : '0';
  }
  function newer(a, b) {
    var x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).split('.').map(Number);
    for (var i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; }
    return false;
  }
  function checkUpdate() {
    if (DEMO || !GITHUB_REPO) return;
    if (Date.now() - (hub.updChecked || 0) < 864e5 && !hub.updVersion) return;
    fetch('https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rel) {
        hub = loadJSON(HUB_FILE, hub);
        hub.updChecked = Date.now();
        hub.updVersion = rel && newer(rel.tag_name, versionOf()) ? rel.tag_name : '';
        hub.updUrl = rel ? rel.html_url : '';
        saveJSON(HUB_FILE, hub);
        showUpdate();
      }).catch(function () {});
  }
  function showUpdate() {
    var el = $('upd');
    if (!el) return;
    el.hidden = !(hub.updVersion && newer(hub.updVersion, versionOf()));
    el.textContent = 'NOVA ' + hub.updVersion + ' ↗';
    el.onclick = function () { openURL(hub.updUrl); };
  }

  // ajudante do sistema (clipboard, teclas e menus do Premiere):
  // Mac: bin/clipboard.js (JXA) · Windows: bin/win/helper.ps1 (argumentos em JSON na variável VE_ARGS)
  function helper(args, timeout) {
    if (window.VE.fastPaste) return window.VE.fastPaste(args).then(function (r) { return r === null ? slowHelper(args, timeout) : r; });
    return slowHelper(args, timeout);
  }
  function slowHelper(args, timeout) {
    var p;
    if (WIN) {
      var env = Object.assign({}, process.env, { VE_ARGS: JSON.stringify(args) });
      p = run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', node.path.join(EXT_DIR, 'bin', 'win', 'helper.ps1')],
        { timeout: timeout || 40000, env: env, windowsHide: true });
    } else {
      p = run('/usr/bin/osascript', ['-l', 'JavaScript', node.path.join(EXT_DIR, 'bin', 'clipboard.js')].concat(args), { timeout: timeout || 20000 });
    }
    return p.then(function (out) {
      out = String(out).trim();
      if (out.indexOf('ERR') === 0) throw new Error(out.slice(4));
      return out;
    });
  }

  // No UXP o disco só pode ser lido de forma assíncrona: peek busca antes o que as funções *Sync vão ler.
  // No CEP não faz nada. o: { deep: subpastas também }
  function peek(paths, o) { return UXP ? UXP.peek(paths, o) : Promise.resolve(); }
  // janela de escolher arquivo ou pasta: { save, dirs, title, start, types, name } → caminho ou ''
  function pick(o) {
    if (UXP) return UXP.pick(o);
    var d = window.cep && window.cep.fs, res = null, title = window.VE.t(o.title);
    try {
      if (d) res = o.save ? d.showSaveDialogEx(title, o.start, o.types || [], o.name || '') : d.showOpenDialogEx(false, !!o.dirs, title, o.start, o.types || []);
    } catch (e) { res = null; }
    var p = res && res.data;
    return Promise.resolve(p && p.length ? String(typeof p === 'string' ? p : p[0]) : '');
  }
  function fileURL(p) { return (window.VE_APP ? window.VE_APP.origin : UXP ? 'vefile://' : 'file://') + encodeURI(p).replace(/#/g, '%23').replace(/\?/g, '%3F'); }
  // o mesmo, pronto para tocar ou pintar (no painel UXP o arquivo é lido antes)
  function loadURL(p) { return UXP && !window.VE_APP ? UXP.blob(p) : Promise.resolve(fileURL(p)); }

  // onde procurar programas de linha de comando (ffmpeg, yt-dlp...)
  function binDirs() {
    if (DEMO) return [];
    if (!WIN) return [node.path.join(HOME, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
    var local = process.env.LOCALAPPDATA || node.path.join(HOME, 'AppData', 'Local');
    return [node.path.join(dataDir('VE_HUB'), 'bin'), node.path.join(local, 'Microsoft', 'WinGet', 'Links'),
      node.path.join(HOME, 'scoop', 'shims'), 'C:\\ProgramData\\chocolatey\\bin', 'C:\\ffmpeg\\bin']
      .concat(String(process.env.Path || process.env.PATH || '').split(';').filter(Boolean));
  }
  function which(name) {
    var file = WIN ? name + '.exe' : name, dirs = binDirs();
    for (var i = 0; i < dirs.length; i++) {
      var f = node.path.join(dirs[i], file);
      if (node.fs.existsSync(f)) return f;
    }
    return '';
  }
  // ffmpeg: no Mac o do YT Downloader vem primeiro
  function ffmpeg() {
    if (DEMO) return '';
    var app = node.path.join(HOME, 'Library', 'Application Support', 'YT Downloader', 'bin', 'ffmpeg');
    if (!WIN && node.fs.existsSync(app)) return app;
    return which('ffmpeg');
  }

  // ambiente para programas externos, com as pastas acima no PATH
  function toolEnv(extra) {
    var env = Object.assign({}, process.env, extra || {});
    var key = Object.keys(env).filter(function (k) { return k.toUpperCase() === 'PATH'; })[0] || 'PATH';
    env[key] = binDirs().concat([env[key] || '/usr/bin:/bin']).join(node.path.delimiter);
    return env;
  }
  function openURL(url) {
    if (window.cep && window.cep.util) return window.cep.util.openURLInDefaultBrowser(url);
    return run(WIN ? 'explorer.exe' : '/usr/bin/open', [url]);
  }
  function reveal(file) {
    if (WIN) return run('explorer.exe', ['/select,' + node.path.normalize(file)]).catch(function () {});  // o explorer sai com código 1
    return run('/usr/bin/open', ['-R', file]);
  }
  function clipboardText() {
    if (UXP) return UXP.clip();
    return WIN ? run('powershell.exe', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw'], { windowsHide: true })
      : run('/usr/bin/pbpaste', []);
  }
  // zip sem depender do "ditto": o tar do Windows 10+ lê e grava zip
  function zip(dir, out) {
    return WIN ? run('tar.exe', ['-c', '--format', 'zip', '-f', out, '-C', dir, '.'], { timeout: 120000, windowsHide: true })
      : run('/usr/bin/ditto', ['-c', '-k', dir, out], { timeout: 120000 });
  }
  function unzip(file, dir) {
    if (!WIN) return run('/usr/bin/ditto', ['-x', '-k', file, dir], { timeout: 120000 });
    node.fs.mkdirSync(dir, { recursive: true });
    return run('tar.exe', ['-x', '-f', file, '-C', dir], { timeout: 120000, windowsHide: true });
  }
  function copyDir(src, dst) {
    node.fs.mkdirSync(dst, { recursive: true });
    node.fs.readdirSync(src, { withFileTypes: true }).forEach(function (e) {
      var a = node.path.join(src, e.name), b = node.path.join(dst, e.name);
      if (e.isDirectory()) copyDir(a, b); else node.fs.copyFileSync(a, b);
    });
  }

  window.VE = {
    onSlow: onSlow,
    helper: helper, ffmpeg: ffmpeg, dock: dock, WIN: WIN, which: which, toolEnv: toolEnv,
    UXP: UXP, peek: peek, pick: pick, loadURL: loadURL,
    openURL: openURL, reveal: reveal, clipboardText: clipboardText, zip: zip, unzip: unzip, copyDir: copyDir,
    DEMO: DEMO, node: node, EXT_DIR: EXT_DIR, HOME: HOME,
    pad: pad, esc: esc, sleep: sleep, dataDir: dataDir, loadJSON: loadJSON, saveJSON: saveJSON,
    jsx: jsx, call: call, project: project, run: run, releaseFocus: releaseFocus, askName: askName,
    tab: tab, tool: tool, tools: tools, makeUI: makeUI, open: open, start: start, hub: hubPref,
    // endereço de um arquivo do disco para usar em imagem ou áudio
    fileURL: fileURL
  };
})();
