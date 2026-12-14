# Changelog

## 1.6.2 — 2026-12-14
- Novo botão **"Aplicar nos tokens deste personagem na cena"** no protótipo de token (configuração do ator):
  copia as opções 3D — inclusive as ainda não salvas no formulário, as poses e as animações importadas — para os
  tokens desse ator que já estão no mapa. (O protótipo do Foundry só vale para tokens novos.)
- Aviso na própria seção: "Atribuir Token" do Foundry faz o contrário (copia o token do mapa para o protótipo).

## 1.6.1 — 2026-12-14
- Corrigido: **"Escala do modelo" não mudava o tamanho do token**. A câmera se afastava na mesma proporção e
  anulava o aumento. Agora a escala aumenta o token na mesa (como a escala de imagem do Foundry): 1.5 = 50% maior,
  podendo passar do quadrado, e a resolução sobe junto para não ficar borrado.

## 1.6.0 — 2026-12-14
- **Velocidade de movimento ajustável** (quadrados por segundo) ao arrastar ou mover o token:
  - Configuração do módulo: velocidade para todos os tokens 3D (0 = padrão do Foundry, 6), com opção de aplicar também aos tokens 2D.
  - Por token: campo "Velocidade ao andar" na seção Modelo 3D.
- A animação de andar acompanha a velocidade: token mais lento = passos mais lentos (sem "deslizar").

## 1.5.0 — 2026-12-14
- **Animação parada certa**: no modo "Automática", a animação parada só usa animações com nome de parado
  (idle, stand, parado, respirar...). Animações de andar/correr e as importadas nunca viram "parado" sozinhas;
  sem nenhuma, o modelo fica na pose de repouso (ou na pose escolhida).
- Ao importar uma animação, o Studio pergunta **"Usar como"**: animação parada, ao andar ou só guardar
  (já vem sugerido pelo nome: "Walking", "Caminhada", "Andar"... sugerem "ao andar").
- **Editar esqueleto**: no Studio, modelos com esqueleto criado pelo módulo mostram "Editar esqueleto".
  Os pontos voltam para a tela (mover, apagar, marcar de novo), "Gerar esqueleto" refaz e
  "Salvar modelo com esqueleto" grava por cima do mesmo `-rig.glb`. "Cancelar" devolve o esqueleto anterior.
  Esqueletos novos guardam os pontos clicados dentro do arquivo; os antigos são reconstruídos pelos ossos.
- **Sem "corcunda"**: ao importar animações, só braços e pernas são alinhados à pose da animação (T x A);
  coluna, pescoço e cabeça mantêm a postura do personagem.
- Novo botão **Endireitar coluna** na criação de esqueleto: quadril, peito, pescoço e cabeça no centro e na
  mesma profundidade.
- Pontos do meio do corpo ficam no plano de simetria quando o lado direito é espelhado.
- Clique para marcar ponto mais preciso: a "saída" do raio é a parte de trás do membro, ignorando camadas
  internas como cachecol e cabelo.

## 1.4.2 — 2026-12-14
- **Celular/tablet**: se o navegador perder o contexto 3D (pouca memória de vídeo, comum ao carregar FBX grandes),
  os tokens mantêm o último quadro em vez de sumir, e o renderizador é recriado sozinho.
- Um erro ao animar ou desenhar um token não trava mais os outros tokens nem o Foundry: aquele token volta
  para a imagem 2D, com aviso e detalhes no console.
- Corrigido: um segundo redesenho do token enquanto o modelo ainda carregava podia dar erro.

## 1.4.1 — 2026-12-14
- **Token não fica mais invisível**:
  - Arquivo só de animação (FBX da Mixamo "Without Skin") no campo "Arquivo do modelo" agora gera um aviso
    claro e o token mantém a imagem normal. A configuração também avisa ao escolher esse tipo de arquivo.
  - Se uma animação ou pose tirar o modelo do quadro do token, ela é desligada naquele token e o modelo volta
    à pose de repouso, com aviso.
  - Quando o modelo 3D falha ao carregar, o token volta para a imagem 2D original.
- Importação de animações: valores inválidos são trocados pela pose de repouso; escala do quadril com
  alternativa pelo tamanho da perna; alinhamento de pose T/A também em rigs com os mesmos nomes de ossos.
- Testado com um FBX real da Mixamo ("Samba Dancing") em modelos com pose T, pose A e no Xbot da Mixamo.

