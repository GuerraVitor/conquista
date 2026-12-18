// Mapa jogável, gerado no navegador por src/map/generate.ts a partir do atlas.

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
  /** Moedas por turno se for território especial (polo econômico); 0 se não for. */
  income: number;
}

export interface Link {
  a: number;
  b: number;
  type: 'land' | 'sea';
  /** Para rotas marítimas: pontos mais próximos entre os dois territórios. */
  pts?: [[number, number], [number, number]];
  /** A rota cruza a borda do mapa (ex.: Alasca–Sibéria). */
  wrap?: boolean;
}

export interface Group {
  id: string;
  name: string;
  territories: number[];
  /** Linhas (abertas, achatadas) do contorno do grupo (camada de bônus). */
  outline: number[][];
  label: [number, number];
}

export interface MapData {
  version: number;
  width: number;
  height: number;
  /** Retângulo ocupado pelo recorte [x0, y0, x1, y1], com margem. */
  bounds?: [number, number, number, number];
  /** Contornos e fundo em resolução cheia (recortes) ou meia (mapas grandes). */
  detail?: boolean;
  /** Como chamar os grupos de bônus: "continente" ou "região". */
  groupNoun?: string;
  groups: Group[];
  territories: Territory[];
  links: Link[];
  /** Fronteiras entre territórios e litoral, como linhas abertas achatadas. */
  borders?: number[][];
}
