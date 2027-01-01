// Tela cheia, no computador e no celular.
import { $, hideModal, showModal } from './dom';
import { icon } from './icons';

// O Safari antigo só conhece os nomes com prefixo.
type OldDocument = Document & { webkitFullscreenElement?: Element; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?: () => void };
type OldElement = HTMLElement & { webkitRequestFullscreen?: () => void };
const doc = document as OldDocument;

export const isFullscreen = () => !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
const supported = () => !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
/** Aberto pelo ícone da tela de início: já não tem a barra do navegador. */
const installed = () => ['fullscreen', 'standalone'].some((mode) => matchMedia(`(display-mode: ${mode})`).matches)
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Há o que oferecer: a tela cheia do navegador ou, no iPhone, o passo a passo. */
export const canFullscreen = () => supported() || !installed();

export async function toggleFullscreen(): Promise<void> {
  if (!supported()) return showHelp();
  const root = document.documentElement as OldElement;
  try {
    if (isFullscreen()) await (doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen!());
    else await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen!());
  } catch {
    showHelp();
  }
}

/** O iPhone não deixa um site ocupar a tela toda; pela tela de início, deixa. */
function showHelp() {
  const m = showModal(`
    <h2>Tela cheia</h2>
    <p>Este navegador não deixa o jogo ocupar a tela toda por um botão. No iPhone, dá para fazer assim:</p>
    <ol><li>Toque em <b>Compartilhar</b> no navegador.</li><li>Escolha <b>Adicionar à Tela de Início</b>.</li><li>Abra o Conquista pelo ícone novo.</li></ol>
    <div class="buttons"><button id="full-ok" data-back class="primary">Entendi</button></div>`);
  m.querySelector<HTMLButtonElement>('#full-ok')!.onclick = () => hideModal();
}

/** Botão fixo na tela, no início e durante a partida. */
export function setupFullscreenButton() {
  const el = $<HTMLButtonElement>('full');
  const update = () => {
    el.hidden = !canFullscreen();
    const label = isFullscreen() ? 'Sair da tela cheia' : 'Tela cheia';
    el.innerHTML = icon(isFullscreen() ? 'shrink' : 'expand');
    el.setAttribute('aria-label', label);
    el.title = label;
  };
  el.onclick = () => { el.blur(); void toggleFullscreen(); };
  document.addEventListener('fullscreenchange', update);
  document.addEventListener('webkitfullscreenchange', update);
  update();
}
