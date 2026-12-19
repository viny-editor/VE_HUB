/* Easter egg: 5 cliques seguidos no nome chamam a personagem, animada a partir do pixel art. */
(function () {
  'use strict';
  var W = 125, H = 123, TOP = 10;   // folga em cima para o pulinho
  // recortes em pixels do desenho original
  var LAPTOP = [[8, 81], [50.5, 89], [56, 120], [12, 112]];
  var HAND = [[58, 114], [68, 102], [80, 99], [87.5, 109], [77.5, 120], [65, 121]];
  var HEAD = [[0, 0], [125, 0], [125, 90], [96, 90], [86, 99], [70, 100], [60, 97], [0, 97]];
  var SAY = 'Sai dai fofoqueiro';
  var img = new Image(), raf = 0, box = null;
  img.src = 'img/fofoqueiro.png';

  function path(g, pts, dx, dy) {
    pts.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](p[0] + dx, p[1] + dy); });
    g.closePath();
  }
  // desenha só o que está dentro (ou fora) de um recorte, deslocado
  function part(g, pts, dx, dy) {
    g.save(); g.beginPath(); path(g, pts, dx, dy); g.clip();
    g.drawImage(img, dx, dy);
    g.restore();
  }
  function px(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }

  function eyes(g, dy, shut) {
    if (!shut) return;
    px(g, 30, 65 + dy, 12, 13, '#7f5f39');
    px(g, 48, 68 + dy, 13, 13, '#805c3c');
    px(g, 31, 73 + dy, 10, 2, '#1a0c00');   // pálpebras fechadas
    px(g, 49, 76 + dy, 10, 2, '#1a0c00');
  }

  // marquinha de irritação
  function anger(g, x, y, big) {
    var s = big ? 2 : 1;
    [[0, 0, 3, 1], [2, -2, 1, 3], [5, 0, 3, 1], [5, -2, 1, 3], [0, 3, 3, 1], [2, 3, 1, 3], [5, 3, 3, 1], [5, 3, 1, 3]].forEach(function (r) {
      px(g, x + r[0] * s, y + r[1] * s, r[2] * s, r[3] * s, '#ff3d4f');
    });
  }

  // t em segundos desde que apareceu
  function frame(g, t) {
    var f = Math.floor(t * 12);                       // 12 quadros por segundo, cara de pixel art
    var mad = t > 0.45 && t < 1.9;                    // levanta, reclama…
    var typing = t > 2.1;                             // …e volta a digitar
    var hop = t < 0.45 ? 0 : t < 0.75 ? -Math.round(Math.sin((t - 0.45) / 0.3 * Math.PI) * 6) : 0;
    var shake = mad && t > 0.8 && t < 1.5 ? (f % 2 ? 1 : -1) : 0;
    var nod = typing ? (f % 8 < 4 ? 1 : 0) : mad ? -1 : 0;
    var key = typing && (f % 16 < 11) && f % 2 === 0 ? -3 : 0;   // tecla: mão sobe e desce em rajadas
    var blink = f % 30 < 2 || (typing && f % 47 === 9);

    g.clearRect(0, 0, W + 6, H + TOP);
    g.save();
    g.translate(3 + shake, TOP + hop);
    g.drawImage(img, 0, 0);   // o desenho inteiro por baixo: a cabeça anda por cima sem abrir fresta
    part(g, HEAD, 0, nod);
    eyes(g, nod, blink);
    part(g, LAPTOP, 0, 0);
    part(g, HAND, key ? 1 : 0, key);
    // brilho do logo no notebook
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.25 + 0.25 * Math.sin(t * 5);
    px(g, 27, 97, 6, 8, '#2ee6c8');
    g.restore();
    if (mad) anger(g, 8, 18, f % 4 < 2);
    g.restore();
  }

  function hide() {
    cancelAnimationFrame(raf);
    if (box) { box.remove(); box = null; }
  }

  function show() {
    hide();
    box = document.createElement('div');
    box.id = 'egg';
    box.innerHTML = '<div class="egg-say"><span></span></div><canvas width="' + (W + 6) + '" height="' + (H + TOP) + '"></canvas>';
    box.addEventListener('click', hide);
    document.body.appendChild(box);
    var el = box, g = el.querySelector('canvas').getContext('2d'), say = el.querySelector('.egg-say'), txt = say.firstChild;
    g.imageSmoothingEnabled = false;
    var t0 = performance.now();
    (function loop(now) {
      if (box !== el) return;
      var t = Math.max(0, ((now || t0) - t0) / 1000);
      if (t > 6) return hide();
      say.style.visibility = t > 0.55 ? 'visible' : 'hidden';
      txt.textContent = SAY.slice(0, Math.max(0, Math.floor((t - 0.55) * 26)));
      if (t > 5.6) el.classList.add('bye');
      frame(g, t);
      raf = requestAnimationFrame(loop);
    })(t0);
    el._frame = frame;   // usado para conferir os quadros
  }

  function init() {
    var brand = document.querySelector('.brand'), n = 0, last = 0;
    if (!brand) return;
    brand.addEventListener('click', function () {
      var now = Date.now();
      n = now - last < 600 ? n + 1 : 1;
      last = now;
      if (n < 5) return;
      n = 0;
      show();
    });
  }
  init();
})();
