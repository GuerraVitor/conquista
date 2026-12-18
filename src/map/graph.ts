import type { MapData } from './types';

export interface Neighbor {
  id: number;
  type: 'land' | 'sea';
}

/** Lista de vizinhos de cada território (índice = id do território). */
export function buildAdjacency(map: MapData): Neighbor[][] {
  const adj: Neighbor[][] = map.territories.map(() => []);
  for (const l of map.links) {
    adj[l.a].push({ id: l.b, type: l.type });
    adj[l.b].push({ id: l.a, type: l.type });
  }
  return adj;
}

/** true se todos os territórios são alcançáveis a partir do primeiro. */
export function isConnected(map: MapData): boolean {
  const adj = buildAdjacency(map);
  if (adj.length === 0) return true;
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const t = stack.pop()!;
    for (const n of adj[t]) if (!seen.has(n.id)) { seen.add(n.id); stack.push(n.id); }
  }
  return seen.size === adj.length;
}
