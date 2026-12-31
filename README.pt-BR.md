# Viny Edits Hub · Viny Edits

[English](README.md) · **Português**

Hub de ferramentas para o Adobe Premiere Pro, no macOS e no Windows (experimental). Um painel só, com abas, no visual retrô da Viny Edits. Em português ou inglês: troque em **PT | EN**, no topo.

<a href="https://github.com/viny-editor/VE_HUB/releases/download/v1.29.0/VE_HUB-1.29.0.zxp"><img src="docs/img/baixar.svg" alt="Baixar o instalador (.zxp)" width="360" height="72"></a>

**[Guia com fotos: o que cada função faz](https://viny-editor.github.io/VE_HUB/pt-br.html)**

| Aba | O que faz |
|---|---|
| **BINDS** | Salva **clipes** (cola no playhead, nas tracks de origem, ou onde você soltar arrastando para a timeline) e **efeitos** (efeitos, Movimento, Opacidade, Volume e keyframes que você aplica em outros clips). Tem teclas de atalho, busca rápida (⌘K) com os efeitos do Premiere, pastas, combos, desfazer e exportar/importar. |
| **DOWNLOAD** | Cola o link do YouTube e o plugin baixa sozinho, com o `yt-dlp` (vídeo 1080p/720p/máx ou áudio WAV/MP3, inteiro ou só um trecho). Quando termina, importa no projeto em `YT Downloads ▸ Vídeos / SFX / B-roll` e, se quiser, já coloca no playhead. |
| **ASSETS** | Linka suas pastas de SFX e assets e navega por elas dentro do Premiere: ouve o áudio com um clique, busca em todas as subpastas, filtra por áudio / vídeo / imagem e **arrasta direto para a timeline** (ou dá duplo clique para cair no playhead, numa track livre). |
| **Barra de ícones** (fixa embaixo, em todas as abas) | Ferramentas rápidas: camada de ajuste (por cima da seleção), texto, colar imagem do clipboard (o PNG fica em `VE_IMAGENS` na pasta do projeto), congelar quadro, aninhar, desaninhar, duplicar na track de cima, encaixar no quadro, espelhar, Transform, e copiar/colar estilo (no tempo original, ajustado ao clip ou no fim). |
| **WATCH** | Liga uma pasta do Finder ao projeto, vigia as subpastas marcadas e importa o que chegar para bins com o mesmo nome. **Organizar projeto** leva o que está solto no projeto para as pastas padrão (Nest, Sequências, Sfx, Trilha Sonora, Renders, Assets, Outros), na hora ou sozinho. |
| **TOOLS** | Marcar as batidas no próprio clip da música, bounce (entrada/saída), texto animado e contador de números como modelos `.mogrt` editáveis em Properties (pasta `mogrt/`, gerados por `helper/criar-mogrt.jsx` + `helper/ajustar-mogrt.py`), legendas e escala. **Parent** e **Track** também ficam aqui. |
| **CURVAS** | Editor de curva livre em Valor ou Velocidade (pontos, alças e curvas salvas, mais os prontos) aplicado entre os keyframes dos clips selecionados. No Mac com Apple Silicon e no Windows grava o ease nativo nos keyframes (⌘Z ou Ctrl+Z desfaz) e mostra o gráfico em cima dos keyframes do Effect Controls, acompanhando seleção, zoom e rolagem, para arrastar as alças ali. No Mac, o gráfico abre na propriedade que tem keyframes escolhidos no Effect Controls, suaviza várias propriedades de uma vez e tem Quicar e Elástico. Um botão ao lado do funil, embaixo do Effect Controls, abre sem precisar do Hub. F9 / Shift+F9 / ⌘⇧F9 suavizam os keyframes escolhidos (chegada, saída), e o botão direito tem curvas prontas e salvas (com o mod Better Premiere instalado, o F9 fica com ele). Esse gráfico direto, o botão, o F9 e o menu precisam do Premiere 27.0; nas outras versões fica o gráfico anterior. **Tirar curva** deixa só os seus keyframes, com movimento linear. |
| **TOOLS › Parent** | Um clipe (filho) segue Posição, Escala e Rotação de outro (pai), num segundo efeito Motion calculado. Com o Hub aberto, o que mudar no pai ou no filho recalcula sozinho. |
| **TOOLS › Track** | Rastreia pontos ou uma área de um vídeo (Mac com Apple Silicon e `ffmpeg`). Outros clipes passam a seguir o ponto, dá para criar um null ou estabilizar o próprio vídeo (Travar / Suavizar), e dá para marcar direto no Program Monitor. |
| **AUTOCUT** | Tira os silêncios do clip de voz selecionado: ANALISAR mostra numa barra o que sai, CORTAR corta e junta (ou deixa o buraco). Volume do silêncio, duração mínima e folga ajustáveis. Precisa do ffmpeg. |
| **TEMPO** | Conta quanto tempo você passa em cada projeto. Você dá o play, ou ele conta sozinho sempre que você usa o Premiere, e pausa depois de 2, 5, 10 ou 15 minutos sem uso. Os minutos parados não entram na conta. |

## Uso rápido

**ASSETS**
- **+ PASTA** linka uma pasta. Dá para linkar várias e trocar no seletor. O **×** deslinka, sem apagar nada do disco.
- Um clique seleciona e, se for áudio, toca a prévia. ⌘+clique ou Shift+clique selecionam vários.
- Para levar à timeline, arraste para a timeline ou para o painel Projeto (vão todos os selecionados juntos). O duplo clique, ou o botão ↧, coloca o arquivo no playhead.
- O que vai para o playhead é importado em `VE Assets ▸ <pasta do arquivo>`. Se o arquivo já estiver no projeto, ele é reaproveitado.

**DOWNLOAD**
- Não precisa de nenhum app aberto. Precisa do `yt-dlp`, `ffmpeg` e `deno` no Mac (`brew install yt-dlp ffmpeg deno`). Fechar o painel ou o Premiere interrompe o download.
- **PASTA DO PROJETO** salva ao lado do `.prproj`, em `YT Downloads`. **DOWNLOADS** salva em `~/Downloads`.
- A fila continua andando e importando mesmo com outra aba aberta.

**WATCH › Organizar projeto**
- **Organizar projeto** leva o que está solto para as pastas padrão: nests, sequências, efeitos sonoros, músicas, renders, imagens e o resto. Usa as pastas que você já tem (nomes em português ou inglês) e cria as que faltam.
- Só mexe no que está solto, em nest que ficou no meio das sequências e em música que ficou no meio dos efeitos (ou o contrário). Bruto, voz e o que você guardou em outra pasta ficam onde estão.
- **Desfazer** devolve tudo. No desfazer do próprio Premiere, cada item movido é um passo.
- **Organizar sozinho o que chegar** faz o mesmo poucos segundos depois que aparece um nest, sequência, som ou render novo. Vem desligado. Se você levar um item para outro lugar, o Hub respeita.

**TEMPO**
- **Eu dou o play** ou **Automático**. A contagem continua com o Hub fechado.
- Usar é mexer no Premiere ou deixar a timeline tocando. No Windows, só valem como uso o playhead, as edições e a troca de sequência.
- Clique num projeto da lista para ver dia a dia.

**TOOLS › Track**
- Pare o playhead sobre o vídeo e use **Marcar no Program Monitor** (ou **Pegar quadro do playhead**). Marque **Pontos** ou **Área** e escolha **Para trás**, **Os dois** ou **Para frente**.
- Se o rastreio se perder, o playhead volta ao último quadro bom: arraste a marca e rastreie de novo na mesma direção. O que já estava certo é mantido.
- Depois: **Selecionados seguem**, **Criar null**, **Travar** ou **Suavizar**. **Tirar dos clipes selecionados** remove o segundo Motion.

**BINDS**
- O bind cola na próxima track livre no playhead: áudio a partir do A1; vídeo logo acima do que já está naquele trecho. Ao arrastar para a timeline, vale a track onde você soltar.
- Clips sem efeitos nem keyframes (sons, overlays, trechos) são salvos e colocados direto pela API do Premiere: instantâneo, no quadro e na track exatos. Os outros usam o Colar do Premiere, que preserva tudo.
- **+ CLIPE** salva o(s) clipe(s) selecionado(s). Clique no bind: cola no playhead (SOBRESCREVER ou INSERIR). Arraste para a timeline: cola na track e no ponto onde soltar (por trás, o Premiere recebe um marcador `VE_DROP_…` de 1 quadro que é trocado pelo bind).
- **+ EFEITO** salva só os atributos de UM clip (o áudio linkado pode ir junto). Selecione outros clips na timeline e clique no efeito: ele usa o **Colar atributos** do Premiere, então vem tudo, com a curva dos keyframes. No **⋯** do efeito:
  - **AJUSTAR AO TAMANHO DO CLIP**: a animação estica/encolhe para ocupar o clip inteiro;
  - **ANIMAÇÃO NO FIM DO CLIP**: a animação fica grudada no fim (saídas);
  - sem nenhuma: a animação fica no começo, no tempo original.
  Clips de tamanhos diferentes recebem cada um a sua versão ajustada.
  ⚠️ A janela Colar atributos lembra as caixinhas marcadas: deixe **Movimento**, **Opacidade** e **Volume** marcados (o VE_effects pede para desmarcá-los; quem usa os dois precisa escolher).
- **⋯ de cada bind**: renomear, **+ TECLA**, mover para pasta, **ATÉ O PRÓXIMO CORTE** (o clipe colado termina no próximo corte da timeline), **JUNTAR** (combo: efeito nos selecionados + clipe no playhead num clique só) e excluir.
- **Teclas de atalho**: F1–F20, teclado numérico ou combinações com ⌘/⌃/⌥. Funcionam em todo o Premiere (só com ele na frente) enquanto o painel estiver aberto — por um programinha próprio (`bin/vehub-keys`). O rodapé mostra `TECLAS n · ON`.
- **Busca rápida** (⌕ ou ⌘K com o painel em foco, ou uma tecla em ⋯ MENU): procura nos binds e em todos os efeitos do Premiere. Enter usa; ⌘Enter (ou **+ BIND**) transforma um efeito do Premiere em bind, para pôr tecla.
- **Pastas**: + PASTA cria; duplo clique renomeia (nome vazio apaga a pasta, não os binds). Binds novos entram na pasta aberta.
- **DESFAZER** aparece ao lado da mensagem depois de usar um bind.
- **⋯ MENU** (barra BINDS.DB): exportar a pasta aberta (`.vebinds`), importar um pacote, ordem MINHA / MAIS USADOS e tecla da busca rápida.
- Os binds ficam em `~/Library/Application Support/VE_BINDS`, os mesmos do VE_BINDS.

## Instalar

**Opção A: ZXP.** [Baixe o `VE_HUB-1.29.0.zxp`](https://github.com/viny-editor/VE_HUB/releases/download/v1.29.0/VE_HUB-1.29.0.zxp), abra com o [ZXP/UXP Installer da aescripts](https://aescripts.com/learn/post/zxp-installer), que é gratuito, e reabra o Premiere. O painel fica em **Janela › Extensões › Viny Edits Hub**. Precisa do Premiere Pro 2022 ou mais novo.

> **Apareceu "Installation failed because the extension is not compatible with the installed applications"?** Você está usando outro programa: o ZXPInstaller vermelho, do site zxpinstaller.com. Ele não é atualizado desde 2021 e não reconhece as versões novas do Premiere. Use o [instalador da aescripts](https://aescripts.com/learn/post/zxp-installer).

**Opção B: desenvolvimento.** Baixe com `git clone https://github.com/viny-editor/VE_HUB.git` e rode dentro da pasta (quem baixar o ZIP do GitHub precisa tirar a quarentena dos programas de `bin/`, com `xattr -dr com.apple.quarantine .`):

```bash
defaults write com.adobe.CSXS.11 PlayerDebugMode 1
defaults write com.adobe.CSXS.12 PlayerDebugMode 1
ln -s "$PWD" ~/Library/Application\ Support/Adobe/CEP/extensions/com.vinyedits.vehub
```

Na primeira vez que usar BINDS, o macOS pede permissão: **Ajustes do Sistema › Privacidade e Segurança › Acessibilidade ›** ative o **Adobe Premiere Pro**.

## Criar uma aba nova

1. Copie uma pasta de `client/tabs/`, por exemplo `client/tabs/assets` para `client/tabs/minhaaba/minhaaba.js`.
2. No arquivo, registre a aba:

   ```js
   VE.tab({
     id: 'minhaaba',
     label: 'MINHA ABA',
     html: '<div class="panel tool"><p class="msg" data-r="msg">Oi</p></div>',
     init: function (ui) {
       // ui.r('nome')   → elemento com data-r="nome" desta aba
       // ui.status(msg, 'ok' | 'err' | 'work')
       // ui.badge('3')  → contador ao lado do nome da aba
     }
   });
   ```

3. Adicione a linha `<script src="tabs/minhaaba/minhaaba.js"></script>` em `client/index.html`. A ordem das linhas é a ordem das abas.
4. Se precisar do Premiere, crie a função em `host/host.jsx` e chame `VE.call('minhaFuncao', arg1, arg2)`. Ela devolve o JSON já lido.

Funções do núcleo (`client/core/core.js`):
- `VE.jsx(código)` e `VE.call(fn, ...args)` falam com o Premiere.
- `VE.run(programa, args)` roda um programa do sistema.
- `VE.dataDir(nome)`, `VE.loadJSON` e `VE.saveJSON` guardam dados.
- `VE.askName(...)` abre a caixa de nome.
- Escreva os textos da aba em português e ponha o inglês em `client/core/i18n.js`; `node helper/test-i18n.mjs` lista os que faltam. `VE.t(texto)` traduz o que não está na página (janelas do sistema).
- `VE.node` dá acesso a `fs`, `path`, `os` e `child_process`.

Um duplo clique na versão (ex.: **v1.19**) recarrega o painel e o ExtendScript, sem reabrir o Premiere.

## Estrutura

```
CSXS/manifest.xml      extensão com.vinyedits.vehub
host/host.jsx          ExtendScript: vb_* (BINDS) e vh_* (importar / colocar no playhead)
bin/clipboard.js       ajudante JXA do BINDS (clipboard, colar, colar atributos, desfazer)
bin/vehub-keys         teclas de atalho globais (compilado de helper/vehub-keys.swift)
bin/VECurvas_*.bundle  biblioteca nativa: ease, gráfico e marcação no monitor (de native/curvas/)
bin/VECurvas_*.dll     a mesma no Windows, sem a marcação no monitor (o código-fonte ainda não está neste repositório)
bin/ve-track           rastreador (de native/tracker/)
helper/                código-fonte dos programas em Swift
native/                código-fonte em C++ da biblioteca nativa e do rastreador, com os testes
client/index.html      casca do hub (topo, abas, rodapé)
client/core/           núcleo (core.js) e estilos (style.css, hub.css)
client/tabs/<aba>/     um módulo por aba
build-app.sh           compila a janela separada (bin/Viny Edits Hub.app)
build-zxp.sh           gera dist/VE_HUB-<versão>.zxp assinado
```

## Dados

Ficam em `~/Library/Application Support/`:
- `VE_HUB/hub.json`: aba aberta, idioma (`lang`) e se o Hub está na janela separada (`out`).
- `VE_HUB/assets.json`: pastas linkadas e filtro.
- `VE_HUB/download.json`: fila.
- `VE_BINDS/`: binds.

## Aviso de versão nova

O rodapé mostra **NOVA vX ↗** quando sair uma [Release](https://github.com/viny-editor/VE_HUB/releases) mais nova (a tag é a versão, como `v1.26.0`). O repositório consultado fica em `GITHUB_REPO`, em `client/core/core.js`.

## Recompilar o programa de teclas

```bash
swiftc -O -target arm64-apple-macos11 helper/vehub-keys.swift -o /tmp/k-arm
swiftc -O -target x86_64-apple-macos13 helper/vehub-keys.swift -o /tmp/k-x86
lipo -create /tmp/k-arm /tmp/k-x86 -output bin/vehub-keys && codesign -s - -f bin/vehub-keys
```

O `bin/ve-paste` (de `helper/ve-paste.swift`) e o `bin/ve-dialog` (de `helper/ve-dialog.swift`) são compilados do mesmo jeito.

## Recompilar a biblioteca nativa e o rastreador

Em um Mac com Apple Silicon, com as ferramentas de linha de comando do Xcode (e o Node, para o teste das contas do TRACK):

```bash
./native/curvas/build.sh
```

```bash
./native/tracker/build.sh
```

Os dois rodam os testes e copiam o resultado para `bin/`. O gráfico e a marcação no monitor têm testes próprios (`native/curvas/test/overlay.sh` e `monitor.sh`). O Premiere não recarrega uma biblioteca com o mesmo nome: a cada mudança, troque o número em `native/curvas/build.sh`, em `LIB` (`client/tabs/curves/curves.js`) e em `client/service.js`.

## Gerar o .zxp

```bash
ZXPSIGN=/caminho/ZXPSignCmd ./build-zxp.sh
```

Usa o mesmo certificado Viny Edits do VE_BINDS (`../VE_BINDS-signing`).

## Limitações

- Feito e testado no macOS. O suporte a Windows é experimental (veja abaixo). As novidades da 1.29 ainda não foram testadas no Windows.
- DOWNLOAD precisa do `yt-dlp`, `ffmpeg` e `deno` instalados.
- O ease nativo e o gráfico no Effect Controls existem no Mac com Apple Silicon e no Windows; o TRACK e a marcação no Program Monitor, só no Mac com Apple Silicon. Tudo foi testado apenas no Premiere Pro 27.0.1. O Hub não foi testado no Premiere (Beta).
- A biblioteca nativa usa funções internas do Premiere, que não são uma API pública da Adobe: uma atualização pode quebrá-la. Se ela não encontrar o que precisa, a CURVAS escreve quadro a quadro e o botão do gráfico some; a marcação no monitor pode falhar (marque pelo painel).

## Legendas (Tools › Legendas)

Transcreve o clip selecionado no próprio computador (Mac com Apple Silicon) e cria a faixa de legendas. Precisa do `ffmpeg` e do `mlx-whisper`, com o modelo `whisper-large-v3-turbo` (≈1,6 GB). Instalação:

```bash
python3 -m venv "$HOME/Library/Application Support/VE_HUB/whisper"
"$HOME/Library/Application Support/VE_HUB/whisper/bin/pip" install mlx-whisper
"$HOME/Library/Application Support/VE_HUB/whisper/bin/python" -c "from huggingface_hub import snapshot_download; snapshot_download('mlx-community/whisper-large-v3-turbo')"
```

Para usar um `mlx-whisper` que já existe, grave `{"python": "/caminho/do/venv/bin/python"}` em `~/Library/Application Support/VE_HUB/captions.json`.

AUTOCUT: corta só as tracks selecionadas ou todas; **DESFAZER AUTOCUT** volta o último corte usando o desfazer do Premiere (só enquanto o painel estiver aberto). Faixas de legenda não são cortadas.

Novidades da 1.29:
- **WATCH › Organizar projeto**: um clique leva nests, sequências, sons, músicas, renders e imagens soltos para as pastas padrão, com desfazer. Também faz isso sozinho com o que chegar (vem desligado).
- Aba **TEMPO**: horas por projeto, com botão de play ou contagem automática, e pausa quando você para de usar o Premiere. Conta mesmo com o Hub fechado.
- **CURVAS** no Mac: as alças do gráfico de velocidade funcionam como no After Effects, cada lado só vai até o meio. O gráfico abre nos keyframes escolhidos no Effect Controls, em qualquer propriedade (blur, opacidade...), e suaviza várias de uma vez. **Quicar** e **Elástico** estão no gráfico e no botão direito.
- Editor da **CURVAS** no painel, no Mac e no Windows: a vista Velocidade tem as mesmas alças do After Effects.
- **PARENT** e **TRACK** foram para dentro da **TOOLS**.
- Mais leve: no Mac em que foi medido, o Hub caiu de 368 MB para 197 MB de memória, e a prévia do texto não fica mais rodando o tempo todo.
- Layout novo para todos os tamanhos de painel, a partir de 260 px de largura.
- A biblioteca do Windows é a mesma da 1.28, então as mudanças do gráfico são só no Mac. Nada desta versão foi testado no Windows.

Novidades da 1.28.1:
- Mac: o gráfico acompanha o **PT | EN** na hora também com a marcação no Program Monitor aberta.

Novidades da 1.28:
- **CURVAS** no Windows igual ao Mac: ease nativo com Ctrl+Z, gráfico sobre os keyframes do Effect Controls, botão ao lado do funil, F9 e curvas no botão direito. Testado no Premiere 27.0.1; se a biblioteca não reconhecer a sua versão do Premiere, a curva é escrita quadro a quadro, como antes.
- **PT | EN** no topo do Hub troca os textos entre português e inglês, no Mac e no Windows. O gráfico, o botão e o menu dele acompanham; no Mac, também a marcação no Program Monitor e a janela separada.

Novidades da 1.27:
- Gráfico da **CURVAS** no Mac refeito para trabalhar direto com o Premiere: fica em cima dos keyframes do Effect Controls e acompanha seleção, zoom e rolagem.
- Um botão ao lado do funil, embaixo do Effect Controls, abre sem precisar do Hub. Fica pronto assim que o Premiere abre.
- F9 / Shift+F9 / ⌘⇧F9 suavizam os keyframes escolhidos, e o botão direito tem curvas prontas e salvas.
- Só em Mac com Apple Silicon e Premiere 27.0 (testado no 27.0.1). Outras versões do Premiere continuam com o gráfico anterior. No Windows nada muda.

Novidades da 1.26:
- **CURVAS** no Mac: ease nativo com ⌘Z e gráfico sobre o Effect Controls (value e speed, cada um liga e desliga).
- Abas novas **PARENT** e **TRACK**, com marcação no Program Monitor e correção a partir do último quadro bom.
- Aviso quando o Premiere fica 15 s sem responder a scripts.

Novidades da 1.25: painel pequeno. Com menos de 470 px de altura, título e abas viram uma linha só, o rodapé some e, se houver largura, as telas ficam em duas colunas.

Novidades da 1.24:
- Saiu a contagem de tempo por projeto.

Novidades da 1.23 (só no Mac):
- **Janela separada** (botão ↗ no topo): o Hub abre como aplicativo próprio, com ícone no Dock. O painel vira um aviso com *Trazer janela para frente* e *Voltar para dentro do Premiere*, e precisa ficar aberto. O alfinete mantém a janela sobre o Premiere.
  - `bin/Viny Edits Hub.app` (de `helper/vehub-app.swift`, compile com `./build-app.sh`) só desenha a tela. `client/core/remote.js` imita o `require`/`cep` do painel e `client/core/bridge.js` executa no painel. A conversa é por stdin/stdout, sem porta de rede. Método novo do Node usado numa aba precisa existir nos dois arquivos.

Novidades da 1.22:
- Efeitos sem máscara são recriados pela API (`client/core/fxdirect.js` + `vf_direct` no host): sem clipboard e sem a janela Paste Attributes, ~0,1 s. Cada valor é lido de volta; o que a API não recria (máscara, keyframe com curva, posição animada, curvas/LUT da Lumetri, dados internos de plugins, clip aninhado) continua indo por colagem.
- Colagem no Mac por `bin/ve-paste` (`client/core/paste.js`): ~0,6 s em vez de ~1,2 s. O `bin/clipboard.js` fica de reserva.

Novidades da 1.21:
- AUTOCUT: forma de onda com os cortes por cima. Clique num silêncio para mantê-lo (verde) ou tirá-lo (vermelho); clique fora leva a agulha; rolagem dá zoom, Shift+rolagem anda, duplo clique mostra tudo.
- Erro de atalho ou da busca rápida aparece num aviso flutuante sobre o Premiere (só no Mac; comando `TOAST` do `bin/vehub-keys`).
- Rodapé › DISCORD: status "Editando no Premiere Pro" (`client/core/discord.js`). Vem desligado. Precisa do Application ID de um app criado em discord.com/developers; para já vir pronto, preencha `APP_ID` no arquivo. O nome do projeto só aparece se marcar a opção.

Novidades da 1.20:
- AUTOCUT: trecho (selecionados, In/Out ou sequência inteira), ritmos prontos e salvos por você, fala mínima, folga antes/depois separadas, recálculo na hora e corte numa sequência nova (a original fica intacta). A voz é a track do clip selecionado.
- ASSETS: grade de miniaturas (as de vídeo ficam em `VE_HUB/thumbs`), ordem por nome/data/tamanho e **1 clique** para colocar no playhead.
- Busca rápida: digitar um número (ex.: `130`) muda a escala dos clips selecionados; **+ BIND** transforma em bind com tecla.

Tools › Escala: linha pontilhada com bordas e medida (`mogrt/VE Escala.mogrt`, gerado por `helper/criar-escala.jsx`).

## Windows (experimental)

No PC, a CURVAS e a troca de idioma foram testadas; o resto ainda não. TRACK, marcação no Program Monitor e janela separada não existem no Windows.

1. Instale os programas: `winget install Gyan.FFmpeg yt-dlp.yt-dlp DenoLand.Deno`
2. Instale o `.zxp` (opção A). Sem ele, copie a pasta do plugin para `%APPDATA%\Adobe\CEP\extensions\com.vinyedits.vehub` e ative o `PlayerDebugMode` (valor de texto `1`) em `HKCU\Software\Adobe\CSXS.12`.
3. Instale as fontes Inter, Montserrat, Oswald e Bangers.
4. Legendas (opcional, Python 3.10–3.12):
   ```
   py -m venv "%APPDATA%\VE_HUB\whisper"
   "%APPDATA%\VE_HUB\whisper\Scripts\pip" install faster-whisper
   "%APPDATA%\VE_HUB\whisper\Scripts\python" -c "from faster_whisper import WhisperModel; WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')"
   ```

Clipboard, teclas e menus usam `bin/win/*.ps1` (PowerShell, com `ExecutionPolicy Bypass` só no processo do plugin). Use os atalhos padrão do Premiere (Shift+3, Ctrl+C/V, Ctrl+Alt+V).

Roteiro de teste no Windows: salvar e colar um bind (com efeito), tecla de atalho, colar atributos, ícones de camada de ajuste, texto, aninhar e colar imagem, download, AutoCut, legendas.
