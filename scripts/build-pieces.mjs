// Gera os encaixes de peças dos mapas mais usados (src/map/pieces/*.json), para
// eles abrirem na hora. Os demais recortes são gerados no navegador.
// Uso: npm run maps:pieces            (só o que falta)
//      npm run maps:pieces -- --all   (refaz tudo)
//      npm run maps:pieces -- --board (só o mapa do jogo)
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';

const OUT = 'src/map/pieces';
/** Tempo por mapa: guarda o encaixe com a menor peça mais folgada. */
const BUDGET_MS = 20000;
const MAX_MS = 100000;

if (!isMainThread) {
  const { FAITHFUL, generatePieces, SIMPLE } = await import('../src/map/pieces.ts');
  parentPort.on('message', ({ map, id, label, board }) => {
    const start = Date.now();
    let best = null, score = -1, tries = 0, exact = 0;
    for (let seed = 1; Date.now() - start < (best ? (board ? 3 : 1) * BUDGET_MS : MAX_MS); seed++) {
      const { set, report } = board ? generatePieces(map, seed, 6e6, FAITHFUL) : generatePieces(map, seed, 2.2e6, SIMPLE);
      tries++;
      if (report.missing.length || report.extra.length || report.split.length) continue;
      exact++;
      const smallest = set.pieces.map((p) => p.radius).sort((a, b) => a - b).slice(0, board ? 8 : 1).reduce((a, b) => a + b, 0);
      if (smallest > score) { score = smallest; best = set; }
    }
    parentPort.postMessage({ id, label, set: best, tries, exact });
  });
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  const { generateMap } = await vite.ssrLoadModule('/src/map/generate.ts');
  const { fingerprint } = await vite.ssrLoadModule('/src/map/pieces.ts');
  const { BOARD_SCOPE, READY_SCOPES } = await vite.ssrLoadModule('/src/map/readyMaps.ts');
  const atlas = JSON.parse(readFileSync('public/maps/atlas.json', 'utf8'));

  mkdirSync(OUT, { recursive: true });
  const all = process.argv.includes('--all');
  const jobs = new Map();
  const only = process.argv.includes('--board');
  for (const scope of only ? [BOARD_SCOPE] : [BOARD_SCOPE, ...READY_SCOPES]) {
    for (const size of scope.kind === 'board' ? ['medium'] : ['small', 'medium', 'large', 'huge']) {
      const map = generateMap(atlas, { scope, size });
      const id = fingerprint(map);
      if (!jobs.has(id)) jobs.set(id, { id, map, board: scope.kind === 'board', label: `${JSON.stringify(scope)} ${size} (${map.territories.length})` });
    }
  }
  await vite.close();
  // Encaixes de mapas que mudaram não servem mais.
  if (!only) for (const f of readdirSync(OUT)) if (!jobs.has(f.replace('.json', ''))) rmSync(`${OUT}/${f}`);
  const queue = [...jobs.values()].filter((j) => all || !existsSync(`${OUT}/${j.id}.json`));
  console.log(`${jobs.size} mapas, ${queue.length} a gerar`);
  const threads = Math.min(queue.length, Math.max(1, Math.floor(availableParallelism() * 0.6)));
  let failed = 0;
  await Promise.all(Array.from({ length: threads }, () => new Promise((done) => {
    const w = new Worker(new URL(import.meta.url));
    const next = () => { const j = queue.shift(); if (j) w.postMessage(j); else { w.terminate(); done(); } };
    w.on('message', ({ id, label, set, tries, exact }) => {
      if (set) writeFileSync(`${OUT}/${id}.json`, JSON.stringify(set));
      else failed++;
      console.log(`${set ? 'ok    ' : 'FALHOU'} ${label}: ${exact}/${tries} perfeitos`);
      next();
    });
    next();
  })));
  console.log(failed ? `${failed} sem encaixe perfeito: serão tentados no navegador` : 'todos prontos');
}
