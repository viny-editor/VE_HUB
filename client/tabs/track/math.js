/* Contas da aba TRACK: do rastreio (no vídeo original) para os valores do Motion (na sequência).
 *
 * Um "Motion num quadro" é {pos:[x,y], high, wide, rot, anchor:[x,y]}: posição em fração do quadro
 * da sequência, escala em %, rotação em graus (horária) e âncora em fração do vídeo original.
 * O rastreio é {lo, hi, ref, frames}: frames[k] = {c:[x,y] em pixels do original, a: radianos,
 * s: tamanho} para lo <= k <= hi, contado em quadros da sequência desde o começo do clipe.
 * c é o ponto seguido; p (ver place) é onde está o que o rastreador olha, que pode ser outro
 * detalhe depois de uma correção.
 */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180;

  function turn(v, a) {
    var c = Math.cos(a), s = Math.sin(a);
    return [c * v[0] - s * v[1], s * v[0] + c * v[1]];
  }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
  function clampFrame(t, k) { return Math.min(t.hi, Math.max(t.lo, k)); }
  function size(m) { return Math.sqrt(Math.abs(m.high * m.wide)); }

  // onde o pixel `p` do original aparece na sequência
  function toSeq(m, p, dim) {
    var d = sub(p, [m.anchor[0] * dim.srcW, m.anchor[1] * dim.srcH]);
    d = turn([d[0] * m.wide / 100, d[1] * m.high / 100], m.rot * RAD);
    return add([m.pos[0] * dim.W, m.pos[1] * dim.H], d);
  }
  // o contrário
  function toSource(m, q, dim) {
    var d = turn(sub(q, [m.pos[0] * dim.W, m.pos[1] * dim.H]), -m.rot * RAD);
    return [d[0] * 100 / m.wide + m.anchor[0] * dim.srcW, d[1] * 100 / m.high + m.anchor[1] * dim.srcH];
  }

  // o ponto rastreado na sequência, quadro a quadro, contra o quadro de referência.
  // shown(k): o Motion que desenha o clipe rastreado no quadro k
  function path(t, shown, dim) {
    var r = shown(t.ref), base = t.frames[t.ref], out = {};
    for (var k = t.lo; k <= t.hi; k++) {
      var m = shown(k), f = t.frames[k];
      out[k] = { q: toSeq(m, f.c, dim), turn: (f.a - base.a) / RAD + m.rot - r.rot, k: f.s / base.s * size(m) / size(r) };
    }
    return out;
  }

  // um clipe que segue: mantém o lugar dele em relação ao ponto e faz o mesmo movimento.
  // own: os Motion próprios do clipe, um por quadro dele; off: quadro do rastreado onde ele começa
  function follow(t, shown, own, off, use, dim) {
    var P = path(t, shown, dim), ref = P[t.ref];
    return own.map(function (m, j) {
      var x = P[clampFrame(t, off + j)];
      var g = use.scale ? x.k : 1, d = use.rotation ? x.turn : 0;
      var at = [m.pos[0] * dim.W, m.pos[1] * dim.H];
      if (use.position) {
        var from = turn(sub(at, ref.q), d * RAD);
        at = add(x.q, [from[0] * g, from[1] * g]);
      }
      return { pos: [at[0] / dim.W, at[1] / dim.H], high: m.high * g, wide: m.wide * g, rot: m.rot + d };
    });
  }

  // o clipe vazio: fica em cima do ponto, com o mesmo giro e tamanho
  function nul(t, shown, use, dim) {
    var P = path(t, shown, dim), ref = P[t.ref], out = [];
    for (var k = t.lo; k <= t.hi; k++) {
      var x = P[k], q = use.position ? x.q : ref.q, g = use.scale ? x.k : 1;
      out.push({ pos: [q[0] / dim.W, q[1] / dim.H], high: 100 * g, wide: 100 * g, rot: use.rotation ? x.turn : 0 });
    }
    return out;
  }

  // média com peso em sino; nas pontas espelha o caminho, para o começo e o fim não serem puxados
  function smooth(values, sigma) {
    var n = values.length, r = Math.min(Math.ceil(sigma * 3), n - 1);
    return values.map(function (v, i) {
      var sum = 0, total = 0;
      for (var d = -r; d <= r; d++) {
        var j = i + d, w = Math.exp(-d * d / (2 * sigma * sigma)), x;
        if (j < 0) x = 2 * values[0] - values[-j];
        else if (j >= n) x = 2 * values[n - 1] - values[2 * (n - 1) - j];
        else x = values[j];
        sum += w * x;
        total += w;
      }
      return sum / total;
    });
  }

  // o tamanho medido treme um pouco de um quadro para o outro, coisa que uma cena não faz: troca cada
  // valor pelo de uma parábola ajustada aos 9 quadros em volta (um zoom de verdade passa igual)
  function steady(values) {
    var n = values.length, wide = Math.min(9, n);
    if (wide < 5) return values.slice();
    return values.map(function (v, i) {
      var lo = Math.max(0, Math.min(n - wide, i - 4)), S = [0, 0, 0, 0, 0], T = [0, 0, 0];
      for (var j = lo; j < lo + wide; j++) {
        var x = j - i, p = 1;
        for (var e = 0; e < 5; e++) { S[e] += p; if (e < 3) T[e] += p * values[j]; p *= x; }
      }
      // o valor em x = 0 é o termo constante do ajuste (regra de Cramer)
      var det = function (a, b, c) {
        return a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
      };
      var r = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]];
      return det([T[0], r[0][1], r[0][2]], [T[1], r[1][1], r[1][2]], [T[2], r[2][1], r[2][2]]) / det(r[0], r[1], r[2]);
    });
  }
  function calm(t) {
    var sizes = [], frames = {}, k;
    for (k = t.lo; k <= t.hi; k++) sizes.push(t.frames[k].s);
    sizes = steady(sizes);
    for (k = t.lo; k <= t.hi; k++) frames[k] = { c: t.frames[k].c, a: t.frames[k].a, s: sizes[k - t.lo] };
    return { ref: t.ref, lo: t.lo, hi: t.hi, frames: frames };
  }

  // para onde o ponto deve ir em cada quadro: parado (travar) ou num caminho sem tremor (suavizar)
  function goal(t, sigma) {
    var out = {}, k;
    if (!sigma) {
      for (k = t.lo; k <= t.hi; k++) out[k] = t.frames[t.ref];
      return out;
    }
    var cols = [[], [], [], []];
    for (k = t.lo; k <= t.hi; k++) {
      var f = t.frames[k];
      cols[0].push(f.c[0]); cols[1].push(f.c[1]); cols[2].push(f.a); cols[3].push(f.s);
    }
    cols = cols.map(function (c) { return smooth(c, sigma); });
    for (k = t.lo; k <= t.hi; k++) out[k] = { c: [cols[0][k - t.lo], cols[1][k - t.lo]], a: cols[2][k - t.lo], s: cols[3][k - t.lo] };
    return out;
  }

  // o próprio clipe rastreado, mexido ao contrário do movimento da câmera (os ajustes dele ficam).
  // own: os Motion próprios, um por quadro do clipe; sigma em quadros (0 = travar)
  function stabilize(t, own, sigma, use, dim) {
    t = calm(t);
    var G = goal(t, sigma);
    return own.map(function (m, j) {
      var k = clampFrame(t, j), f = t.frames[k], to = G[k];
      var d = use.rotation ? to.a - f.a : 0, g = use.scale ? to.s / f.s : 1, aim = use.position ? to.c : f.c;
      var A = [m.anchor[0] * dim.srcW, m.anchor[1] * dim.srcH];
      var one = sub(aim, A), two = sub(A, f.c);
      one = turn([one[0] * m.wide / 100, one[1] * m.high / 100], m.rot * RAD);
      two = turn([two[0] * m.wide * g / 100, two[1] * m.high * g / 100], m.rot * RAD + d);
      var at = add(add([m.pos[0] * dim.W, m.pos[1] * dim.H], one), two);
      return { pos: [at[0] / dim.W, at[1] / dim.H], high: m.high * g, wide: m.wide * g, rot: m.rot + d / RAD, anchor: m.anchor };
    });
  }

  function corners(dim) { return [[0, 0], [dim.W, 0], [0, dim.H], [dim.W, dim.H]]; }
  // o quadro da sequência está todo coberto pelo vídeo?
  function covers(m, dim) {
    return corners(dim).every(function (q) {
      var p = toSource(m, q, dim);
      return p[0] >= -0.5 && p[1] >= -0.5 && p[0] <= dim.srcW + 0.5 && p[1] <= dim.srcH + 0.5;
    });
  }
  function zoomed(m, z, dim) {
    var c = [0.5, 0.5];
    return { pos: [c[0] + z * (m.pos[0] - c[0]), c[1] + z * (m.pos[1] - c[1])], high: m.high * z, wide: m.wide * z, rot: m.rot, anchor: m.anchor };
  }
  // o menor zoom, igual no clipe inteiro, que não deixa borda aparecer (no máximo 3×)
  function cover(list, dim) {
    var lo = 1, hi = 3;
    function all(z) { return list.every(function (m) { return covers(zoomed(m, z, dim), dim); }); }
    if (all(1)) return { z: 1, list: list, full: true };
    if (!all(hi)) lo = hi;
    for (var i = 0; i < 30 && lo < hi; i++) {
      var mid = (lo + hi) / 2;
      if (all(mid)) hi = mid; else lo = mid;
    }
    return { z: hi, list: list.map(function (m) { return zoomed(m, hi, dim); }), full: all(hi) };
  }

  // a resposta do ve-track ([x,y,giro,tamanho] em pixels reduzidos) virada no rastreio em quadros do clipe.
  // first: o quadro do clipe que é o primeiro da lista
  function fromEngine(out, first, sx, sy) {
    var t = { ref: first + out.ref, frames: {}, lo: first + out.ref, hi: first + out.ref };
    out.frames.forEach(function (f, i) {
      if (!f) return;
      var k = first + i;
      t.frames[k] = { c: [(f[0] + 0.5) * sx, (f[1] + 0.5) * sy], a: f[2], s: f[3] };
      t.lo = Math.min(t.lo, k);
      t.hi = Math.max(t.hi, k);
    });
    return t;
  }

  function middle(points) {
    return points.reduce(function (c, q) { return [c[0] + q[0] / points.length, c[1] + q[1] / points.length]; }, [0, 0]);
  }
  // guarda em cada quadro onde estão as marcas; `marks` são as do quadro de referência, em pixels
  function place(t, marks) {
    var base = t.frames[t.ref], C = middle(marks);
    for (var k = t.lo; k <= t.hi; k++) {
      var f = t.frames[k], g = f.s / base.s;
      f.p = marks.map(function (q) {
        var v = turn(sub(q, C), f.a - base.a);
        return add(f.c, [v[0] * g, v[1] * g]);
      });
    }
    return t;
  }
  // o retângulo reto com o centro e o tamanho dos quatro cantos (que podem estar girados)
  function box(p) {
    var c = middle(p), w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) / 2, h = Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1]) / 2;
    return [c[0] - w, c[1] - h, c[0] + w, c[1] + h];
  }

  // Refaz um lado do rastreio a partir de um quadro já rastreado (o fresh.ref) sem perder o outro.
  // way: 'f' dali para frente, 'b' dali para trás, 'fb' os dois. O movimento novo é aplicado ao mesmo
  // ponto que vinha sendo seguido: nada pula na emenda, mesmo que a marca nova esteja em outro detalhe
  function merge(old, fresh, way) {
    var g = fresh.ref, was = old.frames[g], base = fresh.frames[g], frames = {}, k;
    for (k = old.lo; k <= old.hi; k++)
      if ((way === 'f' && k < g) || (way === 'b' && k > g)) frames[k] = old.frames[k];
    for (k = fresh.lo; k <= fresh.hi; k++) {
      var f = fresh.frames[k], turned = f.a - base.a, grown = f.s / base.s;
      var v = turn(sub(was.c, base.c), turned);
      frames[k] = { c: add(f.c, [v[0] * grown, v[1] * grown]), a: was.a + turned, s: was.s * grown, p: f.p };
    }
    var keys = Object.keys(frames).map(Number);
    var lo = Math.min.apply(null, keys), hi = Math.max.apply(null, keys);
    // se o quadro de referência ficou de fora (perdeu antes de chegar nele), passa a ser o da correção
    return { ref: frames[old.ref] ? old.ref : g, lo: lo, hi: hi, frames: frames };
  }

  var api = { toSeq: toSeq, toSource: toSource, path: path, follow: follow, nul: nul, smooth: smooth, stabilize: stabilize,
    covers: covers, cover: cover, fromEngine: fromEngine, place: place, box: box, merge: merge };
  if (typeof module !== 'undefined' && module.exports && !root.VE) module.exports = api;
  else root.VETrack = api;
})(typeof window !== 'undefined' ? window : {});
