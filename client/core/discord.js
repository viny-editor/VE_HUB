/* Status no Discord (Rich Presence): fala direto com o Discord aberto neste computador, pelo canal local dele.
 * Precisa do Application ID de um app criado em discord.com/developers (é público, não é senha).
 * O nome do projeto só aparece se a pessoa ligar: costuma ter o nome do cliente. */
(function () {
  'use strict';
  var APP_ID = '';               // ID oficial do Viny Edits Hub: preenchido aqui, ninguém precisa digitar
  var EVERY = 15; // segundos: o Discord aceita uma mudança a cada 15 s
  var el = document.getElementById('dcord'), box = document.getElementById('dcordBox');
  if (!el || VE.OUT) return;
  var q = function (k) { return box.querySelector('[data-d="' + k + '"]'); };
  var DEMO = VE.DEMO, FILE = DEMO ? '' : VE.node.path.join(VE.dataDir('VE_HUB'), 'discord.json');
  var cfg = Object.assign({ on: false, name: false, id: '' }, DEMO ? {} : VE.loadJSON(FILE, {}));
  var sock = null, ready = false, buf = null, state = '', sent = '', since = 0, started = Date.now(), timer = null, project = '';

  function appId() { return cfg.id || APP_ID; }
  function say(s, kind) {
    state = s;
    el.className = 'flink' + (kind ? ' ' + kind : '');
    el.textContent = 'DISCORD' + (cfg.on ? kind === 'on' ? ' ●' : ' ○' : '');
    q('state').textContent = s;
  }
  function frame(op, obj) {
    var body = Buffer.from(JSON.stringify(obj), 'utf8'), head = Buffer.alloc(8);
    head.writeInt32LE(op, 0); head.writeInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
  }
  function pipes() {
    var i, out = [], env = process.env;
    if (VE.WIN) { for (i = 0; i < 10; i++) out.push('\\\\?\\pipe\\discord-ipc-' + i); return out; }
    var dir = env.XDG_RUNTIME_DIR || env.TMPDIR || VE.node.os.tmpdir();
    for (i = 0; i < 10; i++) out.push(VE.node.path.join(dir, 'discord-ipc-' + i));
    return out.filter(function (p) { return VE.node.fs.existsSync(p); });
  }
  function drop() { var s = sock; sock = null; ready = false; buf = null; sent = ''; if (s) { s.removeAllListeners(); s.on('error', function () {}); s.destroy(); } }

  async function connect() {
    if (sock) return;
    var list = VE.UXP ? (await VE.UXP.info()).discord : pipes();
    (function next() {
      if (!cfg.on) return;
      var p = list.shift();
      if (!p) { drop(); return say('Discord fechado: conecto sozinho quando ele abrir.', 'wait'); }
      var s = require('net').createConnection(p);
      sock = s; buf = Buffer.alloc(0);
      s.on('connect', function () { s.write(frame(0, { v: 1, client_id: appId() })); });
      s.on('error', function () { if (sock === s) { drop(); next(); } });
      s.on('close', function () { if (sock === s) { drop(); if (cfg.on && !/ID/.test(state)) say('Discord fechado: conecto sozinho quando ele abrir.', 'wait'); } });
      s.on('data', function (d) {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
          var op = buf.readInt32LE(0), len = buf.readInt32LE(4), msg = {};
          try { msg = JSON.parse(buf.slice(8, 8 + len).toString('utf8')); } catch (e) {}
          buf = buf.slice(8 + len);
          if (op === 3) { s.write(frame(4, msg)); continue; }          // ping do Discord
          if (op === 2) { drop(); return say(msg.code === 4000 ? 'O Discord não reconheceu esse Application ID.' : 'O Discord recusou: ' + (msg.message || msg.code), 'bad'); }
          if (msg.evt === 'READY') { ready = true; say('Conectado como ' + ((msg.data && msg.data.user && msg.data.user.username) || 'você') + '.', 'on'); push(); }
          else if (msg.evt === 'ERROR') say('O Discord recusou: ' + (msg.data && msg.data.message), 'bad');
        }
      });
    })();
  }

  function activity() {
    var out = { details: VE.t('Editando no Premiere Pro'), timestamps: { start: started }, instance: false };
    var name = project.split(/[\\/]/).pop().replace(/\.prproj$/i, '');
    var bits = [];
    if (cfg.name && name) bits.push(name);
    var s = bits.join(' · ').slice(0, 128);
    if (s.length >= 2) out.state = s;                                      // o Discord exige de 2 a 128 letras
    return out;
  }
  function push() {
    if (!ready || !sock) return;
    var a = activity(), key = JSON.stringify(a);
    if (key === sent || Date.now() - since < 1000) return;
    sent = key; since = Date.now();
    sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: a }, nonce: String(since) }));
  }
  var asking = false;
  async function tick() {
    if (!cfg.on || asking) return;
    asking = true;
    try {
      var p = await VE.jsx('vh_projectPath()') || '';
      if (/^EvalScript/.test(p)) p = '';
      if (p !== project) { project = p; started = Date.now(); }
      if (!sock && !/ID\.$/.test(state)) connect(); else push();
    } catch (e) { /* Premiere ocupado: tenta no próximo */ } finally { asking = false; }
  }
  function start() {
    clearInterval(timer); drop();
    if (!cfg.on) return say('Desligado.', '');
    if (!/^\d{17,20}$/.test(appId())) return say('Falta o Application ID.', 'bad');
    if (DEMO) return say('Conectado (demo).', 'on');
    say('Conectando…', 'wait');
    tick(); timer = setInterval(tick, EVERY * 1000);
  }
  function sync() { q('on').checked = cfg.on; q('name').checked = cfg.name; q('id').value = cfg.id; q('idrow').hidden = !!APP_ID; }
  function save() { if (!DEMO) VE.saveJSON(FILE, cfg); }

  el.addEventListener('click', function () { sync(); box.hidden = false; });
  q('on').addEventListener('change', function () { cfg.on = this.checked; save(); start(); });
  q('name').addEventListener('change', function () { cfg.name = this.checked; save(); push(); });
  q('id').addEventListener('change', function () { cfg.id = this.value.replace(/\D/g, ''); this.value = cfg.id; save(); start(); });
  q('dev').addEventListener('click', function () { VE.openURL('https://discord.com/developers/applications'); });
  box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('[data-d="close"]')) { box.hidden = true; VE.releaseFocus(); } });
  window.addEventListener('beforeunload', drop);
  sync(); start();
})();
