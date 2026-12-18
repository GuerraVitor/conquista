// Projeção compartilhada entre o raster de relevo e os territórios.
// Equal Earth = área igual: os continentes aparecem com o tamanho real relativo.
import { geoEqualEarth, geoPath } from 'd3-geo';

/** Largura do sistema de coordenadas do atlas (px). */
export const MAP_WIDTH = 8192;

export function makeProjection(width = MAP_WIDTH) {
  const projection = geoEqualEarth().fitWidth(width, { type: 'Sphere' });
  const [[x0, y0], [x1, y1]] = geoPath(projection).bounds({ type: 'Sphere' });
  return { projection, width: Math.ceil(x1 - x0), height: Math.ceil(y1 - y0) };
}
