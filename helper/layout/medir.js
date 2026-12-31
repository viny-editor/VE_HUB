(() => {
  const W = innerWidth, H = innerHeight, out = [], seen = new Set();
  const vis = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return e.offsetParent !== null && r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.opacity !== '0'; };
  const nome = e => (e.closest('.page') ? '' : (e.closest('#dock') ? 'dock ' : e.closest('.hubtabs') ? 'abas ' : e.closest('.status') ? 'status ' : 'topo ')) + e.tagName.toLowerCase() + (e.dataset.r ? '[' + e.dataset.r + ']' : e.id ? '#' + e.id : e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') + ' "' + (e.textContent || e.placeholder || '').trim().slice(0, 18) + '"';
  const put = (k, e, x) => { const s = k + ' | ' + nome(e); if (!seen.has(s)) { seen.add(s); out.push(s + (x ? ' ' + x : '')); } };
  const sx = e => { for (let a = e.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if ((o === 'auto' || o === 'scroll') && a.scrollWidth > a.clientWidth + 1) return a; } };
  const all = [...document.querySelectorAll('.chrome *, .hubtabs *, .page:not([hidden]) *, #dock *, .status *')].filter(e => !(e instanceof SVGElement) && e.tagName !== 'STYLE' && e.tagName !== 'OPTION' && vis(e));
  for (const e of all) {
    const r = e.getBoundingClientRect(), c = getComputedStyle(e), own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if ((r.right > W + 1 || r.left < -1) && !sx(e)) put('FORA-LADO', e, Math.round(r.right - W) + 'px');
    if (own && e.scrollWidth > e.clientWidth + 1 && c.display !== 'inline' && c.overflowX !== 'visible') put(e.matches('button,.btn,.check,.label') ? 'BOTAO-CORTADO' : c.textOverflow === 'ellipsis' ? 'reticencias' : 'TEXTO-CORTADO', e, (e.scrollWidth - e.clientWidth) + 'px');
    if (own && e.matches('button') && c.overflowX === 'visible' && e.scrollWidth > e.clientWidth + 1) put('TEXTO-VAZA', e, (e.scrollWidth - e.clientWidth) + 'px');
    if (e.matches('button') && e.scrollHeight > e.clientHeight + 3) put('BOTAO-ALTO', e, (e.scrollHeight - e.clientHeight) + 'px');
    if (e.matches('button,input,select,canvas,.check,.link')) {
      for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const o = getComputedStyle(a), q = a.getBoundingClientRect();
        if (o.overflowY === 'auto' || o.overflowY === 'scroll') { if (q.height < 44 && a.scrollHeight > a.clientHeight + 2) put('ROLAGEM-MINUSCULA', a, Math.round(q.height) + 'px'); break; }
        if (o.overflowY === 'hidden' && r.bottom > q.bottom + 2) { put('INALCANCAVEL', e, Math.round(r.bottom - q.bottom) + 'px'); break; }
      }
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      let dentro = true; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a), q = a.getBoundingClientRect(); if ((o.overflowY !== 'visible' || o.overflowX !== 'visible') && (y > q.bottom || y < q.top || x > q.right || x < q.left)) { dentro = false; break; } }
      if (dentro && x > 0 && x < W && y > 0 && y < H) { const h = document.elementFromPoint(x, y); if (h && h !== e && !e.contains(h) && !h.contains(e)) put('COBERTO', e, 'por ' + nome(h)); }
    }
    if (e.matches('.list-scroll,[data-r=list],.binds,.files') && r.height < 80 && e.scrollHeight > e.clientHeight + 4) put('LISTA-BAIXA', e, Math.round(r.height) + 'px');
  }
  const pg = document.querySelector('.page:not([hidden])').getBoundingClientRect();
  if (pg.height < H * .5) put('PAGINA-ESPREMIDA', document.querySelector('.page:not([hidden])'), Math.round(pg.height) + ' de ' + H);
  if (document.documentElement.scrollWidth > W + 1) out.push('PAGINA-ROLA-LADO');
  return out;
})()
