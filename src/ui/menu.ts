/** 처음 화면과 Esc로 멈춘 화면 */
import { button, el, find } from './dom';

export interface MenuActions {
  /** 운전 시작 또는 계속하기 */
  drive: () => void;
  /** 출발 지점으로 돌아가 처음부터 */
  restart: () => void;
  /** 지금 자리에서 가까운 도로로 옮기기 */
  rescue: () => void;
  /** 출발 지점 고르기 */
  pick: () => void;
}

const KEYS: [string[], string][] = [
  [['↑', '↓'], '가속 / 브레이크'],
  [['←', '→'], '핸들'],
  [['Z', 'C'], '왼쪽 / 오른쪽 방향지시등'],
  [['Q', 'E'], '왼쪽 / 오른쪽 보기'],
  [['1', '2', '3', '4'], '기어 P R N D'],
  [['Space'], '주차 브레이크'],
  [['B'], '안전벨트'],
  [['Enter'], '시동 켜기 / 끄기'],
  [['Esc'], '일시정지'],
];

/** 손가락으로만 만지는 기기인지. 키보드가 없으면 운전할 수 없다고 알려 준다. */
const touchOnly = (): boolean => window.matchMedia('(hover: none) and (pointer: coarse)').matches;

export class Menu {
  private readonly root = find('#menu');

  constructor(private readonly actions: MenuActions) {}

  get open(): boolean {
    return !this.root.hidden;
  }

  show(kind: 'start' | 'pause', place: string): void {
    const { drive, restart, rescue, pick } = this.actions;
    const first = button(kind === 'start' ? '운전 시작' : '계속하기', drive, 'main');
    const list =
      kind === 'start'
        ? [first, button('출발 지점 다시 고르기', pick)]
        : [first, button('가까운 도로로 옮기기', rescue), button('출발 지점에서 다시 시작', restart), button('출발 지점 다시 고르기', pick)];
    this.root.replaceChildren(
      el(
        'div',
        { className: 'card' },
        el('h1', {}, kind === 'start' ? '우리 동네 도로주행' : '잠시 멈춤'),
        kind === 'start' && el('p', { className: 'place' }, '출발 지점: ', el('b', {}, place)),
        touchOnly() && el('p', { className: 'note' }, '키보드가 있는 PC에서 운전할 수 있어요.'),
        el('div', { className: 'buttons' }, ...list),
        el(
          'dl',
          {},
          ...KEYS.map(([keys, text]) => el('div', {}, el('dt', {}, ...keys.map((k) => el('kbd', {}, k))), el('dd', {}, text))),
        ),
      ),
    );
    this.root.hidden = false;
    first.focus();
  }

  hide(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }
}
