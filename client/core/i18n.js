/* Idioma da tela: português (o original, escrito nas abas) ou inglês.
 * As abas continuam em português. Aqui o texto é trocado na hora em que aparece, e volta igual ao desligar.
 * Texto novo numa aba: acrescente a linha em WORDS. O teste `node helper/test-i18n.mjs` mostra o que faltou.
 *   {x}   trecho que muda (nome, número), fica como está
 *   {x!}  trecho que também é traduzido
 *   {x+}  um nome seguido de avisos (" · até o corte"): só os avisos são traduzidos
 *   {x*}  como {x!}, mas pode não existir
 * Um texto com " — " ou " · " que não está na lista é traduzido parte por parte.
 * VE.t('texto') traduz o que não passa pela página (janelas do sistema, nomes sugeridos).
 */
(function () {
  'use strict';
  var WORDS = [
    // ---------- moldura do Hub ----------
    ['Idioma — Troca os textos do Hub entre português e inglês', 'Language — Switches the Hub between Portuguese and English'],
    ['Duplo clique para recarregar', 'Double-click to reload'],
    ['Sempre na frente — Mantém esta janela sobre o Premiere', 'Always on top — Keeps this window above Premiere'],
    ['Janela separada — Abre o Hub fora do Premiere, como um aplicativo', 'Separate window — Opens the Hub outside Premiere, as its own app'],
    ['Voltar para o Premiere — Fecha esta janela e reabre o Hub no painel', 'Back to Premiere — Closes this window and reopens the Hub in the panel'],
    ['O Hub está em uma janela separada', 'The Hub is in a separate window'],
    ['Trazer janela para frente', 'Bring window to front'],
    ['Voltar para dentro do Premiere', 'Move back into Premiere'],
    ['Deixe este painel aberto: é por ele que a janela fala com o Premiere.', 'Keep this panel open: the window talks to Premiere through it.'],
    ['Status no Discord', 'Discord status'],
    ['Abrir a página da versão nova', 'Open the new version page'],
    ['NOVA {v} ↗', 'NEW {v} ↗'],
    ['SEM RESPOSTA', 'NO RESPONSE'],
    ['Sem resposta do Premiere.', 'No response from Premiere.'],
    ['O Premiere não está respondendo.', 'Premiere is not responding.'],
    ['Se ele não estiver processando nada, salve o projeto e reinicie o Premiere.', 'If it is not busy with anything, save the project and restart Premiere.'],
    ['Nomear', 'Name'], ['Nome', 'Name'], ['CANCELAR', 'CANCEL'], ['SALVAR', 'SAVE'], ['Cancelar', 'Cancel'],
    ['Mostrar que estou editando', 'Show that I am editing'],
    ['Mostrar o nome do projeto', 'Show the project name'],
    ['O nome do projeto costuma ter o nome do cliente: seus amigos vão ver', 'Project names often include the client name: your friends will see it'],
    ['18 ou 19 números', '18 or 19 digits'],
    ['Em discord.com/developers: New Application, nome "Viny Edits Hub", e copie o Application ID.', 'At discord.com/developers: New Application, name it "Viny Edits Hub", and copy the Application ID.'],
    ['Abrir ↗', 'Open ↗'],
    ['Discord fechado: conecto sozinho quando ele abrir.', 'Discord is closed: I will connect when it opens.'],
    ['O Discord não reconheceu esse Application ID.', 'Discord did not recognize that Application ID.'],
    ['O Discord recusou: {m}', 'Discord refused: {m}'],
    ['Conectado como você.', 'Connected.'], ['Conectado como {n}.', 'Connected as {n}.'],
    ['Editando no Premiere Pro', 'Editing in Premiere Pro'],
    ['Desligado.', 'Off.'], ['Falta o Application ID.', 'The Application ID is missing.'],
    ['Conectado (demo).', 'Connected (demo).'], ['Conectando…', 'Connecting…'],
    ['Sai dai fofoqueiro', 'Nothing to see here, nosy'],
    ['Pré-visualização: abra dentro do Premiere.', 'Preview: open this inside Premiere.'],
    ['Feito (demo)', 'Done (demo)'], ['Cancelado.', 'Canceled.'], ['Cancelado', 'Canceled'], ['Erro', 'Error'], ['! {m!}', '! {m!}'],
    ['Error: {m!}', 'Error: {m!}'],
    ['DESFAZER', 'UNDO'], ['Atualizar', 'Refresh'], ['Limpar', 'Clear'], ['LIMPAR', 'CLEAR'], ['Aplicar', 'Apply'], ['Tirar', 'Remove'],

    // ---------- colagem ----------
    ['A colagem não respondeu.', 'Paste did not respond.'],
    ['A janela de Colar atributos ficou aberta no Premiere. Confirme ou cancele por lá.', 'The Paste Attributes window is still open in Premiere. Confirm or cancel it there.'],
    ['A janela de Colar atributos não abriu no Premiere, então nada foi aplicado. Confira se o clip está selecionado e tente de novo.', 'The Paste Attributes window did not open in Premiere, so nothing was applied. Check that the clip is selected and try again.'],
    ['Há duas sequências abertas com o nome "{n}". Feche ou renomeie uma: assim eu não sei em qual aplicar. Nada foi feito.', 'Two open sequences are named "{n}". Close or rename one: I cannot tell which one to use. Nothing was done.'],
    ['Não achei Editar › Colar atributos no menu do Premiere.', 'I could not find Edit › Paste Attributes in the Premiere menu.'],
    ['Não achei esse comando no menu do Premiere ({n}).', 'I could not find that command in the Premiere menu ({n}).'],
    ['Não tem imagem no clipboard. Copie uma imagem (ou tire um print com {k}) e tente de novo.', 'There is no image on the clipboard. Copy an image (or take a screenshot with {k}) and try again.'],
    ['Não consegui ler a imagem do clipboard.', 'I could not read the image from the clipboard.'],
    ['Não consegui salvar a imagem em {p}', 'I could not save the image to {p}'],
    ['Snapshot não encontrado em {p}', 'Snapshot not found in {p}'],
    ['Falha ao escrever no clipboard', 'Could not write to the clipboard'],
    ['comando desconhecido', 'unknown command'],
    ['O clipboard está ocupado por outro programa.', 'Another program is using the clipboard.'],
    ['Não achei o Premiere aberto.', 'I could not find Premiere running.'],
    ['No Windows não consegui acionar {n} pelo menu. Faça direto no Premiere.', 'On Windows I could not trigger {n} from the menu. Do it in Premiere.'],
    ['Sem permissão de teclado. Ajustes do Sistema › Privacidade e Segurança › Acessibilidade › ative o Adobe Premiere Pro.', 'No keyboard permission. System Settings › Privacy & Security › Accessibility › turn on Adobe Premiere Pro.'],

    // ---------- CURVAS ----------
    ['CURVAS', 'CURVES'],
    ['Suave', 'Smooth'], ['Forte', 'Strong'], ['Passa e volta', 'Overshoot'], ['Quicar', 'Bounce'], ['Elástico', 'Elastic'],
    ['Selecione um clip com 2 ou mais keyframes.', 'Select a clip with 2 or more keyframes.'],
    ['Valor', 'Value'], ['Velocidade', 'Speed'],
    ['Mostra quanto da animação já aconteceu', 'Shows how much of the animation has happened'],
    ['Mostra a rapidez em cada momento', 'Shows how fast it moves at each moment'],
    ['Clique para criar um ponto · arraste pontos e alças · duplo clique apaga · Alt quebra a alça', 'Click to add a point · drag points and handles · double-click deletes · Alt breaks the handle'],
    ['Salvar curva', 'Save curve'], ['Guarda o desenho atual para usar de novo', 'Keeps the current shape to use again'],
    ['Recomeçar', 'Start over'], ['Volta para a curva Suave', 'Goes back to the Smooth curve'],
    ['Aplicar curva', 'Apply curve'],
    ['Tirar curva', 'Remove curve'], ['Deixa só os seus keyframes, com movimento linear', 'Leaves only your keyframes, with linear motion'],
    ['Gráfico', 'Graph'], ['Mostra a curva do trecho sobre o Effect Controls, para arrastar as alças ali', 'Shows the curve over Effect Controls, so you can drag the handles there'],
    ['Gráfico no Effect Controls', 'Graph in Effect Controls'], ['Fechar o gráfico', 'Close the graph'],
    ['O que aparece no gráfico do Effect Controls', 'What the Effect Controls graph shows'], ['No gráfico:', 'In the graph:'],
    ['Animações do clip', 'Clip animations'], ['Apagar curva', 'Delete curve'],
    ['Nenhuma animação nos clips selecionados.', 'No animation in the selected clips.'],
    ['Escolha a curva e clique em Aplicar.', 'Choose a curve and click Apply.'],
    ['Curva aplicada em {n} animações. {k} desfaz.', 'Curve applied to {n} animations. {k} undoes it.'],
    ['Curva aplicada em {n} animação. {k} desfaz.', 'Curve applied to {n} animation. {k} undoes it.'],
    ['Animação longa demais ({n} quadros). Aplique num trecho menor.', 'Animation too long ({n} frames). Apply it to a shorter section.'],
    ['Curva aplicada (demo)', 'Curve applied (demo)'], ['Curva tirada (demo)', 'Curve removed (demo)'],
    ['Curva aplicada quadro a quadro em {n} animações.', 'Curve applied frame by frame to {n} animations.'],
    ['Curva aplicada quadro a quadro em {n} animação.', 'Curve applied frame by frame to {n} animation.'],
    ['Curva tirada de {n} animações. {k} desfaz.', 'Curve removed from {n} animations. {k} undoes it.'],
    ['Curva tirada de {n} animação. {k} desfaz.', 'Curve removed from {n} animation. {k} undoes it.'],
    ['Curva tirada de {n} animações.', 'Curve removed from {n} animations.'], ['Curva tirada de {n} animação.', 'Curve removed from {n} animation.'],
    ['Os clips selecionados não têm curva aplicada por aqui.', 'The selected clips have no curve applied from here.'],
    ['Gráfico ligado. O botão ao lado do funil do Effect Controls também abre e fecha.', 'Graph on. The button next to the funnel in Effect Controls also opens and closes it.'],
    ['Gráfico ligado. Ele aparece sobre o Effect Controls.', 'Graph on. It appears over Effect Controls.'],
    ['Gráfico fechado.', 'Graph closed.'],
    ['O gráfico não funciona nesta versão do Premiere.', 'The graph does not work in this version of Premiere.'],
    ['Gráfico: esperando o Premiere responder', 'Graph: waiting for Premiere to respond'],
    ['Este tipo de parâmetro não tem gráfico.', 'This kind of parameter has no graph.'],
    ['Curva salva: {n}', 'Curve saved: {n}'], ['Curva apagada: {n}', 'Curve deleted: {n}'], ['Minha curva', 'My curve'],
    ['{n} curva(s) exportada(s).', '{n} curve(s) exported.'],
    ['{n} curva(s) importada(s), {a} já existia(m), {b} inválida(s).', '{n} curve(s) imported, {a} already there, {b} invalid.'],
    ['{n} curva(s) importada(s), {a} já existia(m).', '{n} curve(s) imported, {a} already there.'], ['{n} curva(s) importada(s), {b} inválida(s).', '{n} curve(s) imported, {b} invalid.'], ['{n} curva(s) importada(s).', '{n} curve(s) imported.'],
    ['Nenhuma curva salva para exportar.', 'No saved curves to export.'],
    ['Exportar curvas', 'Export curves'], ['Importar curvas', 'Import curves'],
    ['Curvas exportadas para {p}', 'Curves exported to {p}'],
    ['Esse arquivo não é de curvas do VE_HUB.', 'That is not a VE_HUB curves file.'],
    ['A seleção mudou. Clique em Atualizar.', 'The selection changed. Click Refresh.'], ['A seleção mudou.', 'The selection changed.'],

    // ---------- WATCH ----------
    ['Organizar projeto', 'Organize project'], ['Desfazer', 'Undo'], ['Organizar sozinho o que chegar', 'Organize new items by itself'], ['Organizar sozinho', 'Organize by itself'],
    ['Leva o que está solto para as pastas Sfx, Trilha Sonora, Sequências, Nest, Renders, Assets e Outros', 'Moves loose items into the Sfx, Music, Sequences, Nest, Renders, Assets and Others bins'],
    ['Devolve tudo da última organização para onde estava', 'Puts everything from the last cleanup back where it was'],
    ['Leva cada nest, sequência, som ou render novo para a pasta certa poucos segundos depois que aparece', 'Moves each new nest, sequence, sound or render to the right bin a few seconds after it shows up'],
    ['Organizando…', 'Organizing…'], ['Organizado: {l}', 'Organized: {l}'], ['Nada para organizar', 'Nothing to organize'],
    ['{n} sem pasta certa', '{n} without a clear bin'], ['{n} o Premiere não moveu', '{n} not moved by Premiere'], ['Tudo de volta para onde estava.', 'Everything is back where it was.'],
    ['Ligado. O que você criar ou importar a partir de agora vai para a pasta certa.', 'On. Anything you create or import from now on goes to the right bin.'],
    ['O projeto aberto mudou. Leia de novo.', 'The open project changed. Try again.'],
    ['Pasta raiz', 'Root folder'], ['Escolhe a pasta do Finder que este projeto vai vigiar', 'Chooses the Finder folder this project will watch'], ['Escolher pasta', 'Choose folder'],
    ['Importar existentes', 'Import existing'], ['Traz o que já está nas pastas marcadas', 'Brings in what is already in the checked folders'],
    ['Importa sozinho o que for colocado nas pastas marcadas', 'Automatically imports whatever lands in the checked folders'],
    ['Pastas', 'Folders'], ['Nenhuma pasta ligada a este projeto.', 'No folder linked to this project.'], ['Clique em Escolher pasta.', 'Click Choose folder.'],
    ['Pasta não encontrada (o HD está conectado?).', 'Folder not found (is the drive connected?).'],
    ['Arquivos soltos na raiz', 'Loose files in the root'], ['{n} vigiada', '{n} watched'], ['{n} vigiadas', '{n} watched'],
    ['{n} arquivo importado: {f}', '{n} file imported: {f}'], ['{n} arquivos importados: {f}', '{n} files imported: {f}'],
    ['Salve o projeto do Premiere primeiro.', 'Save the Premiere project first.'],
    ['Escolha a pasta que o projeto vai vigiar', 'Choose the folder this project will watch'],
    ['Marque as pastas que quer vigiar.', 'Check the folders you want to watch.'],
    ['Vigiando. O que chegar a partir de agora entra sozinho.', 'Watching. Anything new from now on comes in by itself.'],
    ['Marque pelo menos uma pasta com arquivos.', 'Check at least one folder that has files.'],
    ['Importando {n} arquivos', 'Importing {n} files'], ['{n} importados', '{n} imported'], ['o resto já estava no projeto', 'the rest was already in the project'],
    ['Tudo isso já está no projeto.', 'All of that is already in the project.'],

    // ---------- PARENT ----------
    ['Selecione na timeline o clipe que vai seguir outro.', 'In the timeline, select the clip that will follow another one.'],
    ['Vincular', 'Link'], ['Vínculos nesta sequência', 'Links in this sequence'],
    ['O filho ganha um segundo Motion, calculado: mexa no primeiro Motion dele e no pai como sempre. Cmd+Z logo depois de vincular desfaz o vínculo. Com o Hub aberto, o filho se atualiza sozinho.',
      'The child gets a second, calculated Motion: adjust its first Motion and the parent as usual. Cmd+Z right after linking undoes the link. While the Hub is open, the child updates by itself.'],
    ['Não consegui atualizar os filhos.', 'I could not update the children.'],
    ['Vínculo desfeito: {n}', 'Link undone: {n}'], ['Vínculo de volta: {n}', 'Link restored: {n}'], ['Atualizado: {n}', 'Updated: {n}'],
    ['Esse vínculo faria um clipe seguir a si mesmo.', 'That link would make a clip follow itself.'], ['Vinculando', 'Linking'],
    ['{a} agora segue {b}.', '{a} now follows {b}.'], ['Nada foi vinculado.', 'Nothing was linked.'],
    ['{a} voltou ao movimento próprio.', '{a} is back to its own motion.'],
    ['Selecione na timeline o filho (quem vai seguir).', 'In the timeline, select the child (the one that will follow).'],
    ['Nenhum outro clipe de vídeo nesse trecho.', 'No other video clip in this section.'],
    ['Um clipe segue a posição, a escala e a rotação de outro', 'One clip follows the position, scale and rotation of another'], ['Rastreia um ponto ou uma área do vídeo e usa o movimento', 'Tracks a point or an area of the video and uses its movement'],
    ['Clique em quem é o pai; os outros selecionados (e só eles) passam a seguir.', 'Click the parent; the other selected clips (and only those) will follow it.'],
    ['Quem {n} vai seguir?', 'Which clip should {n} follow?'], ['selecionado', 'selected'],
    ['pai não encontrado', 'parent not found'], ['não atualizou', 'not updated'], ['{a} segue {b}', '{a} follows {b}'],
    ['Desvincular', 'Unlink'], ['Nenhum.', 'None.'], ['Conferido.', 'Checked.'],
    ['{n}: velocidade alterada', '{n}: speed changed'], ['velocidade alterada', 'speed changed'],

    // ---------- DOWNLOAD ----------
    ['MÁX', 'MAX'], ['Colar o link copiado', 'Paste the copied link'], ['COLAR', 'PASTE'],
    ['Só o áudio (SFX, música)', 'Audio only (SFX, music)'], ['VÍDEO', 'VIDEO'], ['ÁUDIO', 'AUDIO'],
    ['SÓ UM TRECHO', 'ONLY A SECTION'], ['fim', 'end'], ['até', 'to'], ['a', 'to'],
    ['Onde salvar o arquivo', 'Where to save the file'], ['PASTA DO PROJETO', 'PROJECT FOLDER'],
    ['Quando terminar, coloca no playhead numa track livre', 'When done, places it at the playhead on a free track'], ['NO PLAYHEAD', 'AT PLAYHEAD'],
    ['BAIXAR E IMPORTAR', 'DOWNLOAD AND IMPORT'], ['FILA.DIR', 'QUEUE.DIR'], ['Cole o link e aperte Enter.', 'Paste the link and press Enter.'],
    ['Tirar da lista o que já terminou', 'Remove finished items from the list'], ['Tirar da lista', 'Remove from the list'],
    ['Ajustando o áudio', 'Adjusting the audio'], ['Convertendo para H.264', 'Converting to H.264'], ['Não consegui converter para H.264.', 'I could not convert it to H.264.'],
    ['O YouTube pediu login para este vídeo. Baixe pelo app YT Downloader, com os cookies ligados.', 'YouTube asked for a login for this video. Download it with the YT Downloader app, with cookies turned on.'],
    ['Vídeo privado ou indisponível.', 'Private or unavailable video.'],
    ['O yt-dlp falhou. Atualize com: brew upgrade yt-dlp', 'yt-dlp failed. Update it with: brew upgrade yt-dlp'],
    ['Preciso do yt-dlp e do ffmpeg: {c}', 'I need yt-dlp and ffmpeg: {c}'], ['Não consegui criar a pasta {p}', 'I could not create the folder {p}'],
    ['Lendo o link', 'Reading the link'], ['Baixando', 'Downloading'], ['Finalizando', 'Finishing'], ['Baixando o trecho', 'Downloading the section'], ['Baixado', 'Downloaded'],
    ['O link precisa começar com https://', 'The link must start with https://'], ['Cole um link do YouTube.', 'Paste a YouTube link.'],
    ['Preencha o início e/ou o fim do trecho.', 'Fill in the start and/or end of the section.'],
    ['Na fila', 'Queued'], ['Na fila! Cole o próximo link e aperte Enter.', 'Queued! Paste the next link and press Enter.'],
    ['Importando no Premiere', 'Importing into Premiere'], ['Importado → {p}', 'Imported → {p}'], ['Na timeline em {t}', 'In the timeline on {t}'],
    ['Importado (não coube no playhead: {m!})', 'Imported (did not fit at the playhead: {m!})'], ['Erro ao importar', 'Import error'],
    ['Salve o projeto primeiro. Até lá, vai para Downloads.', 'Save the project first. Until then it goes to Downloads.'],
    ['Nenhum download ainda.', 'No downloads yet.'], ['TRECHO', 'SECTION'], ['Enviado', 'Sent'],
    ['A área de transferência está vazia.', 'The clipboard is empty.'], ['Não consegui colar. Use ⌘V no campo.', 'I could not paste. Use ⌘V in the field.'],
    ['Interrompido quando o painel fechou. Cole o link de novo.', 'Interrupted when the panel closed. Paste the link again.'],

    // ---------- ASSETS ----------
    ['Pasta linkada', 'Linked folder'], ['Linkar uma pasta', 'Link a folder'], ['+ PASTA', '+ FOLDER'],
    ['Deslinkar esta pasta (não apaga nada do disco)', 'Unlink this folder (deletes nothing from the disk)'], ['DESLINKAR?', 'UNLINK?'],
    ['TUDO', 'ALL'], ['Buscar arquivo…', 'Search files…'], ['Lista', 'List'], ['LISTA', 'LIST'], ['Grade com miniaturas', 'Thumbnail grid'], ['GRADE', 'GRID'],
    ['Ordenar', 'Sort'], ['Mais novos', 'Newest'], ['Maiores', 'Largest'],
    ['Um clique já coloca no playhead (o áudio toca pelo ▶)', 'One click places it at the playhead (audio plays with ▶)'], ['1 clique', '1 click'],
    ['Tamanho das miniaturas', 'Thumbnail size'], ['Linke a sua pasta de SFX e assets em + PASTA.', 'Link your SFX and assets folder with + FOLDER.'],
    ['Arquivos', 'Files'], ['Buscando "{q}"', 'Searching "{q}"'], ['{n} resultado(s) para "{q}"', '{n} result(s) for "{q}"'], ['Nada encontrado para "{q}".', 'Nothing found for "{q}".'],
    ['Não consegui abrir a pasta (disco desconectado?): {p}', 'I could not open the folder (drive disconnected?): {p}'],
    ['Arraste para a timeline', 'Drag to the timeline'], ['um clique = playhead', 'one click = playhead'], ['duplo clique = playhead', 'double-click = playhead'], ['⌘clique = vários', '⌘click = several'],
    ['— nenhuma pasta linkada —', '— no linked folder —'], ['Voltar', 'Back'], ['{n} PASTAS', '{n} FOLDERS'], ['{n} ARQ', '{n} FILES'],
    ['Nenhuma pasta linkada. Use + PASTA para linkar sua pasta de SFX/assets.', 'No linked folder. Use + FOLDER to link your SFX/assets folder.'],
    ['Pasta vazia.', 'Empty folder.'], ['Pasta vazia neste filtro.', 'Nothing in this folder with this filter.'],
    ['Ouvir', 'Play'], ['Colocar no playhead', 'Place at playhead'], ['Mostrar no Finder', 'Show in Finder'],
    ['Mostrando {a} de {b}. Use a busca ou o filtro.', 'Showing {a} of {b}. Use the search or the filter.'],
    ['Não consegui tocar esse arquivo aqui (o Premiere importa normal).', 'I could not play this file here (Premiere imports it fine).'],
    ['No playhead em {t}: {n}', 'At the playhead on {t}: {n}'], ['Colocando no playhead: {n}', 'Placing at the playhead: {n}'],
    ['Escolha a pasta de SFX / assets', 'Choose the SFX / assets folder'], ['Pasta linkada: {n}', 'Folder linked: {n}'],
    ['Deslinkada (nada foi apagado do disco): {n}', 'Unlinked (nothing was deleted from the disk): {n}'],
    ['{n} arquivos selecionados', '{n} files selected'], ['arraste todos juntos', 'drag them all together'],
    ['Solte na timeline ou no painel Projeto ({n} arquivo)', 'Drop on the timeline or the Project panel ({n} file)'],
    ['Solte na timeline ou no painel Projeto ({n} arquivos)', 'Drop on the timeline or the Project panel ({n} files)'],

    // ---------- TRACK ----------
    ['Pare o playhead sobre o vídeo e clique em Pegar quadro.', 'Park the playhead over the video and click Grab frame.'],
    ['Marca e rastreia em cima do vídeo, no próprio Premiere', 'Mark and track on top of the video, inside Premiere'],
    ['Esta versão do Premiere não deixa marcar no monitor: marque no painel.', 'This version of Premiere does not allow marking on the monitor: mark in the panel.'],
    ['Marcar no Program Monitor', 'Mark in the Program Monitor'], ['Fechar a marcação no monitor', 'Close marking in the monitor'],
    ['Pegar quadro do playhead', 'Grab frame at playhead'], ['Pontos', 'Points'], ['Área', 'Area'],
    ['◀ Para trás', '◀ Backward'], ['Os dois', 'Both'], ['Para frente ▶', 'Forward ▶'], ['Usar o rastreio', 'Use the track'],
    ['Posição', 'Position'], ['Escala', 'Scale'], ['Rotação', 'Rotation'],
    ['Os clipes selecionados na timeline passam a acompanhar o ponto', 'The clips selected in the timeline will follow the point'], ['Selecionados seguem', 'Selected clips follow'],
    ['Cria um clipe vazio que acompanha o ponto; use o Parent para prender clipes nele', 'Creates an empty clip that follows the point; use Parent to attach clips to it'], ['Criar null', 'Create null'],
    ['Estabilizar o próprio vídeo rastreado:', 'Stabilize the tracked video itself:'], ['O ponto fica parado', 'The point stays still'], ['Travar', 'Lock'],
    ['Tira o tremor e mantém o movimento da câmera', 'Removes the shake and keeps the camera move'], ['Suavizar', 'Smooth out'], ['Suavidade', 'Smoothness'],
    ['Zoom para não mostrar borda preta', 'Zoom in to hide black edges'],
    ['Tira o segundo Motion dos clipes selecionados', 'Removes the second Motion from the selected clips'], ['Tirar dos clipes selecionados', 'Remove from selected clips'],
    ['O movimento vai num segundo Motion: o seu continua no primeiro. Cmd+Z logo depois de aplicar tira o efeito.', 'The movement goes into a second Motion: yours stays in the first one. Cmd+Z right after applying removes the effect.'],
    ['Falta o {n} neste Mac.', '{n} is missing on this Mac.'], ['Esse arquivo não tem vídeo.', 'This file has no video.'],
    ['Não consegui ler esse quadro do vídeo.', 'I could not read that video frame.'], ['Quadro ilegível.', 'Unreadable frame.'],
    ['Não achei o arquivo do clipe: {p}', 'I could not find the clip file: {p}'], ['Lendo o quadro', 'Reading the frame'],
    ['{n}: marque o que o rastreio deve seguir.', '{n}: mark what the tracker should follow.'],
    ['Trecho longo demais para rastrear de uma vez: corte o clipe em pedaços.', 'Section too long to track at once: cut the clip into pieces.'],
    ['Lendo o vídeo {a} de {b}', 'Reading the video {a} of {b}'], ['Lendo o vídeo', 'Reading the video'], ['Rastreando {n} quadros', 'Tracking {n} frames'], ['o rastreador parou', 'the tracker stopped'],
    ['Este quadro não foi rastreado: voltei ao {a}, o último com marca. Ajuste se precisar e clique de novo.', 'This frame was not tracked: I went back to {a}, the last one with a mark. Adjust it if needed and click again.'],
    ['Este quadro não foi rastreado: voltei ao {a}, o primeiro com marca. Ajuste se precisar e clique de novo.', 'This frame was not tracked: I went back to {a}, the first one with a mark. Adjust it if needed and click again.'],
    ['Arraste um retângulo em cima do que deve ser seguido.', 'Drag a rectangle over what should be followed.'], ['Clique em um ou dois pontos da imagem.', 'Click one or two points in the image.'],
    ['Falta o rastreador (bin/ve-track).', 'The tracker is missing (bin/ve-track).'],
    ['Não há quadros antes deste no clipe.', 'There are no frames before this one in the clip.'], ['Não há quadros depois deste no clipe.', 'There are no frames after this one in the clip.'],
    ['Essa área é lisa demais: desenhe sobre algo com bordas ou detalhes.', 'That area is too flat: draw over something with edges or detail.'],
    ['O ponto {n} caiu numa área lisa: marque um canto ou detalhe com contraste.', 'Point {n} landed on a flat area: mark a corner or a detail with contrast.'],
    ['Corrigido: {a} de {b} quadros rastreados.{r*}', 'Corrected: {a} of {b} frames tracked.{r*}'], ['Rastreados {a} de {b} quadros.{r*}', 'Tracked {a} of {b} frames.{r*}'],
    ['Perdeu o alvo {w!}. Voltei ao último quadro bom: ajuste a marca e clique em {b!}.', 'Lost the target {w!}. I went back to the last good frame: adjust the mark and click {b!}.'],
    ['para trás no quadro {a} e para frente no quadro {b}', 'backward at frame {a} and forward at frame {b}'],
    ['para trás no quadro {a}', 'backward at frame {a}'], ['para frente no quadro {a}', 'forward at frame {a}'],
    ['Frente ▶', 'Forward ▶'], ['◀ Trás', '◀ Backward'],
    ['Arraste o playhead para conferir.', 'Drag the playhead to check it.'], ['Confira no controle abaixo da imagem.', 'Check it with the slider below the image.'],
    ['Escolha o lado para rastrear a partir deste quadro.', 'Choose which way to track from this frame.'], ['Para corrigir, arraste a marca e escolha o lado.', 'To correct it, drag the mark and choose a direction.'],
    ['Arraste um retângulo só em cima do objeto.', 'Drag a rectangle over the object only.'], ['Clique: 1 ponto = posição; 2 = também giro e tamanho.', 'Click: 1 point = position; 2 = rotation and size too.'],
    ['Cancelar ajuste', 'Cancel adjustment'], ['quadro {n}', 'frame {n}'],
    ['O clipe rastreado foi cortado ou aparado. Pegue o quadro e rastreie de novo.', 'The tracked clip was cut or trimmed. Grab the frame and track again.'],
    ['Gravando', 'Writing'], ['{n} agora acompanha o rastreio.', '{n} now follows the track.'], ['Criando o null', 'Creating the null'],
    ['O null ficou com outra duração. Desfaça (Cmd+Z) e tente de novo.', 'The null has a different duration. Undo (Cmd+Z) and try again.'],
    ['Null criado em V{n} e selecionado. No Parent, prenda nele o que deve acompanhar.', 'Null created on V{n} and selected. In Parent, attach to it whatever should follow.'],
    ['Suavizado.{r*}', 'Smoothed.{r*}'], ['Travado.{r*}', 'Locked.{r*}'], ['Zoom de {n}% para cobrir as bordas.', '{n}% zoom to cover the edges.'],
    ['O tremor é grande demais para cobrir as bordas mesmo com 3× de zoom.', 'The shake is too strong to cover the edges, even at 3× zoom.'],
    ['Tirado de {n}.', 'Removed from {n}.'], ['Essa marca saiu do vídeo rastreado.', 'That mark left the tracked video.'], ['Esse ponto está fora do vídeo que vai ser rastreado.', 'That point is outside the video to be tracked.'],
    ['O clipe mudou na timeline.{r*}', 'The clip changed in the timeline.{r*}'], ['Clique em Limpar e marque de novo.', 'Click Clear and mark again.'], ['Marque de novo.', 'Mark again.'],
    ['O playhead saiu do clipe marcado.', 'The playhead left the marked clip.'],
    ['Ajuste neste quadro: clique em Frente ▶, ◀ Trás ou Os dois para rastrear daqui.', 'Adjustment on this frame: click Forward ▶, ◀ Backward or Both to track from here.'],
    ['Este quadro ficou fora do rastreio. Frente ▶ ou ◀ Trás levam ao mais perto.', 'This frame is outside the track. Forward ▶ or ◀ Backward take you to the nearest one.'],
    ['Suas marcas são de outro quadro: volte a ele, ou marque de novo aqui.', 'Your marks are from another frame: go back to it, or mark again here.'],
    ['Agora rastreie: ◀ Trás, Os dois ou Frente ▶.', 'Now track: ◀ Backward, Both or Forward ▶.'],
    ['Rastreio no monitor. Arraste a marca para corrigir; Limpar marca de novo.', 'Tracking in the monitor. Drag the mark to correct it; Clear starts over.'],
    ['Marque em cima do vídeo, no Program Monitor.', 'Mark on top of the video, in the Program Monitor.'],

    // ---------- TEMPO ----------
    ['TEMPO', 'TIME'], ['Tempo neste projeto hoje', 'Time on this project today'], ['Abre a aba Tempo', 'Opens the Time tab'],
    ['Pausar', 'Pause'], ['hoje neste projeto', 'today on this project'], ['total: {n}', 'total: {n}'],
    ['Eu dou o play', 'I press Play'], ['Só conta depois que você aperta Play', 'Only counts after you press Play'],
    ['Automático', 'Automatic'], ['Conta sozinho sempre que você usa o Premiere', 'Counts by itself whenever you use Premiere'],
    ['Pausar após', 'Pause after'], ['Tempo sem usar o Premiere até a contagem parar sozinha', 'Time without using Premiere before counting stops by itself'],
    ['Voltar sozinho quando eu mexer', 'Resume by itself when I return'], ['Voltar sozinho', 'Resume by itself'],
    ['Depois de pausar por falta de uso, volta a contar quando você mexer no Premiere', 'After pausing for lack of use, counting resumes when you use Premiere again'],
    ['Usar é mexer no Premiere ou deixar a timeline tocando. Os minutos parados não entram na conta.', 'Using means working in Premiere or letting the timeline play. Idle minutes are not counted.'],
    ['Projetos', 'Projects'], ['Hoje', 'Today'], ['Sem o detalhe por dia.', 'No daily detail.'], ['Nenhum tempo contado ainda.', 'No time counted yet.'],
    ['Contando', 'Counting'], ['sem uso há {n} min', 'idle for {n} min'],
    ['Esperando você mexer no Premiere.', 'Waiting for you to use Premiere.'], ['Pausou sozinho: sem uso desde {h}.', 'Paused by itself: idle since {h}.'],
    ['Pausado por você até o próximo Play.', 'Paused by you until the next Play.'], ['Pausado.', 'Paused.'], ['Aperte Play para começar.', 'Press Play to start.'],
    ['A contagem não respondeu. Reinicie o Premiere.', 'The counter did not respond. Restart Premiere.'],
    ['O tempo está pausado desde {h}. Dê play na aba Tempo.', 'The timer has been paused since {h}. Press Play in the Time tab.'],

    // ---------- TOOLS ----------
    ['Subir', 'Rise'], ['Pop por palavra', 'Pop by word'], ['Máquina de escrever', 'Typewriter'], ['Uma por vez', 'One at a time'], ['Cair', 'Drop'], ['De lado', 'Sideways'],
    ['Batidas', 'Beats'], ['Acha o ritmo da música e marca no próprio clip', 'Finds the rhythm of the music and marks it on the clip itself'],
    ['Entrada ou saída com salto no clip selecionado', 'Bouncy entrance or exit on the selected clip'],
    ['Texto animado', 'Animated text'], ['Texto', 'Text'], ['Cria um texto com animação no playhead', 'Creates animated text at the playhead'],
    ['Contador', 'Counter'], ['Números subindo ou descendo, com prefixo e sufixo', 'Numbers going up or down, with prefix and suffix'],
    ['Legendas', 'Captions'], ['Transcreve a voz do clip selecionado e cria a faixa de legendas', 'Transcribes the voice in the selected clip and creates the caption track'],
    ['Linha pontilhada com bordas e a medida, para dar noção de tamanho', 'Dotted line with end caps and a measurement, to show size'],
    ['Toda batida', 'Every beat'], ['De 2 em 2', 'Every 2'], ['De 4 em 4', 'Every 4'], ['Marcar batidas', 'Mark beats'], ['Apagar marcas', 'Delete marks'],
    ['Selecione a música na timeline. As marcas vão no próprio clip e andam com ele. Apagar tira só as “VE beat” do clip selecionado.', 'Select the music in the timeline. The marks go on the clip itself and move with it. Delete only removes the “VE beat” marks from the selected clip.'],
    ['Na entrada', 'At the start'], ['Na saída', 'At the end'], ['Duração', 'Duration'],
    ['Vale para os clips de vídeo selecionados. Usa a escala ou a posição do Motion.', 'Applies to the selected video clips. Uses the Motion scale or position.'],
    ['Idioma', 'Language'], ['Detectar sozinho', 'Auto-detect'], ['Português', 'Portuguese'], ['Inglês', 'English'], ['Espanhol', 'Spanish'], ['Palavras', 'Words'],
    ['MAIÚSCULAS', 'UPPERCASE'], ['Sem pontuação', 'No punctuation'], ['Criar legendas', 'Create captions'],
    ['Selecione o clip com a voz. A transcrição roda no seu computador. Para mudar o visual, selecione as legendas e use Properties; salve como Track Style para repetir.', 'Select the clip with the voice. The transcription runs on your computer. To change the look, select the captions and use Properties; save it as a Track Style to reuse it.'],
    ['2,5 METROS', '2.5 METERS'], ['Criar no playhead', 'Create at playhead'],
    ['Em Properties: linha (tamanho, posição, rotação, traços e bordas) e texto (posição, tamanho e rotação), separados.', 'In Properties: line (size, position, rotation, dashes and caps) and text (position, size and rotation), separately.'],
    ['Escreva o texto…', 'Type the text…'], ['De', 'From'], ['Antes', 'Before'], ['depois', 'after'], ['Sem casas', 'No decimals'], ['1 casa', '1 decimal'], ['2 casas', '2 decimals'],
    ['Tamanho', 'Size'], ['Altura', 'Height'], ['Contorno', 'Outline'], ['Sombra', 'Shadow'],
    ['Depois de criado, mude texto, fonte, cor e tamanho em Properties. Esticar a camada mantém a entrada e a saída.', 'Once created, change text, font, color and size in Properties. Stretching the layer keeps the entrance and the exit.'],
    ['Preciso do ffmpeg (brew install ffmpeg).', 'I need ffmpeg (brew install ffmpeg).'], ['Preciso do ffmpeg.', 'I need ffmpeg.'],
    ['Preciso do ffmpeg (vem com o YT Downloader, ou: brew install ffmpeg).', 'I need ffmpeg (it comes with YT Downloader, or: brew install ffmpeg).'],
    ['O ffmpeg não leu o áudio de {f}', 'ffmpeg could not read the audio of {f}'], ['O ffmpeg não leu o áudio de: {f}', 'ffmpeg could not read the audio of: {f}'],
    ['Selecione a música na timeline.', 'Select the music in the timeline.'], ['Ouvindo a música', 'Listening to the music'], ['Não achei um ritmo nesse trecho.', 'I could not find a rhythm in this section.'],
    ['{n} marcas no clip', '{n} marks on the clip'], ['{n} marcas de batida apagadas do clip.', '{n} beat marks deleted from the clip.'],
    ['Bounce em {n} clip(s)', 'Bounce on {n} clip(s)'], ['{n} já tinha animação', '{n} already animated'], ['Bounce tirado de {n} clip(s).', 'Bounce removed from {n} clip(s).'],
    ['Escreva o texto.', 'Type the text.'], ['Escreva a medida.', 'Type the measurement.'], ['Colocando na timeline', 'Placing in the timeline'],
    ['Criado em {t}', 'Created on {t}'], ['edite em Properties', 'edit it in Properties'], ['sem ajustar: {n}', 'not adjusted: {n}'],
    ['Falta o motor de transcrição (veja “Legendas” no README).', 'The transcription engine is missing (see “Captions” in the README).'],
    ['Salve o projeto primeiro (o SRT vai para a pasta dele).', 'Save the project first (the SRT goes in its folder).'],
    ['Separando o áudio', 'Extracting the audio'], ['Transcrevendo', 'Transcribing'], ['Não ouvi nenhuma fala nesse trecho.', 'I heard no speech in this section.'],
    ['Criando a faixa', 'Creating the track'], ['{n} legendas na timeline.', '{n} captions in the timeline.'], ['SEU TEXTO AQUI', 'YOUR TEXT HERE'],

    // ---------- AUTOCUT ----------
    ['Calmo', 'Calm'], ['Rápido', 'Fast'],
    ['Selecione o clip com a voz (vídeo + áudio) e clique em ANALISAR.', 'Select the clip with the voice (video + audio) and click ANALYZE.'],
    ['Só os clips selecionados', 'Only the selected clips'], ['SELECIONADOS', 'SELECTED'], ['Entre o In e o Out da timeline', 'Between the timeline In and Out'],
    ['A sequência inteira. A voz é a track do clip selecionado (sem seleção: a primeira com áudio)', 'The whole sequence. The voice is the track of the selected clip (no selection: the first one with audio)'], ['SEQUÊNCIA', 'SEQUENCE'],
    ['VOLUME DO SILÊNCIO', 'SILENCE LEVEL'], ['SILÊNCIO MÍNIMO', 'SHORTEST SILENCE'], ['FALA MÍNIMA', 'SHORTEST SPEECH'], ['FOLGA ANTES', 'PADDING BEFORE'], ['FOLGA DEPOIS', 'PADDING AFTER'],
    ['Barulho mais curto que isso entre dois silêncios (clique, respiração) sai junto. 0 = mantém tudo', 'Noise shorter than this between two silences (click, breath) is cut too. 0 = keeps everything'],
    ['Apaga os silêncios e junta o resto (as outras tracks não andam)', 'Deletes the silences and closes the gaps (the other tracks do not move)'], ['CORTAR E JUNTAR', 'CUT AND CLOSE'],
    ['Apaga os silêncios e deixa o buraco', 'Deletes the silences and leaves the gap'], ['DEIXAR BURACO', 'LEAVE GAPS'],
    ['Corta só as tracks dos clips selecionados', 'Cuts only the tracks of the selected clips'], ['TRACKS SELECIONADAS', 'SELECTED TRACKS'],
    ['Corta todas as tracks da timeline nos mesmos pontos', 'Cuts every timeline track at the same points'], ['TODAS AS TRACKS', 'ALL TRACKS'],
    ['Corta numa cópia da sequência; a original fica intacta', 'Cuts a copy of the sequence; the original stays intact'], ['Cortar numa sequência nova', 'Cut in a new sequence'],
    ['Clique num silêncio para manter ou tirar · Rolagem: zoom · Shift+rolagem: anda · Duplo clique: ver tudo', 'Click a silence to keep or cut it · Scroll: zoom · Shift+scroll: move · Double-click: see all'],
    ['Tira de novo todos os silêncios que você marcou para manter', 'Cuts again every silence you marked to keep'], ['CORTAR TODOS', 'CUT ALL'], ['ANALISAR', 'ANALYZE'], ['CORTAR', 'CUT'],
    ['Volta a timeline como estava antes do último corte', 'Puts the timeline back as it was before the last cut'], ['DESFAZER AUTOCUT', 'UNDO AUTOCUT'],
    ['Em TODAS AS TRACKS, música e b-roll também são cortados.', 'With ALL TRACKS, music and b-roll are cut too.'],
    ['Apagar este ritmo', 'Delete this pace'], ['Salvar os ajustes atuais como um ritmo seu', 'Save the current settings as your own pace'], ['+ Salvar', '+ Save'],
    ['Lendo a timeline', 'Reading the timeline'], ['Procurando silêncios na A{n} ({p})', 'Looking for silences on A{n} ({p})'],
    ['O volume mudou durante a análise: clique em ANALISAR de novo.', 'The level changed during the analysis: click ANALYZE again.'],
    ['Voz na A{n}. Vermelho = sai. Clique num silêncio para mantê-lo e depois em CORTAR.', 'Voice on A{n}. Red = cut. Click a silence to keep it, then CUT.'],
    ['Nenhum silêncio com essas configurações. Suba o VOLUME DO SILÊNCIO.', 'No silence with these settings. Raise the SILENCE LEVEL.'],
    ['{n} CORTES', '{n} CUTS'], ['{n} mantidos', '{n} kept'], ['{n} mantido', '{n} kept'],
    ['Vai sair: silêncio de {a} s em {b}', 'Will be cut: {a} s silence at {b}'], ['Mantido: silêncio de {a} s em {b}', 'Kept: {a} s silence at {b}'],
    ['Cortado (demo)', 'Cut (demo)'], ['Nenhum clip selecionado: escolha TODAS AS TRACKS, ou selecione os clips das tracks a cortar e clique em ANALISAR de novo.', 'No clip selected: choose ALL TRACKS, or select the clips on the tracks to cut and click ANALYZE again.'],
    ['Cortando {n} silêncios', 'Cutting {n} silences'],
    ['Pronto: {a} silêncios tirados ({b} pedaços) em "{n}". A original está intacta.', 'Done: {a} silences removed ({b} pieces) in "{n}". The original is intact.'],
    ['Pronto: {a} silêncios tirados ({b} pedaços). Para voltar: DESFAZER AUTOCUT.', 'Done: {a} silences removed ({b} pieces). To go back: UNDO AUTOCUT.'],
    ['Desfazendo o AutoCut', 'Undoing AutoCut'], ['Você mexeu na timeline depois do corte. Clique de novo para voltar tudo, inclusive essas mudanças.', 'You changed the timeline after the cut. Click again to go back all the way, including those changes.'],
    ['Não consegui voltar tudo; use Cmd+Z.', 'I could not undo everything; use Cmd+Z.'], ['Timeline de volta como antes do corte.', 'The timeline is back as it was before the cut.'],
    ['Mudou o volume ou o trecho: clique em ANALISAR de novo.', 'The level or the range changed: click ANALYZE again.'],
    ['Salvar ritmo', 'Save pace'], ['Guarda o volume, os tempos e as folgas atuais', 'Keeps the current level, times and padding'], ['Ritmo salvo: {n}', 'Pace saved: {n}'],

    // ---------- barra de baixo ----------
    ['Cor sólida', 'Solid color'], ['Escolha a cor: entra no playhead (5 s) na primeira track livre, no tamanho da sequência', 'Choose the color: it goes in at the playhead (5 s) on the first free track, at the sequence size'],
    ['Camada de ajuste', 'Adjustment layer'], ['Por cima dos clips selecionados (ou 5 s no playhead), na primeira track livre', 'Above the selected clips (or 5 s at the playhead), on the first free track'],
    ['Texto novo no playhead (Gráficos › Nova camada › Texto)', 'New text at the playhead (Graphics › New Layer › Text)'],
    ['Colar imagem', 'Paste image'], ['Imagem do clipboard (print, navegador) vira PNG na pasta do projeto e entra no playhead', 'The clipboard image (screenshot, browser) becomes a PNG in the project folder and goes in at the playhead'],
    ['Congelar quadro', 'Freeze frame'], ['O quadro do playhead vira imagem de 2 s na track livre de cima (PNG fica em VE_IMAGENS)', 'The frame at the playhead becomes a 2 s image on the free track above (the PNG goes in VE_IMAGENS)'],
    ['Aninhar', 'Nest'], ['Junta os clips selecionados numa sequência aninhada', 'Puts the selected clips in a nested sequence'],
    ['Desaninhar', 'Unnest'], ['Traz de volta o conteúdo do aninhado selecionado, no mesmo lugar', 'Brings back the contents of the selected nest, in the same place'],
    ['Duplicar', 'Duplicate'], ['Copia os clips selecionados para a track livre de cima, no mesmo tempo', 'Copies the selected clips to the free track above, at the same time'],
    ['Encaixar no quadro', 'Fit to frame'], ['O clip inteiro cabe no quadro (Clip › Video Options › Fit to frame)', 'The whole clip fits in the frame (Clip › Video Options › Fit to frame)'],
    ['Preencher quadro', 'Fill frame'], ['O clip cobre o quadro todo, cortando as sobras (Fill frame)', 'The clip covers the whole frame, cropping the excess (Fill frame)'],
    ['Espelhar', 'Mirror'], ['Efeito Inverter horizontalmente nos clips selecionados', 'Horizontal Flip effect on the selected clips'],
    ['Efeito Transformar nos clips selecionados (tem desfoque de movimento)', 'Transform effect on the selected clips (has motion blur)'],
    ['Copiar efeitos', 'Copy effects'], ['Guarda efeitos, Movimento, Opacidade e keyframes do clip selecionado', 'Keeps the effects, Motion, Opacity and keyframes of the selected clip'],
    ['Colar efeitos', 'Paste effects'], ['Cola nos clips selecionados no tempo original', 'Pastes on the selected clips with the original timing'],
    ['Colar ajustado ao tamanho', 'Paste stretched to fit'], ['A animação estica/encolhe para o tamanho de cada clip', 'The animation stretches or shrinks to the length of each clip'],
    ['Colar no fim do clip', 'Paste at the end of the clip'], ['A animação fica no fim de cada clip (saídas)', 'The animation sits at the end of each clip (exits)'],
    ['Desfazer a última ferramenta', 'Undo the last tool'], ['Desfeito: {n!}', 'Undone: {n!}'], ['CRIAR', 'CREATE'],
    ['Cor {c} em {t} (5 s)', 'Color {c} on {t} (5 s)'], ['Criando a camada de ajuste no projeto', 'Creating the adjustment layer in the project'],
    ['Camada de ajuste em {t} ({d} s)', 'Adjustment layer on {t} ({d} s)'], ['Texto novo no playhead: digite no Monitor do programa', 'New text at the playhead: type in the Program Monitor'],
    ['Imagem {s} em {t}', 'Image {s} on {t}'], ['salva em {p}', 'saved in {p}'], ['O Premiere não exportou o quadro.', 'Premiere did not export the frame.'],
    ['Quadro congelado (2 s) em {t}', 'Frozen frame (2 s) on {t}'], ['PNG em VE_IMAGENS', 'PNG in VE_IMAGENS'], ['Aninhado', 'Nested'], ['Aninhado em {n}. Para voltar, Cmd+Z na timeline.', 'Nested in {n}. To go back, Cmd+Z in the timeline.'],
    ['O Premiere não copiou o conteúdo do aninhado. O aninhado foi tirado: use Cmd+Z.', 'Premiere did not copy the contents of the nest. The nest was removed: use Cmd+Z.'],
    ['Desaninhado: {n} clip(s) de {s}', 'Unnested: {n} clip(s) from {s}'], ['Duplicado em {t}', 'Duplicated on {t}'],
    ['O Premiere não copiou. Clique na timeline e tente de novo.', 'Premiere did not copy. Click the timeline and try again.'],
    ['Clip encaixado no quadro', 'Clip fitted to the frame'], ['Clip preenchendo o quadro', 'Clip filling the frame'], ['{e} em {n} clip(s)', '{e} on {n} clip(s)'],
    ['Selecione um clip só (o áudio linkado pode ir junto).', 'Select a single clip (its linked audio can go along).'],
    ['Estilo copiado de {n}. Selecione outros clips e use COLAR.', 'Style copied from {n}. Select other clips and use PASTE.'],
    ['Quadro preenchido em {n} clip(s)', 'Frame filled on {n} clip(s)'], ['Encaixado no quadro: {n} clip(s)', 'Fitted to the frame: {n} clip(s)'], ['{n} ficou como estava', '{n} left as it was'],
    ['Estilo de {a} em {n} clip(s)', 'Style from {a} on {n} clip(s)'], ['FX copiado: {n}', 'FX copied: {n}'],
    ['Use COPIAR FX num clip primeiro.', 'Use COPY FX on a clip first.'], ['A aba BINDS não carregou.', 'The BINDS tab did not load.'],

    // ---------- BINDS ----------
    ['Salvar o clipe selecionado (cola de volta no playhead)', 'Save the selected clip (pastes back at the playhead)'], ['+ Clipe', '+ Clip'],
    ['Salvar só os efeitos/animação do clip selecionado (aplica em outros clips)', 'Save only the effects/animation of the selected clip (applies to other clips)'], ['+ Efeito', '+ Effect'],
    ['Busca rápida (⌘K): binds e efeitos do Premiere', 'Quick search (⌘K): binds and Premiere effects'], ['Modo de colagem dos clipes', 'How clips are pasted'],
    ['Cola por cima (Cmd+V)', 'Pastes over (Cmd+V)'], ['Sobrescrever', 'Overwrite'], ['Empurra a timeline (Shift+Cmd+V)', 'Pushes the timeline (Shift+Cmd+V)'], ['Inserir', 'Insert'],
    ['Selecione um clipe na timeline e salve.', 'Select a clip in the timeline and save it.'], ['Desfazer o último bind usado', 'Undo the last bind used'],
    ['Meus binds', 'My binds'], ['Exportar, importar, ordem, tecla da busca', 'Export, import, order, search key'],
    ['EXPORTAR PASTA ABERTA', 'EXPORT OPEN FOLDER'], ['IMPORTAR BINDS', 'IMPORT BINDS'], ['TODAS', 'ALL'], ['EFEITO', 'EFFECT'], ['Buscar…', 'Search…'],
    ['Nenhum bind salvo ainda.', 'No binds saved yet.'], ['Busca rápida', 'Quick search'], ['bind, efeito do Premiere ou zoom (ex.: 130)', 'bind, Premiere effect or zoom (e.g. 130)'],
    ['↑↓ ESCOLHE · ENTER USA · ⌘ENTER VIRA BIND · ESC FECHA', '↑↓ CHOOSE · ENTER USES · ⌘ENTER MAKES A BIND · ESC CLOSES'],
    ['Tecla de atalho', 'Shortcut key'], ['APERTE A TECLA', 'PRESS THE KEY'], ['TIRAR A TECLA', 'REMOVE THE KEY'], ['JUNTAR', 'COMBINE'],
    ['F1–F20, teclado numérico ou combinação com ⌘ / ⌃ / ⌥. As teclas só funcionam com o Premiere na frente.', 'F1–F20, numeric keypad or a combination with ⌘ / ⌃ / ⌥. Keys only work while Premiere is in front.'],
    ['O Windows bloqueou o teclado. Abra o Premiere sem ser como administrador.', 'Windows blocked the keyboard. Open Premiere without administrator rights.'],
    ['O Premiere não respondeu. Tente de novo (ou dê duplo clique na versão para recarregar).', 'Premiere did not respond. Try again (or double-click the version number to reload).'],
    ['O Premiere demorou demais para responder. Tente de novo.', 'Premiere took too long to respond. Try again.'],
    ['Arquivo não encontrado. O bind pode ter sido apagado ou o disco desconectado.', 'File not found. The bind may have been deleted or the drive disconnected.'],
    ['Erro desconhecido.', 'Unknown error.'], ['Lendo seleção', 'Reading the selection'],
    ['Para salvar um EFEITO selecione um clip só (o áudio linkado pode ir junto).', 'To save an EFFECT select a single clip (its linked audio can go along).'],
    ['Salvar clipe', 'Save clip'], ['Salvar efeito', 'Save effect'], ['{n} itens', '{n} items'], ['{n} item', '{n} item'], ['instantâneo', 'instant'],
    ['Salvo: {n+}', 'Saved: {n+}'], ['Efeito salvo: {n+}', 'Effect saved: {n+}'], ['no ⋯ dá para pôr uma tecla', 'use ⋯ to add a key'], ['Copiando da timeline', 'Copying from the timeline'],
    ['O Premiere não copiou. Clique na timeline, aperte {k} e salve de novo.', 'Premiere did not copy. Click the timeline, press {k} and save again.'], ['Clipboard vazio.', 'Empty clipboard.'],
    ['aplica nos clips selecionados', 'applies to the selected clips'], ['{n} ITEM(S)', '{n} ITEM(S)'],
    ['Calma: ainda estou aplicando o anterior.', 'Hold on: still applying the previous one.'], ['Usado: {n}', 'Used: {n}'],
    ['Arquivos deste bind sumiram.', 'The files of this bind are gone.'], ['Arquivos deste efeito sumiram.', 'The files of this effect are gone.'],
    ['O Premiere não colou (tempo esgotado). Tente de novo.', 'Premiere did not paste (timed out). Try again.'],
    ['Colado em {t}: {n+}', 'Pasted on {t}: {n+}'], ['Colado no playhead: {n+}', 'Pasted at the playhead: {n+}'], ['Colado: {n+}', 'Pasted: {n+}'],
    ['não deu para esticar até o corte (mídia curta)', 'could not stretch to the cut (media too short)'], ['até o próximo corte', 'up to the next cut'], ['mídia curta para chegar ao corte', 'media too short to reach the cut'],
    ['{n} aplicado em {c} clip', '{n} applied to {c} clip'], ['{n} aplicado em {c} clips', '{n} applied to {c} clips'],
    ['{n} aplicado em {c} (ajustado ao tamanho)', '{n} applied to {c} (stretched to fit)'], ['{n} aplicado em {c} (no fim do clip)', '{n} applied to {c} (at the end of the clip)'],
    ['Aplicando {n} ({p})', 'Applying {n} ({p})'],
    ['Escala {z}% em {c} ({k} com keyframes ficou como estava)', 'Scale {z}% on {c} ({k} with keyframes left as it was)'], ['Escala {z}% em {c}', 'Scale {z}% on {c}'],
    ['Uma parte deste combo foi apagada. Exclua o combo e monte de novo.', 'Part of this combo was deleted. Delete the combo and build it again.'], ['{a} nos selecionados + {b} no playhead', '{a} on the selected + {b} at the playhead'],
    ['Renomear', 'Rename'], ['APAGAR (E {n} COMBO)?', 'DELETE (AND {n} COMBO)?'], ['CLIQUE DE NOVO PARA APAGAR', 'CLICK AGAIN TO DELETE'], ['EXCLUIR', 'DELETE'], ['Apagado: {n}', 'Deleted: {n}'], ['RENOMEAR', 'RENAME'],
    ['TECLA {k}', 'KEY {k}'], ['TROCAR', 'CHANGE'], ['+ TECLA', '+ KEY'], ['O clipe colado termina no próximo corte da timeline', 'The pasted clip ends at the next cut in the timeline'], ['ATÉ O PRÓXIMO CORTE', 'UP TO THE NEXT CUT'], ['JUNTAR COM EFEITO', 'COMBINE WITH EFFECT'],
    ['A animação estica/encolhe para ocupar o clip inteiro', 'The animation stretches or shrinks to fill the whole clip'], ['AJUSTAR AO TAMANHO DO CLIP', 'STRETCH TO CLIP LENGTH'],
    ['A animação fica no fim do clip (saídas)', 'The animation sits at the end of the clip (exits)'], ['ANIMAÇÃO NO FIM DO CLIP', 'ANIMATION AT CLIP END'],
    ['Cola também posição, escala e opacidade do clip de onde o bind foi salvo', 'Also pastes position, scale and opacity from the clip the bind was saved from'], ['LEVAR MOVIMENTO E OPACIDADE', 'INCLUDE MOTION AND OPACITY'],
    ['JUNTAR COM CLIPE', 'COMBINE WITH CLIP'], ['→ SEM PASTA', '→ NO FOLDER'], ['Vai terminar no próximo corte: {n}', 'Will end at the next cut: {n}'], ['Tamanho original: {n}', 'Original length: {n}'],
    ['Cola também movimento e opacidade: {n}', 'Also pastes motion and opacity: {n}'], ['Cola só o efeito: {n}', 'Pastes only the effect: {n}'],
    ['Animação a partir do início do clip: {n}', 'Animation from the start of the clip: {n}'], ['Animação ajustada ao tamanho do clip: {n}', 'Animation stretched to the clip length: {n}'], ['Animação no fim do clip: {n}', 'Animation at the end of the clip: {n}'],
    ['Movido: {n}', 'Moved: {n}'], ['Salve um EFEITO primeiro (+ EFEITO).', 'Save an EFFECT first (+ EFFECT).'], ['Salve um CLIPE primeiro (+ CLIPE).', 'Save a CLIP first (+ CLIP).'],
    ['JUNTAR {n} COM EFEITO', 'COMBINE {n} WITH EFFECT'], ['JUNTAR {n} COM CLIPE', 'COMBINE {n} WITH CLIP'], ['Combo criado: {n+}', 'Combo created: {n+}'], ['efeito nos selecionados + clipe no playhead', 'effect on the selected + clip at the playhead'],
    ['Nenhum bind de vídeo ainda.', 'No video binds yet.'], ['Nenhum bind de áudio ainda.', 'No audio binds yet.'], ['Nenhum efeito ainda. Selecione um clip com efeitos e clique + EFEITO.', 'No effects yet. Select a clip with effects and click + EFFECT.'],
    ['TODAS AS PASTAS', 'ALL FOLDERS'], ['Duplo clique: renomear (nome vazio apaga a pasta)', 'Double-click: rename (an empty name deletes the folder)'], ['Nova pasta', 'New folder'], ['MAIS USADOS', 'MOST USED'], ['Nada encontrado.', 'Nothing found.'],
    ['Clique: cola no playhead', 'Click: pastes at the playhead'], ['arraste para a timeline: cola onde soltar', 'drag to the timeline: pastes where you drop it'], ['Clique: aplica nos clips selecionados', 'Click: applies to the selected clips'],
    ['Clique: aplica nos clips selecionados (efeito do Premiere)', 'Click: applies to the selected clips (Premiere effect)'], ['Clique: efeito nos selecionados + clipe no playhead', 'Click: effect on the selected + clip at the playhead'], ['arraste na lista: reordena', 'drag in the list: reorders'],
    ['AJUSTA AO CLIP', 'STRETCHES TO CLIP'], ['NO FIM', 'AT THE END'], ['EFEITO + CLIPE', 'EFFECT + CLIP'], ['{n} ITENS', '{n} ITEMS'], ['ATÉ O CORTE', 'UP TO THE CUT'], ['Opções', 'Options'],
    ['ORDEM: {o!}', 'ORDER: {o!}'], ['MINHA', 'MINE'], ['TECLA DA BUSCA RÁPIDA: {k!}', 'QUICK SEARCH KEY: {k!}'], ['NENHUMA', 'NONE'], ['Ex.: WHOOSH, ZOOMS, TRANSIÇÕES', 'E.g. WHOOSH, ZOOMS, TRANSITIONS'],
    ['Pasta criada: {n+}', 'Folder created: {n+}'], ['os próximos binds salvos entram nela', 'the next binds you save go in it'], ['Renomear pasta', 'Rename folder'], ['Deixe vazio para apagar a pasta (os binds voltam para SEM PASTA)', 'Leave it empty to delete the folder (its binds go back to NO FOLDER)'],
    ['Pasta apagada: {n} (nenhum bind foi apagado)', 'Folder deleted: {n} (no binds were deleted)'],
    ['Para arrastar binds de vídeo preciso do ffmpeg (vem com o YT Downloader). Clique para colar.', 'To drag video binds I need ffmpeg (it comes with YT Downloader). Click to paste instead.'],
    ['Solte numa track da timeline (ou na lista para reordenar)', 'Drop on a timeline track (or in the list to reorder)'],
    ['Nada foi solto na timeline. Arraste o bind até uma track de vídeo.', 'Nothing was dropped on the timeline. Drag the bind onto a video track.'], ['Nada foi solto na timeline. Arraste o bind até uma track de áudio.', 'Nothing was dropped on the timeline. Drag the bind onto an audio track.'],
    ['O marcador mexeu na timeline e não consegui desfazer. Use Cmd+Z e cole de novo.', 'The placeholder changed the timeline and I could not undo it. Use Cmd+Z and paste again.'],
    ['Com a ordem MAIS USADOS não dá para reordenar. Troque no ⋯ MENU.', 'You cannot reorder with the MOST USED order. Change it in the ⋯ MENU.'], ['Ordem salva: {n} agora é {p}', 'Order saved: {n} is now {p}'],
    ['O Hub antigo está aberto e já cuida das teclas. Feche ele para usar as daqui.', 'The old Hub is open and already handles the keys. Close it to use these.'],
    ['TECLAS OFF', 'KEYS OFF'], ['TECLAS {n}', 'KEYS {n}'], ['ESPERANDO O PREMIERE', 'WAITING FOR PREMIERE'], ['SEM TECLAS', 'NO KEYS'], ['BUSCA RÁPIDA', 'QUICK SEARCH'],
    ['Tecla {k} → busca rápida', 'Key {k} → quick search'], ['Tecla {k} → {n}', 'Key {k} → {n}'], ['Tecla tirada', 'Key removed'], ['TECLA NÃO SUPORTADA', 'KEY NOT SUPPORTED'],
    ['Sozinha essa tecla atrapalharia o Premiere. Use F1–F20, teclado numérico ou junte com {k}', 'On its own that key would get in the way of Premiere. Use F1–F20, the numeric keypad or combine it with {k}'],
    ['Virar bind (para pôr tecla)', 'Make it a bind (to add a key)'], ['Virou bind: {n+}', 'Now a bind: {n+}'], ['Exportar binds', 'Export binds'], ['Importar binds', 'Import binds'], ['Nada para exportar nesta pasta.', 'Nothing to export in this folder.'],
    ['Exportado: {n} bind(s) → {f}', 'Exported: {n} bind(s) → {f}'], ['Não consegui exportar: {m!}', 'I could not export: {m!}'], ['Esse arquivo não é um pacote de binds do VE_HUB.', 'That is not a VE_HUB binds package.'],
    ['Importado: {n} bind(s) na pasta {f}', 'Imported: {n} bind(s) into the folder {f}'], ['Não consegui importar: {m!}', 'I could not import: {m!}'],

    // ---------- respostas do Premiere (host.jsx) ----------
    ['A sequência aberta mudou. Nada foi cortado: abra a sequência certa e analise de novo.', 'The open sequence changed. Nothing was cut: open the right sequence and analyze again.'],
    ['A sequência aninhada está vazia.', 'The nested sequence is empty.'], ['A sequência mudou. Tente de novo.', 'The sequence changed. Try again.'],
    ['A timeline mudou depois da análise. Nada foi cortado: clique em ANALISAR de novo.', 'The timeline changed after the analysis. Nothing was cut: click ANALYZE again.'],
    ['Abra a sequência onde o AutoCut foi feito.', 'Open the sequence where the AutoCut was made.'], ['Abra a sequência onde o efeito foi aplicado.', 'Open the sequence where the effect was applied.'], ['Abra a sequência onde o zoom foi feito.', 'Open the sequence where the zoom was made.'],
    ['Abra a sequência que foi analisada.', 'Open the sequence that was analyzed.'], ['Abra um projeto no Premiere.', 'Open a project in Premiere.'], ['Abra uma sequência na timeline.', 'Open a sequence in the timeline.'],
    ['Arquivo não encontrado: {p}', 'File not found: {p}'], ['Efeito não encontrado no Premiere: {n}', 'Effect not found in Premiere: {n}'], ['Efeito não encontrado: {n}', 'Effect not found: {n}'],
    ['Marque o In (I) e o Out (O) na timeline.', 'Set the In (I) and Out (O) in the timeline.'], ['Modelo não encontrado: {p}', 'Template not found: {p}'], ['Nenhuma sequência aberta.', 'No sequence open.'],
    ['Não achei a sequência desse aninhado.', 'I could not find the sequence of that nest.'], ['Não achei o SRT importado.', 'I could not find the imported SRT.'], ['Não achei o clipe {n} na timeline.', 'I could not find the clip {n} in the timeline.'],
    ['Não achei o clipe na timeline.', 'I could not find the clip in the timeline.'], ['Não achei o clipe na timeline: {n}', 'I could not find the clip in the timeline: {n}'], ['Não achei o clipe pai.', 'I could not find the parent clip.'],
    ['Não achei track de vídeo livre.', 'I could not find a free video track.'], ['Não achei track livre no playhead.', 'I could not find a free track at the playhead.'], ['Não achei trilha de vídeo livre acima do clipe.', 'I could not find a free video track above the clip.'],
    ['Não achei áudio de arquivo na track A{n} (sequência aninhada não dá para analisar).', 'I could not find file audio on track A{n} (a nested sequence cannot be analyzed).'],
    ['Não consegui colocar {n} (track travada?).', 'I could not place {n} (locked track?).'], ['O AutoCut já foi desfeito.', 'That AutoCut was already undone.'], ['O Premiere não aceitou o segundo Motion em {n}.', 'Premiere did not accept the second Motion on {n}.'],
    ['O Premiere não conseguiu colocar o modelo.', 'Premiere could not place the template.'], ['O Premiere não conseguiu importar o arquivo.', 'Premiere could not import the file.'],
    ['O Premiere não criou a faixa. O SRT está na pasta VE Legendas: arraste para a timeline.', 'Premiere did not create the track. The SRT is in the VE Legendas bin: drag it to the timeline.'],
    ['O Premiere não criou o clipe vazio. Crie um em File > New > Transparent Video, selecione-o e use Seguir.', 'Premiere did not create the empty clip. Create one in File > New > Transparent Video, select it and use Selected clips follow.'],
    ['O Premiere não duplicou a sequência. Nada foi cortado.', 'Premiere did not duplicate the sequence. Nothing was cut.'], ['O Premiere não importou o SRT.', 'Premiere did not import the SRT.'], ['O Premiere não importou {p}', 'Premiere did not import {p}'],
    ['O Premiere não pôs o clipe vazio na timeline.', 'Premiere did not place the empty clip in the timeline.'], ['O Premiere não removeu o efeito.', 'Premiere did not remove the effect.'],
    ['O clipe rastreado saiu do lugar ou foi apagado. Rastreie de novo.', 'The tracked clip moved or was deleted. Track it again.'], ['O clipe rastreado saiu do lugar ou foi apagado.', 'The tracked clip moved or was deleted.'],
    ['O clipe é longo demais (mais de 20 minutos).', 'The clip is too long (over 20 minutes).'], ['O clipe filho é longo demais (mais de 20 minutos).', 'The child clip is too long (over 20 minutes).'],
    ['O pai está com velocidade alterada: ainda não dá para seguir.', 'The parent has a changed speed: it cannot be followed yet.'], ['Os clips mudaram depois do zoom: não mexi em nada.', 'The clips changed after the zoom: I did not touch anything.'],
    ['Pare o playhead em cima de um vídeo (não vale imagem, título nem sequência aninhada).', 'Park the playhead over a video (not an image, title or nested sequence).'], ['Salve o projeto primeiro (a imagem vai para a pasta dele).', 'Save the project first (the image goes in its folder).'],
    ['Selecione na timeline o clip com a voz (o áudio precisa estar selecionado junto).', 'In the timeline, select the clip with the voice (its audio must be selected too).'],
    ['Selecione na timeline os clips de áudio que vão receber o efeito.', 'In the timeline, select the audio clips that will get the effect.'], ['Selecione na timeline os clips de vídeo que vão receber o efeito.', 'In the timeline, select the video clips that will get the effect.'],
    ['Selecione na timeline os clips que vão receber o efeito.', 'In the timeline, select the clips that will get the effect.'], ['Selecione na timeline os clips de vídeo.', 'Select the video clips in the timeline.'],
    ['Selecione o clipe que tem o segundo Motion.', 'Select the clip that has the second Motion.'], ['Selecione um clip aninhado (sequência) na timeline.', 'Select a nested clip (sequence) in the timeline.'], ['Selecione um clip de vídeo na timeline.', 'Select a video clip in the timeline.'],
    ['Selecione um ou mais clipes na timeline.', 'Select one or more clips in the timeline.'], ['Selecione um ou mais clips na timeline.', 'Select one or more clips in the timeline.'], ['Sequência de origem sumiu.', 'The source sequence is gone.'],
    ['não achei os clips colados', 'I could not find the pasted clips'], ['sem corte depois do playhead', 'no cut after the playhead'], ['A escala desse clip tem keyframes: não mexi.', 'The scale of that clip has keyframes: I did not touch it.'],
    ['Esse clip já tem animação nessa propriedade. Para quicar entre os keyframes, use Quicar na aba CURVAS.', 'That clip already has animation on that property. To bounce between the keyframes, use Bounce in the CURVES tab.'], ['{n} clip(s) mudou de lugar ou de efeitos: tire o efeito no Effect Controls.', '{n} clip(s) moved or changed effects: remove the effect in Effect Controls.'], ['confira os efeitos do clip', 'check the clip effects'],
    ['Este rastreio é de outra sequência. Abra aquela sequência ou rastreie de novo.', 'This track is from another sequence. Open that sequence or track again.'],
    ['Selecione o clipe que vai seguir. Para firmar o próprio vídeo rastreado, use Travar ou Suavizar.', 'Select the clip that will follow. To steady the tracked video itself, use Lock or Smooth out.'],
    ['Selecione na timeline o clipe que vai seguir, num trecho que cruze o rastreado.', 'In the timeline, select the clip that will follow, in a section that overlaps the tracked one.']
  ];

  var ATTRS = ['title', 'placeholder', 'data-tip'];
  var lang = 'pt', exact = {}, rules = [], cache = new Map(), nodes = new WeakMap(), back = new Map(), watcher = null;

  // no Windows as teclas e os nomes de programas são outros, nos dois idiomas
  function local(s) {
    if (!VE.WIN) return s;
    return s.replace(/Shift\+Cmd/g, 'Ctrl+Shift').replace(/Cmd/g, 'Ctrl').replace(/⌘ \/ ⌃ \/ ⌥/g, 'Ctrl / Alt').replace(/⌘/g, 'Ctrl+')
      .replace(/brew install ffmpeg/g, 'winget install Gyan.FFmpeg').replace(/brew upgrade yt-dlp/g, 'winget upgrade yt-dlp.yt-dlp')
      .replace(/pasta do Finder/g, 'pasta do Explorador').replace(/no Finder/g, 'no Explorador').replace(/Finder folder/g, 'folder').replace(/in Finder/g, 'in Explorer')
      .replace(/neste Mac/g, 'neste PC').replace(/on this Mac/g, 'on this PC');
  }
  var HOLE = /(\{\w[!+*]?\})/;
  function learn(pt, en) {
    if (!HOLE.test(pt)) { exact[pt] = exact[local(pt)] = [pt, en]; return; }
    var names = [], key = '';
    var re = pt.split(HOLE).map(function (part) {
      if (HOLE.test(part)) { names.push([part[1], part[2]]); return part[2] === '*' ? '([\\s\\S]*?)' : '([\\s\\S]+?)'; }
      if (part.length > key.length) key = part;
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    rules.push({ re: new RegExp('^' + re + '$'), key: key, names: names, pt: pt, en: en });
  }
  // a fila do Download mostra tudo em maiúsculas
  function upper(s) { return s.split(HOLE).map(function (p) { return HOLE.test(p) ? p : p.toUpperCase(); }).join(''); }
  WORDS.forEach(function (w) { learn(w[0], w[1]); });
  WORDS.forEach(function (w) { var u = upper(w[0]); if (HOLE.test(u) ? u !== w[0] : !exact[u]) learn(u, upper(w[1])); });
  rules.sort(function (a, b) { return b.key.length - a.key.length; });      // a frase mais completa ganha

  function parts(s, sep, from) {
    var list = s.split(sep), some = false;
    for (var i = from || 0; i < list.length; i++) { var t = find(list[i]); if (t !== null) { list[i] = t; some = true; } }
    return some ? list.join(sep) : null;
  }
  // a tradução para o idioma ligado, ou null se o texto não é do Hub (nome de clip, arquivo, pasta...)
  function find(s) {
    if (Object.prototype.hasOwnProperty.call(exact, s)) return local(exact[s][lang === 'en' ? 1 : 0]);
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i], m = s.indexOf(rule.key) >= 0 && rule.re.exec(s);
      if (!m) continue;
      var got = {};
      rule.names.forEach(function (n, k) {
        var v = m[k + 1], lead = /^\s*/.exec(v)[0], t = null;
        if (n[1] === '+') t = parts(v, ' · ', 1);
        else if (n[1] && v.trim()) { t = find(v.trim()); if (t !== null) t = lead + t; }
        got[n[0]] = t === null ? v : t;
      });
      return local(lang === 'en' ? rule.en : rule.pt).replace(/\{(\w)[!+*]?\}/g, function (_, n) { return got[n]; });
    }
    if (s.indexOf('\n') > 0) { var cut = s.indexOf('\n'), first = find(s.slice(0, cut)); return first === null ? null : first + s.slice(cut); }
    if (s.indexOf(' — ') > 0) return parts(s, ' — ');
    if (s.indexOf(' · ') > 0) return parts(s, ' · ');
    if (s.indexOf(': ') > 0) return parts(s, ': ', 1);      // "nome do clip: aviso"
    return null;
  }
  function t(s) {
    if (typeof s !== 'string' || (lang === 'pt' && !VE.WIN) || !/[A-Za-zÀ-ú]/.test(s)) return s;
    if (cache.has(s)) return cache.get(s);
    var a = /^\s*/.exec(s)[0], z = /\s*$/.exec(s)[0], got = find(s.trim().replace(/[ \t]{2,}/g, ' ')), out = got === null ? s : a + got + z;
    if (cache.size > 4000) cache.clear();
    cache.set(s, out);
    return out;
  }

  // ---------- página ----------
  function put(store, key, cur, set) {
    var was = store[key], src = was && was.out === cur ? was.src : cur;
    // a dica (data-tip) nasce do title já traduzido
    if (!was && key === 'data-tip' && back.has(cur)) src = back.get(cur);
    var out = t(src);
    store[key] = { src: src, out: out };
    if (out !== src && key !== 'text') { if (back.size > 4000) back.clear(); back.set(out, src); }
    if (out !== cur) set(out);
  }
  function memory(node) { var m = nodes.get(node); if (!m) nodes.set(node, m = {}); return m; }
  function text(node) {
    var p = node.parentNode;
    if (!p || p.nodeName === 'SCRIPT' || p.nodeName === 'STYLE') return;
    // nome de arquivo, bind ou pasta fica como o usuário escreveu
    if (p.classList && p.classList.contains('t') && node.nodeValue !== 'Arquivos soltos na raiz' && !nodes.has(node)) return;
    put(memory(node), 'text', node.nodeValue, function (v) { node.nodeValue = v; });
  }
  function attrs(el) {
    if (el.classList.contains('tile')) return;
    ATTRS.forEach(function (a) { var v = el.getAttribute(a); if (v) put(memory(el), a, v, function (n) { el.setAttribute(a, n); }); });
  }
  function walk(root) {
    if (root.nodeType === 3) return text(root);
    if (root.nodeType !== 1) return;
    attrs(root);
    var it = document.createTreeWalker(root, 5), n;     // elementos e textos
    while ((n = it.nextNode())) if (n.nodeType === 3) text(n); else attrs(n);
  }
  function changed(list) {
    list.forEach(function (r) {
      if (r.type === 'childList') Array.prototype.forEach.call(r.addedNodes, walk);
      else if (r.type === 'characterData') text(r.target);
      else attrs(r.target);
    });
    watcher.takeRecords();      // o que nós mesmos acabamos de trocar
  }

  function setLang(next) {
    lang = next === 'en' ? 'en' : 'pt';
    cache.clear();
    document.documentElement.lang = lang === 'en' ? 'en' : 'pt-BR';
    var b = document.getElementById('lang');
    if (b) Array.prototype.forEach.call(b.children, function (x) { x.classList.toggle('on', x.dataset.l === lang); });
    walk(document.body);
    if (watcher) watcher.takeRecords();
    if (window.VE_APP) window.VE_APP.post({ t: 'lang', en: lang === 'en' });      // menus da janela separada (Mac)
  }
  VE.t = t;
  VE.lang = function () { return lang; };
  VE.startLang = function () {
    watcher = new MutationObserver(changed);
    watcher.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    setLang(VE.hub('lang'));
    document.getElementById('lang').addEventListener('click', function () {
      var next = lang === 'en' ? 'pt' : 'en';
      VE.hub('lang', next);
      setLang(next);
    });
  };
  VE.setLang = setLang;       // testes
})();
