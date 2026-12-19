/* Desenho dos textos animados e do contador (canvas com fundo transparente). */
(function () {
  'use strict';
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function outCubic(u) { u = clamp(u); return 1 - Math.pow(1 - u, 3); }
  function outBack(u) { u = clamp(u); var c = 1.9; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); }
  function inBack(u) { u = clamp(u); var c = 1.9; return (c + 1) * u * u * u - c * u * u; }

  function format(n, o) {
    var parts = Math.abs(n).toFixed(o.decimals).split('.');
    if (o.sep) parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, o.sep);
    var dec = o.sep === ',' ? '.' : ',';
    return (n < 0 ? '-' : '') + o.prefix + parts.join(dec) + o.suffix;
  }

  function word(g, o, text, x, y, scale, alpha, dy) {
    if (alpha <= 0 || scale <= 0) return;
    g.save();
    g.globalAlpha = clamp(alpha);
    g.translate(x, y + dy);
    g.scale(scale, scale);
    if (o.shadow) { g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = o.px * 0.16 * o.k; g.shadowOffsetY = o.px * 0.07 * o.k; }
    if (o.stroke) {
      g.lineJoin = 'round'; g.strokeStyle = '#000'; g.lineWidth = o.px * 0.16;
      g.strokeText(text, 0, 0);
      g.shadowColor = 'transparent';
    }
    g.fillStyle = o.color;
    g.fillText(text, 0, 0);
    g.restore();
  }

  // quebra em linhas que cabem em 86% da largura
  function layout(g, text, maxW) {
    var lines = [], words = [], space = g.measureText(' ').width;
    text.split('\n').forEach(function (raw) {
      var line = [], w = 0;
      raw.split(/\s+/).filter(Boolean).forEach(function (t) {
        var tw = g.measureText(t).width;
        if (line.length && w + space + tw > maxW) { lines.push({ items: line, w: w }); line = []; w = 0; }
        var item = { t: t, w: tw, x: w + (line.length ? space : 0), i: words.length };
        w = item.x + tw; line.push(item); words.push(item);
      });
      if (line.length) lines.push({ items: line, w: w });
    });
    return { lines: lines, count: words.length };
  }

  /* o: {type, text, from, to, prefix, suffix, decimals, sep, font, size(0..1 da altura), color, stroke, shadow, pos(0..1), dur} */
  function draw(canvas, o, t) {
    var g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    o.px = o.size * H;
    o.k = 1;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    var weight = o.font === 'Bangers' ? 400 : o.font === 'Oswald' ? 700 : 900;   // o peso mais forte de cada fonte
    g.font = weight + ' ' + o.px + 'px "' + o.font + '", sans-serif';
    var cx = W / 2, cy = H * o.pos, exit = clamp((o.dur - t) / 0.2);

    if (o.type === 'count') {
      var run = Math.max(0.2, o.dur - 0.8), v = o.from + (o.to - o.from) * outCubic(t / run);
      var pop = t > run && t < run + 0.3 ? 1 + 0.14 * Math.sin((t - run) / 0.3 * Math.PI) : 1;
      var full = format(o.to, o), fit = Math.min(1, W * 0.86 / g.measureText(full).width);
      word(g, o, format(v, o), cx, cy, outBack(t / 0.3) * pop * fit, Math.min(t / 0.12, exit), 0);
      return;
    }

    var L = layout(g, o.text || ' ', W * 0.86), lh = o.px * 1.14, y0 = cy - (L.lines.length - 1) * lh / 2;
    var step = Math.min(0.14, (o.dur * 0.55) / Math.max(1, L.count));

    if (o.type === 'one') {
      var each = o.dur / Math.max(1, L.count), n = Math.min(L.count - 1, Math.floor(t / each)), found = null;
      L.lines.forEach(function (l) { l.items.forEach(function (it) { if (it.i === n) found = it; }); });
      if (found) word(g, o, found.t, cx, cy, 0.6 + 0.4 * outBack((t - n * each) / 0.16), 1, 0);
      return;
    }

    if (o.type === 'flicker') {   // letras entram em ordem sorteada, piscam em vermelho e assentam
      var rnd = function (n) { var x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
      var tick = Math.floor(t * 12), k = 0;
      g.textAlign = 'left';
      L.lines.forEach(function (l, li) {
        l.items.forEach(function (it) {
          var x = cx - l.w / 2 + it.x;
          it.t.split('').forEach(function (ch) {
            k++;
            var st = rnd(k) * 0.75, len = 0.15 + rnd(k + 91) * 0.45, u = tick / 12 - st, w = g.measureText(ch).width;
            if (u >= 0 && !(u < len && rnd(k * 997 + tick) < 0.3))
              word(g, u < len ? Object.assign({}, o, { color: '#ff241e' }) : o, ch, x, y0 + li * lh, 1, exit, 0);
            x += w;
          });
        });
      });
      g.textAlign = 'center';
      return;
    }

    var shown = o.type === 'type' ? Math.floor(clamp(t / (o.dur * 0.6)) * (o.text || '').replace(/\s+/g, '').length) : 0, used = 0;
    var group = 1, galpha = exit;
    if (o.type === 'pop') {
      group = outBack(t / 0.35);
      if (o.dur - t < 0.3) group = Math.max(0, 1 - inBack(1 - (o.dur - t) / 0.3));
      galpha = Math.min(t / 0.1, clamp((o.dur - t) / 0.08));
    }
    g.save();
    g.translate(cx, cy); g.scale(group, group); g.translate(-cx, -cy);
    o.k = 1;
    L.lines.forEach(function (l, li) {
      var y = y0 + li * lh;
      l.items.forEach(function (it) {
        var x = cx - l.w / 2 + it.x + it.w / 2, u = (t - it.i * step);
        if (o.type === 'rise') word(g, o, it.t, x, y, 1, Math.min(u / 0.22, exit), (1 - outCubic(u / 0.42)) * o.px * 0.75);
        else if (o.type === 'wpop') word(g, o, it.t, x, y, outBack(u / 0.28), Math.min(u / 0.08, exit), 0);
        else if (o.type === 'type') {
          var part = it.t.slice(0, Math.max(0, shown - used)); used += it.t.length;
          if (!part) return;
          g.textAlign = 'left';
          word(g, o, part, x - it.w / 2, y, 1, exit, 0);
          g.textAlign = 'center';
        } else word(g, o, it.t, x, y, 1, galpha, 0);
      });
    });
    g.restore();
  }

  window.VEAnim = { draw: draw, format: format };
})();
