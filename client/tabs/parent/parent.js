/* PARENT (na aba TOOLS): um clipe (filho) segue Position, Scale e Rotation de outro (pai).
 * O filho ganha um segundo efeito Motion calculado (host.jsx, vp_*). Aqui ficam quem segue quem
 * (parent.json) e a conferência: enquanto o Hub está aberto, o que mudar no pai ou no filho
 * recalcula sozinho.
 */
(function () {
  'use strict';
  if (VE.DEMO || VE.UXP) return;
  var esc = VE.esc;
  var FILE = VE.node.path.join(VE.dataDir('VE_HUB'), 'parent.json');
  var store = VE.loadJSON(FILE, null);
  if (!store || !Array.isArray(store.links)) store = { links: [] };
  var ui = null, pick = null, states = {}, seqId = '', working = false, saved = JSON.stringify(store);

  var HTML =
    '<style>' +
      '.pa-wrap{display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;overflow-y:auto}' +
      '.pa-wrap>*{flex-shrink:0}' +
      '.pa-list{display:flex;flex-direction:column;gap:4px}' +
      '.pa-item{display:flex;align-items:center;gap:8px;width:100%;text-align:left;padding:5px 8px;background:transparent;' +
        'border:1px solid var(--line);border-radius:8px;color:var(--text);font-size:11.5px}' +
      'button.pa-item{cursor:pointer}button.pa-item:hover{background:rgba(30,50,100,.35);border-color:#3a5288}' +
      '.pa-item b{font-weight:600;color:var(--muted);min-width:22px}' +
      '.pa-item span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.pa-item small{color:var(--dim);font-size:10.5px;white-space:nowrap}' +
      '.pa-item .link{cursor:pointer;font-size:10.5px}' +
      '.pa-note{color:var(--muted);font-size:11px;margin:0 0 6px}' +
    '</style>' +
    '<div class="pa-wrap">' +
      '<div class="msgrow"><p class="msg" data-r="msg">Selecione na timeline o clipe que vai seguir outro.</p></div>' +
      '<div class="panel"><div class="panel-bar"><span>Vincular</span></div><div class="panel-body">' +
        '<p class="pa-note" data-r="kids"></p><div class="pa-list" data-r="parents"></div></div></div>' +
      '<div class="panel"><div class="panel-bar"><span>Vínculos nesta sequência</span><span class="deco link" data-r="refresh">Atualizar</span></div>' +
        '<div class="panel-body"><div class="pa-list" data-r="links"></div></div></div>' +
      '<p class="pa-note">O filho ganha um segundo Motion, calculado: mexa no primeiro Motion dele e no pai como sempre. ' +
        'Cmd+Z logo depois de vincular desfaz o vínculo. Com o Hub aberto, o filho se atualiza sozinho.</p>' +
    '</div>';

  function save() {
    var now = JSON.stringify(store);
    if (now !== saved) { VE.saveJSON(FILE, store); saved = now; }
  }
  function status(text, kind) { if (ui) ui.status(text, kind); }
  function visible() { return ui && !!ui.page.offsetParent && !document.hidden; }     // offsetParent: a aba TOOLS está aberta no Parent
  function clock(s) { var m = Math.floor(s / 60); return m + ':' + VE.pad(Math.floor(s % 60)); }

  // pais primeiro: um filho que também é pai precisa estar calculado antes dos filhos dele
  function ordered() {
    function depth(r, seen) {
      var up = store.links.filter(function (o) { return o.seq === r.seq && o.child.id === r.parent.id && !o.off; })[0];
      return up && seen.indexOf(up.key) < 0 ? 1 + depth(up, seen.concat(up.key)) : 0;
    }
    return store.links.slice().sort(function (a, b) { return depth(a, [a.key]) - depth(b, [b.key]); });
  }

  function newKey() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // conferir tudo custa: só quando houve uma edição, ou de tempos em tempos (mudanças por script)
  var stamp = '', checked = 0, slow = false;
  async function sync(force) {
    if (!store.links.length) { states = {}; return; }
    var mark = await VE.call('vp_stamp');
    // sequência sem vínculo nenhum: nada a conferir, e a próxima volta pode demorar mais
    var at = mark.ok ? String(mark.stamp).split(':')[0] : '';
    slow = mark.ok && !store.links.some(function (r) { return r.seq === at; });
    if (slow) { states = {}; stamp = ''; if (at) seqId = at; return; }
    if (!force && mark.ok && mark.stamp === stamp && Date.now() - checked < 10000) return;
    stamp = mark.ok ? mark.stamp : '';
    checked = Date.now();
    var res = await VE.call('vp_sync', ordered(), !!force);
    if (!res.ok) return status(res.error || 'Não consegui atualizar os filhos.', 'err');
    seqId = res.seq;
    var before = states;
    states = {};
    var baked = [], back = [], gone = [], failed = '';
    res.links.forEach(function (x) {
      states[x.key] = x.state;
      var rec = store.links.filter(function (r) { return r.key === x.key; })[0];
      if (!rec) return;
      var was = before[x.key], off = x.state === 'sem-motion' || x.state === 'solto';
      if (off && was === 'ok') gone.push(rec.child.name);
      if (x.state === 'ok' && (was === 'sem-motion' || was === 'solto')) back.push(rec.child.name);
      if (x.child) rec.child = x.child;
      if (x.parent) rec.parent = x.parent;
      if (x.state === 'ok') { rec.sig = x.sig; rec.out = x.out; delete rec.off; }
      if (x.baked) baked.push(rec.child.name);
      if (x.state === 'erro') failed = rec.child.name + ': ' + x.error;
    });
    (res.born || []).forEach(function (b) {
      var rec = store.links.filter(function (r) { return r.key === b.from; })[0];
      if (!rec) return;
      // a metade nova pode já ter um registro antigo (corte desfeito e refeito)
      store.links = store.links.filter(function (r) { return !(r.seq === rec.seq && r.child.id === b.child.id); });
      store.links.push({ seq: rec.seq, child: b.child, parent: rec.parent, ref: rec.ref, sig: '', out: '', key: newKey() });
      stamp = '';                       // calcular a metade nova na próxima volta
    });
    save();
    if (failed) status(failed, 'err');
    else if (gone.length) status('Vínculo desfeito: ' + gone.join(', '), 'ok');
    else if (back.length) status('Vínculo de volta: ' + back.join(', '), 'ok');
    else if (baked.length) status('Atualizado: ' + baked.join(', '), 'ok');
  }

  // o vínculo novo faria alguém seguir a si mesmo?
  function loops(childId, parentId) {
    var at = parentId;
    for (var i = 0; i <= store.links.length; i++) {
      if (at === childId) return true;
      var up = store.links.filter(function (r) { return r.seq === seqId && r.child.id === at && states[r.key] === 'ok'; })[0];
      if (!up) return false;
      at = up.parent.id;
    }
    return true;
  }

  async function link(parentId) {
    if (working || !pick) return;
    var kids = pick.selected.filter(function (c) { return c.id !== parentId; });
    if (!kids.length) return;
    seqId = pick.seq;
    if (kids.some(function (c) { return loops(c.id, parentId); }))
      return status('Esse vínculo faria um clipe seguir a si mesmo.', 'err');
    working = true;
    status('Vinculando', 'work');
    try {
      var res = await VE.call('vp_link', pick.seq, kids.map(function (c) { return c.id; }), parentId);
      (res.links || []).forEach(function (l) {
        store.links = store.links.filter(function (r) { return !(r.seq === l.seq && r.child.id === l.child.id); });
        l.key = newKey();
        store.links.push(l);
        states[l.key] = 'ok';
      });
      save();
      if (res.ok && res.links.length) status(res.links.map(function (l) { return l.child.name; }).join(', ') + ' agora segue ' + res.links[0].parent.name + '.', 'ok');
      else status(res.error || 'Nada foi vinculado.', 'err');
    } finally { working = false; }
    refresh();
  }

  async function unlink(key) {
    var rec = store.links.filter(function (r) { return r.key === key; })[0];
    if (!rec || working) return;
    working = true;
    try {
      var res = await VE.call('vp_unlink', rec.seq, rec.child.id);
      if (res.ok) {
        rec.off = true;                    // se o Cmd+Z trouxer o efeito de volta, o vínculo volta junto
        if (res.out) rec.out = res.out;
        states[key] = 'solto';
        save();
        status(rec.child.name + ' voltou ao movimento próprio.', 'ok');
      } else status(res.error, 'err');
    } finally { working = false; }
    refresh();
  }

  function render() {
    if (!ui) return;
    var kids = ui.r('kids'), parents = ui.r('parents'), links = ui.r('links');
    if (!pick || !pick.ok) {
      kids.textContent = pick ? pick.error : '';
      parents.innerHTML = '';
    } else if (!pick.selected.length) {
      kids.textContent = 'Selecione na timeline o filho (quem vai seguir).';
      parents.innerHTML = '';
    } else {
      var names = pick.selected.map(function (c) { return c.name; });
      var options = pick.clips.filter(function (c) { return pick.selected.length > 1 || c.id !== pick.selected[0].id; });
      kids.textContent = !options.length ? 'Nenhum outro clipe de vídeo nesse trecho.' :
        pick.selected.length > 1 ? 'Clique em quem é o pai; os outros selecionados (e só eles) passam a seguir.' : 'Quem ' + names[0] + ' vai seguir?';
      parents.innerHTML = options.map(function (c) {
        var chosen = pick.selected.some(function (s) { return s.id === c.id; });
        return '<button class="pa-item" data-parent="' + esc(c.id) + '"><b>V' + (c.track + 1) + '</b><span>' + esc(c.name) + '</span>' +
          '<small>' + (chosen ? 'selecionado · ' : '') + clock(c.start) + '–' + clock(c.end) + '</small></button>';
      }).join('');
    }
    var mine = store.links.filter(function (r) { return r.seq === seqId && ['ok', 'sem-pai', 'erro'].indexOf(states[r.key]) >= 0; });
    links.innerHTML = mine.length ? mine.map(function (r) {
      var note = states[r.key] === 'sem-pai' ? 'pai não encontrado' : states[r.key] === 'erro' ? 'não atualizou' :
        clock(r.child.start) + '–' + clock(r.child.end);
      return '<div class="pa-item" title="' + esc(r.child.name + ' segue ' + r.parent.name) + '"><span><b>V' + (r.child.track + 1) + '</b> ' + esc(r.child.name) + ' → <b>V' + (r.parent.track + 1) + '</b> ' +
        esc(r.parent.name) + '</span><small>' + note + '</small>' +
        '<span class="link" style="flex:none" data-unlink="' + esc(r.key) + '">Desvincular</span></div>';
    }).join('') : '<p class="pa-note">Nenhum.</p>';
  }

  var last = '';
  async function refresh(force) {
    if (visible()) {
      pick = await VE.call('vp_pick');
      if (pick.ok) seqId = pick.seq;
    }
    if (!working) await sync(force);
    var now = JSON.stringify([pick, states, seqId, store.links.map(function (r) { return [r.key, r.child.name, r.parent.name]; })]);
    if (now !== last) { last = now; render(); }
  }

  async function tick() {
    var began = Date.now();
    // sem vínculo e com a aba fechada não há o que fazer
    if (!working && (store.links.length || visible())) {
      try { await refresh(); } catch (e) { console.warn('parent:', e); }
    }
    // numa sequência pesada, espaça as conferências para não travar o Premiere
    setTimeout(tick, Math.min(8000, Math.max(slow && !visible() ? 5000 : 1000, (Date.now() - began) * 8)));
  }
  setTimeout(tick, 1500);

  function init(u) {
    ui = u;
    u.r('parents').addEventListener('click', function (e) {
      var b = e.target.closest('[data-parent]');
      if (b) link(b.getAttribute('data-parent'));
    });
    u.r('links').addEventListener('click', function (e) {
      var b = e.target.closest('[data-unlink]');
      if (b) unlink(b.getAttribute('data-unlink'));
    });
    u.r('refresh').addEventListener('click', async function () {
      if (working) return;
      await refresh(true);
      await refresh();
      status('Conferido.', 'ok');
    });
  }

  VE.tool({ id: 'parent', label: 'Parent', title: 'Parent — Um clipe segue a posição, a escala e a rotação de outro', html: HTML, init: init, show: function () { last = ''; refresh(); } });
})();
