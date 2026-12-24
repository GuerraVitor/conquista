// Dados 3D em cores chapadas, desenhados num canvas comum: sem biblioteca e
// sem nada rodando quando estão parados. O resultado vem das regras; a
// animação só termina nele.
import { textOn } from './dom';
import { apply, SOLIDS, times, turn, type Mat, type Vec } from './solids';

export interface Die {
  /** null: ainda não rolou. */
  value: number | null;
  sides: number;
  lost: boolean;
}

export interface Side {
  dice: Die[];
  color: number;
}

/** Tempo da rolagem e pausa para ler o resultado, iguais em todas as rolagens. */
const ROLL_MS = 620;
const READ_MS = 420;
const CELL = 54;
/** Sobra em volta, para o dado entrar girando sem ser cortado. */
const PAD = 26;
/** Raio de cada sólido: o cubo parece menor que os outros no mesmo raio. */
const RADII: Record<number, number> = { 6: 33, 8: 30, 10: 29, 12: 27 };
const LIGHT: Vec = [-0.42, 0.62, 0.66];
/** Leve inclinação final, para o volume aparecer com o número ainda legível. */
const TILT = times(turn([1, 0, 0], 0.2), turn([0, 1, 0], -0.17));

const NIGHT = 0x0b1a2b;
const channel = (c: number, shift: number) => (c >> shift) & 255;
/** Clareia (k > 0) ou escurece (k < 0) uma cor. */
const tone = (c: number, k: number) => `rgb(${[16, 8, 0].map((s) => Math.round(channel(c, s) + ((k > 0 ? 255 : 0) - channel(c, s)) * Math.abs(k))).join()})`;

const mix = (a: number, b: number, k: number) => [16, 8, 0].reduce((v, s) => v | (Math.round(channel(a, s) + (channel(b, s) - channel(a, s)) * k) << s), 0);

interface Throw { axis: Vec; spin: number; from: number; delay: number }

export class DiceRoller {
  /** Um canvas por lado: ataque e defesa. */
  readonly canvases = [document.createElement('canvas'), document.createElement('canvas')];
  private frame = 0;
  private timer = 0;
  private finish: ((done: boolean) => void) | null = null;

  constructor() {
    for (const c of this.canvases) c.className = 'dice-canvas';
  }

  /** Dados parados. */
  show(sides: Side[]) {
    this.cancel();
    sides.forEach((s, i) => this.draw(i, s, null, 1, 1));
  }

  /** Rola e espera a pausa de leitura. `onStop`: os dados pararam. Resolve com false se for interrompido. */
  roll(sides: Side[], onStop: () => void): Promise<boolean> {
    this.cancel();
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const throws = sides.map((s, i) => s.dice.map((_, k): Throw => ({
      axis: ((a) => [Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0.6] as Vec)(Math.random() * Math.PI * 2),
      spin: 9 + Math.random() * 4,
      from: (i ? 1 : -1) * (PAD + 14 + Math.random() * 10),
      delay: k * 0.07,
    })));
    return new Promise((resolve) => {
      this.finish = resolve;
      const start = performance.now();
      const step = () => {
        const t = quick ? 1 : Math.min(1, (performance.now() - start) / ROLL_MS);
        // Quem perdeu só apaga depois que os dados param.
        sides.forEach((s, i) => this.draw(i, s, throws[i], t, 0));
        if (t < 1) { this.frame = requestAnimationFrame(step); return; }
        this.frame = 0;
        this.timer = window.setTimeout(() => {
          sides.forEach((s, i) => this.draw(i, s, null, 1, 1));
          onStop();
          this.timer = window.setTimeout(() => this.end(true), READ_MS - 110);
        }, 110);
      };
      step();
    });
  }

  /** Interrompe a rolagem em andamento. */
  cancel() { this.end(false); }

  private end(done: boolean) {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = this.timer = 0;
    const f = this.finish;
    this.finish = null;
    f?.(done);
  }

