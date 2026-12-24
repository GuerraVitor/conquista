// Mede a justiça do tabuleiro: bots jogam muitas partidas e contamos vitórias
// por ordem de jogada e a importância de cada continente.
// Uso: npm run maps:justica
import { readFileSync } from 'node:fs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const COUNTS = [2, 3, 4, 6];
const MS = 40000;
if (isMainThread) {
  await Promise.all(COUNTS.map((n) => new Promise((done) => new Worker(new URL(import.meta.url), { workerData: n }).on('message', (m) => { console.log(m); done(); }))));
} else {
  const n = workerData;
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'silent' });
  const { generateMap } = await vite.ssrLoadModule('/src/map/generate.ts');
  const { toGameMap } = await vite.ssrLoadModule('/src/game/rules.ts');
  const { newGame, applyAction } = await vite.ssrLoadModule('/src/game/engine.ts');
  const { botAction } = await vite.ssrLoadModule('/src/game/bot.ts');
  const map = toGameMap(generateMap(JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')), { scope: { kind: 'board' }, size: 'medium' }));
  const players = Array.from({ length: n }, (_, i) => ({ name: `B${i}`, color: i, kind: 'bot' }));
  const seat = new Array(n).fill(0), rounds = [];
  const held = map.groups.map(() => 0), heldWon = map.groups.map(() => 0);
  let games = 0, stuck = 0;
  const start = Date.now();
  while (Date.now() - start < MS) {
    let s = newGame(map, players, 1000 + games * 7919, { winMode: 'domination' }).state;
    const first = s.firstPlayer, firstOwner = map.groups.map(() => -1);
    games++;
    for (let i = 0; i < 20000 && s.phase !== 'over' && s.round < 80; i++) {
      s = applyAction(s, map, botAction(s, map)).state;
      map.groups.forEach((g, k) => { if (firstOwner[k] < 0 && g.territories.every((t) => s.owner[t] === s.owner[g.territories[0]])) firstOwner[k] = s.owner[g.territories[0]]; });
    }
    if (s.phase !== 'over') { stuck++; continue; }
    rounds.push(s.round);
    seat[(s.winner - first + n) % n]++;
    // O primeiro continente fechado na partida, e se quem fechou venceu.
    firstOwner.forEach((o, k) => { if (o >= 0) { held[k]++; if (o === s.winner) heldWon[k]++; } });
  }
  await vite.close();
  const done = games - stuck, pct = (x, t) => `${Math.round((100 * x) / Math.max(1, t))}%`;
  parentPort.postMessage(`${n} jogadores: ${games} partidas, ${stuck} sem fim, ${(rounds.reduce((a, b) => a + b, 0) / done).toFixed(1)} rodadas em média
  vitórias por ordem: ${seat.map((x) => pct(x, done)).join(' ')} (justo: ${pct(1, n)})
  quem fechou primeiro venceu: ${map.groups.map((g, k) => `${g.name} +${g.bonus} (${g.territories.length}) ${pct(heldWon[k], held[k])}`).join(', ')}`);
  setTimeout(() => process.exit(), 50);
}
