// Um símbolo por jogador, para não depender só da cor. Cada um é um polígono de
// raio ~1 em volta da origem, usado no mapa (Pixi) e na interface (SVG).
const regular = (n: number, r: number, turn = -Math.PI / 2) =>
  Array.from({ length: n }, (_, i) => [r * Math.cos(turn + (i * 2 * Math.PI) / n), r * Math.sin(turn + (i * 2 * Math.PI) / n)]).flat();
const star = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 0.82 : 1.3, a = -Math.PI / 2 + (i * Math.PI) / 5;
  return [r * Math.cos(a), r * Math.sin(a)];
}).flat();

export const SYMBOLS: number[][] = [
  regular(32, 1), // círculo
  regular(4, 1.25, Math.PI / 4), // quadrado
  [0, -1.3, 1.25, 0.88, -1.25, 0.88], // triângulo
  regular(4, 1.28), // losango
  star,
  regular(6, 1.12, 0), // hexágono
  [-0.62, -1.1, 0.62, -1.1, 0.62, -0.62, 1.1, -0.62, 1.1, 0.62, 0.62, 0.62, 0.62, 1.1, -0.62, 1.1, -0.62, 0.62, -1.1, 0.62, -1.1, -0.62, -0.62, -0.62], // cruz
  [0, 1.3, 1.25, -0.88, -1.25, -0.88], // triângulo invertido
  [-0.95, -0.95, 0.95, -0.95, 0.95, 0.4, 0, 1.2, -0.95, 0.4], // escudo
  regular(5, 1.16), // pentágono
];
/** Quanto descer o número para ele ficar no miolo do símbolo (fração do raio). */
export const SYMBOL_DROP = [0, 0, 0.2, 0, 0.04, 0, 0, -0.2, -0.08, 0.05];

export const symbolSvg = (player: number, color: string) => {
  const p = SYMBOLS[player % SYMBOLS.length];
  let d = '';
  for (let i = 0; i < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i].toFixed(2)} ${p[i + 1].toFixed(2)}`;
  return `<svg class="sym" viewBox="-1.5 -1.5 3 3" aria-hidden="true"><path d="${d}Z" fill="${color}" stroke="#fff" stroke-width=".2" stroke-linejoin="round"/></svg>`;
};
