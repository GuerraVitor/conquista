# Conquista

Jogo de estratégia por turnos no navegador, para celular e computador: conquiste territórios num mapa-múndi de peças que se encaixam, com tamanhos proporcionais aos dos países de verdade.

## Como jogar

O mapa tem 48 territórios em 6 continentes. De 2 a 10 participantes, pessoas (no mesmo aparelho) ou bots. Em **Opções** dá para mudar nomes, cores, vitória e tempo.

Na primeira partida o jogo resume os passos da vez, e avisa cada um deles durante a jogada. O botão **?** abre o guia de regras a qualquer momento.

Cada vez dura no máximo 3 minutos. A **bola da vez**, no canto inferior esquerdo, mostra quem joga, o tempo e as tropas a posicionar; dá para arrastá-la.

1. **Posicionar**: você recebe metade dos seus territórios em tropas (mínimo 3), mais o bônus de cada continente que dominar inteiro. Toque nos seus territórios; segurar posiciona várias, e **Desfazer** volta atrás. Na primeira rodada o reforço é menor para quem joga antes, para compensar a vantagem de começar.
2. **Atacar**: toque num território seu com 2 ou mais tropas e num vizinho inimigo. **Uma vez** faz uma rolagem; **Atacar** vai até conquistar. O ataque usa até 3 dados e a defesa até 2; os maiores são comparados e o empate é da defesa.
3. **Mover**: leva tropas entre territórios vizinhos seus. Cada tropa anda só um território por vez. No ataque não há esse limite.

Os passos vêm sempre nessa ordem; o que não tiver nada a fazer é pulado.

**Escudo e cerco**: o dado comum é o d6. Um território com 2 ou mais vizinhos do mesmo dono tem apoio e defende com d8. Se quem ataca também tem 2 ou mais territórios em volta, o apoio some. Na própria vez, o mapa mostra só os escudos que mudam a jogada.

**Cartas**: quem conquista ao menos um território ganha, no fim da vez, uma carta sorteada (até 3 na mão, uma usada por vez). **Tropas** põe +3 num território; **Ataque** faz um território atacar com d8 naquela vez; **Fortaleza** faz um território defender com d8 até ser tomado, mesmo cercado. Quem não conquista nada recebe +2 tropas na vez seguinte.

**Votação**: se faltarem 10 segundos e você ainda tiver tropas a posicionar, todos são avisados e cada adversário vota em até 4 territórios seus. Se o tempo acabar, as tropas que sobraram são divididas na proporção dos votos. Posicionar antes do fim cancela a votação.

**Bônus**: o botão de olho acima da bola pinta cada continente de uma cor e abre a legenda com o valor e o seu progresso. Tocar num continente da legenda destaca só ele.

**Vitória**:
- **Objetivo secreto** (padrão): cada jogador recebe um objetivo sorteado. Se outra pessoa eliminar o seu alvo, você passa a ter de dominar metade do mapa. Ganha quem cumprir o objetivo primeiro, na própria vez.
- **Conquistar tudo**: vence quem dominar todos os territórios.

**A distância**: em **Com amigos**, crie uma sala e mande o link. Quem criou precisa manter o jogo aberto. As mensagens passam cifradas por relés públicos de MQTT (`src/net/`), sem servidor próprio.

**Vez dos bots**: cada combate aparece de uma vez, com destaque para os ataques a você. **Pular** vai direto à sua vez, e um resumo mostra o que mudou no mapa. A velocidade fica no menu de pausa.

**Globo**: ao afastar bastante o zoom, o mapa vira uma esfera que gira (`src/map/Globe.ts`); ao aproximar, volta ao plano.

**No celular em pé**: uma barra só, embaixo, reúne o passo da vez, o tempo e os botões; o resto da tela é mapa. O botão de mapa, no alto, alterna entre o mapa inteiro e a sua frente de batalha. Arraste com um dedo e aproxime com dois. Segurar o dedo num território alheio mostra os detalhes. A partida fica salva no aparelho.

