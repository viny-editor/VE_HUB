/* Tempo por projeto: o motor da contagem. A tela fica em client/tabs/time/time.js.
 * Roda no serviço invisível (service.js), então conta mesmo com o Hub fechado. Se o serviço não responder,
 * o painel assume até ele voltar: só conta quem estiver escrito como "owner" em time-state.json.
 *
 * Arquivos na pasta de dados do Hub:
 *   time.json        { "<caminho do projeto>": { s: segundos, d: último uso (ms), h: { "2026-12-30": segundos } } }
 *   time-state.json  o que está acontecendo agora (só o motor escreve)
 *   time-cmd.jsonl   pedidos da tela, um por linha: { id, do: 'ping'|'play'|'pause'|'set', set: {...} }
 *
 * O tempo só entra na conta quando aparece um sinal de uso DEPOIS dele. Assim, se a pessoa sai e o limite
 * estoura, os minutos parados não são contados.
 */
(function () {
  'use strict';
  var EVERY = 10000;       // de quanto em quanto tempo procura sinal de uso
  var JITTER = 1500;       // a hora do último toque no mouse oscila uns milissegundos entre duas leituras
  var LIMITS = [2, 5, 10, 15];

  function fresh() {
    return { mode: 'manual', limit: 5, resume: false,        // escolhas da pessoa
      on: false, asleep: false, why: '', seen: 0, stopped: 0, back: 0, project: '',
      today: 0, total: 0, day: '', owner: '', ack: 0 };
  }
  function dayOf(t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function nextDay(t) { var d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); }

  // soma o trecho ao projeto, dividindo na meia-noite
  function credit(data, project, from, to) {
    if (!project || to <= from) return;
    var p = data[project] || (data[project] = { s: 0, d: 0 });
    if (!p.h) p.h = {};
    p.s += (to - from) / 1000;
    p.d = to;
    for (var a = from; a < to;) {
      var b = Math.min(to, nextDay(a)), k = dayOf(a);
      p.h[k] = (p.h[k] || 0) + (b - a) / 1000;
      a = b;
    }
  }

  function start(st, now) { st.on = true; st.asleep = false; st.why = ''; st.seen = now; st.stopped = 0; st.back = 0; }
  // ficou parado além do limite. O automático (e o play com "voltar sozinho") só cochila; o play desliga
  function idle(st) {
    st.stopped = st.seen;
    st.why = 'idle';
    st.back = 0;
    if (st.mode === 'auto' || st.resume) st.asleep = true; else st.on = false;
  }
  function pause(st, data, now) {
    if (st.on && !st.asleep && now - st.seen <= st.limit * 60000) credit(data, st.project, st.seen, now);
    st.on = false; st.asleep = false; st.why = 'user'; st.stopped = now; st.back = 0;
  }
  // o automático começa cochilando: só conta quando houver uso de verdade
  function arm(st, now) { st.on = true; st.asleep = true; st.why = ''; st.seen = now; st.stopped = 0; st.back = 0; }

  // uma conferida. sample: { at: hora do último sinal de uso (0 = nenhum), project: caminho aberto ou null (não sei) }
  function step(st, data, now, sample) {
    var at = Math.min(sample.at || 0, now), limit = st.limit * 60000;
    if (!st.on) {
      if (st.why === 'idle' && !st.back && at > st.stopped + JITTER) st.back = now;      // voltou e o play está desligado: a tela avisa
      return;
    }
    if (!st.asleep) {
      if (at > st.seen && at - st.seen <= limit) {
        credit(data, st.project, st.seen, at);
        st.seen = at;
      } else if (Math.max(at, now) - st.seen > limit) idle(st);
    }
    if (st.asleep && at > st.seen + JITTER) { start(st, at); }
    else if (!st.on && at > st.stopped + JITTER) st.back = now;
    // o tempo até aqui já foi para o projeto anterior; daqui em diante vai para o que está aberto
    if (typeof sample.project === 'string') st.project = sample.project;
  }

  function command(st, data, now, c) {
    if (c.do === 'play') { if (c.project) st.project = c.project; start(st, now); }
    else if (c.do === 'pause') pause(st, data, now);
    else if (c.do === 'set') {
      var v = c.set || {};
      if (LIMITS.indexOf(v.limit) >= 0) st.limit = v.limit;
      if (typeof v.resume === 'boolean') { st.resume = v.resume; if (!v.resume && st.mode === 'manual' && st.asleep) { st.on = false; st.asleep = false; } }
      if ((v.mode === 'auto' || v.mode === 'manual') && v.mode !== st.mode) {
        if (st.on && !st.asleep) pause(st, data, now);
        st.mode = v.mode;
        if (v.mode === 'auto') arm(st, now); else { st.on = false; st.asleep = false; st.why = ''; }
      }
    }
  }

  // ---------- leitura e gravação ----------
  function files(fs, path, dir) {
    var f = { data: path.join(dir, 'time.json'), state: path.join(dir, 'time-state.json'), cmd: path.join(dir, 'time-cmd.jsonl') };
    function save(file, obj) {
      var tmp = file + '.' + Date.now().toString(36) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
      fs.renameSync(tmp, file);
    }
    f.readState = function () { try { return Object.assign(fresh(), JSON.parse(fs.readFileSync(f.state, 'utf8'))); } catch (e) { return fresh(); } };
    f.readData = function () {
      if (!fs.existsSync(f.data)) return {};
      try { return JSON.parse(fs.readFileSync(f.data, 'utf8')); } catch (e) {
        fs.copyFileSync(f.data, f.data + '.ilegivel-' + Date.now());                      // nunca gravar por cima de horas que não consegui ler
        return {};
      }
    };
    f.saveState = function (st) { save(f.state, st); };
    f.saveData = function (data) {
      var out = {};
      Object.keys(data).forEach(function (k) {
        var p = data[k], h = {};
        Object.keys(p.h || {}).forEach(function (d) { h[d] = Math.round(p.h[d] * 10) / 10; });
        out[k] = Object.assign({}, p, { s: Math.round(p.s * 10) / 10, h: h });
      });
      save(f.data, out);
    };
    f.ask = function (c) { fs.appendFileSync(f.cmd, JSON.stringify(c) + '\n'); };
    f.take = function () {                                                                 // lê os pedidos e esvazia a fila
      if (!fs.existsSync(f.cmd)) return [];
      var mine = f.cmd + '.' + Date.now().toString(36);
      try { fs.renameSync(f.cmd, mine); } catch (e) { return []; }
      var text = fs.readFileSync(mine, 'utf8');
      fs.unlinkSync(mine);
      return text.split('\n').map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
    };
    return f;
  }

  // ---------- sinais de uso ----------
  // Mac: Premiere (ou a janela do Hub) na frente + tempo desde o último toque no mouse ou teclado.
  // Nos dois sistemas: playhead, edição ou sequência que mudou, para contar também quem só assiste.
  var APPS = /com\.adobe\.PremierePro|com\.vinyedits\.vehub/;
  // numa chamada só: abrir um programa a partir do CEP prende a página por uns 100 ms
  var MAC = '/usr/bin/lsappinfo info -only bundleid "$(/usr/bin/lsappinfo front)"; /usr/sbin/ioreg -rd1 -c IOHIDSystem | /usr/bin/grep -o \'"HIDIdleTime" = [0-9]*\'';
  var LOOK = '(function(){try{app.enableQE();var s=app.project.activeSequence;' +
    'return [String(app.project.path||"").replace(/^\\\\\\\\\\?\\\\/,""),s?s.sequenceID:"",s?s.getPlayerPosition().ticks:"",qe.project.undoStackIndex()].join("\\n")}catch(e){return ""}})()';
  function sampler(o) {                    // { cp, mac, evalScript, now }
    var mark = null, waiting = false, wait = 0, found = null;
    function sh(file, args) {
      return new Promise(function (res) { o.cp.execFile(file, args, { timeout: 5000 }, function (err, out) { res(err ? '' : String(out)); }); });
    }
    // o Premiere pode demorar (render, janela aberta): não empilha perguntas nem segura a conta por ele
    function look() {
      if (waiting && o.now() - wait < 120000) return Promise.resolve(null);
      waiting = true; wait = o.now();
      return new Promise(function (res) {
        var t = setTimeout(function () { res(null); }, 3000);
        o.evalScript(LOOK, function (r) { waiting = false; clearTimeout(t); r = String(r || ''); if (r.indexOf('\n') >= 0) found = r; res(found); });
      });
    }
    return async function () {
      var at = 0, front = true;
      if (o.mac) {
        var seen = await sh('/bin/sh', ['-c', MAC]), m = /"HIDIdleTime" = (\d+)/.exec(seen);
        front = APPS.test(seen);
        if (front && m) at = o.now() - Number(m[1]) / 1e6;
      }
      if (!front) return { at: 0, project: null };
      var r = await look();
      if (r === null) return { at: at, project: null };
      var cut = r.indexOf('\n');
      if (mark !== null && mark !== r) at = o.now();
      mark = r;
      return { at: at, project: r.slice(0, cut) };
    };
  }

  // ---------- o motor ----------
  function engine(o) {                     // { fs, path, dir, sample, now, session: true = abertura do Premiere }
    var f = files(o.fs, o.path, o.dir), now = o.now || Date.now, me = 'm' + now().toString(36) + Math.random().toString(36).slice(2, 6);
    var st = null, data = null, timer = null, last = 0, busy = false, alive = false;

    function sums() {
      var p = data[st.project];
      st.day = dayOf(now());
      st.total = p ? p.s : 0;
      st.today = p && p.h && p.h[st.day] || 0;
    }
    function write(before) {
      if (JSON.stringify(data) !== before) f.saveData(data);
      sums();
      f.saveState(st);
    }
    // outro motor assumiu (o serviço abriu depois do painel, por exemplo)
    function mine() { if (alive && f.readState().owner !== me) stop(); return alive; }
    function stop() { alive = false; clearInterval(timer); }

    function commands() {
      if (!o.fs.existsSync(f.cmd) || !mine()) return;
      var list = f.take(), before = JSON.stringify(data);
      if (!list.length) return;
      list.forEach(function (c) { command(st, data, now(), c); st.ack = Math.max(st.ack, c.id || 0); });
      last = 0;                            // confere o uso já em seguida
      write(before);
    }
    async function look() {
      if (busy || !(st.on || (st.why === 'idle' && !st.back && now() - st.stopped < 864e5)) || now() - last < EVERY) return;
      busy = true;
      last = now();
      try {
        var s = await o.sample();
        if (!mine()) return;
        var before = JSON.stringify(data), was = JSON.stringify(st);
        step(st, data, now(), s);
        if (JSON.stringify(data) !== before || JSON.stringify(st) !== was) write(before);
      } catch (e) { console.warn('tempo:', e); } finally { busy = false; }
    }
    function tick() { if (!alive) return Promise.resolve(); try { commands(); } catch (e) { console.warn('tempo:', e); } return look(); }

    st = f.readState(); data = f.readData();
    if (o.session) {
      if (st.mode === 'auto') arm(st, now());
      else if (st.on && now() - st.seen > st.limit * 60000) { idle(st); st.back = now(); }      // de ontem: pausa sem avisar
    }
    st.owner = me; alive = true;
    write(JSON.stringify(data));
    if (!o.still) timer = setInterval(tick, 500);
    return { stop: stop, tick: tick, alive: function () { return alive; }, state: function () { return st; } };
  }

  var out = { LIMITS: LIMITS, EVERY: EVERY, fresh: fresh, dayOf: dayOf, credit: credit, step: step, command: command, files: files, sampler: sampler, engine: engine };
  if (typeof window !== 'undefined') window.VETimer = out; else module.exports = out;
})();
