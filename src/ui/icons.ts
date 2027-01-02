// Ícones em traço (24×24), herdam a cor do texto.
const PATHS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  warning: '<path d="M12 3.500L2.500 20h19zM12 10v4.500M12 17.300v.200"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  fast: '<path d="M4 5l8 7-8 7zM13 5l8 7-8 7z"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  undo: '<path d="M9 5L4 10l5 5M4 10h10a5 5 0 010 10h-3"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  home: '<path d="M4 11l8-7 8 7M6 9.500V20h12V9.500"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.500"/><circle cx="8" cy="17" r="2.500"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6"/>',
  help: '<path d="M8.500 9a3.500 3.500 0 116 2.500c-1.500 1.200-2.500 1.700-2.500 3.500M12 18.500h.01"/>',
  eye: '<path d="M2 12c2.500-4.500 6-6.500 10-6.500s7.500 2 10 6.500c-2.500 4.500-6 6.500-10 6.500S4.500 16.500 2 12z"/><circle cx="12" cy="12" r="3.200" fill="currentColor"/>',
  eyeClosed: '<path d="M2.500 9.500c2.500 4 5.700 5.500 9.500 5.500s7-1.500 9.500-5.500M12 15v3.500M6.500 13.700L4.800 16.800M17.500 13.700l1.700 3.100"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.500 8-8 9.500C7.500 20 4 17 4 12V6z"/>',
  vote: '<path d="M4 13h16v7H4zM8 13V4h8v9M10.500 8l1.200 1.300L14 7"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  cards: '<path d="M8 4h11v14H8zM5 7v14h11"/>',
  layers: '<path d="M12 4l9 5-9 5-9-5zM4 14l8 4.5 8-4.5"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.4-4 3-6 6.500-6s6.100 2 6.500 6M16 5a3.500 3.500 0 010 6.500M18 14.500c2 .8 3.200 2.600 3.500 5.500"/>',
  swords: '<path d="M4 4l12 12M20 4L8 16M13.500 18.500l5-5M5.500 13.500l5 5M17 17l3 3M7 17l-3 3"/>',
  move: '<path d="M4 9h15M15 5l4 4-4 4M20 16H6"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>',
  skull: '<path d="M8 19v-3c-2-1-3.500-3-3.500-5.500a7.500 7.500 0 0115 0c0 2.500-1.500 4.500-3.500 5.500v3zM9.500 11h.01M14.500 11h.01"/>',
  trophy: '<path d="M7 4h10v6a5 5 0 01-10 0zM7 6H4c0 3 1 4.500 3.500 5M17 6h3c0 3-1 4.500-3.500 5M12 15v4M8 20h8"/>',
};

export type IconName = keyof typeof PATHS;

export const icon = (name: IconName) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
