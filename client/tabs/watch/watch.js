/* Aba WATCH — vigia pastas do Finder e importa o que aparecer para bins com o mesmo nome.
 * A configuração é guardada por projeto. Ao marcar uma pasta, o que já está nela não é importado
 * (use "Importar existentes"); o que chegar depois entra sozinho, mesmo que o Premiere estivesse fechado.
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
      '<div class="toolrow"><button class="btn red save" data-r="pick" title="Pasta raiz — Escolhe a pasta do Finder que este projeto vai vigiar">Escolher pasta</button>' +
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
    var p = DEMO ? 'demo' : String(await VE.jsx('vh_projectPath()') || '');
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

  function init(u) {
    ui = u; r = u.r;
    STORE = DEMO ? '' : path.join(VE.dataDir('VE_HUB'), 'watch.json');
    r('pick').addEventListener('click', pick);
    r('all').addEventListener('click', importExisting);
    r('auto').addEventListener('click', function () { if (!conf) return; conf.auto = !conf.auto; sizes = {}; save(); render(); });
    r('list').addEventListener('click', function (e) {
      var li = e.target.closest('[data-n]');
      if (li) toggle(li.dataset.n);
    });
    render();
    if (!DEMO) { tick(); setInterval(tick, 4000); } else currentProject();
  }

  VE.tab({ id: 'watch', label: 'WATCH', html: HTML, init: init, eager: true, show: function () { if (conf) render(); } });
})();
