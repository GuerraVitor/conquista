// Botão (ou gesto) voltar do celular: fecha o que estiver aberto, em vez de
// sair da partida.
//
// Uma entrada a mais no histórico segura o voltar. Ela só existe quando há o
// que fechar, e é criada a partir de um toque: o Chrome ignora entradas que a
// página cria sozinha.
import { $ } from './dom';

const BASE = 'conquista.base';
const GUARD = 'conquista.guard';

/** Endereço atual sem depender do histórico, que já mudou quando o voltar chega. */
let url = '';
/** Partida em andamento: fecha uma camada, ou abre a pausa. */
let game: (() => void) | null = null;

export function setBackInGame(fn: (() => void) | null) {
  game = fn;
  // A partida começa um pouco depois do toque em Jogar.
  if (fn) hold();
}

/** Botão do diálogo ou da tela aberta que faz o papel do voltar. */
const exitButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-back]');

const canClose = () => !$('modal').hidden || game !== null || (!$('setup').hidden && exitButton($('setup')) !== null);

/** Fecha a camada de cima. Falso quando não há nada aberto: aí o voltar sai do jogo. */
export function goBack(): boolean {
  if (!canClose()) return false;
  // Um diálogo sem saída (ex.: passar o aparelho) continua aberto.
  if (!$('modal').hidden) exitButton($('modal'))?.click();
  else if (game) game();
  else exitButton($('setup'))?.click();
  return true;
}

/** Troca o endereço sem perder a marca da entrada atual do histórico. */
export function setUrl(next: string) {
  history.replaceState(history.state, '', next);
  url = location.href;
}

function hold() {
  if (history.state === GUARD || !canClose()) return;
  history.replaceState(BASE, '');
  history.pushState(GUARD, '');
  url = location.href;
}

export function setupBack() {
  url = location.href;
  // Depois de o toque ter efeito: só então se sabe se algo abriu.
  window.addEventListener('click', () => window.setTimeout(hold));
  window.addEventListener('popstate', () => {
    // Um link de sala colado na mesma aba também passa por aqui, sem a marca.
    if (history.state !== BASE) return;
    // A entrada de baixo pode ter o endereço de uma sala que já ficou para trás.
    history.replaceState(BASE, '', url);
    if (goBack()) hold();
    else history.back();
  });
}
