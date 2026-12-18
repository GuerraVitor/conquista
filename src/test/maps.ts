// Mapas gerados a partir do atlas real, para os testes das regras.
import { readFileSync } from 'node:fs';
import { toGameMap } from '../game/rules';
import type { GameMap } from '../game/types';
import type { Atlas } from '../map/atlas';
import { generateMap, type MapConfig } from '../map/generate';

let atlas: Atlas | null = null;
const cache = new Map<string, GameMap>();

export function testMap(config: MapConfig = { scope: { kind: 'world' }, size: 'medium' }): GameMap {
  const key = JSON.stringify(config);
  if (!cache.has(key)) {
    atlas ??= JSON.parse(readFileSync('public/maps/atlas.json', 'utf8')) as Atlas;
    cache.set(key, toGameMap(generateMap(atlas, config)));
  }
  return cache.get(key)!;
}
