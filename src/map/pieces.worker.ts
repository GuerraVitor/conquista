// Procura um encaixe perfeito em segundo plano, para a tela não travar.
import { generatePieces, type PieceInput, type PieceSet } from './pieces';

export interface PieceJob { map: PieceInput; firstSeed: number; seedStep: number; budgetMs: number }
/** Resultado: encaixe perfeito, ou o melhor aproveitável quando o tempo acaba. */
export interface PieceAnswer { set: PieceSet | null; exact: boolean }

/** Um ou dois vizinhos sem encostar viram linha tracejada; mais que isso, não vale. */
const MAX_MISSING = 2;

self.onmessage = (e: MessageEvent<PieceJob>) => {
  const { map, firstSeed, seedStep, budgetMs } = e.data;
  const start = performance.now();
  let best: PieceSet | null = null;
  for (let seed = firstSeed; ; seed += seedStep) {
    const t0 = performance.now();
    const { set, report } = generatePieces(map, seed);
    if (!report.extra.length && !report.split.length) {
      if (!report.missing.length) { self.postMessage({ set, exact: true } satisfies PieceAnswer); return; }
      if (report.missing.length <= MAX_MISSING && (!best || report.missing.length < best.missing.length)) best = set;
    }
    const now = performance.now();
    if (now - start + (now - t0) > budgetMs) break;
  }
  self.postMessage({ set: best, exact: false } satisfies PieceAnswer);
};
