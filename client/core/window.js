/* Janela separada (Mac): botões do topo e o que o painel mostra enquanto o Hub está aberto lá fora.
 * VE.OUT = este painel só faz a ponte; quem desenha as abas é o app (bin/Viny Edits Hub.app). */
(function () {
  'use strict';
  var APP = window.VE_APP, DEMO = VE.DEMO, $ = function (id) { return document.getElementById(id); };
  var pop = $('popout'), pin = $('pin'), bin = DEMO || VE.WIN ? '' : VE.node.path.join(VE.EXT_DIR, 'bin', 'Viny Edits Hub.app', 'Contents', 'MacOS', 'vehub-app');
  var can = DEMO || (bin && (APP || VE.node.fs.existsSync(bin)));
  if (VE.UXP) return VE.UXP.topButtons(pop, pin);
  VE.OUT = !DEMO && !APP && can && !!VE.hub('out');
  if (!can) return;

  pop.hidden = VE.OUT;
  if (APP) {
    pop.title = 'Voltar para o Premiere — Fecha esta janela e reabre o Hub no painel';
    pop.classList.add('back');
    pop.addEventListener('click', function () { APP.post({ t: 'close' }); });
    pin.hidden = false;
    window.VE_PIN = function (on) { pin.classList.toggle('on', on); };
    pin.addEventListener('click', function () { var on = !pin.classList.contains('on'); window.VE_PIN(on); APP.post({ t: 'pin', on: on }); });
    APP.post({ t: 'pinned?' });
    return;
  }
  pop.addEventListener('click', function () { if (DEMO) return; VE.hub('out', true); location.reload(); });

  VE.showOut = function () {
    document.body.classList.add('is-out');
    var box = document.createElement('div');
    box.className = 'outbox';
    box.innerHTML = '<b>O Hub está em uma janela separada</b><button class="btn red" data-o="front">Trazer janela para frente</button>' +
      '<button class="btn" data-o="back">Voltar para dentro do Premiere</button><p class="hint">Deixe este painel aberto: é por ele que a janela fala com o Premiere.</p>';
    document.querySelector('.chrome').after(box);
    var fs = VE.node.fs, path = VE.node.path;
    var leaving = false;    // Premiere fechando ou painel recarregando: da próxima vez a janela abre de novo
    function back() { if (leaving) return; VE.hub('out', false); location.reload(); }
    try { fs.chmodSync(bin, 0o755); } catch (e) { /* o instalador de .zxp pode tirar a permissão de execução */ }
    var b = window.VEBridge({
      req: require, proc: process, bin: bin, evalScript: function (c, f) { window.__adobe_cep__.evalScript(c, f); },
      page: path.join(VE.EXT_DIR, 'client', 'index.html'), inject: path.join(VE.EXT_DIR, 'client', 'core', 'remote.js'),
      onClose: back
    });
    VE.bridge = b;
    window.addEventListener('beforeunload', function () { leaving = true; b.close(); });
    box.addEventListener('click', function (e) {
      var a = e.target.dataset.o;
      if (a === 'front') b.front(); else if (a === 'back') back();
      VE.releaseFocus();
    });
  };
})();
