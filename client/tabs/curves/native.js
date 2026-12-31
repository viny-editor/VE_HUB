/* Curva nativa (Mac): transforma o desenho da aba CURVAS em ease bezier dos keyframes do Premiere.
 * Cada trecho da curva vira as alças de dois keyframes; pontos no meio da curva viram keyframes.
 * Aqui só se monta o plano; quem grava é a biblioteca bin/VECurvas_*.bundle (veja host.jsx: vk_native).
 */
(function (root) {
  'use strict';
  var TPS = 254016000000;   // ticks por segundo do Premiere

  var STRAIGHT = [{ x: 0, y: 0, ox: 1 / 3, oy: 1 / 3 }, { x: 1, y: 1, ix: 2 / 3, iy: 2 / 3 }];

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function isArr(v) { return Array.isArray(v); }
  function supported(v) { return typeof v === 'number' || (isArr(v) && v.length === 2); }

  // Posição: entre dois keyframes o Premiere só anda para a frente no caminho. Onde a curva
  // vira (passa do ponto, quica), ela é cortada ali, sem mudar o desenho, e ganha um keyframe.
  // um desvio de até 3% é da mão ao puxar a alça: fica reto, senão nasceria um keyframe colado na ponta
  function steady(points) {
    if (points.length !== 2) return points;           // Quicar e Elástico têm saltos pequenos de propósito
    var q = points.map(function (p) { return { x: p.x, y: p.y, ix: p.ix, iy: p.iy, ox: p.ox, oy: p.oy }; });
    for (var i = 0; i < q.length - 1; i++) {
      var a = q[i], b = q[i + 1], lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
      if (Math.min(a.oy, b.iy) < lo - 0.03 || Math.max(a.oy, b.iy) > hi + 0.03) continue;
      a.oy = clamp(a.oy, lo, hi);
      b.iy = clamp(b.iy, lo, hi);
    }
    return q;
  }
  function turns(points) {
    points = steady(points);
    var out = [points[0]];
    for (var i = 0; i < points.length - 1; i++) {
      var a = out[out.length - 1], b = points[i + 1];
      var x = [a.x, a.ox, b.ix, b.x], y = [a.y, a.oy, b.iy, b.y];
      var d0 = y[1] - y[0], d1 = y[2] - y[1], d2 = y[3] - y[2];
      var roots = solve(d0 - 2 * d1 + d2, 2 * (d1 - d0), d0), done = 0;
      var start = { x: a.x, y: a.y, ix: a.ix, iy: a.iy };
      for (var r = 0; r < roots.length; r++) {
        var t = (roots[r] - done) / (1 - done);
        done = roots[r];
        var cx = cut(x, t), cy = cut(y, t);
        start.ox = cx[0][1]; start.oy = cy[0][1];
        out[out.length - 1] = start;
        start = { x: cx[0][3], y: cy[0][3], ix: cx[0][2], iy: cy[0][2] };
        out.push(start);
        x = cx[1]; y = cy[1];
      }
      start.ox = x[1]; start.oy = y[1];
      out[out.length - 1] = start;
      out.push({ x: b.x, y: b.y, ix: x[2], iy: y[2], ox: b.ox, oy: b.oy });
    }
    return out;
  }
  function solve(a, b, c) {
    var r = [];
    if (Math.abs(a) < 1e-9) { if (Math.abs(b) > 1e-9) r = [-c / b]; }
    else {
      var q = b * b - 4 * a * c;
      if (q > 0) r = [(-b - Math.sqrt(q)) / (2 * a), (-b + Math.sqrt(q)) / (2 * a)];
    }
    return r.filter(function (t) { return t > 0.002 && t < 0.998; }).sort(function (m, n) { return m - n; });
  }
  // divide um trecho bezier (4 valores) no parâmetro t
  function cut(p, t) {
    function mix(u, v) { return u + (v - u) * t; }
    var q0 = mix(p[0], p[1]), q1 = mix(p[1], p[2]), q2 = mix(p[2], p[3]);
    var r0 = mix(q0, q1), r1 = mix(q1, q2), m = mix(r0, r1);
    return [[p[0], q0, r0, m], [m, r1, q2, p[3]]];
  }

  function num(v) { return v === null || v === undefined ? '-' : String(v); }
  function line(kind, t, from, v, inn, out) {
    var head = kind + ' ' + t + (kind === 'A' ? ' ' + from : '');
    var v0 = v === null ? null : isArr(v) ? v[0] : v, v1 = v !== null && isArr(v) ? v[1] : null;
    return [head, num(v0), num(v1), num(inn && inn[0]), num(inn && inn[1]), num(out && out[0]), num(out && out[1])].join(' ');
  }

  /* keys: todos os keyframes do parâmetro [{ticks, v}]; orig: os do usuário (subconjunto de keys);
   * points: curva [{x, y, ix, iy, ox, oy}] de (0,0) a (1,1). Devolve { plan, added, removed }.
   * Os keyframes do meio ficam no instante exato da curva (pode cair entre dois quadros): presos ao
   * quadro, a curva Elástico saía até 9,7% do desenho. */
  function apply(keys, orig, points) {
    if (!keys.every(function (k) { return supported(k.v); })) return null;
    var existing = {}, mine = {}, map = {}, order = [], paths = [];
    keys.forEach(function (k) { existing[Number(k.ticks)] = true; });
    function at(t) {
      if (!map[t]) { map[t] = { kind: existing[t] ? 'U' : 'A', t: t, from: null, v: null, inn: null, out: null, flat: {} }; order.push(t); }
      return map[t];
    }
    orig.forEach(function (k) { mine[Number(k.ticks)] = true; at(Number(k.ticks)); });

    for (var s = 0; s < orig.length - 1; s++) {
      var a = orig[s], b = orig[s + 1], a0 = Number(a.ticks), D = Number(b.ticks) - a0;
      var spatial = isArr(a.v), curve = spatial ? turns(points) : points;
      if (curve.length > 2 && D < 0.08 * TPS) curve = STRAIGHT;     // em até 2 quadros não cabe quique
      var rel = curve.map(function (p) { return Math.round(p.x * D); });
      var delta = spatial ? Math.hypot(b.v[0] - a.v[0], b.v[1] - a.v[1]) : b.v - a.v;
      if (spatial) {
        // com keyframes no meio (novos ou que vão sair) o caminho é reto; senão vale o caminho do usuário
        var between = keys.some(function (k) { return Number(k.ticks) > a0 && Number(k.ticks) < a0 + D; });
        if (curve.length > 2 || between) { at(a0).flat.out = true; at(a0 + D).flat.in = true; }
        else paths.push('S ' + a0 + ' ' + (a0 + D));
      }
      for (var i = 0; i < curve.length - 1; i++) {
        var A = curve[i], B = curve[i + 1], way = spatial && B.y < A.y ? -delta : delta, h = Math.max(B.x - A.x, 1e-6), sec = (rel[i + 1] - rel[i]) / TPS;
        var outInf = clamp((A.ox - A.x) / h, 0.001, 1), inInf = clamp((B.x - B.ix) / h, 0.001, 1);
        at(a0 + rel[i]).out = [outInf, (A.oy - A.y) * way / (outInf * sec)];
        at(a0 + rel[i + 1]).inn = [inInf, (B.y - B.iy) * way / (inInf * sec)];
        if (i) {
          var m = at(a0 + rel[i]);
          m.from = a0;
          m.v = isArr(a.v) ? [a.v[0] + (b.v[0] - a.v[0]) * A.y, a.v[1] + (b.v[1] - a.v[1]) * A.y] : a.v + (b.v - a.v) * A.y;
        }
      }
    }

    var drop = Object.keys(existing).map(Number).filter(function (t) { return !mine[t] && !map[t]; });
    var rank = { A: 0, U: 1 };
    order.sort(function (x, y) { return rank[map[x].kind] - rank[map[y].kind] || x - y; });
    var lines = paths.concat(drop.map(function (t) { return 'R ' + t; }), order.map(function (t) {
      var m = map[t];
      var flat = m.kind !== 'U' ? '' : m.flat.in && m.flat.out ? ' both' : m.flat.in ? ' in' : m.flat.out ? ' out' : '';
      return line(m.kind, m.t, m.from, m.v, m.inn, m.out) + flat;
    }));
    return { plan: lines.join('\n'), added: order.filter(function (t) { return map[t].kind === 'A'; }).length, removed: drop.length };
  }

  // tira os keyframes que a curva criou e devolve os do usuário ao movimento linear
  function remove(keys, orig) {
    var mine = {};
    orig.forEach(function (k) { mine[Number(k.ticks)] = true; });
    return keys.filter(function (k) { return !mine[Number(k.ticks)]; }).map(function (k) { return 'R ' + k.ticks; })
      .concat(orig.map(function (k) { return 'L ' + k.ticks; })).join('\n');
  }

  // sem registro do Hub (a curva veio do gráfico do Effect Controls): tira os keyframes que uma das
  // curvas prontas criou no meio, reconhecidos pelo tempo e pelo valor. keys: [{t (s), v}]
  function strip(keys, curves) {
    if (keys.length < 3 || !keys.every(function (k) { return supported(k.v); })) return keys;
    var spatial = isArr(keys[0].v), out = [keys[0]];
    var shapes = curves.map(function (c) { return spatial ? turns(c) : c; }).filter(function (c) { return c.length > 2; });
    function gap(k, a, b, y) {
      return spatial ? Math.hypot(k.v[0] - a.v[0] - (b.v[0] - a.v[0]) * y, k.v[1] - a.v[1] - (b.v[1] - a.v[1]) * y) : Math.abs(k.v - a.v - (b.v - a.v) * y);
    }
    for (var i = 0; i < keys.length - 1;) {
      var end = i + 1;
      shapes.forEach(function (c) {
        var e = i + c.length - 1, a = keys[i], b = keys[e];
        if (e <= end || !b) return;
        var slack = 0.002 * gap(b, a, b, 0) + 1e-6;
        for (var j = 1; j < c.length - 1; j++) {
          var k = keys[i + j];
          if (Math.abs(k.t - a.t - (b.t - a.t) * c[j].x) > 1e-4 || gap(k, a, b, c[j].y) > slack) return;
        }
        end = e;
      });
      out.push(keys[end]);
      i = end;
    }
    return out;
  }

  var api = { apply: apply, strip: strip, remove: remove, supported: supported, TPS: TPS };
  if (typeof module !== 'undefined' && module.exports && typeof window === 'undefined') module.exports = api;
  else root.VECurvasNative = api;
})(typeof window !== 'undefined' ? window : this);
