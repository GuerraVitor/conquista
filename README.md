# Conquista

Jogo de estratégia por turnos no navegador: conquiste territórios num mapa do mundo real, com relevo, vegetação e o tamanho real dos continentes (projeção Equal Earth).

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
