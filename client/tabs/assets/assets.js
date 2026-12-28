/* Aba ASSETS — navega pelas suas pastas de SFX e assets e leva os arquivos para a timeline.
 *
 *  · + PASTA linka uma pasta do disco (pode linkar várias e trocar no seletor)
 *  · clique: seleciona (áudio toca a prévia) · ⌘/Shift+clique: seleciona vários
 *  · arraste para a timeline ou para o painel Projeto (leva todos os selecionados)
 *  · duplo clique: coloca no playhead, na primeira track livre (ou um clique, com "1 clique" ligado)
 *  · lista ou grade de miniaturas; ordena por nome, data ou tamanho
 *  · a busca procura em todas as subpastas da pasta aberta
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, fs = VE.node.fs, path = VE.node.path;
  var STATE_FILE = DEMO ? '' : path.join(VE.dataDir('VE_HUB'), 'assets.json');
  var BIN_ROOT = 'VE Assets';
  var MAX_LIST = 400;   // itens mostrados de uma vez
  var MAX_FOUND = 500;  // resultados da busca

  var TYPES = {
    audio: /\.(wav|mp3|aif|aiff|m4a|aac|ogg|flac|wma)$/i,
    video: /\.(mp4|mov|m4v|mxf|avi|mkv|webm|mts|m2ts|mpg|mpeg|wmv|r3d|braw)$/i,
    image: /\.(png|jpe?g|gif|psd|ai|tiff?|bmp|webp|heic|exr|tga|svg|eps)$/i
  };
  var TAG = { audio: 'AUD', video: 'VID', image: 'IMG' };

  var ui, r;
  var state = { roots: [], root: 0, cwd: '', filter: 'all', view: 'list', size: 84, sort: 'name', quick: false };
  var entries = [];        // o que está na tela: {dir, name, path, type, rel}
  var selected = [];       // caminhos selecionados
  var anchor = -1;         // para Shift+clique
  var searchGen = 0, searchTimer = null;
  var audio = new Audio();
  var playing = '';

  var HTML =
    '<div class="panel tool">' +
      '<div class="dl-row">' +
        '<select class="field sm grow" data-r="root" title="Pasta linkada"></select>' +
        '<button class="btn sm" data-r="add" title="Linkar uma pasta">+ PASTA</button>' +
        '<button class="btn sm icon" data-r="unlink" title="Deslinkar esta pasta (não apaga nada do disco)">×</button>' +
      '</div>' +
      '<div class="crumbs" data-r="crumbs"></div>' +
      '<div class="dl-row">' +
        '<div class="seg grow tabs" data-r="filter">' +
          '<button data-v="all">TUDO</button><button data-v="audio">ÁUDIO</button>' +
          '<button data-v="video">VÍDEO</button><button data-v="image">IMG</button>' +
        '</div>' +
        '<input class="field sm grow" data-r="q" type="search" placeholder="Buscar arquivo…" autocomplete="off" spellcheck="false">' +
      '</div>' +
      '<div class="dl-row as-view">' +
        '<div class="seg" data-r="view"><button data-v="list" title="Lista">LISTA</button><button data-v="grid" title="Grade com miniaturas">GRADE</button></div>' +
        '<select class="field sm" data-r="sort" title="Ordenar"><option value="name">Nome</option><option value="date">Mais novos</option><option value="size">Maiores</option></select>' +
        '<label title="Um clique já coloca no playhead (o áudio toca pelo ▶)"><input type="checkbox" data-r="quick"> 1 clique</label>' +
        '<input type="range" data-r="size" min="56" max="180" step="4" title="Tamanho das miniaturas">' +
      '</div>' +
      '<p class="msg" data-r="msg">Linke a sua pasta de SFX e assets em + PASTA.</p>' +
    '</div>' +
    '<div class="panel binds-panel">' +
      '<div class="panel-bar"><span>Arquivos</span><span class="deco" data-r="count"></span></div>' +
      '<div class="list-scroll" data-r="scroll"><ul class="files" data-r="list"></ul></div>' +
    '</div>';

  // ---------- memória ----------
  function save() { VE.saveJSON(STATE_FILE, state); }
  function load() {
    var d = VE.loadJSON(STATE_FILE, {});
    ['roots', 'root', 'cwd', 'filter', 'view', 'size', 'sort', 'quick'].forEach(function (k) { if (d[k] != null) state[k] = d[k]; });
    if (DEMO) state = { roots: ['/Users/viny/Assets/SFX', '/Users/viny/Assets/Overlays'], root: 0, cwd: '/Users/viny/Assets/SFX', filter: 'all', view: state.view, size: 84, sort: 'name', quick: false };
  }
  function rootPath() { return state.roots[state.root] || ''; }

  function typeOf(name) {
    for (var k in TYPES) if (TYPES[k].test(name)) return k;
    return '';
  }
  var fileURL = VE.fileURL;
  function byName(a, b) { return a.name.localeCompare(b.name, 'pt', { numeric: true, sensitivity: 'base' }); }
  // pastas primeiro; data e tamanho só são lidos do disco quando a ordem pede
  function sorted(list) {
    if (state.sort !== 'name' && !DEMO) list.forEach(function (e) {
      if (e.dir || e.st) return;
      try { var s = fs.statSync(e.path); e.st = { date: s.mtimeMs, size: s.size }; } catch (x) { e.st = { date: 0, size: 0 }; }
    });
    return list.sort(function (a, b) {
      if (a.dir !== b.dir) return a.dir ? -1 : 1;
      if (state.sort !== 'name' && a.st && b.st && a.st[state.sort] !== b.st[state.sort]) return b.st[state.sort] - a.st[state.sort];
      return byName(a, b);
    });
  }

  // ---------- miniaturas de vídeo (ffmpeg, guardadas em disco) ----------
  var thumbs = {}, queue = [], running = 0, seen = null, THUMB_DIR = '';
  function thumbFile(p) {
    if (!THUMB_DIR) { THUMB_DIR = path.join(VE.dataDir('VE_HUB'), 'thumbs'); fs.mkdirSync(THUMB_DIR, { recursive: true }); }
    return path.join(THUMB_DIR, require('crypto').createHash('md5').update(p + '@' + fs.statSync(p).mtimeMs).digest('hex') + '.jpg');
  }
  function setPic(el, file) { VE.loadURL(file).then(function (u) { el.style.backgroundImage = 'url("' + u + '")'; }, function () {}); }
  function paintThumb(p) {
    var el = r('list').querySelectorAll('[data-video]');
    for (var i = 0; i < el.length; i++) if (el[i].dataset.video === p) setPic(el[i], thumbs[p]);
  }
  function pump() {
    while (running < 2 && queue.length) (async function (p) {
      var out, ff = VE.ffmpeg();
      if (!ff) { queue = []; return; }
      running++;
      await VE.peek([p]);
      try { out = thumbFile(p); } catch (e) { running--; return pump(); }
      if (fs.existsSync(out)) { thumbs[p] = out; paintThumb(p); running--; return pump(); }
      function grab(at) { return VE.run(ff, ['-y', '-loglevel', 'error', '-ss', at, '-i', p, '-frames:v', '1', '-vf', 'scale=320:-2', out], { timeout: 20000, windowsHide: true, quiet: true }); }
      // clipes de menos de 1 s não têm quadro em 1 s: pega o primeiro
      grab('1').catch(function () {}).then(function () { if (!fs.existsSync(out)) return grab('0'); })
        .then(function () { if (fs.existsSync(out)) { thumbs[p] = out; paintThumb(p); } }, function () {})
        .then(function () { running--; pump(); });
    })(queue.shift());
  }
  // só gera a miniatura do que aparece na tela
  function watchThumbs() {
    if (seen) seen.disconnect();
    queue = [];
    if (DEMO || state.view !== 'grid') return;
    seen = new IntersectionObserver(function (es) {
      es.forEach(function (x) {
        if (!x.isIntersecting) return;
        seen.unobserve(x.target);
        var p = x.target.dataset.video;
        if (thumbs[p]) paintThumb(p); else queue.push(p);
      });
      pump();
    }, { root: r('scroll'), rootMargin: '120px' });
    var el = r('list').querySelectorAll('[data-video]');
    for (var i = 0; i < el.length; i++) seen.observe(el[i]);
  }

  function passes(e) { return e.dir || state.filter === 'all' || e.type === state.filter; }

  // ---------- leitura do disco ----------
  function listDir(dir) {
    if (DEMO) return demoList(dir);
    var out = [];
    var items = fs.readdirSync(dir, { withFileTypes: true });
    items.forEach(function (d) {
      if (d.name.charAt(0) === '.') return;
      var p = path.join(dir, d.name);
      var isDir = d.isDirectory();
      if (d.isSymbolicLink()) { try { isDir = fs.statSync(p).isDirectory(); } catch (e) { return; } }
      if (isDir) { if (!/\.(app|bundle|prproj|fcpbundle)$/i.test(d.name)) out.push({ dir: true, name: d.name, path: p }); return; }
      var t = typeOf(d.name);
      if (t) out.push({ dir: false, name: d.name, path: p, type: t });
    });
    var dirs = out.filter(function (e) { return e.dir; }).sort(byName);
    var files = out.filter(function (e) { return !e.dir; }).sort(byName);
    return dirs.concat(files);
  }

  // busca recursiva sem travar o painel (lê uma pasta por vez)
  async function search(q) {
    var gen = ++searchGen;
    var words = q.toLowerCase().split(/\s+/).filter(Boolean);
    var base = state.cwd;
    var queue = [base], found = [], scanned = 0;
    ui.status('Buscando "' + q + '"', 'work');
    while (queue.length && found.length < MAX_FOUND) {
      var dir = queue.shift();
      var list;
      await VE.peek([dir]);
      try { list = DEMO ? demoList(dir) : listDir(dir); } catch (e) { continue; }
      list.forEach(function (e) {
        if (e.dir) { queue.push(e.path); return; }
        var n = e.name.toLowerCase();
        if (words.every(function (w) { return n.indexOf(w) >= 0; }) && passes(e)) {
          e.rel = relDir(base, e.path);
          found.push(e);
        }
      });
      if (++scanned % 25 === 0) {
        await VE.sleep(0);
        if (gen !== searchGen) return;
      }
    }
    if (gen !== searchGen) return;
    entries = sorted(found);
    renderList();
    ui.status(found.length ? found.length + (found.length >= MAX_FOUND ? '+' : '') + ' resultado(s) para "' + q + '"'
      : 'Nada encontrado para "' + q + '".', found.length ? 'ok' : 'err');
  }
  function relDir(base, p) {
    var d = DEMO ? p.slice(0, p.lastIndexOf('/')) : path.dirname(p);
    return d.length > base.length ? d.slice(base.length + 1) : '';
  }

  function refresh() {
    var q = r('q').value.trim();
    selected = []; anchor = -1;
    if (!rootPath()) { entries = []; renderAll(); return; }
    if (!state.cwd || state.cwd.indexOf(rootPath()) !== 0) state.cwd = rootPath();
    if (q) { renderTop(); return search(q); }
    var gen = ++searchGen;
    return VE.peek([state.cwd]).then(function () {
      if (gen !== searchGen) return;
      try {
        entries = sorted(listDir(state.cwd).filter(passes));
        ui.status(hint(), '');
      } catch (e) {
        entries = [];
        ui.status('Não consegui abrir a pasta (disco desconectado?): ' + state.cwd, 'err');
      }
      renderAll();
    });
  }
  function hint() { return 'Arraste para a timeline · ' + (state.quick ? 'um clique' : 'duplo clique') + ' = playhead · ⌘clique = vários'; }

  // ---------- tela ----------
  function renderAll() { renderTop(); renderList(); }
  function renderTop() {
    var sel = r('root');
    sel.innerHTML = state.roots.length
      ? state.roots.map(function (p, i) {
          return '<option value="' + i + '"' + (i === state.root ? ' selected' : '') + '>' + VE.esc(baseName(p)) + '</option>';
        }).join('')
      : '<option>— nenhuma pasta linkada —</option>';
    sel.title = rootPath();
    r('unlink').disabled = !state.roots.length;
    var bs = r('filter').querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('active', bs[i].dataset.v === state.filter);

    var vs = r('view').querySelectorAll('button');
    for (var v = 0; v < vs.length; v++) vs[v].classList.toggle('active', vs[v].dataset.v === state.view);
    r('sort').value = state.sort; r('quick').checked = !!state.quick;
    r('size').value = state.size; r('size').hidden = state.view !== 'grid';
    r('list').classList.toggle('grid', state.view === 'grid');
    r('list').style.setProperty('--tile', state.size + 'px');

    // migalhas: RAIZ ▸ sub ▸ sub
    var c = r('crumbs');
    if (!rootPath()) { c.innerHTML = ''; return; }
    var rel = state.cwd.slice(rootPath().length).split('/').filter(Boolean);
    var html = '<a data-go="' + VE.esc(rootPath()) + '">' + VE.esc(baseName(rootPath())) + '</a>';
    var acc = rootPath();
    rel.forEach(function (part) {
      acc = acc + '/' + part;
      html += '<span>▸</span><a data-go="' + VE.esc(acc) + '">' + VE.esc(part) + '</a>';
    });
    if (rel.length) html = '<a class="up" data-go="' + VE.esc(acc.slice(0, acc.lastIndexOf('/'))) + '" title="Voltar">‹</a>' + html;
    c.innerHTML = html;
    c.scrollLeft = c.scrollWidth;
  }
  function baseName(p) { return String(p).replace(/\/+$/, '').split('/').pop() || p; }

  function renderList() {
    var ul = r('list');
    var files = entries.filter(function (e) { return !e.dir; }).length;
    r('count').textContent = entries.length ? (entries.length - files) + ' PASTAS · ' + files + ' ARQ' : '';
    if (!rootPath()) {
      ul.innerHTML = '<li class="empty">Nenhuma pasta linkada. Use + PASTA para linkar sua pasta de SFX/assets.</li>';
      return;
    }
    if (!entries.length) { ul.innerHTML = '<li class="empty">Pasta vazia' + (state.filter !== 'all' ? ' neste filtro' : '') + '.</li>'; return; }
    var shown = entries.slice(0, MAX_LIST);
    ul.innerHTML = shown.map(function (e, i) {
      if (e.dir) {
        return '<li class="frow dir" data-i="' + i + '"><span class="kind d">DIR</span>' +
          '<div class="body"><div class="t">' + VE.esc(e.name) + '</div></div><span class="chev">›</span></li>';
      }
      if (state.view === 'grid') return tile(e, i);
      var thumb = e.type === 'image' && !DEMO && !/\.(psd|ai|eps|exr|tga|heic)$/i.test(e.name)
        ? '<img class="thumb" loading="lazy" src="' + fileURL(e.path) + '">' : '';
      var ext = e.name.slice(e.name.lastIndexOf('.') + 1).toUpperCase();
      var isSel = selected.indexOf(e.path) >= 0;
      return '<li class="frow' + (isSel ? ' sel' : '') + (playing === e.path ? ' playing' : '') + '" draggable="true" data-i="' + i + '">' +
        '<span class="kind ' + e.type + '">' + TAG[e.type] + '</span>' + thumb +
        '<div class="body"><div class="t">' + VE.esc(e.name.replace(/\.[^.]+$/, '')) + '</div>' +
        '<div class="s">' + ext + (e.rel ? ' · ' + VE.esc(e.rel) : '') + '</div></div>' +
        '<div class="act">' +
          (e.type === 'audio' ? '<button data-a="play" title="Ouvir">' + (playing === e.path ? '■' : '▶') + '</button>' : '') +
          '<button data-a="place" title="Colocar no playhead">↧</button>' +
          '<button data-a="reveal" title="Mostrar no Finder">⌕</button>' +
        '</div></li>';
    }).join('') + (entries.length > MAX_LIST
      ? '<li class="empty">Mostrando ' + MAX_LIST + ' de ' + entries.length + '. Use a busca ou o filtro.</li>' : '');
    watchThumbs();
  }
  function tile(e, i) {
    var img = e.type === 'image' && !DEMO && !/\.(psd|ai|eps|exr|tga|heic|tiff?)$/i.test(e.name);
    return '<li class="frow tile' + (selected.indexOf(e.path) >= 0 ? ' sel' : '') + (playing === e.path ? ' playing' : '') + '" draggable="true" data-i="' + i + '" title="' + VE.esc(e.name) + '">' +
      '<div class="pic"' + (e.type === 'video' ? ' data-video="' + VE.esc(e.path) + '"' : '') + '>' +
        (img ? '<img loading="lazy" draggable="false" src="' + fileURL(e.path) + '">' : e.type === 'audio' ? '<em>♪</em>' : '') + '</div>' +
      '<span class="kind ' + e.type + '">' + TAG[e.type] + '</span>' +
      '<div class="t">' + VE.esc(e.name.replace(/\.[^.]+$/, '')) + '</div>' +
      '<div class="act">' + (e.type === 'audio' ? '<button data-a="play" title="Ouvir">' + (playing === e.path ? '■' : '▶') + '</button>' : '') +
        '<button data-a="place" title="Colocar no playhead">↧</button></div></li>';
  }

  function paintSelection() {
    var lis = r('list').querySelectorAll('.frow:not(.dir)');
    for (var i = 0; i < lis.length; i++) {
      var e = entries[+lis[i].dataset.i];
      lis[i].classList.toggle('sel', selected.indexOf(e.path) >= 0);
      lis[i].classList.toggle('playing', playing === e.path);
      var pb = lis[i].querySelector('[data-a="play"]');
      if (pb) pb.textContent = playing === e.path ? '■' : '▶';
    }
  }

  // ---------- ações ----------
  function go(dir) {
    stop();
    state.cwd = dir;
    r('q').value = '';
    save();
    refresh();
    r('scroll').scrollTop = 0;
  }

  function preview(e) {
    if (playing === e.path) return stop();
    if (DEMO) { playing = e.path; paintSelection(); return; }
    VE.loadURL(e.path).then(function (u) {
      if (playing !== e.path) return;      // trocou de arquivo enquanto carregava
      audio.src = u;
      return audio.play();
    }).catch(function () { ui.status('Não consegui tocar esse arquivo aqui (o Premiere importa normal).', 'err'); });
    playing = e.path;
    paintSelection();
  }
  function stop() {
    try { audio.pause(); } catch (x) {}
    playing = '';
    if (r) paintSelection();
  }
  audio.addEventListener('ended', function () { playing = ''; paintSelection(); });

  function binFor(p) {
    var parent = baseName(DEMO ? p.slice(0, p.lastIndexOf('/')) : path.dirname(p));
    return [BIN_ROOT, parent];
  }

  var placing = false;
  async function place(e) {
    stop();
    if (placing) return;          // o Premiere ainda está colocando o anterior
    if (DEMO) return ui.status('No playhead em A2: ' + e.name + ' (demo)', 'ok');
    ui.status('Colocando no playhead: ' + e.name, 'work');
    placing = true;
    var res;
    try { res = await VE.call('vh_placeAtPlayhead', e.path, binFor(e.path), e.type); } finally { placing = false; }
    if (res.ok) ui.status('No playhead em ' + res.track + ': ' + e.name, 'ok');
    else ui.status(res.error, 'err');
  }

  async function addRoot() {
    if (DEMO) return ui.status('Pré-visualização: abra dentro do Premiere.', 'err');
    var dir = '';
    try {
      dir = await VE.pick({ dirs: true, title: 'Escolha a pasta de SFX / assets', start: rootPath() || VE.HOME });
    } catch (e) { dir = ''; }
    dir = String(dir || '').replace(/\\/g, '/').replace(/\/+$/, '');
    if (!dir) return;
    var i = state.roots.indexOf(dir);
    if (i < 0) { state.roots.push(dir); i = state.roots.length - 1; }
    state.root = i;
    state.cwd = dir;
    save();
    await refresh();
    ui.status('Pasta linkada: ' + baseName(dir), 'ok');
  }

  async function unlink(btn) {
    if (!state.roots.length) return;
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed');
      btn.textContent = 'DESLINKAR?';
      setTimeout(function () { btn.classList.remove('armed'); btn.textContent = '×'; }, 2500);
      return;
    }
    btn.classList.remove('armed'); btn.textContent = '×';
    var gone = state.roots.splice(state.root, 1)[0];
    state.root = 0;
    state.cwd = rootPath();
    save();
    await refresh();
    ui.status('Deslinkada (nada foi apagado do disco): ' + baseName(gone), 'ok');
  }

  function clickRow(li, ev) {
    var e = entries[+li.dataset.i];
    if (!e) return;
    if (e.dir) return go(e.path);
    var i = +li.dataset.i;
    if (ev.shiftKey && anchor >= 0) {
      var a = Math.min(anchor, i), b = Math.max(anchor, i);
      selected = entries.slice(a, b + 1).filter(function (x) { return !x.dir; }).map(function (x) { return x.path; });
    } else if (ev.metaKey || ev.ctrlKey) {
      var k = selected.indexOf(e.path);
      if (k >= 0) selected.splice(k, 1); else selected.push(e.path);
      anchor = i;
    } else {
      selected = [e.path];
      anchor = i;
      if (state.quick) { paintSelection(); return place(e); }
      if (e.type === 'audio') preview(e);
    }
    paintSelection();
    ui.status(selected.length > 1 ? selected.length + ' arquivos selecionados · arraste todos juntos' : e.path.replace(/^\/Users\/[^/]+/, '~'), '');
  }

  function init(u) {
    ui = u; r = u.r;
    load();

    r('root').addEventListener('change', function () {
      state.root = +this.value || 0;
      state.cwd = rootPath();
      save(); stop(); refresh(); VE.releaseFocus();
    });
    r('add').addEventListener('click', addRoot);
    r('unlink').addEventListener('click', function () { unlink(this); });
    r('filter').addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      state.filter = b.dataset.v;
      save(); refresh(); VE.releaseFocus();
    });
    r('view').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      state.view = b.dataset.v; save(); renderAll(); VE.releaseFocus();
    });
    r('sort').addEventListener('change', function () { state.sort = this.value; save(); refresh(); VE.releaseFocus(); });
    r('quick').addEventListener('change', function () { state.quick = this.checked; save(); ui.status(hint(), ''); VE.releaseFocus(); });
    r('size').addEventListener('input', function () { state.size = +this.value; r('list').style.setProperty('--tile', state.size + 'px'); });
    r('size').addEventListener('change', function () { save(); VE.releaseFocus(); });
    r('crumbs').addEventListener('click', function (ev) {
      var a = ev.target.closest('[data-go]');
      if (a) go(a.dataset.go);
    });
    r('q').addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(refresh, 250);
    });
    r('q').addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { this.value = ''; refresh(); VE.releaseFocus(); }
    });

    var list = r('list');
    list.addEventListener('click', function (ev) {
      var li = ev.target.closest('.frow');
      if (!li) return;
      var btn = ev.target.closest('[data-a]');
      var e = entries[+li.dataset.i];
      if (btn) {
        if (btn.dataset.a === 'play') preview(e);
        else if (btn.dataset.a === 'place') place(e);
        else if (btn.dataset.a === 'reveal' && !DEMO) VE.reveal(e.path);
        return;
      }
      clickRow(li, ev);
    });
    list.addEventListener('dblclick', function (ev) {
      var li = ev.target.closest('.frow:not(.dir)');
      if (li && !state.quick && !ev.target.closest('[data-a]')) place(entries[+li.dataset.i]);
    });
    // arrastar para o Premiere: o CEP entrega os arquivos como se viessem do Finder
    list.addEventListener('dragstart', function (ev) {
      var li = ev.target.closest('.frow:not(.dir)');
      if (!li) return ev.preventDefault();
      var e = entries[+li.dataset.i];
      if (selected.indexOf(e.path) < 0) { selected = [e.path]; anchor = +li.dataset.i; paintSelection(); }
      var dt = ev.dataTransfer;
      dt.effectAllowed = 'copy';
      selected.forEach(function (p, k) { dt.setData('com.adobe.cep.dnd.file.' + k, p); });
      dt.setData('text/uri-list', selected.map(fileURL).join('\r\n'));
      dt.setData('text/plain', selected.join('\n'));
      stop();
      ui.status('Solte na timeline ou no painel Projeto (' + selected.length + ' arquivo' + (selected.length > 1 ? 's' : '') + ')', 'work');
    });
    list.addEventListener('dragend', function () { ui.status(hint(), ''); });

    refresh();
  }

  function show() {
    // volta à pasta se o disco foi reconectado
    if (rootPath() && !entries.length && !r('q').value) refresh();
  }

  // ---------- pré-visualização no navegador ----------
  function demoList(dir) {
    var tree = {
      '/Users/viny/Assets/SFX': ['Whooshes/', 'Impacts/', 'Risers/', 'UI Clicks/', 'vine boom.wav', 'bruh.mp3', 'record scratch.wav', 'camera shutter.wav'],
      '/Users/viny/Assets/SFX/Whooshes': ['whoosh fast 01.wav', 'whoosh fast 02.wav', 'whoosh heavy.wav', 'swish light.mp3'],
      '/Users/viny/Assets/SFX/Impacts': ['boom grave.wav', 'punch hit.wav', 'glitch impact.wav'],
      '/Users/viny/Assets/Overlays': ['light leak 01.mov', 'film grain 4k.mp4', 'paper texture.png', 'arrow red.png', 'subscribe button.mov']
    };
    return (tree[dir] || []).map(function (n) {
      var isDir = /\/$/.test(n);
      var name = n.replace(/\/$/, '');
      return { dir: isDir, name: name, path: dir + '/' + name, type: isDir ? '' : typeOf(name) };
    });
  }

  VE.tab({ id: 'assets', label: 'ASSETS', html: HTML, init: init, show: show });
})();
