/* Aba CURVAS — desenhe a curva de aceleração e aplique entre os keyframes dos clips selecionados.
 * Como a API do Premiere não mexe nas alças bezier, a curva é escrita quadro a quadro
 * (keyframes lineares). Os keyframes originais ficam guardados: dá para aplicar outra curva por cima.
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, path = VE.node.path;
  var ui, r, prefs, PREFS_FILE, MEM_FILE, busy = false, info = null, drag = null, sel = 0;

  var PAD = 0.24;   // folga acima e abaixo para curvas que passam do ponto
  var YMIN = -PAD * 1.8, YMAX = 1 + PAD * 1.8;

  // ---------- curvas prontas (todas viram pontos editáveis) ----------
  function bez(a, b, c, d) { return [{ x: 0, y: 0, ox: a, oy: b }, { x: 1, y: 1, ix: c, iy: d }]; }
  function fromFn(f, xs) {
    var e = 1e-5, pts = xs.map(function (x) { return { x: x, y: f(x) }; });
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1], h = b.x - a.x;
      var da = (f(a.x + e) - f(a.x)) / e, db = (f(b.x) - f(b.x - e)) / e;
      a.ox = a.x + h / 3; a.oy = a.y + da * h / 3;
      b.ix = b.x - h / 3; b.iy = b.y - db * h / 3;
    }
    return pts;
  }
  function bounce(u) {
    var n = 7.5625, d = 2.75;
    if (u < 1 / d) return n * u * u;
    if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75;
    if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375;
    return n * (u -= 2.625 / d) * u + 0.984375;
  }
  function elastic(u) { return u <= 0 ? 0 : u >= 1 ? 1 : Math.pow(2, -10 * u) * Math.sin((u * 10 - 0.75) * (2 * Math.PI / 3)) + 1; }

  var PRESETS = [
    ['linear', 'Linear', bez(1 / 3, 1 / 3, 2 / 3, 2 / 3)],
    ['suave', 'Suave', bez(0.42, 0, 0.58, 1)],
    ['saida', 'Ease out', bez(0.16, 1, 0.3, 1)],
    ['entrada', 'Ease in', bez(0.7, 0, 0.84, 0)],
    ['forte', 'Forte', bez(0.87, 0, 0.13, 1)],
    ['passa', 'Passa e volta', bez(0.34, 1.56, 0.64, 1)],
    ['quica', 'Quicar', fromFn(bounce, [0, 1 / 2.75, 2 / 2.75, 2.5 / 2.75, 1])],
    ['elastico', 'Elástico', fromFn(elastic, [0, 0.075, 0.15, 0.225, 0.3, 0.45, 0.6, 0.75, 1])]
  ];

  var HTML =
    '<div class="cv-wrap">' +
      '<div class="msgrow"><p class="msg" data-r="msg">Selecione um clip com 2 ou mais keyframes.</p></div>' +
      '<div class="seg" data-r="view"><button data-v="value" title="Valor — Mostra quanto da animação já aconteceu">Valor</button>' +
        '<button data-v="speed" title="Velocidade — Mostra a rapidez em cada momento">Velocidade</button></div>' +
      '<div class="cv-box"><canvas data-r="cv" width="560" height="560"></canvas></div>' +
      '<div class="cv-val">Clique para criar um ponto · arraste pontos e alças · duplo clique apaga · Alt quebra a alça</div>' +
      '<div class="cv-presets" data-r="presets"></div>' +
      '<div class="row2"><button class="btn save" data-r="keep" title="Salvar curva — Guarda o desenho atual para usar de novo">Salvar curva</button>' +
        '<button class="btn save" data-r="reset" title="Recomeçar — Volta para a curva Suave">Recomeçar</button></div>' +
      '<div class="row2"><button class="btn red save" data-r="apply">Aplicar curva</button>' +
        '<button class="btn save" data-r="remove" title="Tirar curva — Apaga os keyframes que a curva criou e deixa só os seus">Tirar curva</button></div>' +
      '<div class="panel"><div class="panel-bar"><span>Animações do clip</span><span class="deco link" data-r="read">Atualizar</span></div>' +
        '<div class="panel-body cv-props" data-r="props"></div></div>' +
    '</div>';

  function status(m, k) { ui.status(m, k); }
  function save() { if (!DEMO) VE.saveJSON(PREFS_FILE, prefs); }
  function copy(pts) { return JSON.parse(JSON.stringify(pts)); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  // valor da curva no instante u (0..1)
  function ease(u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    var P = prefs.points, i = 0;
    while (i < P.length - 2 && u > P[i + 1].x) i++;
    var a = P[i], b = P[i + 1];
    function at(t, p0, p1, p2, p3) { var m = 1 - t; return m * m * m * p0 + 3 * m * m * t * p1 + 3 * m * t * t * p2 + t * t * t * p3; }
    var lo = 0, hi = 1, t = 0.5;
    for (var k = 0; k < 30; k++) { t = (lo + hi) / 2; if (at(t, a.x, a.ox, b.ix, b.x) < u) lo = t; else hi = t; }
    return at(t, a.y, a.oy, b.iy, b.y);
  }

  // ---------- desenho ----------
  var frozen = null;   // escala da velocidade parada enquanto arrasta
  function speedView() { return prefs.view === 'speed'; }
  function speed(u) {
    var e = 1e-4, a = Math.max(0, u - e), b = Math.min(1, u + e);
    return (ease(b) - ease(a)) / (b - a);
  }
  function range() {
    if (!speedView()) return [YMIN, YMAX];
    if (frozen) return frozen;
    var lo = 0, hi = 2;
    for (var i = 0; i <= 200; i++) { var v = speed(i / 200); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    lo = Math.max(lo, -15); hi = Math.min(hi, 15);
    return [lo < -0.05 ? lo * 1.15 : 0, hi * 1.15];
  }
  function box() {
    var c = r('cv');
    return speedView() ? { l: 56, r: c.width - 16, t: 24, b: c.height - 44 } : { l: 20, r: c.width - 20, t: 0, b: c.height };
  }
  function XY(x, y) { var b = box(), g = range(); return [b.l + x * (b.r - b.l), b.b - (y - g[0]) / (g[1] - g[0]) * (b.b - b.t)]; }
  function toCurve(px) { var b = box(), g = range(); return [(px[0] - b.l) / (b.r - b.l), g[0] + (b.b - px[1]) / (b.b - b.t) * (g[1] - g[0])]; }

  function slope(p, side) {
    var dx = p[side + 'x'] - p.x;
    if (Math.abs(dx) < 0.005) dx = side === 'o' ? 0.005 : -0.005;
    return (p[side + 'y'] - p.y) / dx;
  }
  // onde cada alça e cada ponto aparecem no gráfico escolhido
  function handlePos(p, side) { return speedView() ? [p[side + 'x'], slope(p, side)] : [p[side + 'x'], p[side + 'y']]; }
  function pointPos(p) { return speedView() ? [p.x, (slope(p, 'i') + slope(p, 'o')) / 2] : [p.x, p.y]; }

  // alças visíveis: as do ponto escolhido e as das duas pontas
  function handles() {
    var P = prefs.points, out = [];
    P.forEach(function (p, i) {
      if (i !== sel && i !== 0 && i !== P.length - 1) return;
      if (i < P.length - 1) out.push({ i: i, side: 'o', at: handlePos(p, 'o') });
      if (i > 0) out.push({ i: i, side: 'i', at: handlePos(p, 'i') });
    });
    return out;
  }

  function line(g, a, b) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
  function draw() {
    var c = r('cv'), g = c.getContext('2d'), P = prefs.points, rg = range(), sp = speedView();
    g.clearRect(0, 0, c.width, c.height);
    g.strokeStyle = '#1b2744'; g.lineWidth = 2; g.fillStyle = '#5b6a90'; g.font = '20px sans-serif';
    var i;
    if (sp) {
      var step = Math.max(1, Math.ceil((rg[1] - rg[0]) / 5));
      for (i = Math.ceil(rg[0] / step) * step; i <= rg[1]; i += step) {
        line(g, XY(0, i), XY(1, i));
        g.textAlign = 'right'; g.fillText(i + '×', box().l - 10, XY(0, i)[1] + 7);
      }
      g.textAlign = 'center';
      for (i = 0; i <= 4; i++) { line(g, XY(i / 4, rg[0]), XY(i / 4, rg[1])); g.fillText(i * 25 + '%', XY(i / 4, 0)[0] - (i === 4 ? 16 : 0), c.height - 12); }
    } else {
      for (i = 0; i <= 4; i++) { line(g, XY(i / 4, 0), XY(i / 4, 1)); line(g, XY(0, i / 4), XY(1, i / 4)); }
    }

    g.strokeStyle = '#6d9bff'; g.lineWidth = 5; g.beginPath();
    if (sp) {
      for (var n = 0; n <= 260; n++) { var q = XY(n / 260, speed(n / 260)); if (n) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }
    } else {
      var s = XY(0, 0); g.moveTo(s[0], s[1]);
      for (var k = 0; k < P.length - 1; k++) {
        var p1 = XY(P[k].ox, P[k].oy), p2 = XY(P[k + 1].ix, P[k + 1].iy), p3 = XY(P[k + 1].x, P[k + 1].y);
        g.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
      }
    }
    g.stroke();

    handles().forEach(function (h) {
      var from = XY.apply(null, pointPos(P[h.i])), to = XY.apply(null, h.at);
      g.strokeStyle = '#5b6a90'; g.lineWidth = 3; line(g, from, to);
      g.fillStyle = '#e8eeff'; g.beginPath(); g.arc(to[0], to[1], 11, 0, 7); g.fill();
    });
    P.forEach(function (p, i) {
      if (i === 0 || i === P.length - 1) return;
      var q = XY.apply(null, pointPos(p));
      g.fillStyle = i === sel ? '#6d9bff' : '#0b1326'; g.strokeStyle = '#6d9bff'; g.lineWidth = 4;
      g.fillRect(q[0] - 9, q[1] - 9, 18, 18); g.strokeRect(q[0] - 9, q[1] - 9, 18, 18);
    });
    var btns = r('presets').querySelectorAll('[data-p]');
    for (var j = 0; j < btns.length; j++) btns[j].classList.toggle('on', btns[j].dataset.p === prefs.preset);
    var views = r('view').querySelectorAll('button');
    for (var v = 0; v < views.length; v++) views[v].classList.toggle('active', views[v].dataset.v === (sp ? 'speed' : 'value'));
  }

  function chips() {
    r('presets').innerHTML = PRESETS.map(function (p) { return '<button data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') +
      prefs.saved.map(function (c, i) {
        return '<button data-p="my' + i + '">' + VE.esc(c.name) + ' <i data-del="' + i + '" title="Apagar curva">×</i></button>';
      }).join('');
  }

  // ---------- mouse ----------
  // Só eventos de mouse: no Premiere o painel recebe os botões "presos" e o pointerdown nunca chega.
  function pointer(e) {
    var c = r('cv'), b = c.getBoundingClientRect();
    return [(e.clientX - b.left) * c.width / b.width, (e.clientY - b.top) * c.height / b.height];
  }
  function near(at, px) { var q = XY(at[0], at[1]); return Math.hypot(q[0] - px[0], q[1] - px[1]); }
  function pointAt(px) {
    for (var i = 1; i < prefs.points.length - 1; i++) if (near(pointPos(prefs.points[i]), px) < 24) return i;
    return -1;
  }

  // as alças não passam dos pontos vizinhos, senão a curva voltaria no tempo
  function fixHandles() {
    var P = prefs.points;
    P.forEach(function (p, i) {
      if (i < P.length - 1) p.ox = clamp(p.ox, p.x, P[i + 1].x);
      if (i > 0) p.ix = clamp(p.ix, P[i - 1].x, p.x);
    });
  }

  function segment(x) {
    var P = prefs.points, i = 0;
    while (i < P.length - 2 && x > P[i + 1].x) i++;
    return i;
  }

  function addPoint(u) {
    var P = prefs.points, i = segment(u[0]), a = P[i], b = P[i + 1];
    var x = clamp(u[0], a.x + 0.02, b.x - 0.02), y = clamp(u[1], YMIN, YMAX);
    var h = Math.min(x - a.x, b.x - x) * 0.45;
    P.splice(i + 1, 0, { x: x, y: y, ix: x - h, iy: y, ox: x + h, oy: y, smooth: true });
    fixHandles();
    return i + 1;
  }

  // divide a curva em x sem mudar o desenho
  function splitPoint(x) {
    var P = prefs.points, i = segment(x), a = P[i], b = P[i + 1];
    x = clamp(x, a.x + 0.02, b.x - 0.02);
    var lo = 0, hi = 1, t = 0.5;
    function bx(t) { var m = 1 - t; return m * m * m * a.x + 3 * m * m * t * a.ox + 3 * m * t * t * b.ix + t * t * t * b.x; }
    for (var k = 0; k < 30; k++) { t = (lo + hi) / 2; if (bx(t) < x) lo = t; else hi = t; }
    function mix(p, q) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
    var p0 = [a.x, a.y], p1 = [a.ox, a.oy], p2 = [b.ix, b.iy], p3 = [b.x, b.y];
    var q0 = mix(p0, p1), q1 = mix(p1, p2), q2 = mix(p2, p3), r0 = mix(q0, q1), r1 = mix(q1, q2), m = mix(r0, r1);
    a.ox = q0[0]; a.oy = q0[1]; b.ix = q2[0]; b.iy = q2[1];
    P.splice(i + 1, 0, { x: m[0], y: m[1], ix: r0[0], iy: r0[1], ox: r1[0], oy: r1[1], smooth: true });
    return i + 1;
  }

  function down(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    var px = pointer(e), u = toCurve(px), best = null, dist = 28;
    if (speedView()) frozen = range();
    var i = pointAt(px);
    if (i < 0) handles().forEach(function (h) { var d = near(h.at, px); if (d < dist) { dist = d; best = h; } });
    if (i >= 0) { sel = i; drag = { i: i, side: 'p' }; }
    else if (best) drag = { i: best.i, side: best.side };
    else if (u[0] > 0.02 && u[0] < 0.98) {
      sel = speedView() ? splitPoint(u[0]) : addPoint(u);
      drag = { i: sel, side: 'p', fresh: speedView() };
      prefs.preset = '';
    } else return;
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    draw();
  }

  function move(e) {
    if (!drag) return;
    var u = toCurve(pointer(e)), P = prefs.points, p = P[drag.i], sp = speedView();
    var x = clamp(u[0], 0, 1), y = sp ? clamp(u[1], -15, 15) : clamp(u[1], YMIN, YMAX);
    if (drag.side === 'p') {
      x = clamp(x, P[drag.i - 1].x + 0.02, P[drag.i + 1].x - 0.02);
      var dx = x - p.x, dy = sp ? 0 : y - p.y;
      p.x = x; p.y += dy; p.ix += dx; p.iy += dy; p.ox += dx; p.oy += dy;
      if (sp) {      // na velocidade, subir ou descer o ponto muda a rapidez ali
        fixHandles();
        p.iy = p.y - y * (p.x - p.ix); p.oy = p.y + y * (p.ox - p.x);
      }
    } else if (sp) {
      // horizontal: influência; vertical: velocidade
      var gap = drag.side === 'o' ? P[drag.i + 1].x - p.x : p.x - P[drag.i - 1].x;
      var len = clamp(drag.side === 'o' ? x - p.x : p.x - x, 0.02 * gap, gap);
      p[drag.side + 'x'] = p.x + (drag.side === 'o' ? len : -len);
      p[drag.side + 'y'] = p.y + y * (p[drag.side + 'x'] - p.x);
      if (e.altKey) p.smooth = false;
      else if (p.smooth) {
        var o = drag.side === 'o' ? 'i' : 'o';
        p[o + 'y'] = p.y + y * (p[o + 'x'] - p.x);
      }
    } else {
      p[drag.side + 'x'] = x; p[drag.side + 'y'] = y;
      if (e.altKey) p.smooth = false;
      else if (p.smooth && drag.i > 0 && drag.i < P.length - 1) {
        var other = drag.side === 'o' ? 'i' : 'o';
        var far = Math.hypot(p[other + 'x'] - p.x, p[other + 'y'] - p.y), ang = Math.atan2(y - p.y, x - p.x) + Math.PI;
        p[other + 'x'] = p.x + Math.cos(ang) * far; p[other + 'y'] = p.y + Math.sin(ang) * far;
      }
    }
    fixHandles();
    prefs.preset = '';
    draw();
  }

  function up() {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    frozen = null;
    if (drag) { drag = null; save(); draw(); }
  }

  function removePoint(e) {
    var i = pointAt(pointer(e));
    if (i < 0) return;
    prefs.points.splice(i, 1);
    sel = 0; prefs.preset = '';
    fixHandles(); save(); draw();
  }

  // ---------- keyframes ----------
  function memKey(p) { return info.seq + '|' + p.clip + '|' + p.match + '|' + p.prop; }
  // keyframes "de verdade": se já aplicamos uma curva aqui, são os guardados
  function originals(p, mem) {
    var saved = mem[memKey(p)];
    if (saved && saved.length >= 2 && saved.every(function (t) { return p.keys.some(function (k) { return Math.abs(k.t - t) < 0.002; }); })) {
      return p.keys.filter(function (k) { return saved.some(function (t) { return Math.abs(k.t - t) < 0.002; }); });
    }
    return p.keys;
  }

  async function read(quiet) {
    if (DEMO) info = { ok: true, seq: 'd', fps: 30, props: [{ clip: 'a', match: 'm', prop: 1, name: 'Motion › Scale', keys: [{ t: 0, v: 100 }, { t: 1, v: 120 }] }] };
    else info = await VE.call('vk_info');
    if (!info.ok) { r('props').textContent = ''; return status(info.error, 'err'); }
    var mem = DEMO ? {} : VE.loadJSON(MEM_FILE, {});
    r('props').innerHTML = info.props.length ? info.props.map(function (p, i) {
      return '<label><input type="checkbox" checked data-i="' + i + '">' + VE.esc(p.name) + ' · ' + originals(p, mem).length + ' keyframes</label>';
    }).join('') : '<span class="cv-val">Nenhuma animação nos clips selecionados.</span>';
    if (!quiet) status(info.props.length ? 'Escolha a curva e clique em Aplicar.' : 'Selecione um clip com 2 ou mais keyframes.', info.props.length ? 'ok' : '');
  }

  async function apply() {
    if (busy) return;
    busy = true;
    try {
      await read(true);
      if (!info.ok) return;
      var chosen = info.props.filter(function (p, i) { var c = r('props').querySelector('[data-i="' + i + '"]'); return c && c.checked; });
      if (!chosen.length) return status('Selecione um clip com 2 ou mais keyframes.', 'err');
      var mem = DEMO ? {} : VE.loadJSON(MEM_FILE, {}), frame = 1 / info.fps, total = 0;
      var jobs = chosen.map(function (p) {
        var orig = originals(p, mem);
        mem[memKey(p)] = orig.map(function (k) { return k.t; });
        var remove = p.keys.filter(function (k) { return orig.indexOf(k) < 0; }).map(function (k) { return k.t; });
        var keys = [{ t: orig[0].t, v: orig[0].v }];
        for (var s = 0; s < orig.length - 1; s++) {
          var a = orig[s], b = orig[s + 1], n = Math.round((b.t - a.t) / frame);
          for (var f = 1; f < n; f++) {
            var e = ease(f / n);
            var v = Array.isArray(a.v) ? a.v.map(function (x, j) { return x + (b.v[j] - x) * e; }) : a.v + (b.v - a.v) * e;
            keys.push({ t: a.t + f * frame, v: v, add: true });
          }
          keys.push({ t: b.t, v: b.v });
        }
        total += keys.length;
        return { clip: p.clip, comp: p.comp, prop: p.prop, remove: remove, keys: keys };
      });
      if (total > 1500) return status('Animação longa demais (' + total + ' quadros). Aplique num trecho menor.', 'err');
      if (DEMO) return status('Curva aplicada (demo)', 'ok');
      status('Aplicando a curva', 'work');
      var res = await VE.call('vk_apply', jobs);
      if (!res.ok) throw new Error(res.error);
      VE.saveJSON(MEM_FILE, mem);
      status('Curva aplicada em ' + res.done + (res.done > 1 ? ' animações.' : ' animação.'), 'ok');
      await read(true);
    } catch (e) { status(e.message, 'err'); } finally { busy = false; VE.releaseFocus(); }
  }

  // apaga o que a curva escreveu; sobram os keyframes originais
  async function removeCurve() {
    if (busy) return;
    busy = true;
    try {
      if (DEMO) return status('Curva tirada (demo)', 'ok');
      await read(true);
      if (!info.ok) return;
      var mem = VE.loadJSON(MEM_FILE, {}), used = [];
      var jobs = info.props.map(function (p, i) {
        var box = r('props').querySelector('[data-i="' + i + '"]');
        if (!box || !box.checked || !mem[memKey(p)]) return null;
        var orig = originals(p, mem);
        var remove = p.keys.filter(function (k) { return orig.indexOf(k) < 0; }).map(function (k) { return k.t; });
        if (!remove.length) return null;
        used.push(memKey(p));
        return { clip: p.clip, comp: p.comp, prop: p.prop, remove: remove, keys: [] };
      }).filter(Boolean);
      if (!jobs.length) return status('Os clips selecionados não têm curva aplicada por aqui.', 'err');
      status('Tirando a curva', 'work');
      var res = await VE.call('vk_apply', jobs);
      if (!res.ok) throw new Error(res.error);
      used.forEach(function (k) { delete mem[k]; });
      VE.saveJSON(MEM_FILE, mem);
      status('Curva tirada de ' + res.done + (res.done > 1 ? ' animações.' : ' animação.'), 'ok');
      await read(true);
    } catch (e) { status(e.message, 'err'); } finally { busy = false; VE.releaseFocus(); }
  }

  function init(u) {
    ui = u; r = u.r;
    var dir = DEMO ? '' : VE.dataDir('VE_HUB');
    PREFS_FILE = DEMO ? '' : path.join(dir, 'curves.json');
    MEM_FILE = DEMO ? '' : path.join(dir, 'curves-keys.json');
    prefs = Object.assign({ preset: 'suave', saved: [] }, DEMO ? {} : VE.loadJSON(PREFS_FILE, {}));
    if (!prefs.points) {
      var b = prefs.bezier || [0.42, 0, 0.58, 1];
      prefs.points = bez(b[0], b[1], b[2], b[3]);
      delete prefs.bezier;
    }
    chips();
    r('presets').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) { prefs.saved.splice(Number(del.dataset.del), 1); prefs.preset = ''; save(); chips(); draw(); return; }
      var btn = e.target.closest('[data-p]'); if (!btn) return;
      var id = btn.dataset.p;
      var pts = id.indexOf('my') === 0 ? prefs.saved[Number(id.slice(2))].points
        : PRESETS.filter(function (p) { return p[0] === id; })[0][2];
      prefs.points = copy(pts); prefs.preset = id; sel = 0;
      save(); draw();
    });
    var cv = r('cv');
    cv.addEventListener('mousedown', down);
    r('view').addEventListener('click', function (e) {
      var b = e.target.closest('[data-v]'); if (!b) return;
      prefs.view = b.dataset.v; save(); draw();
    });
    cv.addEventListener('dblclick', removePoint);
    r('keep').addEventListener('click', async function () {
      var name = await VE.askName('Salvar curva', 'Minha curva ' + (prefs.saved.length + 1), '');
      if (!name) return;
      prefs.saved.push({ name: name, points: copy(prefs.points) });
      prefs.preset = 'my' + (prefs.saved.length - 1);
      save(); chips(); draw();
      status('Curva salva: ' + name, 'ok');
    });
    r('reset').addEventListener('click', function () {
      prefs.points = copy(PRESETS[1][2]); prefs.preset = 'suave'; sel = 0; save(); draw();
    });
    r('read').addEventListener('click', function () { read(); });
    r('apply').addEventListener('click', apply);
    r('remove').addEventListener('click', removeCurve);
    draw();
  }

  VE.tab({ id: 'curves', label: 'CURVAS', html: HTML, init: init, show: function () { read(true); } });
})();
