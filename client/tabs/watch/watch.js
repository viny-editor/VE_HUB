/* Aba WATCH — vigia pastas do Finder e importa o que aparecer para bins com o mesmo nome.
 * A configuração é guardada por projeto. Ao marcar uma pasta, o que já está nela não é importado
 * (use "Importar existentes"); o que chegar depois entra sozinho, mesmo que o Premiere estivesse fechado.
 * Em cima fica o ORGANIZAR: leva o que está solto no projeto para as pastas padrão (regras em organize.js).
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, fs = VE.node.fs, path = VE.node.path;
  var MEDIA = /\.(wav|mp3|aif|aiff|m4a|aac|flac|mp4|mov|m4v|mxf|avi|mkv|webm|mts|m2ts|mpg|mpeg|wmv|r3d|braw|png|jpe?g|gif|psd|ai|tiff?|bmp|webp|heic|exr|tga|mogrt|srt)$/i;
  var SKIP = /^(\.|Adobe Premiere Pro (Auto-Save|Audio Previews|Video Previews|Captured))|\.(prv|aep Logs)$/i;
  var ROOTFILES = '.';   // arquivos soltos na própria raiz
  var ui, r, STORE, all = {}, project = '', conf = null, sizes = {}, busy = false, log = [];

  var HTML =
    '<div class="panel tool">' +
      '<div class="toolrow"><button class="btn red save" data-r="org" title="Organizar projeto — Leva o que está solto para as pastas Sfx, Trilha Sonora, Sequências, Nest, Renders, Assets e Outros">Organizar projeto</button>' +
        '<button class="btn save" data-r="undo" title="Desfazer — Devolve tudo da última organização para onde estava" disabled>Desfazer</button></div>' +
      '<div class="tl-row"><label class="check" data-r="orgauto" title="Organizar sozinho — Leva cada nest, sequência, som ou render novo para a pasta certa poucos segundos depois que aparece"><i></i>Organizar sozinho o que chegar</label></div>' +
      '<p class="msg" data-r="orgmsg"></p>' +
      '<div class="og-line"></div>' +
      '<div class="toolrow"><button class="btn save" data-r="pick" title="Pasta raiz — Escolhe a pasta do Finder que este projeto vai vigiar">Escolher pasta</button>' +
        '<button class="btn save" data-r="all" title="Importar existentes — Traz o que já está nas pastas marcadas">Importar existentes</button></div>' +
      '<p class="path" data-r="root"></p>' +
      '<div class="tl-row"><label class="check" data-r="auto" title="Auto sync — Importa sozinho o que for colocado nas pastas marcadas"><i></i>Auto sync</label></div>' +
      '<p class="msg" data-r="msg"></p>' +
    '</div>' +
    '<div class="panel binds-panel"><div class="panel-bar"><span>Pastas</span><span class="deco" data-r="sum"></span></div>' +
      '<div class="list-scroll"><ul class="files" data-r="list"></ul></div></div>';

  function status(m, k) { ui.status(m, k); }
  function save() { if (!DEMO && project) { all[project] = conf; VE.saveJSON(STORE, all); } }

  function walk(dir, deep, out) {
    var names;
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
    names.forEach(function (d) {
      if (SKIP.test(d.name)) return;
      var p = path.join(dir, d.name);
      if (d.isDirectory()) { if (deep) walk(p, deep, out); }
      else if (d.isFile() && MEDIA.test(d.name)) out.push(p);
    });
    return out;
  }
  function filesOf(name) {
    return name === ROOTFILES ? walk(conf.root, false, []) : walk(path.join(conf.root, name), true, []);
  }
  function subfolders() {
    try {
      return fs.readdirSync(conf.root, { withFileTypes: true })
        .filter(function (d) { return d.isDirectory() && !SKIP.test(d.name); })
        .map(function (d) { return d.name; }).sort();
    } catch (e) { return null; }
  }
  function rel(p) { return path.relative(conf.root, p); }

  // as contagens leem o disco: no UXP é preciso buscar antes
  function render() { return VE.peek(conf && conf.root ? [conf.root] : [], { deep: true }).then(draw); }
  function draw() {
    r('root').textContent = conf && conf.root ? conf.root : 'Nenhuma pasta ligada a este projeto.';
    r('root').title = conf && conf.root ? conf.root : '';
    r('auto').classList.toggle('on', !!(conf && conf.auto));
    r('all').disabled = !(conf && conf.root);
    var list = r('list');
    if (!conf || !conf.root) { list.innerHTML = '<li class="empty">Clique em Escolher pasta.</li>'; r('sum').textContent = ''; return; }
    var subs = subfolders();
    if (!subs) { list.innerHTML = '<li class="empty">Pasta não encontrada (o HD está conectado?).</li>'; r('sum').textContent = ''; return; }
    var on = 0;
    list.innerHTML = [ROOTFILES].concat(subs).map(function (n) {
      var checked = !!conf.folders[n], count = filesOf(n).length;
      if (checked) on++;
      return '<li class="frow' + (checked ? ' sel' : '') + '" data-n="' + VE.esc(n) + '">' +
        '<label class="check' + (checked ? ' on' : '') + '"><i></i></label>' +
        '<div class="body"><div class="t">' + VE.esc(n === ROOTFILES ? 'Arquivos soltos na raiz' : n) + '</div></div>' +
        '<span class="s">' + count + '</span></li>';
    }).join('');
    r('sum').textContent = on + (on === 1 ? ' vigiada' : ' vigiadas');
    ui.badge(conf.auto && on ? String(on) : '');
  }

  // importa agrupando por pasta, para os bins espelharem o Finder
  async function importFiles(files) {
    var groups = {}, done = 0;
    files.forEach(function (f) {
      var d = path.dirname(rel(f));
      (groups[d] = groups[d] || []).push(f);
    });
    for (var d in groups) {
      var res = await VE.call('vh_importFiles', groups[d], d === '.' ? [] : d.split(path.sep));
      if (!res.ok) throw new Error(res.error);
      groups[d].forEach(function (f) { conf.seen[rel(f)] = 1; });
      done += res.imported;
      save();
    }
    return done;
  }

  async function currentProject() {
    var p = DEMO ? 'demo' : await VE.project();
    if (p !== project) {
      project = p; sizes = {};
      all = DEMO ? {} : VE.loadJSON(STORE, {});
      conf = p ? Object.assign({ root: '', folders: {}, seen: {}, auto: true }, all[p]) : null;
      render();
      return true;
    }
    return false;
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      await currentProject();
      if (!conf || !conf.root || !conf.auto) return;
      await VE.peek([conf.root]);
      if (!fs.existsSync(conf.root)) return;
      await VE.peek(Object.keys(conf.folders).map(function (n) { return n === ROOTFILES ? conf.root : path.join(conf.root, n); }), { deep: true });
      var ready = [], next = {};
      Object.keys(conf.folders).forEach(function (n) {
        filesOf(n).forEach(function (f) {
          if (conf.seen[rel(f)]) return;
          var size;
          try { size = fs.statSync(f).size; } catch (e) { return; }
          // só importa quando o tamanho para de mudar (cópia ou download terminou)
          if (size > 0 && sizes[f] === size) ready.push(f);
          next[f] = size;
        });
      });
      sizes = next;
      // o projeto pode ter sido trocado no meio
      if (!ready.length || String(await VE.jsx('vh_projectPath()')) !== project) return;
      var n = await importFiles(ready);
      status(n + (n === 1 ? ' arquivo importado' : ' arquivos importados') + ': ' + path.basename(ready[ready.length - 1]), 'ok');
      if (!ui.page.hidden) render();
    } catch (e) { status(e.message, 'err'); } finally { busy = false; }
  }

  async function pick() {
    await currentProject();
    if (!project) return status('Salve o projeto do Premiere primeiro.', 'err');
    var root = await VE.pick({ dirs: true, title: 'Escolha a pasta que o projeto vai vigiar', start: (conf && conf.root) || path.dirname(project) });
    if (!root) return;
    if (root !== conf.root) { conf.root = root; conf.folders = {}; conf.seen = {}; sizes = {}; }
    save(); render();
    status('Marque as pastas que quer vigiar.', 'ok');
  }

  async function toggle(name) {
    if (!conf.folders[name]) await VE.peek([conf.root], { deep: true });
    if (conf.folders[name]) delete conf.folders[name];
    else {
      conf.folders[name] = 1;
      filesOf(name).forEach(function (f) { conf.seen[rel(f)] = 1; });
      status('Vigiando. O que chegar a partir de agora entra sozinho.', 'ok');
    }
    save(); render();
  }

  async function importExisting() {
    if (busy || !conf || !conf.root) return;
    var files = [];
    await VE.peek([conf.root], { deep: true });
    Object.keys(conf.folders).forEach(function (n) { files = files.concat(filesOf(n)); });
    if (!files.length) return status('Marque pelo menos uma pasta com arquivos.', 'err');
    busy = true;
    try {
      if (String(await VE.jsx('vh_projectPath()')) !== project) return;
      status('Importando ' + files.length + ' arquivos', 'work');
      var n = await importFiles(files);
      status(n ? n + ' importados · o resto já estava no projeto' : 'Tudo isso já está no projeto.', 'ok');
    } catch (e) { status(e.message, 'err'); } finally { busy = false; VE.releaseFocus(); }
  }

  // ---------- ORGANIZAR ----------
  var O = window.VEOrganize, ORG, org = { auto: false, moved: {}, names: {} }, last = null, orgBusy = false;
  var live = { path: null, stamp: '', known: null, still: 0 };
  var FAKE = { ok: true, path: 'demo', session: 'x', home: 7, bins: { nest: { id: 'n', name: 'Nest' }, sfx: { id: 's', name: 'Sfx' } }, items: [
    { id: '1', name: 'Nested Sequence 01', bin: 'q', where: 'seq', kind: 'seq', used: true, path: '' },
    { id: '2', name: 'whoosh.wav', bin: 'r', where: 'loose', kind: 'media', path: '/Sfx/whoosh.wav', sec: 1 }] };

  function say(m, k, tip) { var e = r('orgmsg'); e.textContent = m; e.className = 'msg' + (k ? ' ' + k : ''); e.title = tip || ''; }
  function saveOrg() { if (!DEMO) VE.saveJSON(ORG, org); }
  function drawOrg() { r('orgauto').classList.toggle('on', org.auto); r('undo').disabled = !last; }
  // pasta que falta nasce com o nome que ele usa nos outros projetos; sem isso, no idioma do Hub
  function make() {
    var base = VE.hub('lang') === 'en' ? O.MAKE_EN : O.MAKE, out = {};
    Object.keys(base).forEach(function (k) { out[k] = [org.names[k] || base[k][0], base[k][1]]; });
    return out;
  }
  function learn(scan) { if (!DEMO && scan.home >= 4) Object.keys(scan.bins).forEach(function (k) { if (org.names[k] !== scan.bins[k].name) { org.names[k] = scan.bins[k].name; org.dirty = true; } }); if (org.dirty) { delete org.dirty; saveOrg(); } }

  // move e confere. Devolve o resumo por pasta
  async function apply(scan, moves) {
    var names = make(), byId = {}, count = {}, tips = [];
    moves.forEach(function (m) { byId[m.id] = m; });
    var res = DEMO ? { ok: true, done: moves.map(function (m) { return { id: m.id, from: m.from }; }), failed: [] }
      : await VE.call('vo_move', scan.path, moves.map(function (m) { return { id: m.id, to: m.to }; }), O.NAMES, names);
    if (!res.ok) throw new Error(res.error);
    var mine = org.moved[scan.path] = org.moved[scan.path] || {};
    res.done.forEach(function (d) {
      var m = byId[d.id], folder = scan.bins[m.to] ? scan.bins[m.to].name : names[m.to][0];
      mine[m.key] = { to: m.to, id: m.id, s: scan.session };
      count[folder] = (count[folder] || 0) + 1;
      tips.push(m.name + ' → ' + folder);
    });
    if (res.done.length) { last = { path: scan.path, moves: res.done, made: res.made || [], keys: res.done.map(function (d) { return byId[d.id].key; }) }; saveOrg(); }
    return { n: res.done.length, failed: res.failed.length, tip: tips.join('\n'), text: Object.keys(count).map(function (k) { return k + ' ' + count[k]; }).join(', ') };
  }

  async function organize() {
    if (orgBusy) return;
    orgBusy = true; say('Organizando…', 'work');
    try {
      var scan = DEMO ? FAKE : await VE.call('vo_scan', O.NAMES, false);
      if (!scan.ok) throw new Error(scan.error);
      learn(scan);
      var p = O.plan(scan, { moved: org.moved[scan.path] }), out = p.moves.length ? await apply(scan, p.moves) : null;
      var left = p.left.length ? ' · ' + p.left.length + ' sem pasta certa' : '', names = p.left.map(function (x) { return x.name; }).join('\n');
      if (!out) say('Nada para organizar' + left, 'ok', names);
      else say('Organizado: ' + out.text + left + (out.failed ? ' · ' + out.failed + ' o Premiere não moveu' : ''), out.failed ? 'err' : 'ok', out.tip + (names ? '\n\n' + names : ''));
      live.path = null;
    } catch (e) { say(e.message, 'err'); } finally { orgBusy = false; drawOrg(); VE.releaseFocus(); }
  }

  async function undoOrg() {
    if (orgBusy || !last) return;
    orgBusy = true;
    try {
      var res = DEMO ? { ok: true, done: last.moves, failed: [] }
        : await VE.call('vo_move', last.path, last.moves.map(function (d) { return { id: d.id, to: '#' + d.from }; }), O.NAMES, null);
      if (!res.ok) throw new Error(res.error);
      if (!DEMO && last.made.length) await VE.call('vo_drop', last.path, last.made);
      last.keys.forEach(function (k) { delete (org.moved[last.path] || {})[k]; });
      saveOrg(); last = null; live.path = null;
      say(res.failed.length ? res.failed.length + ' o Premiere não moveu' : 'Tudo de volta para onde estava.', res.failed.length ? 'err' : 'ok');
    } catch (e) { say(e.message, 'err'); } finally { orgBusy = false; drawOrg(); VE.releaseFocus(); }
  }

  // automático: só mexe no que nasceu depois de ligado, e espera o projeto ficar 4 s sem novidade
  async function autoOrg() {
    if (!org.auto || orgBusy || DEMO) return;
    orgBusy = true;
    try {
      var st = await VE.call('vo_stamp');
      if (!st.ok || !st.path) { live.path = null; return; }
      if (st.path !== live.path) { live = { path: st.path, stamp: st.stamp, known: null, still: 0 }; }
      else if (st.stamp !== live.stamp) { live.stamp = st.stamp; live.still = 1; return; }
      else if (live.known && !live.still) return;
      live.still = 0;
      var scan = await VE.call('vo_scan', O.NAMES, true);
      if (!scan.ok || scan.path !== live.path) return;
      learn(scan);
      var old = live.known, fresh = {}, any = false;
      live.known = {};
      scan.all.forEach(function (id) { live.known[id] = 1; if (old && !old[id]) { fresh[id] = 1; any = true; } });
      if (!old || !any || !scan.home) return;
      // sequência nova sem uso na que está aberta: pode ser um nest que ele já abriu. Confere em todas
      if (scan.items.some(function (it) { return fresh[it.id] && it.kind === 'seq' && !it.used; })) {
        scan = await VE.call('vo_scan', O.NAMES, false);
        if (!scan.ok || scan.path !== live.path) return;
      }
      var p = O.plan(scan, { only: fresh });
      if (!p.moves.length) return;
      var out = await apply(scan, p.moves);
      if (out.n) say('Organizado: ' + out.text, 'ok', out.tip);
      live.stamp = (await VE.call('vo_stamp')).stamp;
    } catch (e) { say(e.message, 'err'); } finally { orgBusy = false; drawOrg(); }
  }

  function toggleOrg() {
    org.auto = !org.auto; live.path = null; saveOrg(); drawOrg();
    say(org.auto ? 'Ligado. O que você criar ou importar a partir de agora vai para a pasta certa.' : '', 'ok');
    autoOrg();
  }

  function init(u) {
    ui = u; r = u.r;
    ORG = DEMO ? '' : path.join(VE.dataDir('VE_HUB'), 'organize.json');
    if (!DEMO) org = Object.assign(org, VE.loadJSON(ORG, {}));
    r('org').addEventListener('click', organize);
    r('undo').addEventListener('click', undoOrg);
    r('orgauto').addEventListener('click', toggleOrg);
    drawOrg();
    STORE = DEMO ? '' : path.join(VE.dataDir('VE_HUB'), 'watch.json');
    r('pick').addEventListener('click', pick);
    r('all').addEventListener('click', importExisting);
    r('auto').addEventListener('click', function () { if (!conf) return; conf.auto = !conf.auto; sizes = {}; save(); render(); });
    r('list').addEventListener('click', function (e) {
      var li = e.target.closest('[data-n]');
      if (li) toggle(li.dataset.n);
    });
    render();
    if (!DEMO) { tick(); setInterval(function () { tick().then(autoOrg); }, 4000); } else currentProject();
  }

  VE.tab({ id: 'watch', label: 'WATCH', html: HTML, init: init, eager: true, show: function () { if (conf) render(); } });
})();