**No computador**: <kbd>Enter</kbd> aciona o botão principal, <kbd>Esc</kbd> desfaz a seleção, <kbd>Z</kbd> desfaz o reforço, <kbd>B</kbd> mostra os bônus, <kbd>Home</kbd> volta ao mapa inteiro. <kbd>Shift</kbd>+clique posiciona tudo ou ataca até conquistar.

## Rodando

```bash
npm install
npm run dev        # http://localhost:5173
npm run dev:celular  # abre também na rede local, para testar no celular
npm run dev:usb      # Android no cabo USB: abre o jogo direto no celular
npm test
npm run build      # gera dist/ (GitHub Pages)
```

## Mapas

O tabuleiro está em `src/map/board.ts`: territórios, continentes, especiais e rotas marítimas, escolhidos à mão para o jogo ser justo. O bônus de cada continente é calculado pelo tamanho e pelo número de entradas (`groupBonus`, em `src/game/rules.ts`). As peças de cada mapa ficam em `src/map/pieces/*.json`, separadas do desenho.

```bash
npm run maps:pieces -- --board  # refaz o encaixe depois de mudar o tabuleiro
npm run maps:justica            # bots jogam milhares de partidas e medem a isonomia
```

Os apelidos dos territórios são sorteados a cada partida em `src/map/boardNames.ts`.

**Outros mapas**: o gerador de recortes (continentes, países, estados, de 24 a 100 territórios) continua no código, com vários encaixes prontos, mas fora da tela inicial. Para religar, mude `OTHER_MAPS` em `src/map/readyMaps.ts`.

Os dados geográficos ficam em `public/maps/atlas.json` (~4.500 estados e províncias já projetados). Para refazê-los:

```bash
npm run maps:fetch    # baixa o Natural Earth para data/raw/ (fora do git)
npm run maps:build    # estados/províncias -> public/maps/atlas.json
```

Os contornos são suavizados em `src/map/smooth.ts` (Douglas-Peucker + cantos arredondados de Chaikin em cada arco da topologia, então vizinhos continuam encaixados). Mapas grandes usam contornos mais simples; recortes usam o detalhe completo. O litoral e a seleção são desenhados por fora das formas, para não encolher ilhas e países pequenos.

O atlas (`scripts/build-atlas.mjs`) guarda, para cada estado/província: país, continente (a Rússia a leste dos Urais conta como Ásia; partes distantes como a Guiana Francesa usam o continente dos vizinhos), região do país, área, peso econômico (PIB do país repartido pela população das cidades), vizinhos por terra e os mais próximos por mar.

O gerador (`src/map/generate.ts`) também monta um mapa para qualquer recorte e tamanho:
1. Ilhas e unidades minúsculas são absorvidas por um vizinho (de preferência do mesmo país).
2. Dentro de cada país, os estados são agrupados em pedaços de área parecida.
3. Depois, os países são agrupados entre si, preferindo a mesma sub-região e o mesmo continente, até chegar ao tamanho escolhido. Quem fica inteiro leva o nome do país; um pedaço de país leva o nome do maior estado (o maior pedaço fica com o nome do país).
4. Os grupos de bônus são o nível mais amplo que dê de 3 a 9 grupos: continentes, sub-regiões, países ou regiões do país.
5. Litorais próximos viram rotas marítimas (o alcance diminui quando os territórios são pequenos; rotas que cruzariam terra são descartadas), e o grafo é sempre conexo.
6. Os territórios especiais são os de maior peso econômico de cada grupo.

Dados: [Natural Earth](https://www.naturalearthdata.com/) (domínio público).

## Estrutura

- `scripts/`: pipeline de dados (Node)
- `src/map/`: atlas, gerador de mapas, grafo de vizinhança e renderização (PixiJS)
- `src/game/`: regras, objetivos e bots (sem nada de tela)
- `src/ui/`: telas e painéis
- `src/main.ts`: entrada da página
