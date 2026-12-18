# Conquista

Jogo de estratégia por turnos no navegador: conquiste territórios num mapa do mundo real, ilustrado como um jogo de tabuleiro (biomas, montanhas, florestas, desertos e pontos turísticos), com o tamanho real dos continentes (projeção Equal Earth).

## Como jogar

**Mapa**: na tela de nova partida, escolha o recorte e o tamanho (o mapa ao fundo mostra a pré-visualização):
- **Recorte**: mundo inteiro, alguns continentes, alguns países, ou um país dividido por estados (dá para escolher só algumas regiões dele, como Nordeste + Sudeste).
- **Tamanho**: pequeno (~24 territórios), médio (~48), grande (~72) ou enorme (~100). O tamanho não depende do número de jogadores: países grandes são divididos por estados quando sobram territórios, e países pequenos são agrupados quando faltam.

De 2 a 10 participantes, humanos (no mesmo computador) ou bots. Cada turno tem três fases:

1. **Reforço**: você recebe metade dos seus territórios em exércitos (mínimo 3), mais o bônus de cada continente (ou região, nos recortes) que dominar por inteiro. Clique nos seus territórios para posicioná-los (<kbd>Shift</kbd>+clique põe todos).
2. **Ataque**: selecione um território seu com 2 ou mais exércitos e clique num vizinho inimigo. O ataque usa até 3 dados e a defesa até 2; os maiores são comparados e o empate é da defesa. <kbd>Shift</kbd>+clique ataca até conquistar.
3. **Remanejamento**: mova exércitos entre territórios vizinhos seus. Cada exército só se move uma vez por turno.

**Polos econômicos e loja de dados**: os territórios de maior PIB de cada continente (moeda dourada no mapa) rendem de 1 a 3 moedas no início do turno de quem os domina. Com as moedas, abra a **Loja** (<kbd>L</kbd>) e clique num território seu para trocar o dado de ataque ou de defesa dele: d6 → d8 (4 moedas) → d10 (6) → d12 (9). Cada jogador pode ter até 3 territórios melhorados, e quem conquista um território melhorado herda os dados com um nível a menos.

**Mostrar bônus** (<kbd>B</kbd>): liga uma camada com o contorno de cada continente e o valor do bônus, e destaca os polos econômicos. Dá para jogar com ela ligada.

**Vitória**:
- **Objetivo secreto** (padrão): cada jogador recebe um objetivo sorteado, como dominar dois continentes (às vezes mais um à escolha), dominar uma porcentagem do mapa ou eliminar um adversário. Se outra pessoa eliminar o seu alvo, você passa a ter de dominar metade do mapa. Ganha quem cumprir o objetivo primeiro, no próprio turno.
- **Conquistar tudo**: vence quem dominar todos os territórios.

Com um só humano, o objetivo fica sempre visível no painel. Com vários, cada um vê o seu pelo botão "Meu objetivo" na própria vez. A partida fica salva no navegador.

**Tempo por turno** (opcional, na tela de nova partida): a barra de cima mostra a contagem regressiva; se o tempo acabar, os reforços restantes são posicionados automaticamente e a vez passa.

**Jogadas**: o painel da direita resume cada turno (reforços, ataques com os dados de ataque e defesa e as perdas, conquistas, compras e remanejamentos). Mostra os dois últimos turnos; "Histórico" mostra todos, e o ✕ recolhe o painel.

Atalhos: <kbd>Enter</kbd> avança a fase, <kbd>Esc</kbd> desfaz a seleção, <kbd>Home</kbd> volta ao mapa inteiro.

## Rodando

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # gera dist/ (GitHub Pages)
```

## Mapas

Os dados ficam prontos em `public/maps/` e já estão no repositório: o **atlas** (`atlas.json`, ~4.500 estados/províncias do mundo já projetados), o **fundo ilustrado** (`base/`, visão geral + blocos em resolução cheia) e os **símbolos** (`symbols.json`). Os mapas jogáveis são gerados no navegador a partir do atlas, em menos de meio segundo. Para refazer os dados (nesta ordem):

```bash
npm run maps:fetch    # baixa o Natural Earth para data/raw/ (~300 MB, fora do git)
npm run maps:build    # estados/províncias -> public/maps/atlas.json
npm run maps:style    # fundo ilustrado e símbolos -> public/maps/base/ e symbols.json (~40 s)
```

O fundo (`scripts/build-style.mjs`) classifica cada pixel num bioma a partir do raster Natural Earth (relevo + vegetação) e dos polígonos de desertos, pinta com cores chapadas e recorta pelos **mesmos contornos suavizados** que o jogo desenha (`src/map/smooth.ts`: Douglas-Peucker + cantos arredondados de Chaikin em cada arco da topologia, então vizinhos continuam encaixados). Mapas grandes usam contornos mais simples e o fundo em meia resolução; recortes usam o detalhe completo. Montanhas são postas nas cordilheiras do Natural Earth onde o relevo sombreado varia muito; árvores, onde há floresta; dunas, nos desertos; cada nível de zoom tem sua própria grade de símbolos.

O atlas (`scripts/build-atlas.mjs`) guarda, para cada estado/província: país, continente (a Rússia a leste dos Urais conta como Ásia; partes distantes como a Guiana Francesa usam o continente dos vizinhos), região do país, área, peso econômico (PIB do país repartido pela população das cidades), vizinhos por terra e os mais próximos por mar.

O gerador (`src/map/generate.ts`) monta um mapa para qualquer recorte e tamanho:
1. Ilhas e unidades minúsculas são absorvidas por um vizinho (de preferência do mesmo país).
2. Dentro de cada país, os estados são agrupados em pedaços de área parecida.
3. Depois, os países são agrupados entre si, preferindo a mesma sub-região e o mesmo continente, até chegar ao tamanho escolhido. Quem fica inteiro leva o nome do país; um pedaço de país leva o nome do maior estado (o maior pedaço fica com o nome do país).
4. Os grupos de bônus são o nível mais amplo que dê de 3 a 9 grupos: continentes, sub-regiões, países ou regiões do país.
5. Litorais próximos viram rotas marítimas (o alcance diminui quando os territórios são pequenos; rotas que cruzariam terra são descartadas), e o grafo é sempre conexo.
6. Os polos econômicos são os territórios de maior peso econômico de cada grupo.

Dados: [Natural Earth](https://www.naturalearthdata.com/) (domínio público).

## Estrutura

- `scripts/`: pipeline de dados (Node)
- `src/map/`: atlas, gerador de mapas, grafo de vizinhança e renderização (PixiJS)
- `src/game/`: regras, objetivos e bots (sem nada de tela)
- `src/ui/`: telas e painéis
- `src/main.ts`: entrada da página
