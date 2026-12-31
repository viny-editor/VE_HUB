/* Aba CURVAS — desenhe a curva de aceleração e aplique entre os keyframes dos clips selecionados.
 * A curva vira o ease bezier dos próprios keyframes (native.js + bin/VECurvas_*.bundle no Mac,
 * .dll no Windows), num único desfazer. Onde isso não dá (UXP, outra versão do Premiere, outro
 * tipo de parâmetro), como a API do Premiere não mexe nas alças, a curva é escrita quadro a quadro (keyframes lineares).
 * Os keyframes originais ficam guardados: dá para aplicar outra curva por cima.
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, path = VE.node.path;
  var ui, r, prefs, PREFS_FILE, MEM_FILE, busy = false, info = null, drag = null, sel = 0;
  var LIB = VE.WIN ? 'VECurvas_w16.dll' : 'VECurvas_37.bundle', UNDO = VE.WIN ? 'Ctrl+Z' : '⌘Z';
  var native = null;   // null: ainda não testou; depois, a promessa do teste

  var PAD = 0.24;   // folga acima e abaixo para curvas que passam do ponto
  var YMIN = -PAD * 1.8, YMAX = 1 + PAD * 1.8;

  // ---------- curvas prontas (todas viram pontos editáveis) ----------
  function bez(a, b, c, d) { return [{ x: 0, y: 0, ox: a, oy: b }, { x: 1, y: 1, ix: c, iy: d }]; }
  function fromFn(f, xs) {
    var e = 1e-5, pts = xs.map(function (x) { return { x: x, y: f(x) }; });
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1], h = b.x - a.x;
      // inclinação medida por dentro do trecho: nas pontas exatas a função pode ter um degrau
      var da = (f(a.x + 2 * e) - f(a.x + e)) / e, db = (f(b.x - e) - f(b.x - 2 * e)) / e;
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
      '<div class="row2 cv-go"><button class="btn red save" data-r="apply">Aplicar curva</button>' +
        '<button class="btn save" data-r="remove" title="Tirar curva — Deixa só os seus keyframes, com movimento linear">Tirar curva</button></div>' +
      '<div class="row2" data-r="graphrow" hidden><button class="btn save" data-r="graph" title="Gráfico — Mostra a curva do trecho sobre o Effect Controls, para arrastar as alças ali">Gráfico no Effect Controls</button></div>' +
      '<div data-r="graphs" hidden style="display:flex;gap:14px;align-items:center;justify-content:center;font-size:11px" ' +
        'title="O que aparece no gráfico do Effect Controls"><span class="cv-val">No gráfico:</span>' +
        '<span class="check" data-g="graphValue"><i></i>Value graph</span><span class="check" data-g="graphSpeed"><i></i>Speed graph</span></div>' +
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
  // na velocidade a alça anda metade da influência, como no After Effects: 100% é o meio do trecho,
  // e nenhum lado passa para o outro
  function handlePos(p, side) { return speedView() ? [(p.x + p[side + 'x']) / 2, slope(p, side)] : [p[side + 'x'], p[side + 'y']]; }
  function pointPos(p) {
    if (!speedView()) return [p.x, p.y];
    // as pontas só têm um lado: sem isto a conta dava NaN e o braço delas não era desenhado
    var sides = ['i', 'o'].filter(function (s) { return p[s + 'x'] !== undefined; });
    return [p.x, sides.reduce(function (sum, s) { return sum + slope(p, s); }, 0) / sides.length];
  }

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

    var arms = handles().map(function (h) { return { side: h.side, i: h.i, from: XY.apply(null, pointPos(P[h.i])), to: XY.apply(null, h.at) }; });
    arms.forEach(function (a) {
      // saída de um ponto em branco, chegada em rosa; os dois braços de um trecho que se cruzam na
      // mesma altura ficam lado a lado, para os dois aparecerem de ponta a ponta
      var other = arms.filter(function (b) { return b.side !== a.side && b.i === a.i + (a.side === 'o' ? 1 : -1); })[0];
      var out = a.side === 'o', first = out ? a : other, last = out ? other : a;
      var beside = other && first.to[0] > last.to[0] && Math.abs(first.to[1] - last.to[1]) < 6 ? (out ? -3 : 3) : 0;
      g.strokeStyle = g.fillStyle = out ? '#e8eeff' : '#e58fd2'; g.lineWidth = 3;
      line(g, [a.from[0], a.from[1] + beside], [a.to[0], a.to[1] + beside]);
      g.beginPath(); g.arc(a.to[0], a.to[1], 11, 0, 7); g.fill();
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
    else if (best) drag = { i: best.i, side: best.side, at: px };
    else if (u[0] > 0.02 && u[0] < 0.98) {
      sel = speedView() ? splitPoint(u[0]) : addPoint(u);
      drag = { i: sel, side: 'p', fresh: speedView() };
      prefs.preset = '';
    } else return;
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    draw();
  }

  // as duas alças do trecho no meio, uma sobre a outra: o lado para onde ele puxa diz qual é
  function sideOf(px) {
    var out = drag.side === 'o', dx = px[0] - drag.at[0];
    if (!dx) return;
    drag.at = null;
    if (!speedView() || (dx > 0) !== out) return;
    var hs = handles(), mine = hs.filter(function (h) { return h.i === drag.i && h.side === drag.side; })[0];
    var twin = hs.filter(function (h) { return h.i === drag.i + (out ? 1 : -1) && h.side !== drag.side; })[0];
    if (mine && twin && near(twin.at, XY(mine.at[0], mine.at[1])) < 6) drag = { i: twin.i, side: twin.side };
  }

  function move(e) {
    if (!drag) return;
    if (drag.at) sideOf(pointer(e));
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
      // horizontal: influência (a alça mostra metade dela); vertical: velocidade
      var gap = drag.side === 'o' ? P[drag.i + 1].x - p.x : p.x - P[drag.i - 1].x;
      var len = clamp(2 * (drag.side === 'o' ? x - p.x : p.x - x), 0.02 * gap, gap);
      if (Math.abs(XY(0, y)[1] - XY(0, 0)[1]) < 12 && !e.metaKey && !e.ctrlKey) y = 0;   // gruda no zero, como no gráfico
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
      // para cada guardado, só o mais perto: a curva pode ter criado outro a menos de 2 ms dele
      var near = saved.map(function (t) { return p.keys.reduce(function (a, k) { return Math.abs(k.t - t) < Math.abs(a.t - t) ? k : a; }); });
      return p.keys.filter(function (k) { return near.indexOf(k) >= 0; });
    }
    var ready = PRESETS.map(function (c) { return c[2]; }).concat(prefs.saved.map(function (c) { return c.points; }));
    return VECurvasNative.strip(p.keys, ready);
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

  // a biblioteca existe só para o painel CEP; testa uma vez por sessão do painel
  function libFile() { return path.join(VE.EXT_DIR, 'bin', LIB); }
  VE.nativeLib = libFile;                    // a mesma biblioteca marca o tracker no Program Monitor
  function canNative() { return !DEMO && !window.VE_UXP && VE.node.fs.existsSync(libFile()); }
  // quem perguntar antes da resposta espera a mesma (e não cai no quadro a quadro por engano)
  function hasNative() {
    if (!native) native = !canNative() ? Promise.resolve(false) : VE.call('vk_native_check', libFile()).then(function (res) {
      if (!res.ok) console.warn('curva nativa indisponível:', res.error);
      return !!res.ok;
    });
    return native;
  }

  // grava o ease nos keyframes; devolve false quando é preciso escrever quadro a quadro
  async function applyNative(chosen, mem) {
    if (!(await hasNative())) return false;
    var total = 0;
    var jobs = chosen.map(function (p) {
      var orig = originals(p, mem), made = VECurvasNative.apply(p.keys, orig, prefs.points);
      if (!made) return null;
      mem[memKey(p)] = orig.map(function (k) { return k.t; });
      total += made.plan.split('\n').length;
      return { clip: p.clip, comp: p.comp, prop: p.prop, plan: made.plan };
    });
    if (jobs.indexOf(null) >= 0 || total > 2000) return false;
    status('Aplicando a curva', 'work');
    var res = await VE.call('vk_native', libFile(), 'Curva VE_HUB', jobs);
    if (!res.ok) { console.warn('curva nativa falhou:', res.error); return false; }
    VE.saveJSON(MEM_FILE, mem);
    status('Curva aplicada em ' + res.done + (res.done > 1 ? ' animações' : ' animação') + '. ' + UNDO + ' desfaz.', 'ok');
    return true;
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
      if (!DEMO && await applyNative(chosen, mem)) return await read(true);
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
      status('Curva aplicada quadro a quadro em ' + res.done + (res.done > 1 ? ' animações.' : ' animação.'), 'ok');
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
      var marked = info.props.filter(function (p, i) { var c = r('props').querySelector('[data-i="' + i + '"]'); return c && c.checked && mem[memKey(p)]; });
      if (marked.length && await hasNative() && marked.every(function (p) { return p.keys.every(function (k) { return VECurvasNative.supported(k.v); }); })) {
        status('Tirando a curva', 'work');
        var out = await VE.call('vk_native', libFile(), 'Tirar curva VE_HUB', marked.map(function (p) {
          return { clip: p.clip, comp: p.comp, prop: p.prop, plan: VECurvasNative.remove(p.keys, originals(p, mem)) };
        }));
        if (out.ok) {
          marked.forEach(function (p) { delete mem[memKey(p)]; });
          VE.saveJSON(MEM_FILE, mem);
          status('Curva tirada de ' + out.done + (out.done > 1 ? ' animações' : ' animação') + '. ' + UNDO + ' desfaz.', 'ok');
          return await read(true);
        }
        console.warn('curva nativa falhou:', out.error);
      }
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

  // ---------- gráfico sobre o Effect Controls ----------
  // Modo direto: a biblioteca lê, desenha e grava sozinha (native.mm), e o painel só abre e fecha.
  // Numa versão do Premiere que ela não reconheça, vale o modo antigo: os dados e a gravação
  // ficam aqui e a biblioteca só desenha (overlay.mm).
  var graph = { on: false, direct: false, timer: 0, prop: 0, model: null, last: 0, note: '', noteUntil: 0 };

  function graphDirect(cmd, arg) { return VE.call('vk_curves', libFile(), cmd, arg || ''); }
  // o gráfico também abre e fecha pelo botão dele e pelo × : o texto daqui acompanha
  async function graphSync() {
    if (!graph.direct || !r('graph').offsetParent) return;
    var res = await graphDirect('graph');
    if (res.ok && (res.r === '1') !== graph.on) { graph.on = res.r === '1'; graphButton(); }
  }
  // falso quando o modo direto não serve nesta versão do Premiere
  async function graphToggleDirect() {
    var started = await graphDirect('start');
    if (!started.ok || started.r !== 'ok') return false;
    var now = await graphDirect('graph');
    if (!now.ok || (now.r !== '0' && now.r !== '1')) return false;
    var want = now.r === '1' ? '0' : '1';
    var set = await graphDirect('graph', want);
    var state = await graphDirect('status');
    if (want === '1' && state.ok && /falha=[^|]*(diferente do esperado|suportada)/.test(state.r)) {
      await graphDirect('stop');
      return false;
    }
    graph.direct = true;
    graph.on = set.ok && set.r === '1';
    graphButton();
    status(graph.on ? 'Gráfico ligado. O botão ao lado do funil do Effect Controls também abre e fecha.' : 'Gráfico fechado.', 'ok');
    return true;
  }
  // curvas salvas pelo gráfico (ou opções trocadas nele) aparecem aqui sem reabrir o painel
  // (statSync e não watchFile: a janela separada não tem watchFile)
  function watchPrefs() {
    if (DEMO) return;
    var seen = 0;
    setInterval(function () {
      if (!r('graph').offsetParent) return;
      var at, changed = false;
      try { at = +VE.node.fs.statSync(PREFS_FILE).mtimeMs; } catch (e) { return; }
      if (at === seen) return;
      seen = at;
      var disk = VE.loadJSON(PREFS_FILE, null);
      if (!disk) return;
      ['saved', 'preset', 'graphValue', 'graphSpeed'].forEach(function (k) {
        if (disk[k] === undefined || JSON.stringify(disk[k]) === JSON.stringify(prefs[k])) return;
        prefs[k] = disk[k];
        changed = true;
      });
      if (changed) { chips(); draw(); graphShown(); }
    }, 1000);
  }

  function graphCmd(cmd, arg) { return VE.call('vk_overlay', libFile(), cmd, arg || ''); }
  function graphButton() { r('graph').textContent = graph.on ? 'Fechar o gráfico' : 'Gráfico no Effect Controls'; }
  function graphSay(text) { graph.note = VE.t(text); graph.noteUntil = Date.now() + 3500; }

  // value e speed graph: cada um liga e desliga; um deles sempre fica
  function graphShown() {
    r('graphs').querySelectorAll('[data-g]').forEach(function (b) { b.classList.toggle('on', prefs[b.dataset.g] !== false); });
  }
  function graphShowToggle(name) {
    var other = name === 'graphValue' ? 'graphSpeed' : 'graphValue';
    prefs[name] = prefs[name] === false;
    if (prefs[name] === false) prefs[other] = true;
    save(); graphShown();
    graph.last = 0;                         // o gráfico aberto muda na próxima volta
  }

  // nome curto de cada animação (com o do efeito quando dois repetem)
  function graphNames(props) {
    var short = props.map(function (p) { return p.name.split(' › ').pop(); });
    return short.map(function (s, i) {
      return (short.indexOf(s) === short.lastIndexOf(s) ? s : props[i].name).replace(/[\t\n]/g, ' ');
    });
  }

  // Posição: o gráfico mostra o quanto já andou pelo caminho (px na Posição, % nos outros pontos).
  // Devolve o valor de cada keyframe e o fator que leva a velocidade do Premiere à unidade do gráfico.
  function graphUnits(res, p, data) {
    if (!res.point) return { unit: '', v: res.keys.map(function (k) { return k[0]; }), sIn: res.keys.map(function () { return 1; }), sOut: res.keys.map(function () { return 1; }) };
    var px = /Position|Posição/.test(p.name), W = data.width, H = data.height, v = [0], ratio = [];
    for (var i = 0; i < res.keys.length - 1; i++) {
      var dx = res.keys[i + 1][0] - res.keys[i][0], dy = res.keys[i + 1][1] - res.keys[i][1], chord = Math.hypot(dx, dy);
      ratio.push(!px ? 100 : chord > 1e-9 ? Math.hypot(dx * W, dy * H) / chord : W);
      v.push(v[i] + chord * res.keys[i][7] * ratio[i]);
    }
    return {
      unit: px ? 'px' : '%', v: v,
      sIn: res.keys.map(function (k, i) { return ratio[Math.max(0, i - 1)]; }),
      sOut: res.keys.map(function (k, i) { return ratio[Math.min(ratio.length - 1, i)]; })
    };
  }

  async function graphRefresh() {
    var data = await VE.call('vk_info');
    if (!graph.on) return;
    graph.model = null;
    if (!data.ok || !data.props.length) return graphCmd('show', 'm ' + VE.t(data.ok ? 'Selecione um clip com 2 ou mais keyframes.' : data.error));
    var n = data.props.length;
    graph.prop = ((graph.prop % n) + n) % n;
    var p = data.props[graph.prop];
    var out = ['n ' + graphNames(data.props).join('\t'), 'a ' + graph.prop, 'i ' + p.clip + '|' + p.comp + '|' + p.prop];
    if (!VECurvasNative.supported(p.keys[0].v)) return graphCmd('show', out.concat('m ' + VE.t('Este tipo de parâmetro não tem gráfico.')).join('\n'));
    var res = await VE.call('vk_keys', libFile(), { clip: p.clip, comp: p.comp, prop: p.prop, ticks: p.keys.map(function (k) { return k.ticks; }) });
    if (!graph.on) return;
    if (!res.ok) return graphCmd('show', out.concat('m ' + res.error).join('\n'));
    var units = graphUnits(res, p, data);
    graph.model = { clip: p.clip, comp: p.comp, prop: p.prop, ticks: p.keys.map(function (k) { return k.ticks; }), sIn: units.sIn, sOut: units.sOut };
    out.push('f ' + data.fps + ' ' + p.offset, 'u ' + p.now, 'b ' + (res.point ? 1 : 0));
    out.push('g ' + (prefs.graphValue === false ? 0 : 1) + ' ' + (prefs.graphSpeed === false ? 0 : 1));
    if (units.unit) out.push('d ' + units.unit);
    if (graph.note && Date.now() < graph.noteUntil) out.push('q ' + graph.note);
    res.keys.forEach(function (k, i) {
      out.push(['k', p.keys[i].t, units.v[i], k[2], k[3] * units.sIn[i], k[4], k[5] * units.sOut[i], k[6]].join(' '));
    });
    prefs.saved.forEach(function (c, i) {
      var q = c.points;
      if (q.length === 2) out.push(['s', i, q[0].ox, q[0].oy, q[1].ix, q[1].iy, String(c.name).replace(/[\r\n]/g, ' ')].join(' '));
    });
    return graphCmd('show', out.join('\n'));
  }

  // uma ação do gráfico = uma gravação = um passo de desfazer
  async function graphWrite(e) {
    var m = graph.model;
    if (!m) return;
    var lines = [];
    if (e[0] === 'w') {
      for (var i = 1; i + 4 < e.length; i += 5) {
        var k = Number(e[i]), iv = e[i + 1], ii = e[i + 2], ov = e[i + 3], oi = e[i + 4];
        lines.push(['U', m.ticks[k], '-', '-', ii, iv === '-' ? '-' : Number(iv) / m.sIn[k], oi, ov === '-' ? '-' : Number(ov) / m.sOut[k]].join(' '));
      }
    } else lines = e.slice(1).map(function (k) { return e[0] + ' ' + m.ticks[Number(k)]; });
    var res = await VE.call('vk_native', libFile(), 'Curva VE_HUB', [{ clip: m.clip, comp: m.comp, prop: m.prop, plan: lines.join('\n') }]);
    if (!res.ok) { graphSay(res.error); status(res.error, 'err'); }
  }

  function graphKeep(c) {
    var name = 'Gráfico ' + (prefs.saved.length + 1);
    prefs.saved.push({ name: name, points: bez(c[0], c[1], c[2], c[3]) });
    save(); chips(); draw();
    graphSay('Curva salva: ' + name);
  }

  // ---------- exportar, importar e apagar curvas salvas (botão direito nas miniaturas) ----------
  // Só os campos de uma curva válida; qualquer outra coisa no arquivo fica de fora.
  function cleanCurve(c) {
    if (!c || typeof c.name !== 'string' || !c.name.trim() || !Array.isArray(c.points) || c.points.length < 2 || c.points.length > 60) return null;
    var last = c.points.length - 1, points = [];
    for (var i = 0; i <= last; i++) {
      var p = c.points[i], keys = ['x', 'y'].concat(i ? ['ix', 'iy'] : [], i < last ? ['ox', 'oy'] : []), q = {};
      if (!p || !keys.every(function (k) { return Number.isFinite(p[k]); }) || (i && p.x <= c.points[i - 1].x)) return null;
      keys.forEach(function (k) { q[k] = p[k]; });
      if (p.smooth) q.smooth = true;
      points.push(q);
    }
    if (points[0].x !== 0 || points[last].x !== 1) return null;
    return { name: c.name.replace(/\s+/g, ' ').trim().slice(0, 40), points: points };
  }
  function shape(points) {
    return JSON.stringify(points.map(function (p) {
      return [p.x, p.y, p.ix, p.iy, p.ox, p.oy].map(function (v) { return v === undefined ? '' : Math.round(v * 1e4) / 1e4; });
    }));
  }

  async function graphExport() {
    if (!prefs.saved.length) return graphSay('Nenhuma curva salva para exportar.');
    await graphCmd('hide');                  // a janela do gráfico não fica por cima da de salvar
    var file = await VE.pick({ save: true, title: 'Exportar curvas', start: path.join(VE.HOME, 'Desktop'), types: ['vecurves'], name: 'curvas.vecurves' });
    if (!file) return;
    if (!/\.vecurves$/i.test(file)) file += '.vecurves';
    VE.saveJSON(file, { app: 'VE_HUB', kind: 'curves', version: 1, curves: prefs.saved });
    graphSay(prefs.saved.length + ' curva(s) exportada(s).');
    status('Curvas exportadas para ' + file, 'ok');
  }

  // só acrescenta: nada do que já está salvo é trocado
  async function graphImport() {
    await graphCmd('hide');
    var file = await VE.pick({ title: 'Importar curvas', start: path.join(VE.HOME, 'Desktop'), types: ['vecurves', 'json'] });
    if (!file) return;
    var data = VE.loadJSON(file, null);
    if (!data || data.kind !== 'curves' || !Array.isArray(data.curves)) return graphSay('Esse arquivo não é de curvas do VE_HUB.');
    var have = prefs.saved.map(function (c) { return shape(c.points); }), names = prefs.saved.map(function (c) { return c.name; });
    var added = 0, repeated = 0, bad = 0;
    data.curves.forEach(function (raw) {
      var c = cleanCurve(raw);
      if (!c) return bad++;
      var key = shape(c.points);
      if (have.indexOf(key) >= 0) return repeated++;
      for (var n = 2, name = c.name; names.indexOf(name) >= 0; n++) name = c.name + ' ' + n;
      c.name = name;
      have.push(key); names.push(name); prefs.saved.push(c); added++;
    });
    if (added) { save(); chips(); draw(); }
    graphSay(added + ' curva(s) importada(s)' + (repeated ? ', ' + repeated + ' já existia(m)' : '') + (bad ? ', ' + bad + ' inválida(s)' : '') + '.');
  }

  function graphDelete(i) {
    if (!prefs.saved[i]) return;
    var gone = prefs.saved.splice(i, 1)[0];
    prefs.preset = '';
    save(); chips(); draw();
    graphSay('Curva apagada: ' + gone.name);
  }

  async function graphLoop() {
    if (!graph.on) return;
    try {
      var res = await graphCmd('poll');
      var events = res.ok && res.r ? res.r.split('\n').filter(Boolean) : [];
      for (var i = 0; i < events.length; i++) {
        var e = events[i].split(' ');
        if (e[0] === 'x') return graphOff();
        if (e[0] === 'tab') graph.prop = Number(e[1]);
        else if (e[0] === 'save') graphKeep(e.slice(1).map(Number));
        else if (e[0] === 'export') await graphExport();
        else if (e[0] === 'import') await graphImport();
        else if (e[0] === 'del') graphDelete(Number(e[1]));
        else if (e[0] === 'w' || e[0] === 'L' || e[0] === 'H') await graphWrite(e);
      }
      if (!busy && (events.length || Date.now() - graph.last > 500)) { await graphRefresh(); graph.last = Date.now(); }
    } catch (err) { console.warn('gráfico:', err); }
    if (graph.on) graph.timer = setTimeout(graphLoop, 120);
  }

  function graphOff() {
    graph.on = false;
    clearTimeout(graph.timer);
    graphButton();
    return graphCmd('hide');
  }

  async function graphToggle() {
    if (graph.on && !graph.direct) return graphOff();
    if (!(await hasNative())) return status('O gráfico não funciona nesta versão do Premiere.', 'err');
    if (await graphToggleDirect()) return;
    if (VE.WIN) return status('O gráfico não funciona nesta versão do Premiere.', 'err');   // o modo antigo só existe no Mac
    graph.direct = false;
    graph.on = true;
    graph.last = 0;
    graphButton();
    status('Gráfico ligado. Ele aparece sobre o Effect Controls.', 'ok');
    graphLoop();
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
      var name = await VE.askName('Salvar curva', VE.t('Minha curva') + ' ' + (prefs.saved.length + 1), '');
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
    r('graph').addEventListener('click', function () { graphToggle(); VE.releaseFocus(); });
    r('graphs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-g]');
      if (b) { graphShowToggle(b.dataset.g); VE.releaseFocus(); }
    });
    graphShown();
    // a linha do gráfico aparece já: enquanto o Premiere não responde, o botão fica apagado dizendo por quê
    var answered = false;
    if (canNative()) {
      r('graphrow').hidden = false;
      r('graph').disabled = true;
      VE.onSlow(function (slow) { if (!answered) r('graph').textContent = slow ? 'Gráfico: esperando o Premiere responder' : 'Gráfico no Effect Controls'; });
    }
    hasNative().then(async function (yes) {
      answered = true;
      r('graph').disabled = false;
      graphButton();
      r('graphrow').hidden = r('graphs').hidden = !yes;
      if (!yes) return;
      var started = await graphDirect('start');          // o serviço já liga na abertura; aqui é só garantia
      if (!started.ok || started.r !== 'ok') return;
      graph.direct = true;
      setInterval(graphSync, 1000);
    });
    window.addEventListener('beforeunload', function () { if (graph.on && !graph.direct) graphOff(); });
    watchPrefs();
    draw();
  }

  VE.tab({ id: 'curves', label: 'CURVAS', html: HTML, init: init, show: function () { read(true); } });
})();
