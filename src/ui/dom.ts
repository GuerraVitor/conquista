// Pequenos utilitários de DOM.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Cor de texto legível (escura ou branca) sobre uma cor de jogador. */
export function textOn(color: number): string {
  const lin = (shift: number) => (((color >> shift) & 255) / 255) ** 2.2;
  return 0.2126 * lin(16) + 0.7152 * lin(8) + 0.0722 * lin(0) > 0.24 ? '#17212b' : '#ffffff';
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Escapa texto para inserir em innerHTML. */
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function showModal(html: string): HTMLElement {
  const m = $('modal');
  m.innerHTML = `<div class="card" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  return m;
}

export function hideModal() {
  const m = $('modal');
  m.hidden = true;
  m.innerHTML = '';
}
