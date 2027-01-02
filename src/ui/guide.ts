// Guia de regras para consulta rápida, e o resumo mostrado na primeira partida.
import { CARDS } from '../game/engine';
import { RULES } from '../game/rules';
import { MAX_VOTES } from '../game/votes';
import { CARD_INFO } from './cards';
import { esc, hideModal, showModal } from './dom';
import { icon, type IconName } from './icons';

const INTRO_KEY = 'conquista.intro';

const step = (n: number, name: IconName, title: string, text: string) =>
  `<li><span class="num">${n}</span><div><b>${icon(name)}${title}</b><span>${text}</span></div></li>`;

const STEPS = `<ol class="steps-list">
  ${step(1, 'plus', 'Distribuir', 'Toque nos seus territórios para colocar as tropas que ganhou.')}
  ${step(2, 'swords', 'Atacar', 'Toque num território seu e depois num vizinho inimigo. Ataque quantas vezes quiser.')}
  ${step(3, 'move', 'Mover', 'Leve tropas para um território seu vizinho. Cada tropa anda só um território por vez.')}
</ol>`;

interface GuideGroup { name: string; bonus: number; territories: number[] }

/** Abre o guia. `groups` mostra os bônus do mapa em jogo. */
export function showGuide(onClose: () => void, groups: GuideGroup[] = []) {
  const part = (title: string, html: string, open = false) => `<details ${open ? 'open' : ''}><summary>${title}</summary>${html}</details>`;
  const m = showModal(`
    <h2>Como jogar</h2>
    <div class="guide">
      ${part('A sua vez, passo a passo', `${STEPS}<p>Os passos vêm sempre nessa ordem, e não dá para voltar. O que não tiver nada a fazer é pulado.</p><p>A bola no canto, ou a barra de baixo no celular, mostra de quem é a vez e quanto tempo falta (até 3 minutos).</p>`, true)}
      ${part('Como se ganha', '<p><b>Objetivo secreto:</b> cumpra o seu antes dos outros. Veja qual é no botão Objetivo.</p><p><b>Conquistar tudo:</b> domine o mapa inteiro.</p><p>O modo é escolhido em Opções, antes de começar.</p>')}
      ${part('Quantas tropas eu ganho?', `<p>No começo da sua vez: metade dos seus territórios, no mínimo ${RULES.minReinforcement}, mais o bônus de cada continente que for todo seu.</p><p>Na primeira rodada, quem joga antes ganha menos, para ser justo.</p>`)}
      ${part('Como funciona o ataque', `<p>Você precisa de 2 tropas ou mais no território. Uma sempre fica para trás.</p>
        <p><b>Dados de quem ataca:</b> 1 para cada tropa além da que fica, até ${RULES.maxAttackDice}. Com 2 tropas é 1 dado, com 3 são 2, com 4 ou mais são ${RULES.maxAttackDice}.</p>
        <p><b>Dados de quem defende:</b> 1 por tropa, até ${RULES.maxDefenseDice}. Com 1 tropa é 1 dado, com 2 ou mais são ${RULES.maxDefenseDice}.</p>
        <p>O maior dado enfrenta o maior, e o segundo enfrenta o segundo. Em cada dupla, quem tira menos perde uma tropa.</p>
        <p><b>Empate é da defesa.</b></p><p>Zerou as tropas do inimigo? O território é seu, e você escolhe quantas tropas vão para lá.</p>
        <p><b>Rolar 1 vez:</b> joga os dados uma vez, e você decide se continua. <b>Até o fim:</b> repete sozinho até conquistar ou sobrar só 1 tropa sua. É arriscado, mas dá para parar no meio.</p>`)}
      ${part('Escudo e cerco', `<p>O dado comum é o d${RULES.die}. Um território com <b>${RULES.supportNeighbors} ou mais vizinhos do mesmo dono</b> tem apoio e defende com d${RULES.bigDie}: ele ganha um escudo.</p>
        <p><b>Cerco:</b> se quem ataca também tem ${RULES.siegeNeighbors} ou mais territórios em volta, o escudo some.</p>
        <p>Na prática: mantenha os seus territórios juntos, e cerque antes de atacar. Na sua vez, o mapa mostra só os escudos que importam para a jogada.</p>`)}
      ${part('Cartas', `<p>Conquistou ao menos um território na vez? No fim dela você ganha <b>uma carta sorteada</b>. Cabem ${RULES.maxCards} na mão, e dá para usar uma por vez.</p>
        <ul class="medals">${CARDS.map((c) => `<li><i>${icon(CARD_INFO[c].icon)}</i><span><b>${CARD_INFO[c].name}:</b> ${CARD_INFO[c].text}</span></li>`).join('')}</ul>
        <p><b>Não conquistou nada?</b> Você começa a próxima vez com +${RULES.restBonus} tropas.</p>`)}
      ${part('Bônus dos continentes', `<p>Domine um continente inteiro para ganhar tropas extras toda vez. Toque no olho <b>Bônus</b> para pintar cada continente de uma cor. Os seus territórios continuam na sua cor, com contorno branco, e a legenda mostra quantos você já tem. Toque num continente da legenda para destacar só ele.</p>
        ${groups.length ? `<ul class="bonus">${groups.map((g) => `<li><span>${esc(g.name)} <small>${g.territories.length} territórios</small></span><b>+${g.bonus}</b></li>`).join('')}</ul>` : ''}`)}
      ${part('Mover tropas', '<p>Depois de atacar, leve tropas entre vizinhos seus. Cada tropa anda só <b>um território</b> por vez, e não dá mais para atacar.</p><p>Isso não vale no ataque: ao conquistar, as tropas avançam e podem continuar atacando sem limite.</p>')}
      ${part('Números no mapa', '<p>Jogando sozinho contra bots, cada alvo mostra a <b>chance de vencer</b>, se você atacar até o fim. Com outras pessoas ela não aparece.</p><p>Ao mover ou ocupar, os números <b>dourados</b> são uma prévia: mostram como os dois territórios ficam se você confirmar.</p>')}
      ${part('E se eu passar sem escolher?', '<p>O jogo escolhe por você, sempre pelo que mais te ajuda: leva as tropas paradas para a frente. Ele nunca ataca nem usa as suas cartas, e respeita o que você já escolheu.</p><p><b>Encerrar</b> pula todos os passos que faltam. <b>Automático</b> distribui as tropas novas.</p>')}
      ${part('E se o tempo acabar?', `<p>Se faltarem 10 segundos e você não tiver colocado todas as tropas, começa uma votação: cada adversário escolhe até ${MAX_VOTES} territórios seus, e as tropas vão para lá.</p><p>Coloque todas antes do fim e a votação é cancelada. O resto da vez o jogo escolhe a seu favor.</p>`)}
      ${part('A vez dos bots', '<p>Cada combate aparece de uma vez, com o resultado. Quando é contra você, os dados rolam num cartão.</p><p><b>Pular</b> vai direto à sua vez. Um resumo mostra o que mudou: toque numa linha para ver o lugar no mapa.</p><p>A velocidade fica no menu de pausa. <b>Normal:</b> dá para acompanhar tudo.</p><p><b>Rápida:</b> três vezes mais depressa, só com os ataques no mapa.</p><p><b>Turbo:</b> os bots jogam quase na hora, e logo é a sua vez.</p>')}
      ${part('Ver o mapa', '<p>Arraste para andar e use dois dedos (ou a roda do mouse) para o zoom.</p><p>O controle com o percentual faz o mesmo, em passos pequenos.</p><p>Afaste bastante e o mapa vira um <b>globo</b>, que você gira com o dedo. Dá para jogar nele também. Aproxime para voltar.</p>')}
      ${part('Linhas pontilhadas', '<p>São rotas pelo mar: os dois lados são vizinhos e podem se atacar. As que saem pela borda ligam um lado do mapa ao outro, como Alasca e Rússia.</p>')}
    </div>
    <div class="buttons"><button id="guide-close" data-back class="primary">Fechar</button></div>`);
  m.querySelector<HTMLButtonElement>('#guide-close')!.onclick = () => { hideModal(); onClose(); };
}

export const introSeen = () => localStorage.getItem(INTRO_KEY) === '1';

/** Resumo da primeira partida neste aparelho. */
export function showIntro(goal: string, onClose: () => void) {
  const m = showModal(`
    <h2>Sua vez tem 3 passos</h2>
    ${STEPS}
    <p><b>Conquistou?</b> Ganha uma carta. <b>Escudo</b> no inimigo? Cerque antes de atacar.</p>
    <p><b>Para ganhar:</b> ${esc(goal)}</p>
    <p class="muted">O jogo avisa cada passo. As regras completas ficam no menu de pausa.</p>
    <div class="buttons"><button id="intro-ok" data-back class="primary">Entendi</button></div>`);
  const ok = m.querySelector<HTMLButtonElement>('#intro-ok')!;
  ok.onclick = () => { localStorage.setItem(INTRO_KEY, '1'); hideModal(); onClose(); };
  ok.focus();
}
