// De onde vêm as peças de um mapa: dos mapas prontos (src/map/pieces/*.json), do
// último mapa jogado neste aparelho ou, para recortes incomuns, geradas na hora.
import { fingerprint, type PieceSet } from './pieces';
import type { PieceAnswer, PieceJob } from './pieces.worker';
import type { MapData } from './types';

const LAST_KEY = 'conquista.pieces';
const BUDGET_MS = 14000;
const ready = import.meta.glob<PieceSet>('./pieces/*.json', { import: 'default' });

/** Peças do mapa, ou null se não houver encaixe aceitável (fica a forma real). */
export async function loadPieces(map: MapData): Promise<PieceSet | null> {
  const id = fingerprint(map);
  const file = ready[`./pieces/${id}.json`];
  if (file) return file();
  try {
    const last = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as { id: string; set: PieceSet } | null;
    if (last?.id === id) return last.set;
  } catch { /* gera de novo */ }
  const set = await search(map);
  try {
    if (set) localStorage.setItem(LAST_KEY, JSON.stringify({ id, set }));
  } catch { /* sem espaço: gera de novo na próxima vez */ }
  return set;
}

/** Vários trabalhadores tentam sementes diferentes; o primeiro encaixe perfeito vence. */
function search(map: MapData): Promise<PieceSet | null> {
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  const input: PieceJob['map'] = {
    links: map.links.map(({ a, b, type }) => ({ a, b, type })), bounds: map.bounds, width: map.width, height: map.height,
    territories: map.territories.map(({ id, label, polys }) => ({ id, label, polys })),
  };
  return new Promise((resolve) => {
    const workers: Worker[] = [];
    let left = n, best: PieceSet | null = null;
    const finish = (set: PieceSet | null) => { for (const w of workers) w.terminate(); resolve(set); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./pieces.worker.ts', import.meta.url), { type: 'module' });
      workers.push(w);
      const done = ({ set, exact }: PieceAnswer) => {
        if (exact) { finish(set); return; }
        if (set && (!best || set.missing.length < best.missing.length)) best = set;
        if (--left === 0) finish(best);
      };
      w.onmessage = (e: MessageEvent<PieceAnswer>) => done(e.data);
      w.onerror = () => done({ set: null, exact: false });
      w.postMessage({ map: input, firstSeed: i + 1, seedStep: n, budgetMs: BUDGET_MS } satisfies PieceJob);
    }
  });
}
