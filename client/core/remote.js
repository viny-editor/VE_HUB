/* Janela separada (Mac): roda antes de tudo no app "Viny Edits Hub" e dá à página o mesmo ambiente do painel
 * (require, process, Buffer, __adobe_cep__). Quem executa de verdade é o painel, dentro do Premiere (core/bridge.js):
 *   chamadas que precisam de resposta na hora: pedido síncrono a /__rpc · o resto: mensagem + evento de volta. */
(function () {
  'use strict';
  var post = function (o) { window.webkit.messageHandlers.ve.postMessage(JSON.stringify(o)); };
  var ORIGIN = 'vehub://app';

/*@buffer*/
  // ---------- Buffer (o que o Hub usa) ----------
  function b64ToBytes(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function bytesToB64(u) { var s = ''; for (var i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
  class Buf extends Uint8Array {
    static from(x, enc) {
      if (typeof x !== 'string') return x instanceof ArrayBuffer ? new Buf(x) : new Buf(Array.from(x));
      var u, i;
      if (enc === 'base64') u = b64ToBytes(x);
      else if (enc === 'hex') { u = new Uint8Array(x.length >> 1); for (i = 0; i < u.length; i++) u[i] = parseInt(x.substr(i * 2, 2), 16); }
      else if (enc === 'utf16le' || enc === 'ucs2') { u = new Uint8Array(x.length * 2); for (i = 0; i < x.length; i++) { var c = x.charCodeAt(i); u[i * 2] = c & 255; u[i * 2 + 1] = c >> 8; } }
      else if (enc === 'latin1' || enc === 'binary' || enc === 'ascii') { u = new Uint8Array(x.length); for (i = 0; i < x.length; i++) u[i] = x.charCodeAt(i) & 255; }
      else u = new TextEncoder().encode(x);
      return new Buf(u.buffer, u.byteOffset, u.byteLength);
    }
    static alloc(n) { return new Buf(n); }
    static isBuffer(x) { return x instanceof Buf; }
    static concat(list) {
      var n = 0, at = 0;
      list.forEach(function (b) { n += b.length; });
      var out = new Buf(n);
      list.forEach(function (b) { out.set(b, at); at += b.length; });
      return out;
    }
    slice(a, b) { return this.subarray(a, b); }
    toString(enc, a, b) {
      var u = a || b !== undefined ? this.subarray(a || 0, b) : this, s = '', i;
      if (enc === 'base64') return bytesToB64(u);
      if (enc === 'hex') { for (i = 0; i < u.length; i++) s += (u[i] < 16 ? '0' : '') + u[i].toString(16); return s; }
      if (enc === 'utf16le' || enc === 'ucs2') { for (i = 0; i + 1 < u.length; i += 2) s += String.fromCharCode(u[i] | u[i + 1] << 8); return s; }
      if (enc === 'latin1' || enc === 'binary' || enc === 'ascii') { for (i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return s; }
      return new TextDecoder('utf-8', { ignoreBOM: true }).decode(u);
    }
    write(s, at) { var u = new TextEncoder().encode(s); this.set(u, at || 0); return u.length; }
    get _v() { return new DataView(this.buffer, this.byteOffset, this.byteLength); }
    readInt16LE(o) { return this._v.getInt16(o, true); }
    readInt32LE(o) { return this._v.getInt32(o, true); }
    readUInt32LE(o) { return this._v.getUint32(o, true); }
    writeInt32LE(v, o) { this._v.setInt32(o, v, true); }
    writeUInt32LE(v, o) { this._v.setUint32(o, v, true); }
    writeUInt16LE(v, o) { this._v.setUint16(o, v, true); }
  }
  function pack(x) { return x instanceof Uint8Array ? { $b: bytesToB64(x) } : x; }
  function unpack(x) { return x && x.$b !== undefined ? Buf.from(x.$b, 'base64') : x; }

/*@fim*/
  // ---------- pedidos ----------
  function raw(url, body) {
    var x = new XMLHttpRequest();
    x.open('POST', ORIGIN + url, false);
    x.send(JSON.stringify(body));
    if (x.status !== 200) throw new Error('A janela perdeu a ligação com o painel do Premiere.');
    return JSON.parse(x.responseText);
  }
  function sync(m) {
    var r = raw('/__rpc', { m: m, a: Array.prototype.slice.call(arguments, 1).map(pack) });
    if (r.e !== undefined) { var e = new Error(r.e); e.code = r.code; throw e; }
    return unpack(r.r);
  }
  var info = sync('init'), nextId = 1, waits = {}, streams = {};

  // eventos que chegam do painel
  window.__veEvent = function (ev) {
    if (ev.t === 'jsx') { var f = waits[ev.id]; delete waits[ev.id]; if (f) f(ev.r); return; }
    if (ev.t === 'dragend') return dragEnd();
    var s = streams[ev.s];
    if (s) s._event(ev);
  };

/*@emitter*/
  // ---------- eventos no estilo do Node ----------
  function Emitter() { this._l = {}; }
  Emitter.prototype.on = function (k, f) { (this._l[k] = this._l[k] || []).push(f); return this; };
  Emitter.prototype.emit = function (k, a, b) { (this._l[k] || []).slice().forEach(function (f) { f(a, b); }); };
  Emitter.prototype.removeAllListeners = function () { this._l = {}; return this; };
  function Readable() { Emitter.call(this); this._dec = null; }
  Readable.prototype = Object.create(Emitter.prototype);
  Readable.prototype.setEncoding = function () { this._dec = new TextDecoder('utf-8'); };
  Readable.prototype.push = function (b64) { var b = Buf.from(b64, 'base64'); this.emit('data', this._dec ? this._dec.decode(b, { stream: true }) : b); };

/*@fim*/
  function plainOpts(o) {
    var out = {};
    ['cwd', 'env', 'stdio', 'detached', 'timeout', 'maxBuffer'].forEach(function (k) { if (o && o[k] !== undefined) out[k] = o[k]; });
    return out;
  }
  function spawn(cmd, args, opts) {
    var r = sync('spawn', cmd, args || [], plainOpts(opts)), p = new Emitter();
    p.pid = r.pid;
    p.stdout = new Readable(); p.stderr = new Readable();
    p.stdin = { writable: true, write: function (d) { post({ t: 'write', s: r.s, d: Buf.from(String(d)).toString('base64') }); }, end: function () { this.writable = false; post({ t: 'end', s: r.s }); } };
    p.kill = function (sig) { post({ t: 'kill', s: r.s, sig: sig || 'SIGTERM' }); return true; };
    p._event = function (ev) {
      if (ev.k === 'out') p.stdout.push(ev.d);
      else if (ev.k === 'err') p.stderr.push(ev.d);
      else if (ev.k === 'error') { var e = new Error(ev.m); e.code = ev.code; p.emit('error', e); }
      else if (ev.k === 'exit') { p.stdin.writable = false; p.emit('exit', ev.c, ev.g); }
      else if (ev.k === 'close') { delete streams[r.s]; p.emit('close', ev.c, ev.g); }
    };
    streams[r.s] = p;
    return p;
  }
/*@execfile*/
  function execFile(cmd, args, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    opts = opts || {};
    var p = spawn(cmd, args, Object.assign({}, opts, { stdio: ['ignore', 'pipe', 'pipe'], timeout: undefined, maxBuffer: undefined }));
    var out = [], err = [], size = 0, done = false, timer, over = false;
    var text = function (l) { var b = Buf.concat(l); return opts.encoding === 'buffer' ? b : b.toString('utf8'); };
    function finish(e) { if (done) return; done = true; clearTimeout(timer); if (cb) cb(e, text(out), text(err)); }
    if (opts.timeout) timer = setTimeout(function () { over = true; p.kill(); }, opts.timeout);
    p.stdout.on('data', function (d) { size += d.length; if (size > (opts.maxBuffer || 1048576)) { over = true; p.kill(); } else out.push(d); });
    p.stderr.on('data', function (d) { err.push(d); });
    p.on('error', finish);
    p.on('close', function (code, sig) {
      if (code === 0 && !over) return finish(null);
      var e = new Error('Command failed: ' + cmd + ' ' + (args || []).join(' ') + '\n' + Buf.concat(err).toString('utf8'));
      e.code = code; e.signal = sig; e.killed = over;
      finish(e);
    });
    return p;
  }

/*@fim*/
  var fs = { constants: { F_OK: 0, X_OK: 1, W_OK: 2, R_OK: 4 } };
  ['existsSync', 'mkdirSync', 'writeFileSync', 'rmSync', 'unlinkSync', 'copyFileSync', 'chmodSync', 'renameSync', 'mkdtempSync', 'accessSync', 'appendFileSync']
    .forEach(function (k) { fs[k] = function () { return sync.apply(null, ['fs.' + k].concat(Array.prototype.slice.call(arguments))); }; });
  fs.readFileSync = function (f, enc) {
    var b = sync('fs.readFileSync', f);
    enc = enc && enc.encoding || enc;
    return enc ? b.toString(enc) : b;
  };
  function kind(o) { return Object.assign(o, { isDirectory: function () { return !!o.dir; }, isFile: function () { return !!o.file; }, isSymbolicLink: function () { return !!o.link; } }); }
  fs.statSync = function (f) { return kind(sync('fs.statSync', f)); };
  fs.readdirSync = function (d, o) { var l = sync('fs.readdirSync', d, !!(o && o.withFileTypes)); return o && o.withFileTypes ? l.map(kind) : l; };

/*@path*/
  function norm(p) {
    var abs = p.charAt(0) === '/', out = [];
    p.split('/').forEach(function (s) { if (!s || s === '.') return; if (s === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else if (!abs) out.push('..'); } else out.push(s); });
    return (abs ? '/' : '') + out.join('/') || (abs ? '/' : '.');
  }
  var path = {
    sep: '/', delimiter: ':', normalize: norm,
    join: function () { return norm(Array.prototype.filter.call(arguments, Boolean).join('/')); },
    resolve: function () { var r = ''; for (var i = arguments.length - 1; i >= 0 && r.charAt(0) !== '/'; i--) if (arguments[i]) r = arguments[i] + (r ? '/' + r : ''); return norm(r); },
    dirname: function (p) { var s = p.replace(/\/+$/, ''), i = s.lastIndexOf('/'); return i < 0 ? '.' : i === 0 ? '/' : s.slice(0, i); },
    basename: function (p, ext) { var b = p.replace(/\/+$/, '').split('/').pop(); return ext && b !== ext && b.slice(-ext.length) === ext ? b.slice(0, -ext.length) : b; },
    extname: function (p) { var b = path.basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; },
    relative: function (a, b) {
      a = norm(a).split('/').filter(Boolean); b = norm(b).split('/').filter(Boolean);
      while (a.length && b.length && a[0] === b[0]) { a.shift(); b.shift(); }
      return a.map(function () { return '..'; }).concat(b).join('/');
    }
  };
/*@fim*/
  var net = { createConnection: function (p) {
    var id = sync('net', p), s = new Emitter();
    s.write = function (d) { post({ t: 'write', s: id, d: Buf.from(d).toString('base64') }); };
    s.destroy = function () { post({ t: 'kill', s: id }); };
    s._event = function (ev) {
      if (ev.k === 'out') s.emit('data', Buf.from(ev.d, 'base64'));
      else if (ev.k === 'error') s.emit('error', new Error(ev.m));
      else { if (ev.k === 'close') delete streams[id]; s.emit(ev.k); }
    };
    streams[id] = s;
    return s;
  } };
  var crypto_ = { createHash: function (alg) { var t = ''; return { update: function (s) { t += s; return this; }, digest: function (enc) { return sync('hash', alg, t, enc); } }; } };
  var mods = { fs: fs, path: path, net: net, crypto: crypto_, child_process: { spawn: spawn, execFile: execFile },
    os: { homedir: function () { return info.home; }, tmpdir: function () { return info.tmp; } } };

  window.require = function (n) { if (!mods[n]) throw new Error('Módulo indisponível na janela: ' + n); return mods[n]; };
  window.process = { platform: info.platform, env: info.env, pid: info.pid, kill: function (pid, sig) { return sync('pkill', pid, sig || 0); } };
  window.Buffer = Buf;
  window.__adobe_cep__ = { evalScript: function (code, cb) { var id = nextId++; if (cb) waits[id] = cb; post({ t: 'jsx', id: id, code: code }); } };
  window.cep = {
    fs: {
      showOpenDialogEx: function (multi, dirs, title, start, types) { return raw('/__dialog', { save: false, multi: !!multi, dirs: !!dirs, title: title || '', start: start || '', types: types || [] }); },
      showSaveDialogEx: function (title, start, types, name) { return raw('/__dialog', { save: true, title: title || '', start: start || '', types: types || [], name: name || '' }); }
    },
    util: { openURLInDefaultBrowser: function (u) { post({ t: 'url', url: u }); } }
  };
  window.VE_APP = { origin: ORIGIN, post: post };

/*@arrastar*/
  // ---------- arrastar para o Premiere: vira um arraste de arquivos do próprio macOS ----------
  var drag = [], dragEl = null, set = DataTransfer.prototype.setData;
  DataTransfer.prototype.setData = function (type, v) {
    if (type.indexOf('com.adobe.cep.dnd.file') === 0) { drag.push(v); return; }
    return set.call(this, type, v);
  };
  window.addEventListener('dragstart', function () { drag = []; }, true);
  window.addEventListener('dragstart', function (e) {
    if (!drag.length || e.defaultPrevented) return;
    e.preventDefault();
    dragEl = e.target;
    post({ t: 'drag', files: drag });
  });
  function dragEnd() { var el = dragEl; dragEl = null; if (el) el.dispatchEvent(new DragEvent('dragend', { bubbles: true })); }
  // um arquivo solto na página não pode abrir por cima do Hub
  ['dragover', 'drop'].forEach(function (k) { window.addEventListener(k, function (e) { if (!e.defaultPrevented) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'; } }); });

  // só pega o teclado quando há um campo para digitar: fora isso as teclas continuam no Premiere
  document.addEventListener('mousedown', function (e) {
    if (e.target.closest && e.target.closest('input:not([type=checkbox]):not([type=range]), textarea, select, [tabindex], [contenteditable]')) post({ t: 'key' });
  }, true);
  document.addEventListener('focusin', function (e) { if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !/^(checkbox|range)$/.test(e.target.type)) post({ t: 'key' }); });
  document.addEventListener('contextmenu', function (e) { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault(); });
/*@fim*/
})();
