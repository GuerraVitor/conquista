# Conquista

Jogo de estratégia por turnos no navegador: conquiste territórios num mapa do mundo real, com relevo, vegetação e o tamanho real dos continentes (projeção Equal Earth).

## Como jogar

De 2 a 10 jogadores no mesmo computador. Cada turno tem três fases:

1. **Reforço**: você recebe metade dos seus territórios em exércitos (mínimo 3), mais o bônus de cada continente que dominar por inteiro. Clique nos seus territórios para posicioná-los (<kbd>Shift</kbd>+clique põe todos).
2. **Ataque**: selecione um território seu com 2 ou mais exércitos e clique num vizinho inimigo. O ataque usa até 3 dados e a defesa até 2; os maiores são comparados e o empate é da defesa. <kbd>Shift</kbd>+clique ataca até conquistar.
3. **Remanejamento**: mova exércitos entre territórios vizinhos seus. Cada exército só se move uma vez por turno.

Vence quem conquistar o mundo. A partida fica salva no navegador.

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
