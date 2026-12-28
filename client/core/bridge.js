/* Janela separada (Mac): lado do painel. Abre o app "Viny Edits Hub" e faz por ele o que só o painel consegue
 * (arquivos, programas e ExtendScript). A conversa é pela entrada e saída do próprio app, uma linha de JSON por
 * mensagem: nenhuma porta de rede é aberta, então nenhum outro programa consegue falar com o Hub. */
(function (root) {
  'use strict';
  root.VEBridge = function (o) {   // { req, proc, bin, page, inject, evalScript, onClose }
    var fs = o.req('fs'), cp = o.req('child_process'), os = o.req('os'), B = o.req('buffer').Buffer;
    var kids = {}, next = 1, closed = false;
    var app = cp.spawn(o.bin, [o.page, o.inject], { stdio: ['pipe', 'pipe', 'ignore'] });

    function send(m) { if (!closed && app.stdin.writable) app.stdin.write(JSON.stringify(m) + '\n'); }
    function event(ev) { send({ ev: ev }); }
    function unpack(x) { return x && x.$b !== undefined ? B.from(x.$b, 'base64') : x; }
    function dropAll() {
      Object.keys(kids).forEach(function (k) { var c = kids[k]; delete kids[k]; try { c.destroy ? c.destroy() : c.kill(); } catch (e) {} });
    }
    function ent(s) { return { dir: s.isDirectory(), file: s.isFile(), link: s.isSymbolicLink() }; }

    var api = {
      init: function () {
        dropAll();                       // a janela recarregou: o que ela tinha aberto não serve mais
        return { home: os.homedir(), tmp: os.tmpdir(), platform: o.proc.platform, pid: o.proc.pid, env: Object.assign({}, o.proc.env) };
      },
      hash: function (alg, t, enc) { return o.req('crypto').createHash(alg).update(t).digest(enc); },
      pkill: function (pid, sig) { return o.proc.kill(pid, sig); },
      'fs.readFileSync': function (f) { return { $b: fs.readFileSync(f).toString('base64') }; },
      'fs.statSync': function (f) { var s = fs.statSync(f); return Object.assign(ent(s), { size: s.size, mtimeMs: s.mtimeMs }); },
      'fs.readdirSync': function (d, types) { return types ? fs.readdirSync(d, { withFileTypes: true }).map(function (e) { return Object.assign(ent(e), { name: e.name }); }) : fs.readdirSync(d); },
      spawn: function (cmd, args, opts) {
        var id = next++, p = cp.spawn(cmd, args, opts);
        kids[id] = p;
        if (p.stdout) p.stdout.on('data', function (d) { event({ s: id, k: 'out', d: d.toString('base64') }); });
        if (p.stderr) p.stderr.on('data', function (d) { event({ s: id, k: 'err', d: d.toString('base64') }); });
        if (p.stdin) p.stdin.on('error', function () {});
        p.on('error', function (e) { event({ s: id, k: 'error', m: e.message, code: e.code }); });
        p.on('exit', function (c, g) { event({ s: id, k: 'exit', c: c, g: g }); });
        p.on('close', function (c, g) { delete kids[id]; event({ s: id, k: 'close', c: c, g: g }); });
        return { s: id, pid: p.pid };
      },
      net: function (file) {
        var id = next++, s = o.req('net').createConnection(file);
        kids[id] = s;
        s.on('connect', function () { event({ s: id, k: 'connect' }); });
        s.on('data', function (d) { event({ s: id, k: 'out', d: d.toString('base64') }); });
        s.on('error', function (e) { event({ s: id, k: 'error', m: e.message }); });
        s.on('close', function () { delete kids[id]; event({ s: id, k: 'close' }); });
        return id;
      }
    };
    ['existsSync', 'mkdirSync', 'writeFileSync', 'rmSync', 'unlinkSync', 'copyFileSync', 'chmodSync', 'renameSync', 'mkdtempSync', 'accessSync', 'appendFileSync']
      .forEach(function (k) { api['fs.' + k] = function () { return fs[k].apply(fs, arguments); }; });

    function onMessage(m) {
      if (m.rpc !== undefined) {
        var out;
        try {
          var f = Object.prototype.hasOwnProperty.call(api, m.b.m) && api[m.b.m];
          if (!f) throw new Error('Pedido desconhecido: ' + m.b.m);
          out = { r: f.apply(null, m.b.a.map(unpack)) };
        } catch (e) { out = { e: String(e.message || e), code: e.code }; }
        return send({ rpc: m.rpc, out: out });
      }
      if (m.t === 'jsx') return o.evalScript(m.code, function (r) { event({ t: 'jsx', id: m.id, r: r }); });
      var k = kids[m.s];
      if (!k) return;
      try {
        if (m.t === 'write') (k.stdin || k).write(B.from(m.d, 'base64'));
        else if (m.t === 'end') k.stdin.end();
        else if (m.t === 'kill') k.destroy ? k.destroy() : k.kill(m.sig);
      } catch (e) { /* já tinha encerrado */ }
    }

    var buf = '';
    app.stdout.setEncoding('utf8');
    app.stdout.on('data', function (d) {
      buf += d;
      var lines = buf.split('\n');
      buf = lines.pop();
      lines.forEach(function (l) { if (l) { var m; try { m = JSON.parse(l); } catch (e) { return; } onMessage(m); } });
    });
    app.stdin.on('error', function () {});
    function end(why) { if (closed) return; closed = true; dropAll(); o.onClose(why); }
    app.on('error', function (e) { end(e.message); });
    app.on('close', function (code) { end(code ? 'código ' + code : ''); });
    return { front: function () { send({ do: 'front' }); }, close: function () { try { app.stdin.end(); } catch (e) {} }, js: function (code) { send({ js: code }); }, pid: app.pid };
  };
})(typeof window !== 'undefined' ? window : global);
