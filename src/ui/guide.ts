// Guia de regras para consulta rápida, e o resumo mostrado na primeira partida.
import { RULES } from '../game/rules';
import { MAX_VOTES } from '../game/votes';
import { esc, hideModal, showModal } from './dom';
import { icon, type IconName } from './icons';

const INTRO_KEY = 'conquista.intro';

const step = (n: number, name: IconName, title: string, text: string) =>
  `<li><span class="num">${n}</span><div><b>${icon(name)}${title}</b><span>${text}</span></div></li>`;

const STEPS = `<ol class="steps-list">
  ${step(1, 'plus', 'Distribuir', 'Toque nos seus territórios para colocar as tropas que ganhou.')}
  ${step(2, 'swords', 'Atacar', 'Toque num território seu e depois num vizinho inimigo. Ataque quantas vezes quiser.')}
  ${step(3, 'move', 'Mover', 'Leve tropas para um território seu vizinho. Cada tropa anda só um território por vez.')}
  ${step(4, 'shield', 'Reforçar os dados', 'Só quando você ganha um reforço novo. Escolha onde o seu dado aumenta para sempre.')}
</ol>`;

interface GuideGroup { name: string; bonus: number; territories: number[] }

/** Abre o guia. `groups` mostra os bônus do mapa em jogo. */
export function showGuide(onClose: () => void, groups: GuideGroup[] = []) {
  const part = (title: string, html: string, open = false) => `<details ${open ? 'open' : ''}><summary>${title}</summary>${html}</details>`;
  const dice = RULES.dieSides.map((d) => `d${d}`).join(' → ');
  const m = showModal(`
    <h2>Como jogar</h2>
    <div class="guide">
      ${part('A sua vez, passo a passo', `${STEPS}<p>Os passos vêm sempre nessa ordem, e não dá para voltar. O que não tiver nada a fazer é pulado.</p><p>A bola no canto mostra de quem é a vez e quanto tempo falta (até 3 minutos).</p>`, true)}
      ${part('Como se ganha', '<p><b>Objetivo secreto:</b> cumpra o seu antes dos outros. Veja qual é no botão Objetivo.</p><p><b>Conquistar tudo:</b> domine o mapa inteiro.</p><p>O modo é escolhido em Opções, antes de começar.</p>')}
      ${part('Quantas tropas eu ganho?', `<p>No começo da sua vez: metade dos seus territórios, no mínimo ${RULES.minReinforcement}, mais o bônus de cada continente que for todo seu.</p><p>Na primeira rodada, quem joga antes ganha menos, para ser justo.</p>`)}
      ${part('Como funciona o ataque', `<p>Você precisa de 2 tropas ou mais no território. Uma sempre fica para trás.</p>
        <p>O ataque joga até ${RULES.maxAttackDice} dados e a defesa até ${RULES.maxDefenseDice}. O maior enfrenta o maior, e o segundo enfrenta o segundo. Quem tira menos perde uma tropa.</p>
        <p><b>Empate é da defesa.</b></p><p>Zerou as tropas do inimigo? O território é seu, e você escolhe quantas tropas vão para lá.</p>`)}
      ${part('Medalhas e dados especiais', `<ul class="medals"><li><i>${icon('swords')}</i>Espada: aumenta um dado de ataque.</li><li><i>${icon('shield')}</i>Escudo: aumenta um dado de defesa.</li></ul>
        <p>Cada medalha que você conquista aumenta um dado num território seu, no fim da vez: ${dice}. Dá para somar mais de uma no mesmo lugar.</p>
        <p><b>É permanente:</b> só some se o território reforçado for conquistado. Se isso acontecer e você ainda tiver a medalha, ganha outro reforço para colocar.</p>`)}
      ${part('Bônus dos continentes', `<p>Domine um continente inteiro para ganhar tropas extras toda vez. Toque no olho <b>Bônus</b> para pintar cada continente de uma cor. Os seus territórios continuam na sua cor, com contorno branco, e a legenda mostra quantos você já tem. Toque num continente da legenda para destacar só ele.</p>
        ${groups.length ? `<ul class="bonus">${groups.map((g) => `<li><span>${esc(g.name)} <small>${g.territories.length} territórios</small></span><b>+${g.bonus}</b></li>`).join('')}</ul>` : ''}`)}
      ${part('Mover tropas', '<p>Depois de atacar, leve tropas entre vizinhos seus. Cada tropa anda só <b>um território</b> por vez, e não dá mais para atacar.</p><p>Isso não vale no ataque: ao conquistar, as tropas avançam e podem continuar atacando sem limite.</p>')}
      ${part('E se o tempo acabar?', `<p>Se faltarem 10 segundos e você não tiver colocado todas as tropas, começa uma votação: cada adversário escolhe até ${MAX_VOTES} territórios seus, e as tropas vão para lá.</p><p>Coloque todas antes do fim e a votação é cancelada.</p>`)}
      ${part('Ver o mapa', '<p>Arraste para andar e use dois dedos (ou a roda do mouse) para o zoom.</p><p>O controle com o percentual faz o mesmo, em passos pequenos.</p><p>Afaste bastante e o mapa vira um <b>globo</b>, que você gira com o dedo. Dá para jogar nele também. Aproxime para voltar.</p>')}
      ${part('Linhas pontilhadas', '<p>São rotas pelo mar: os dois lados são vizinhos e podem se atacar. As que saem pela borda ligam um lado do mapa ao outro, como Alasca e Rússia.</p>')}
    </div>
    <div class="buttons"><button id="guide-close" class="primary">Fechar</button></div>`);
  m.querySelector<HTMLButtonElement>('#guide-close')!.onclick = () => { hideModal(); onClose(); };
}

export const introSeen = () => localStorage.getItem(INTRO_KEY) === '1';

/** Resumo da primeira partida neste aparelho. */
export function showIntro(goal: string, onClose: () => void) {
  const m = showModal(`
    <h2>Sua vez tem 4 passos</h2>
    ${STEPS}
    <p><b>Para ganhar:</b> ${esc(goal)}</p>
    <p class="muted">O jogo avisa cada passo. As regras completas ficam no botão <b>?</b>.</p>
    <div class="buttons"><button id="intro-ok" class="primary">Entendi</button></div>`);
  const ok = m.querySelector<HTMLButtonElement>('#intro-ok')!;
  ok.onclick = () => { localStorage.setItem(INTRO_KEY, '1'); hideModal(); onClose(); };
  ok.focus();
}