  private draw(i: number, side: Side, throws: Throw[] | null, t: number, fade: number) {
    const canvas = this.canvases[i], w = side.dice.length * CELL + PAD * 2, h = CELL + PAD;
    // No computador os dados são maiores, como o resto dos textos.
    const size = matchMedia('(min-width: 900px) and (min-height: 660px)').matches ? 1.3 : 1;
    const ratio = Math.min(2, devicePixelRatio || 1) * size;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      canvas.style.width = `${w * size}px`;
      canvas.style.height = `${h * size}px`;
      canvas.style.margin = `${-PAD * size}px ${-PAD * size}px 0`;
    }
    const g = canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    side.dice.forEach((die, k) => {
      const x = PAD + CELL * (k + 0.5), y = PAD + CELL / 2 - 4;
      const th = throws?.[k];
      const p = th ? Math.max(0, Math.min(1, (t - th.delay) / (1 - 0.14))) : 1;
      const left = (1 - p) ** 3;
      // Dois quiques, cada vez menores.
      const hop = Math.abs(Math.cos(p * Math.PI * 2.5)) * (1 - p) ** 1.5 * 24;
      const spin = th ? turn(th.axis, th.spin * left) : null;
      drawDie(g, die, side.color, x + (th ? th.from * left : 0), y, hop, spin, ratio, die.lost ? fade : 0);
    });
  }
}

function drawDie(g: CanvasRenderingContext2D, die: Die, color: number, x: number, y: number, hop: number, spin: Mat | null, ratio: number, lost: number) {
  const { faces, text } = SOLIDS[die.sides];
  const radius = RADII[die.sides];
  const front = faces[(die.value ?? 1) - 1];
  const rest = times(TILT, [front.right, front.up, front.normal]);
  const m = spin ? times(spin, rest) : rest;
  // Quem perdeu escurece, com o número ainda legível.
  if (lost) color = mix(color, NIGHT, 0.66 * lost);
  g.save();
  g.fillStyle = 'rgba(0, 0, 0, 0.34)';
  g.beginPath();
  g.ellipse(x, y + 25, 23 - hop * 0.25, 6, 0, 0, Math.PI * 2);
  g.fill();
  const cy = y - hop;
  const ink = lost ? '#c3cfdb' : textOn(color);
  g.lineJoin = 'round';
  for (const [i, f] of faces.entries()) {
    const n = apply(m, f.normal);
    if (n[2] <= 0.02) continue;
    g.beginPath();
    for (const c of f.corners) { const v = apply(m, c); g.lineTo(x + v[0] * radius, cy - v[1] * radius); }
    g.closePath();
    const light = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
    g.fillStyle = tone(color, light > 0.6 ? (light - 0.6) * 0.45 : (light - 0.6) * 0.62);
    g.fill();
    g.strokeStyle = tone(color, -0.38);
    g.lineWidth = 1.6;
    g.stroke();
    if (n[2] < 0.3) continue;
    const c = apply(m, f.center), r = apply(m, f.right), u = apply(m, f.up);
    g.save();
    g.setTransform(ratio * r[0], -ratio * r[1], -ratio * u[0], ratio * u[1], ratio * (x + c[0] * radius), ratio * (cy - c[1] * radius));
    g.fillStyle = ink;
    g.font = `800 ${text * radius}px 'Barlow Semi Condensed', system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Parado, só a face da frente importa; as outras ficam apagadas.
    if (!spin && f !== front) g.globalAlpha = 0.28;
    g.fillText(die.value === null ? '?' : String(i + 1), 0, text * radius * 0.06);
    g.restore();
  }
  g.restore();
}

/** Lugar dos dados dentro do painel, com um rótulo por lado. */
export const diceHtml = (labels: [string, string]) => `<div class="dice">${labels.map((l) => `<div><span>${l}</span><p></p></div>`).join('')}</div>`;
