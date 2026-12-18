// Ícones do mapa ilustrado (SVG desenhado à mão): relevo, vegetação e pontos
// turísticos. As posições vêm de public/maps/symbols.json (scripts/build-style.mjs).

/** Símbolos de terreno; a base de cada um fica embaixo, no centro. */
export const TERRAIN_SVG = {
  mount: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 44">
    <path d="M3 42 L28 9 L53 42Z" fill="#a38a6c"/>
    <path d="M28 9 L53 42 L34 42 L31 27Z" fill="#7c6450"/>
    <path d="M38 42 L48 26 L61 42Z" fill="#8f775d" stroke="#3b2c1f" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M3 42 L28 9 L53 42Z" fill="none" stroke="#3b2c1f" stroke-width="2.6" stroke-linejoin="round"/></svg>`,
  peak: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 52">
    <path d="M2 50 L30 4 L58 50Z" fill="#a08a72"/>
    <path d="M30 4 L58 50 L36 50 L33 30Z" fill="#776250"/>
    <path d="M30 4 L20 20 L25 18 L29 23 L34 18 L40 20Z" fill="#ffffff"/>
    <path d="M2 50 L30 4 L58 50Z" fill="none" stroke="#33261b" stroke-width="2.8" stroke-linejoin="round"/></svg>`,
  conifer: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 48">
    <rect x="13.5" y="38" width="5" height="8" fill="#6b4a2b"/>
    <path d="M16 2 L25 16 L20.5 16 L28 28 L22 28 L30 40 L2 40 L10 28 L4 28 L11.5 16 L7 16Z" fill="#2f6e44" stroke="#163823" stroke-width="2" stroke-linejoin="round"/></svg>`,
  broadleaf: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 46">
    <rect x="15.5" y="30" width="5" height="14" fill="#6b4a2b"/>
    <path d="M18 3 C27 3 33 9 32 17 C35 22 31 31 23 31 L13 31 C5 31 1 23 4 17 C3 9 9 3 18 3Z" fill="#5a9a3c" stroke="#24461a" stroke-width="2" stroke-linejoin="round"/>
    <path d="M12 12 C14 9 18 8 21 9" fill="none" stroke="#8cc466" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  tropical: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 44">
    <rect x="17.5" y="28" width="5" height="14" fill="#5d3d22"/>
    <path d="M8 28 C1 28 1 17 8 15 C7 7 15 3 20 7 C25 3 33 7 32 15 C39 17 39 28 32 28Z" fill="#2e8b3e" stroke="#143d1b" stroke-width="2" stroke-linejoin="round"/>
    <path d="M12 17 C13 13 17 11 20 12" fill="none" stroke="#6cc06a" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  dune: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 22">
    <path d="M2 20 Q16 3 30 20Z" fill="#e7c07a" stroke="#a5773a" stroke-width="2" stroke-linejoin="round"/>
    <path d="M24 20 Q37 8 50 20Z" fill="#dcb168" stroke="#a5773a" stroke-width="2" stroke-linejoin="round"/></svg>`,
} as const;
export type TerrainIcon = keyof typeof TERRAIN_SVG;

const INK = '#4a3216';
/** Medalhão creme com o desenho por cima (legível sobre qualquer fundo). */
const medal = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <circle cx="32" cy="32" r="29" fill="#fff6dc" stroke="#6b4a1f" stroke-width="3.5"/>
  <g stroke="${INK}" stroke-width="1.8" stroke-linejoin="round">${inner}</g></svg>`;

export const LANDMARK_SVG: Record<string, string> = {
  cristo: medal(`<rect x="29" y="49" width="6" height="6" fill="#9aa1a8"/><rect x="29.5" y="22" width="5" height="28" fill="#d6dade"/>
    <rect x="11" y="22" width="42" height="5" rx="2" fill="#d6dade"/><circle cx="32" cy="17" r="4.5" fill="#d6dade"/>`),
  iguacu: medal(`<path d="M8 22 L56 22 L56 30 L8 30Z" fill="#5f8f3c"/><path d="M12 30 L12 50 M19 30 L19 52 M26 30 L26 50 M33 30 L33 52 M40 30 L40 50 M47 30 L47 52 M53 30 L53 49" stroke="#3a8fd0" stroke-width="4" stroke-linecap="round"/>
    <path d="M8 52 Q32 44 56 52" fill="none" stroke="#bfe3f6" stroke-width="4"/>`),
  machupicchu: medal(`<path d="M8 52 L26 16 L33 26 L39 19 L56 52Z" fill="#6f9a52"/><path d="M14 44 L50 44 M18 38 L46 38 M22 32 L42 32" stroke="#e9dfc2" stroke-width="2.2"/>`),
  chichenitza: medal(`<rect x="10" y="44" width="44" height="8" fill="#cfae7d"/><rect x="15" y="36" width="34" height="8" fill="#d8b98a"/>
    <rect x="20" y="28" width="24" height="8" fill="#cfae7d"/><rect x="25" y="19" width="14" height="9" fill="#bf9a66"/><path d="M29 52 L29 28 L35 28 L35 52" fill="#9d7b4c"/>`),
  liberdade: medal(`<rect x="25" y="47" width="14" height="8" fill="#8c9aa0"/><path d="M26 47 L28 27 L36 27 L38 47Z" fill="#5fa89a"/>
    <circle cx="32" cy="23" r="4" fill="#5fa89a"/><path d="M27 19 L26 15 M30 18 L30 13 M34 18 L35 13 M37 19 L39 15" stroke="#5fa89a" stroke-width="2"/>
    <rect x="35.5" y="10" width="3.5" height="17" fill="#5fa89a"/><path d="M37 3 C40 6 40 9 37 10 C34 9 34 6 37 3Z" fill="#ffb300"/>`),
  goldengate: medal(`<rect x="17" y="12" width="5" height="40" fill="#c8402e"/><rect x="42" y="12" width="5" height="40" fill="#c8402e"/>
    <path d="M6 40 L58 40" stroke-width="3.5" stroke="#c8402e"/><path d="M4 20 Q12 36 19.5 14 Q32 40 44.5 14 Q52 36 60 20" fill="none" stroke="#c8402e" stroke-width="2.2"/>
    <path d="M6 48 Q32 44 58 48" fill="none" stroke="#3a8fd0" stroke-width="3"/>`),
  eiffel: medal(`<path d="M32 6 L34.5 20 L37.5 33 L45 54 L38 54 L32 42 L26 54 L19 54 L26.5 33 L29.5 20Z" fill="#8b6b4a"/>
    <rect x="25" y="32" width="14" height="3.5" fill="#6b4a2b"/><rect x="28.5" y="19" width="7" height="3" fill="#6b4a2b"/>`),
  bigben: medal(`<rect x="25" y="20" width="14" height="34" fill="#c9a96b"/><path d="M24 20 L32 5 L40 20Z" fill="#5a6b5a"/>
    <circle cx="32" cy="28" r="5" fill="#fffbe8"/><path d="M32 28 L32 25 M32 28 L34 29" stroke-width="1.4"/><path d="M28 38 L28 52 M32 38 L32 52 M36 38 L36 52" stroke-width="1.4"/>`),
  coliseu: medal(`<path d="M8 50 L8 26 Q32 15 56 26 L56 50Z" fill="#d9b48a"/>
    <path d="M13 34 L13 30 M20 33 L20 28 M27 32 L27 27 M34 32 L34 27 M41 33 L41 28 M48 34 L48 30" stroke-width="3.2"/>
    <path d="M13 46 L13 40 M20 46 L20 39 M27 46 L27 38 M34 46 L34 38 M41 46 L41 39 M48 46 L48 40" stroke-width="3.2"/>`),
  sagrada: medal(`<path d="M14 54 L16 22 Q17 14 18 22 L20 54Z M24 54 L26 14 Q27 6 28 14 L30 54Z M34 54 L36 14 Q37 6 38 14 L40 54Z M44 54 L46 22 Q47 14 48 22 L50 54Z" fill="#c9a77c"/>
    <rect x="12" y="44" width="40" height="10" fill="#b8956a"/>`),
  acropole: medal(`<path d="M10 24 L32 12 L54 24Z" fill="#e8dcc0"/><rect x="10" y="24" width="44" height="5" fill="#e0d2b2"/>
    <path d="M14 29 L14 46 M21 29 L21 46 M28 29 L28 46 M36 29 L36 46 M43 29 L43 46 M50 29 L50 46" stroke="#e0d2b2" stroke-width="4"/>
    <path d="M14 29 L14 46 M21 29 L21 46 M28 29 L28 46 M36 29 L36 46 M43 29 L43 46 M50 29 L50 46" stroke-width="0.8"/>
    <rect x="8" y="46" width="48" height="6" fill="#cdbf9e"/>`),
  saobasilio: medal(`<rect x="14" y="34" width="8" height="20" fill="#d9a37a"/><rect x="28" y="28" width="8" height="26" fill="#d9a37a"/><rect x="42" y="34" width="8" height="20" fill="#d9a37a"/>
    <path d="M12 34 Q11 26 18 20 Q25 26 24 34Z" fill="#d1453b"/><path d="M26 28 Q24 18 32 10 Q40 18 38 28Z" fill="#2e8b57"/><path d="M40 34 Q39 26 46 20 Q53 26 52 34Z" fill="#2f6fb5"/>
    <path d="M18 20 L18 16 M32 10 L32 5 M46 20 L46 16" stroke-width="1.6"/>`),
  piramides: medal(`<path d="M6 52 L26 18 L46 52Z" fill="#e0ac52"/><path d="M26 18 L46 52 L32 52Z" fill="#b9853a"/>
    <path d="M36 52 L47 33 L58 52Z" fill="#d9a149"/>`),
  kilimanjaro: medal(`<path d="M5 52 L24 24 L40 24 L59 52Z" fill="#7d8f6a"/><path d="M24 24 L40 24 L45 31 L39 29 L34 33 L29 29 L19 31Z" fill="#ffffff"/>
    <path d="M10 52 L18 44 L24 50" fill="none" stroke="#4f7a3a" stroke-width="2"/>`),
  petra: medal(`<rect x="13" y="26" width="38" height="28" fill="#d98a6c"/><path d="M11 26 L32 12 L53 26Z" fill="#c97a5c"/>
    <path d="M19 30 L19 54 M26 30 L26 54 M38 30 L38 54 M45 30 L45 54" stroke-width="2.6"/><rect x="29" y="40" width="6" height="14" fill="#5a2f1f"/>`),
  burj: medal(`<path d="M28 56 L28 30 L30 30 L30 18 L31.3 6 L32 3 L32.7 6 L34 18 L34 30 L36 30 L36 56Z" fill="#a9c2d6"/>
    <path d="M24 56 L24 42 L28 42 M40 56 L40 42 L36 42" fill="#a9c2d6"/>`),
  tajmahal: medal(`<rect x="17" y="38" width="30" height="16" fill="#fbfbf6"/><path d="M20 38 Q19 22 32 16 Q45 22 44 38Z" fill="#fbfbf6"/>
    <path d="M32 16 L32 8" stroke-width="2"/><rect x="10" y="24" width="4" height="30" fill="#fbfbf6"/><rect x="50" y="24" width="4" height="30" fill="#fbfbf6"/>
    <path d="M28 54 L28 46 Q32 41 36 46 L36 54" fill="#cfd8dc"/>`),
  muralha: medal(`<path d="M6 46 L18 36 L30 42 L42 30 L58 38" fill="none" stroke="#a5865c" stroke-width="7" stroke-linejoin="round"/>
    <path d="M6 46 L18 36 L30 42 L42 30 L58 38" fill="none" stroke-width="1"/>
    <rect x="14" y="25" width="8" height="12" fill="#b89a6e"/><rect x="38" y="19" width="8" height="12" fill="#b89a6e"/>
    <path d="M14 25 L14 22 L16 22 L16 25 M18 25 L18 22 L20 22 L20 25 M38 19 L38 16 L40 16 L40 19 M42 19 L42 16 L44 16 L44 19" stroke-width="1.2"/>`),
  angkor: medal(`<rect x="8" y="46" width="48" height="8" fill="#a99572"/>
    <path d="M12 46 L14 30 Q17 22 20 30 L22 46Z M42 46 L44 30 Q47 22 50 30 L52 46Z" fill="#b8a47e"/>
    <path d="M24 46 L27 22 Q32 6 37 22 L40 46Z" fill="#c4b08a"/>`),
  fuji: medal(`<path d="M5 52 L25 18 L39 18 L59 52Z" fill="#6b8fb8"/><path d="M25 18 L39 18 L46 29 L40 26 L35 31 L30 26 L22 30Z" fill="#ffffff"/>
    <circle cx="49" cy="16" r="5" fill="#e53935" stroke="none"/>`),
  opera: medal(`<rect x="7" y="46" width="50" height="6" fill="#d7c6a6"/>
    <path d="M10 46 L23 18 L27 46Z M22 46 L36 13 L40 46Z M35 46 L48 22 L52 46Z" fill="#ffffff"/>
    <path d="M6 54 Q32 50 58 54" fill="none" stroke="#3a8fd0" stroke-width="3"/>`),
  uluru: medal(`<path d="M6 46 Q9 30 22 27 L44 27 Q56 30 58 46Z" fill="#c4572c"/><path d="M20 30 L22 44 M30 28 L31 44 M40 28 L41 44" stroke="#8e3b1c" stroke-width="1.6"/>
    <path d="M4 48 L60 48" stroke="#d8a25a" stroke-width="3"/>`),
};

export interface SymbolLevel {
  /** Montanhas: [x, y, tamanho 0–9, ...]. */
  m: number[];
  /** Árvores: [x, y, tipo (0 conífera, 1 temperada, 2 tropical), ...]. */
  t: number[];
  /** Dunas: [x, y, ...]. */
  d: number[];
}

export interface SymbolData {
  version: number;
  /** Tamanho da célula de cada nível (px do mapa). */
  cells: number[];
  levels: SymbolLevel[];
  landmarks: { id: string; name: string; x: number; y: number }[];
}
