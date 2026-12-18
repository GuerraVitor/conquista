// Pequenos utilitários de DOM.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Escapa texto para inserir em innerHTML. */
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function showModal(html: string): HTMLElement {
  const m = $('modal');
  m.innerHTML = `<div class="card">${html}</div>`;
  m.className = '';
  m.hidden = false;
  return m;
}

export function hideModal() {
  const m = $('modal');
  m.hidden = true;
  m.innerHTML = '';
}
