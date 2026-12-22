/** 화면 요소를 짧게 만드는 도구 */
type Child = Node | string | null | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return node;
}

export const find = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

export function button(text: string, onclick: () => void, className = ''): HTMLButtonElement {
  return el('button', { type: 'button', textContent: text, onclick, className });
}
