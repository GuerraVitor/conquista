// Bola da vez: flutua sobre o mapa e mostra quem joga, quanto tempo falta e
// quantas tropas ainda vão ser posicionadas. Dá para arrastar; ela gruda na
// lateral mais próxima e lembra o lugar.
import { $, hex, esc, textOn } from './dom';
import { icon, type IconName } from './icons';
import { symbolSvg } from './symbols';

const PLACE_KEY = 'conquista.ball';
/** Nos últimos segundos a bola pulsa e o tempo cresce. */
export const ALERT_SECONDS = 20;
const EDGE = 12;

export interface BallInfo {
  player: number;
  color: number;
  label: string;
  /** Tropas a posicionar; 0 mostra o ícone da fase. */
  troops: number;
  phase: { icon: IconName; label: string };
}

export const clock = (s: number) => `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`;

export class TurnBall {
  private el = $('ball');
  private side: 'left' | 'right' = 'left';
  /** Distância até a borda de baixo (px). */
  private bottom = EDGE;
  /** Altura ocupada por um painel aberto embaixo: a bola sobe para não cobri-lo. */
  private lift = 0;
  private drag: { dx: number; dy: number; moved: boolean } | null = null;
  private content = '';

  constructor(private limit: number, private onMove: () => void) {
    try {
      const p = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null') as { side: 'left' | 'right'; bottom: number } | null;
      // Do lado direito, embaixo, ficam os botões: lá ela só fica mais para cima.
      if (p) { this.side = p.side === 'right' ? 'right' : 'left'; this.bottom = Number(p.bottom) || EDGE; }
    } catch { /* lugar padrão: canto inferior esquerdo */ }
    this.el.innerHTML = `
      <div class="ball-disc">
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="track" cx="50" cy="50" r="45"/><circle class="ring" cx="50" cy="50" r="45" pathLength="1"/></svg>
        <div class="ball-in"></div>
      </div>
      <div class="ball-tag"><b></b><span role="timer"></span></div>`;
    this.el.hidden = false;
    this.el.addEventListener('pointerdown', this.down);
    this.el.addEventListener('pointermove', this.move);
    this.el.addEventListener('pointerup', this.up);
    this.el.addEventListener('pointercancel', this.up);
    this.place();
  }

  update(info: BallInfo) {
    this.el.style.setProperty('--pc', hex(info.color));
    this.el.style.setProperty('--on', textOn(info.color));
    const content = info.troops > 0 ? `<b>${info.troops}</b><small>${info.troops === 1 ? 'tropa' : 'tropas'}</small>` : `${icon(info.phase.icon)}<small>${info.phase.label}</small>`;
    const tag = `${symbolSvg(info.player, hex(info.color))}<span>${esc(info.label)}</span>`;
    if (this.content === content + tag) return;
    this.content = content + tag;
    this.el.querySelector('.ball-in')!.innerHTML = content;
    this.el.querySelector('.ball-tag b')!.innerHTML = tag;
  }

  time(left: number, alert: boolean) {
    this.el.querySelector<SVGElement>('.ring')!.style.strokeDashoffset = String(1 - left / this.limit);
    this.el.querySelector('[role=timer]')!.textContent = clock(left);
    this.el.classList.toggle('hurry', alert && left > 0 && left <= ALERT_SECONDS);
  }

  /** Começo da vez: aparece grande no centro e vai para o lugar dela. */
  announce() {
    for (const a of this.el.getAnimations()) if (!(a instanceof CSSTransition)) a.cancel();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = this.el.getBoundingClientRect();
    const big = `translate(${window.innerWidth / 2 - r.left - r.width / 2}px, ${window.innerHeight * 0.42 - r.top - r.height / 2}px) scale(1.8)`;
    this.el.animate(
      [{ transform: big, opacity: 0 }, { transform: big, opacity: 1, offset: 0.15 }, { transform: big, opacity: 1, offset: 0.62 }, { transform: 'none', opacity: 1 }],
      { duration: 1000, easing: 'ease-in-out' },
    );
  }

  setLift(px: number) {
    if (this.lift === px) return;
    this.lift = px;
    this.place();
  }

  /** Mantém a bola dentro da tela e longe dos botões do lado direito. */
  place() {
    const actions = $('actions').offsetHeight;
    const low = Math.max(this.lift ? this.lift + EDGE : EDGE, this.side === 'right' && !this.lift ? actions + EDGE * 2 : 0);
    const high = Math.max(low, window.innerHeight - this.el.offsetHeight - 70);
    this.el.dataset.side = this.side;
    this.el.style.left = this.el.style.top = '';
    this.el.style.bottom = `calc(${Math.min(high, Math.max(low, this.bottom))}px + var(--sab))`;
  }

  private down = (e: PointerEvent) => {
    const r = this.el.getBoundingClientRect();
    this.drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
    this.el.setPointerCapture(e.pointerId);
  };

  private move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    const x = e.clientX - d.dx, y = e.clientY - d.dy;
    const r = this.el.getBoundingClientRect();
    if (!d.moved && Math.hypot(x - r.left, y - r.top) < 6) return;
    d.moved = true;
    this.el.classList.add('dragging');
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
    this.el.style.bottom = 'auto';
  };

  private up = () => {
    const moved = this.drag?.moved;
    this.drag = null;
    if (!moved) return;
    const r = this.el.getBoundingClientRect();
    this.side = r.left + r.width / 2 < window.innerWidth / 2 ? 'left' : 'right';
    this.bottom = Math.max(EDGE, window.innerHeight - r.bottom);
    this.el.classList.remove('dragging');
    localStorage.setItem(PLACE_KEY, JSON.stringify({ side: this.side, bottom: this.bottom }));
    this.place();
    this.onMove();
  };

  destroy() {
    this.el.hidden = true;
    this.el.innerHTML = '';
    this.el.classList.remove('hurry', 'dragging');
    this.el.removeEventListener('pointerdown', this.down);
    this.el.removeEventListener('pointermove', this.move);
    this.el.removeEventListener('pointerup', this.up);
    this.el.removeEventListener('pointercancel', this.up);
  }
}