## 1.4.0 — 2026-12-14
- **Importar animações da Mixamo** (ou de outro arquivo FBX/GLB) no Studio, seção **Animações**.
  - Funciona com modelos da própria Mixamo (ligação pelos nomes dos ossos) e com qualquer esqueleto humanoide,
    inclusive os criados com "Criar esqueleto" (ligação por papel: quadril, coluna, braços, pernas...).
  - Corrige a diferença entre pose em T e pose em A e ajusta o quadril à altura do modelo.
  - Opção **No lugar**: remove o deslocamento da animação, já que o token anda pelo grid.
  - Botão de tocar/parar para testar; arquivos com várias animações perguntam qual importar.
  - As animações importadas aparecem em "Animação parada" e "Animação ao andar" e são salvas no token
    (o arquivo da animação fica onde está; o modelo não é alterado).
  - "Exportar .glb" leva junto as animações importadas.

## 1.3.2 — 2026-12-13
- Criar esqueleto: **apagar pontos marcados**.
  - Lixeira ao lado de cada ponto na lista.
  - Botão **Apagar** (ou tecla Delete): apaga o ponto selecionado, ou o do item destacado na lista.
  - Tocar num ponto espelhado (lado direito automático) seleciona o ponto do lado esquerdo que o gera.
- Depois de marcar o último passo, o Studio volta a pedir os pontos que ficaram vazios.

## 1.3.1 — 2026-12-13
- Studio: botão **Arrastar tela** (atalho H) trava a rotação da câmera. Arrastar (mouse ou um dedo) só desloca a vista e a pinça/roda dá zoom.
  Liga sozinho ao entrar em "Criar esqueleto", para marcar pontos com precisão; toque de novo para voltar a girar.
- Botões de aproximar e afastar; o zoom vai na direção do cursor/dedos.
- Em "Criar esqueleto", os botões de girar/mover osso ficam ocultos (não se aplicam ali).
- Tablet/celular: pinça e arrastes não marcam pontos por engano; toque tem tolerância maior.
- Nomes de arquivo com espaços (%20) aparecem certos no título e na exportação.

## 1.3.0 — 2026-12-13
- **Criar esqueleto clicando no modelo** (no Studio, para modelos sem esqueleto: STL, OBJ, GLB estáticos).
  - Moldes: humanoide (10 cliques), quadrúpede (11 + cauda opcional) e corrente livre (cauda, cobra, tentáculo).
  - O clique vira um ponto dentro do corpo (meio do caminho entre a entrada e a saída da malha).
  - Lado direito espelhado automaticamente; cada ponto pode ser ajustado arrastando as setas.
  - Pesos calculados sozinhos pela distância aos ossos, sem misturar lado esquerdo e direito.
  - "Salvar modelo com esqueleto" grava um novo .glb (`<nome>-rig.glb`) e troca o token para ele.
- Botões de vista de Frente e de Lado no Studio.

## 1.2.0 — 2026-12-13
- **Studio de pose**: botão "Studio" na seção Modelo 3D (tokens, tokens protótipo e tiles).
  - Clique numa junta ou numa parte do corpo para escolher o osso; gire com os anéis ou com os controles X/Y/Z.
  - O osso raiz também pode ser movido (agachar, deitar).
  - Comece da pose de repouso ou de qualquer instante de uma animação do modelo.
  - Desfazer (Ctrl+Z), filtro de ossos, atalhos R (girar) e G (mover).
  - Várias poses por token, com nome; escolha qual usar no campo "Pose".
  - Exportar o modelo já posado como um novo .glb, na mesma pasta do original.
- A pose substitui a animação parada; ao andar, a animação de movimento continua tocando.

## 1.1.0 — 2026-12-13
- **Modelos 3D em tiles**: móveis, árvores, estátuas e outros objetos do cenário.
  Nova seção "Modelo 3D" na configuração do tile, com escala, zoom, frente, câmera e animação.
- Tiles e tokens retangulares (ex.: 2×1) agora geram imagem na proporção certa, sem esticar.
- Tiles maiores ganham mais resolução automaticamente (até 4x).

## 1.0.0 — 2026-12-13
- Primeira versão.
- Tokens com modelos .glb, .gltf, .fbx, .obj (+ .mtl) e .stl.
- Rotação em 3D, câmera inclinada configurável, sombra de contato.
- Animação parada e ao andar, virar para a direção do movimento.
- Suporte a Draco e Meshopt.
- Interface em português (Brasil) e inglês.
