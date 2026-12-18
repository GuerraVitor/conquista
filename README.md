# Conquista

Jogo de estratégia por turnos no navegador: conquiste territórios num mapa do mundo real, com relevo, vegetação e o tamanho real dos continentes (projeção Equal Earth).

## Como jogar

De 2 a 10 participantes, humanos (no mesmo computador) ou bots. Cada turno tem três fases:

1. **Reforço**: você recebe metade dos seus territórios em exércitos (mínimo 3), mais o bônus de cada continente que dominar por inteiro. Clique nos seus territórios para posicioná-los (<kbd>Shift</kbd>+clique põe todos).
2. **Ataque**: selecione um território seu com 2 ou mais exércitos e clique num vizinho inimigo. O ataque usa até 3 dados e a defesa até 2; os maiores são comparados e o empate é da defesa. <kbd>Shift</kbd>+clique ataca até conquistar.
3. **Remanejamento**: mova exércitos entre territórios vizinhos seus. Cada exército só se move uma vez por turno.

**Polos econômicos e loja de dados**: os territórios de maior PIB de cada continente (moeda dourada no mapa) rendem de 1 a 3 moedas no início do turno de quem os domina. Com as moedas, abra a **Loja** (<kbd>L</kbd>) e clique num território seu para trocar o dado de ataque ou de defesa dele: d6 → d8 (4 moedas) → d10 (6) → d12 (9). Cada jogador pode ter até 3 territórios melhorados, e quem conquista um território melhorado herda os dados com um nível a menos.

**Mostrar bônus** (<kbd>B</kbd>): liga uma camada com o contorno de cada continente e o valor do bônus, e destaca os polos econômicos. Dá para jogar com ela ligada.

**Vitória**:
- **Objetivo secreto** (padrão): cada jogador recebe um objetivo sorteado, como dominar dois continentes (às vezes mais um à escolha), dominar uma porcentagem do mapa ou eliminar um adversário. Se outra pessoa eliminar o seu alvo, você passa a ter de dominar metade do mapa. Ganha quem cumprir o objetivo primeiro, no próprio turno.
- **Conquistar o mundo**: vence quem dominar todos os territórios.

Com um só humano, o objetivo fica sempre visível no painel. Com vários, cada um vê o seu pelo botão "Meu objetivo" na própria vez. A partida fica salva no navegador.

Atalhos: <kbd>Enter</kbd> avança a fase, <kbd>Esc</kbd> desfaz a seleção, <kbd>Home</kbd> volta ao mapa inteiro.

## Rodando

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # gera dist/ (GitHub Pages)
```

## Mapas

Os mapas ficam prontos em `public/maps/` e já estão no repositório. Para gerá-los de novo:

```bash
npm run maps:fetch    # baixa o Natural Earth para data/raw/ (~260 MB, fora do git)
npm run maps:relief   # relevo + vegetação reprojetados -> public/maps/relief.webp
npm run maps:build    # territórios -> public/maps/world.json (alvo padrão: 48)
node scripts/build-world.mjs 60   # outro número de territórios
```

Como o mapa é montado (`scripts/build-world.mjs`):
1. Os países do Natural Earth são divididos em partes (ilhas, exclaves); ilhotas são descartadas.
2. As fronteiras terrestres saem da topologia, e as distâncias marítimas são medidas entre as bordas.
3. Cada continente recebe uma cota de territórios proporcional a √(área × nº de países).
4. O menor território do continente mais acima da cota é fundido ao vizinho mais adequado (mesmo país, depois mesma sub-região, depois por terra) até atingir o alvo.
5. Costas a até 500 km viram rotas marítimas, e o grafo é sempre conexo.

Dados: [Natural Earth](https://www.naturalearthdata.com/) (domínio público).

## Estrutura

- `scripts/`: pipeline de dados (Node)
- `src/map/`: tipos do mapa, grafo de vizinhança e renderização (PixiJS)
- `src/main.ts`: entrada da página
