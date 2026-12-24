// Mapa jogável, gerado no navegador por src/map/generate.ts a partir do atlas.

import type { SpecialKind } from '../game/types';

export interface Poly {
  /** Anel externo, coordenadas achatadas [x0, y0, x1, y1, ...] em pixels do mapa. */
  outer: number[];
  holes: number[][];
}

export interface Territory {
  id: number;
  name: string;
  group: string;
  /** Países que compõem o território, do maior para o menor. */
  countries: string[];
  areaKm2: number;
  label: [number, number];
  polys: Poly[];
  /** Território especial: reforça um dado de ataque ou de defesa do dono. */
  special: SpecialKind | null;
}

export interface Link {
  a: number;
  b: number;
  type: 'land' | 'sea';
  /** Pontas da linha tracejada: rotas marítimas e, no mapa de peças, vizinhos que não se encostam. */
  pts?: [[number, number], [number, number]];
  /** A rota cruza a borda do mapa (ex.: Alasca–Sibéria). */
  wrap?: boolean;
}

export interface Group {
  id: string;
  name: string;
  territories: number[];
  label: [number, number];
}

export interface MapData {
  version: number;
  width: number;
  height: number;
  /** Retângulo ocupado pelo recorte [x0, y0, x1, y1], com margem. */
  bounds?: [number, number, number, number];
  /** Contornos detalhados (recortes) ou simplificados (mapas grandes). */
  detail?: boolean;
  /** Como chamar os grupos de bônus: "continente" ou "região". */
  groupNoun?: string;
  groups: Group[];
  territories: Territory[];
  links: Link[];
  /** Linhas abertas achatadas: fronteiras dentro de um grupo, divisas entre grupos e litoral. */
  borders: number[][];
  divides: number[][];
  coastline: number[][];
  /** Presente quando o mapa é desenhado com peças (pieces.ts). */
  pieces?: { side: number; radius: number[] };
}
