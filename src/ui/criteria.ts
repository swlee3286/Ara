/** 채점 기준표. 채점관이 쓰는 항목을 그대로 보여 준다. */
import { FAILS, FAULTS, FULL, PASS, type Fault } from '../scoring/items';
import { el } from './dom';

const row = ({ name, rule }: Pick<Fault, 'name' | 'rule'>): HTMLElement => el('li', {}, el('b', {}, name), el('span', {}, rule));

const group = (title: string, items: readonly Pick<Fault, 'name' | 'rule'>[], className = ''): HTMLElement =>
  el('section', { className }, el('h2', {}, title), el('ul', {}, ...items.map(row)));

export function criteria(): HTMLElement {
  const faults: Fault[] = Object.values(FAULTS);
  const points = [...new Set(faults.map((f) => f.points))].sort((a, b) => b - a);
  return el(
    'div',
    { className: 'criteria' },
    el('p', {}, `${FULL}점에서 시작해 틀릴 때마다 깎이고, 끝까지 달려서 ${PASS}점 이상이면 합격이에요. 실격에 해당하는 것을 하나라도 하면 점수와 상관없이 실격이에요.`),
    group('실격', Object.values(FAILS), 'fails'),
    ...points.map((n) => group(`${n}점 감점`, faults.filter((f) => f.points === n))),
    el('p', {}, '항목과 점수는 도로교통법 시행규칙 별표 26(2026. 2. 24. 개정)을 따랐고, 키보드로 하는 게임에서 판정할 수 있는 것만 골랐어요. 같은 실수가 이어지는 동안에는 한 번만 깎아요.'),
  );
}
