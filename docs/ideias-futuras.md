# Ideias futuras

Pedidos para fazer **só depois que todas as fases do plano estiverem concluídas**. Nada daqui deve ser implementado antes disso.

_(nenhum pedido pendente)_

## Já feitas

Adiantadas a pedido, antes da fase 6:

- **Estilo visual ilustrado**: fundo pintado por bioma (gelo, tundra, deserto, campo seco, campo, florestas, rocha) a partir do raster Natural Earth; mar estilizado com faixa rasa e ondulações; símbolos de montanha nas cordilheiras, árvores nas florestas e dunas nos desertos, em vários níveis de zoom; 22 pontos turísticos como ícones, com tamanho ajustado ao zoom. Tudo pré-calculado em `scripts/build-style.mjs`.
- **Contornos suavizados**: Douglas-Peucker + Chaikin nos arcos da topologia (`src/map/smooth.ts`), com nível mais simples para mapas grandes; ilhas abaixo de 1.000 km² removidas.
- **Registro de jogadas e indicador de vez**: painel lateral recolhível com um resumo por turno (dados de ataque e defesa lado a lado, com o tipo de dado e as perdas); indicador grande de quem joga, fase e rodada; tempo por turno opcional com contagem regressiva.
- **Nomes sem sobreposição**: os nomes mudam de posição, quebram em duas linhas, diminuem ou somem até haver espaço; marcadores próximos se afastam e a moeda muda de lado; os rótulos de continente também desviam dos marcadores.
