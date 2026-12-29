// Liga o gráfico nativo quando o Premiere abre (botão ao lado do funil do Effect Controls, F9 e
// curvas no botão direito), sem precisar abrir o Hub. Só Mac; a janela deste serviço não aparece.
(function () {
  'use strict';
  if (typeof require !== 'function' || process.platform !== 'darwin' || !window.__adobe_cep__) return;
  var fs = require('fs'), path = require('path');
  var lib = path.join(path.dirname(decodeURIComponent(location.pathname)), '..', 'bin', 'VECurvas_29.bundle');
  if (!fs.existsSync(lib)) return;
  var code = '(function(){try{if(!$.global.veCurvasService)$.global.veCurvasService=new ExternalObject("lib:"+' +
    JSON.stringify(path.resolve(lib)) + ');return String($.global.veCurvasService.natStart())}catch(e){return "erro "+e}})()';
  var tries = 0;
  // o Premiere pode ainda estar abrindo: tenta de novo por até um minuto
  function start() {
    window.__adobe_cep__.evalScript(code, function (r) {
      // versão do Premiere não suportada: não adianta insistir
      if (r !== 'ok' && !/suportada/.test(r) && ++tries < 20) setTimeout(start, 3000);
      else if (r !== 'ok') console.warn('gráfico nativo:', r);
    });
  }
  start();
})();
