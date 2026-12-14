# 🧊 Tokens 3D para Foundry VTT

Use **modelos 3D como tokens e tiles** na sua mesa: `.glb`, `.gltf`, `.fbx`, `.obj` (+ `.mtl`) e `.stl`.

O modelo é renderizado em 3D e entra no lugar da imagem do token. Seleção, visão, iniciativa,
condições e HUD continuam funcionando como sempre.

![Foundry v13](https://img.shields.io/badge/Foundry-v13-orange)
![Foundry v14](https://img.shields.io/badge/Foundry-v14-orange)
![Versão](https://img.shields.io/github/v/release/WanderlanLima/foundry-tokens-3d?label=vers%C3%A3o)
![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)

![Prévia: o mesmo modelo girado, visto de cima, com câmera baixa e virando ao andar](docs/preview.png)

## ✨ Recursos

- **Rotação em 3D**: girar o token gira o modelo, sem distorcer a perspectiva.
- **Câmera inclinada**: de 90° (vista de cima) até ângulos baixos que mostram a lateral do personagem.
- **Animações**: uma animação parado e outra andando, com transição suave (detecta *Idle* e *Walk* sozinho).
- **Vira para onde anda**: o modelo olha na direção do movimento.
- **Studio de pose**: escolha os ossos com cliques, gire, salve várias poses por token e exporte o modelo posado.
- **Animações da Mixamo**: importe animações (andar, atacar, lançar magia...) para o seu modelo, mesmo com esqueleto diferente.
- **Criar esqueleto com cliques**: modelos sem esqueleto (STL, OBJ, GLB estático) ganham ossos marcando as juntas.
- **Tiles 3D**: móveis, árvores, estátuas e outros objetos do cenário também podem ser modelos.
- **Sombra de contato** e iluminação ajustáveis.
- **Leve**: um único contexto WebGL para todos os tokens; tokens parados não gastam processamento.
- **Funciona offline**: three.js já vem no módulo, com suporte a Draco e Meshopt.
- Interface em **português** e **inglês**.

## 📦 Instalação

No Foundry: **Configuração → Módulos complementares → Instalar módulo**, cole o link do manifesto e clique em *Instalar*:

```
https://github.com/WanderlanLima/foundry-tokens-3d/releases/latest/download/module.json
```

Depois ative **Tokens 3D** em *Gerenciar módulos* no seu mundo.

## 🎲 Como usar

1. Envie o modelo para a sua pasta de dados (ex.: `modelos/orc.glb`).
2. Abra a configuração do token (ou do token protótipo do ator) → aba **Aparência** → **Modelo 3D**.
3. Escolha o arquivo e salve. A imagem normal fica como reserva enquanto o modelo carrega.

> No **protótipo do ator**, salve com **Atualizar Token**. O protótipo só vale para tokens novos: para levar as
> mudanças aos tokens que já estão no mapa, use **Aplicar nos tokens deste personagem na cena**.
> Não use **Atribuir Token** para isso: ele copia o token do mapa *para* o protótipo e apaga o que você mudou.

| Opção | O que faz |
|---|---|
| Escala do modelo | Aumenta o token na mesa: 1 = do tamanho do quadrado, 1.5 = 50% maior (pode passar do quadrado) |
| Zoom da câmera | Aproxima a câmera (acima de 1 pode cortar o topo) |
| Correção de frente | Gira o modelo se ele olhar para o lado errado (tente 180 ou 90) |
| Ângulo da câmera | 90 = vista de cima; 45 = isométrico; vazio = padrão do mundo |
| Animação parada / ao andar | Escolha entre as animações do arquivo |
| Velocidade da animação | Acelera ou desacelera as animações |
| Virar para onde anda | O modelo gira na direção do movimento |
| Velocidade ao andar | Quadrados por segundo ao arrastar o token (padrão do Foundry: 6). A animação de andar acompanha |

### Studio de pose

Para modelos com esqueleto (GLB/FBX com *rig*, como os da Mixamo):

1. Na seção **Modelo 3D**, clique em **Studio**.
2. Clique numa junta (bolinha azul) ou direto numa parte do corpo para escolher o osso.
3. Arraste os anéis para girar o osso, ou use os controles **X / Y / Z**. No osso raiz, **Mover** permite agachar ou deitar o modelo.
4. Se quiser, em **Partir de**, escolha uma animação e um instante para começar dele.
5. Clique em **Salvar e usar**. A pose passa a substituir a animação parada do token.

Atalhos: **R** girar, **G** mover, **H** arrastar tela (trava a rotação da câmera), **Ctrl+Z** desfazer, **Esc** soltar o osso.
No tablet: com **Arrastar tela** ligado, um dedo desloca a vista e a pinça dá zoom.
Cada token pode ter várias poses com nome; troque no campo **Pose** da configuração.
**Exportar .glb** salva uma cópia do modelo já posado ao lado do arquivo original (exige permissão para enviar arquivos).

![Studio de pose](docs/studio.png)

### Criar esqueleto (modelos sem ossos)

Se o modelo não tiver esqueleto, o Studio mostra o botão **Criar esqueleto** na barra de cima.

1. Escolha o molde: **Humanoide**, **Quadrúpede** ou **Corrente livre** (cauda, cobra, tentáculo).
2. A câmera fica travada (**Arrastar tela**): arraste para deslocar e use a pinça/roda para aproximar. Na vista de **Frente**, clique no centro de cada junta pedida no painel (quadril, peito, pescoço, topo da cabeça, ombro, cotovelo, punho, quadril da perna, joelho, tornozelo).
   O ponto vai para dentro do corpo. "Esquerdo" é o lado esquerdo do personagem, que aparece à **direita** na vista de frente.
   Com **Espelhar** ligado, você marca só o lado esquerdo e o direito é criado sozinho.
3. Para ajustar um ponto, clique nele e arraste as setas. Para apagar, use a lixeira ao lado do ponto na lista ou selecione o ponto e toque em **Apagar** (tecla Delete). Para refazer, clique no item da lista.
4. Clique em **Gerar esqueleto**, gire alguns ossos para testar e depois em **Salvar modelo com esqueleto**.
   O módulo grava `<nome>-rig.glb` na mesma pasta e o token passa a usar esse arquivo.

**Editar depois:** abra o Studio de um modelo com esqueleto criado pelo módulo e toque em **Editar esqueleto**.
Os pontos voltam para a tela; ajuste, gere de novo e salve (o mesmo `-rig.glb` é atualizado).
Se o personagem ficar com aspecto de corcunda, use **Endireitar coluna** e confira na vista de **Lado**.

Os pesos (quanto cada parte segue cada osso) são calculados pela distância aos ossos. Funciona bem para poses de mesa;
roupas largas, capas e cabelo podem esticar nas juntas. Para personagens principais, a [Mixamo](https://www.mixamo.com) costuma dar um resultado melhor.

![Criando um esqueleto](docs/rig.png)

### Animações da Mixamo

1. Em [mixamo.com](https://www.mixamo.com) (grátis, com conta Adobe), escolha a animação e clique em **Download** com:
   **Format: FBX Binary**, **Skin: Without Skin**, **30 fps**. Em animações de andar/correr, marque **In Place**.
2. Envie o `.fbx` para a pasta de dados do Foundry.
3. No **Studio** do token, seção **Animações**, clique em **Importar (Mixamo)**, escolha o arquivo, dê um nome e diga se ela é a animação **parada** ou **ao andar**.
4. Toque em ▶ para testar. Depois escolha a animação em **Animação parada** ou **Animação ao andar** na configuração do token.

> ⚠️ Não coloque o arquivo da animação em **Arquivo do modelo**: um FBX "Without Skin" não tem corpo, só ossos. O campo do modelo continua sendo o seu personagem; a animação entra pelo Studio.

Funciona com modelos que já vieram da Mixamo e com qualquer esqueleto **humanoide**, inclusive os criados pelo
"Criar esqueleto". O modelo precisa estar de frente (+Z). Dedos só são copiados quando o esqueleto é o mesmo da animação.
Deixe **No lugar** marcado: o token já anda pelo grid, então o deslocamento da animação é removido.

![Animação importada em um modelo em pose T e outro em pose A](docs/animacoes.png)

### Tiles 3D

1. Crie um tile normalmente (a imagem pode ficar vazia; o módulo coloca o cubo do Foundry como reserva).
2. Na configuração do tile, abra a seção **Modelo 3D** e escolha o arquivo.
3. O modelo preenche o retângulo do tile, na proporção dele. Gire o tile para girar o modelo.

Em tiles ficam disponíveis escala, zoom, correção de frente, ângulo da câmera e a animação parada.

### Configurações do módulo

- **Mundo (Mestre):** ângulo padrão da câmera, sombra, luz ambiente, luz direcional e velocidade de movimento dos tokens 3D (opcionalmente de todos os tokens).
- **Cada jogador:** resolução dos tokens, quadros por segundo e liga/desliga das animações.
  Em computadores mais fracos, use 256–384 px e 15–20 FPS.

## 🛠️ Dicas para modelos

- **Prefira GLB**: um arquivo só, com texturas e animações. No Blender: *File → Export → glTF 2.0 (.glb)*.
- A frente do modelo deve apontar para **+Z** (padrão do glTF). Se não, use *Correção de frente*.
- **Mixamo**: baixe em FBX ou converta para GLB; as animações aparecem na lista.
- **OBJ**: deixe o `.mtl` com o mesmo nome na mesma pasta.
- **STL** não tem cor; o módulo aplica um material neutro (ótimo para miniaturas de impressão 3D).
- Para reduzir o tamanho, comprima com [gltf.report](https://gltf.report) ou `gltf-transform` (Draco/Meshopt).

## ⚠️ Limitações

- O token continua sendo uma imagem na mesa: o modelo fica dentro do quadrado do token e não projeta sombra no mapa.
- Muitos tokens animados ao mesmo tempo pesam; reduza FPS/resolução ou desligue as animações.
- A prévia ao vivo da janela de configuração só mostra o modelo depois de salvar.

## 🧩 API

```js
const api = game.modules.get("tokens-3d").api;
await api.listAnimations("modelos/orc.glb"); // nomes das animações do arquivo
api.reload();                                // limpa o cache e recarrega tokens e tiles 3D da cena
```

## 👩‍💻 Desenvolvimento

```
scripts/
  main.js            Hooks do Foundry para tokens e tiles (draw, refresh, destroy, update, configuração)
  settings.js        Configurações e leitura das flags do token (flags.tokens-3d.*)
  model-cache.js     Carrega cada arquivo uma vez, normaliza o tamanho e cria cópias por token
  token-renderer.js  WebGLRenderer compartilhado; cada token tem cena, câmera e canvas próprios
  config-ui.js       Seção "Modelo 3D" na configuração de tokens e tiles
  pose-utils.js      Captura, salva e aplica poses (chaves de osso, repouso)
  retarget.js        Importa animações de outro esqueleto (Mixamo): liga ossos e adapta cada quadro
  doc-utils.js       Salva flags em tokens, tiles e no token protótipo do ator
  studio/            Studio de pose e criação de esqueleto (auto-rig.js: moldes, pontos internos, pesos)
  vendor/            three.js r187 + loaders, controles de câmera/gizmo e exportador glTF
tools/three-entry.js Entrada do bundle do three.js
```

- Atualizar o three.js: `npm install && npm run build:three`.
- **Publicar versão nova:** suba `version` no `module.json`, anote no `CHANGELOG.md` e envie para a `main`.
  A action `Release` cria a tag e a release com `module.zip` e `module.json` sozinha, e o Foundry avisa a atualização.

## 📄 Licença

[MIT](LICENSE). three.js também é MIT (`scripts/vendor/THREE-LICENSE.txt`).
