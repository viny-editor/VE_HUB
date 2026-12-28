/* Colagem rápida no Mac: prepara os arquivos do bind aqui e chama bin/ve-paste, que aciona o menu Colar do Premiere.
 * O bin/clipboard.js (osascript) faz o mesmo em ~1 s e fica de reserva: idioma sem menu conhecido, por exemplo.
 * VE.fastPaste(args) recebe os mesmos argumentos do helper e devolve null quando nada foi feito e vale usar a reserva. */
(function () {
  'use strict';
  if (VE.DEMO || VE.WIN) return;
  var fs = VE.node.fs, path = VE.node.path, cp = VE.node.cp, seqNo = 0;
  function bin(n) { return path.join(VE.EXT_DIR, 'bin', n); }
  function ready(n) {
    try { fs.accessSync(bin(n), fs.constants.X_OK); return true; } catch (e) {}
    try { fs.chmodSync(bin(n), 0o755); return true; } catch (e) { return false; }   // o instalador de .zxp pode tirar a permissão
  }

  // ID da instância do Premiere (GUID em UTF-16): com o próprio ID ele ignora o XML e usa a última cópia feita
  function freshId(buf) {
    var s = buf.toString('utf16le');
    if (!/^[0-9a-fA-F-]{16,}$/.test(s)) return buf;
    return Buffer.from(s.replace(/[0-9a-fA-F]/g, function () { return '0123456789abcdef'[Math.floor(Math.random() * 16)]; }), 'utf16le');
  }
  // soma `off` às tracks da minissequência copiada (mesma regra do clipboard.js)
  function shift(xml, group, track, off) {
    if (!off) return xml;
    var uids = [];
    xml = xml.replace(new RegExp('<' + group + ' [\\s\\S]*?</' + group + '>'), function (b) {
      return b.replace(/<Track Index="(\d+)" ObjectURef="([^"]+)"\/>/g, function (m, i, uid) { uids.push(uid); return '<Track Index="' + (Number(i) + off) + '" ObjectURef="' + uid + '"/>'; });
    });
    uids.forEach(function (uid) {
      xml = xml.replace(new RegExp('<' + track + ' ObjectUID="' + uid + '"[\\s\\S]*?</ClipTrack>'), function (b) {
        return b.replace(/<Index>(\d+)<\/Index>/g, function (m, i) { return '<Index>' + (Number(i) + off) + '</Index>'; });
      });
    });
    return xml;
  }
  // muda a duração do clip copiado e leva os keyframes conforme a âncora (mesma regra do clipboard.js)
  function retime(xml, dur, anchor) {
    var m = /<TrackItem Version="\d+">[\s\S]*?<Start>(-?\d+)<\/Start>\s*<End>(-?\d+)<\/End>/.exec(xml);
    if (!m || !dur) return xml;
    var ds = BigInt(m[2]) - BigInt(m[1]), dt = BigInt(dur), inPt = null;
    if (ds <= 0n || dt <= 0n) return xml;
    xml = xml.replace(/<Start>(-?\d+)<\/Start>(\s*)<End>(-?\d+)<\/End>/g, function (all, a, sp, b) {
      return BigInt(b) - BigInt(a) === ds ? '<Start>' + a + '</Start>' + sp + '<End>' + (BigInt(a) + dt) + '</End>' : all;
    });
    xml = xml.replace(/<InPoint>(-?\d+)<\/InPoint>(\s*)<OutPoint>(-?\d+)<\/OutPoint>/g, function (all, a, sp, b) {
      if (BigInt(b) - BigInt(a) !== ds) return all;
      if (inPt === null) inPt = BigInt(a);
      return '<InPoint>' + a + '</InPoint>' + sp + '<OutPoint>' + (BigInt(a) + dt) + '</OutPoint>';
    });
    if ((anchor !== 'end' && anchor !== 'fit') || inPt === null) return xml;
    return xml.replace(/<Keyframes>([^<]*)<\/Keyframes>/g, function (all, body) {
      return '<Keyframes>' + body.split(';').map(function (k) {
        var c = k.indexOf(','), t;
        try { t = BigInt(k.slice(0, c)); } catch (e) { return k; }
        if (!k) return k;
        return String(anchor === 'end' ? t + (dt - ds) : inPt + ((t - inPt) * dt) / ds) + k.slice(c);
      }).join(';') + '</Keyframes>';
    });
  }

  function prepare(dir, xform) {
    var tmp = path.join(VE.node.os.tmpdir(), 'vehub_paste_' + process.pid + '_' + (seqNo++ % 4));
    fs.mkdirSync(tmp, { recursive: true });
    JSON.parse(fs.readFileSync(path.join(dir, 'pasteboard.json'), 'utf8')).forEach(function (entry) {
      entry.forEach(function (e) {
        var file = path.join(dir, e.file);
        if (!fs.existsSync(file)) return;
        var buf = fs.readFileSync(file);
        if (buf.length <= 200) buf = freshId(buf);
        else { var txt = buf.toString('utf8'); if (txt.indexOf('<PremiereData') >= 0) buf = Buffer.from(xform(txt), 'utf8'); }
        fs.writeFileSync(path.join(tmp, e.file), buf);
      });
    });
    fs.copyFileSync(path.join(dir, 'pasteboard.json'), path.join(tmp, 'pasteboard.json'));
    return tmp;
  }

  // espera a janela Paste Attributes fora da tela e confirma: { ready, done } (bin/ve-dialog)
  function hider(pid) {
    var p = cp.spawn(bin('ve-dialog'), [String(pid)], { stdio: ['ignore', 'pipe', 'ignore'] }), out = '', up;
    var ready = new Promise(function (res) { up = res; });
    var done = new Promise(function (res) { p.on('close', function () { up(false); res(out.trim()); }); p.on('error', function () { up(false); res('ERR'); }); });
    p.stdout.on('data', function (d) { out += d; if (/READY/.test(out)) up(true); });
    return { ready: ready, done: done, kill: function () { try { p.kill(); } catch (e) {} } };
  }

  VE.fastPaste = async function (args) {
    var cmd = args[0], opt = function (k) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.slice(k.length + 3) : ''; };
    if ((cmd !== 'paste' && cmd !== 'attrs') || !ready('ve-paste') || !opt('seq')) return null;
    if (cmd === 'attrs' && !ready('ve-dialog')) return null;
    var pid = await premierePid();
    if (!pid) return null;
    var tmp = prepare(args[1], cmd === 'attrs'
      ? function (x) { return retime(x, opt('dur'), opt('anchor') || 'start'); }
      : function (x) { return shift(shift(x, 'VideoTrackGroup', 'VideoClipTrack', Number(opt('v')) || 0), 'AudioTrackGroup', 'AudioClipTrack', Number(opt('a')) || 0); });
    var h = null;
    if (cmd === 'attrs') { h = hider(pid); if (!(await h.ready)) return null; }
    var out = await VE.run(bin('ve-paste'), [String(pid), tmp, cmd === 'attrs' ? 'attrs' : args.indexOf('insert') >= 0 ? 'insert' : 'paste', opt('seq')]);
    if (out !== 'OK') {
      if (h) h.kill();
      if (out === 'ERR MENU') return null;           // nada foi acionado
      throw new Error(out.replace(/^ERR /, '') || 'A colagem não respondeu.');
    }
    if (h) {
      var r = await h.done;
      if (/STUCK/.test(r)) throw new Error('A janela de Colar atributos ficou aberta no Premiere. Confirme ou cancele por lá.');
      if (!/OK$/.test(r)) throw new Error('A janela de Colar atributos não abriu no Premiere, então nada foi aplicado. Confira se o clip está selecionado e tente de novo.');
    }
    return 'ok';
  };
  var pidMemo = 0;
  async function premierePid() {
    if (VE.UXP) return (await VE.UXP.info()).pid;
    if (pidMemo) try { process.kill(pidMemo, 0); return pidMemo; } catch (e) { pidMemo = 0; }
    // este painel roda dentro do Premiere: sobe pelos processos pais até achá-lo
    var p = process.pid;
    for (var i = 0; i < 6 && p > 1; i++) {
      var l = /^\s*(\d+)\s+(.*)$/.exec(await VE.run('/bin/ps', ['-o', 'ppid=,comm=', '-p', String(p)]));
      if (!l) return 0;
      if (/Adobe Premiere Pro[^\/]*$/.test(l[2]) && /\.app\/Contents\/MacOS\/Adobe Premiere Pro/.test(l[2])) return (pidMemo = p);
      p = Number(l[1]);
    }
    return 0;
  }
})();
