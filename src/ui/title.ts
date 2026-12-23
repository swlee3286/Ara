/** 게임을 열면 처음 나오는 화면. 시작 단추를 눌러야 다음으로 넘어간다. */
import { button, el, find } from './dom';

export const NAME = '우리 동네 도로주행';
const MAKER = '이석원';

export function title(begin: () => void): void {
  const root = find('#title');
  const start = button('시작', () => {
    root.hidden = true;
    root.replaceChildren();
    begin();
  });
  root.replaceChildren(el('div', {}, el('h1', {}, NAME), start), el('p', {}, `MADE BY ${MAKER}`));
  root.hidden = false;
  start.focus();
}
