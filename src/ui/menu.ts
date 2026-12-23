/** 처음 화면과 Esc로 멈춘 화면 */
import { button, el, find } from './dom';
import type { Picture } from './quality';

export interface MenuActions {
  /** 운전 시작 또는 계속하기 */
  drive: () => void;
  /** 출발 지점으로 돌아가 처음부터 */
  restart: () => void;
  /** 지금 자리에서 가까운 도로로 옮기기 */
  rescue: () => void;
  /** 출발 지점 고르기 */
  pick: () => void;
  /** 네비게이션의 목적지 고르기 */
  goal: () => void;
  /** 안내 그만하기 */
  quit: () => void;
  /** 안내 음성을 켰는지, 이 컴퓨터에서 소리를 낼 수 있는지 */
  voice: { on: boolean; readonly able: boolean };
  /** 그림을 얼마나 곱게 그릴지 */
  picture: Picture;
  /** 얼마나 부드럽게 그리고 있었는지. 아직 달리지 않았으면 빈 글자 */
  readonly report: string;
}

const PICTURES: [Picture, string][] = [
  ['auto', '자동'],
  ['high', '높음'],
  ['middle', '보통'],
  ['low', '낮음'],
];

const KEYS: [string[], string][] = [
  [['↑', '↓'], '가속 / 브레이크'],
  [['←', '→'], '핸들'],
  [['Z', 'C'], '왼쪽 / 오른쪽 방향지시등'],
  [['Q', 'E'], '왼쪽 / 오른쪽 보기'],
  [['1', '2', '3', '4'], '기어 P R N D'],
  [['Space'], '주차 브레이크'],
  [['B'], '안전벨트'],
  [['Enter'], '시동 켜기 / 끄기'],
  [['N'], '네비게이션 목적지'],
  [['M'], '안내 음성 켜기 / 끄기'],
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

  /** goal은 정해 둔 목적지 이름, note는 먼저 알릴 말. 없으면 빈 글자 */
  show(kind: 'start' | 'pause', place: string, goal: string, note = ''): void {
    const { drive, restart, rescue, pick, quit } = this.actions;
    const first = button(kind === 'start' ? '운전 시작' : '계속하기', drive, 'main');
    const navi = [button(goal ? '목적지 바꾸기' : '네비게이션 목적지 고르기', this.actions.goal), goal && button('안내 그만하기', quit)];
    const list =
      kind === 'start'
        ? [first, ...navi, button('출발 지점 바꾸기', pick)]
        : [first, ...navi, button('가까운 도로로 옮기기', rescue), button('처음부터 다시', restart), button('출발 지점 바꾸기', pick)];
    this.root.replaceChildren(
      el(
        'div',
        { className: 'card' },
        el('h1', {}, kind === 'start' ? '우리 동네 도로주행' : '잠시 멈춤'),
        kind === 'start' && el('p', { className: 'place' }, '출발 지점: ', el('b', {}, place)),
        goal !== '' && el('p', { className: 'place' }, '목적지: ', el('b', {}, goal)),
        note !== '' && el('p', { className: 'note' }, note),
        touchOnly() && el('p', { className: 'note' }, '키보드가 있는 PC에서 운전할 수 있어요.'),
        el('div', { className: 'buttons' }, ...list.filter((b) => b !== '')),
        this.pictures(),
        this.voices(),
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

  /** 여럿 가운데 하나를 고르는 줄 */
  private row<T>(title: string, choices: readonly (readonly [T, string])[], now: () => T, choose: (value: T) => void, note: () => string): HTMLElement {
    const small = el('small');
    const buttons = choices.map(([value, text]) => {
      const choice = button(text, () => {
        choose(value);
        mark();
      });
      return [value, choice] as const;
    });
    const mark = () => {
      for (const [value, choice] of buttons) choice.setAttribute('aria-pressed', String(value === now()));
      small.textContent = note();
    };
    mark();
    return el('div', { className: 'choices' }, el('span', {}, title), el('div', {}, ...buttons.map(([, choice]) => choice)), small);
  }

  /** 그림 고르기. 자동이면 컴퓨터 빠르기에 맞춘다. */
  private pictures(): HTMLElement {
    const { actions } = this;
    return this.row('그림', PICTURES, () => actions.picture, (picture) => (actions.picture = picture), () => actions.report);
  }

  private voices(): HTMLElement {
    const { voice } = this.actions;
    const note = () => (voice.able ? '' : '이 컴퓨터에는 한국어 목소리가 없어 글자로만 나와요.');
    return this.row('안내 음성', [[true, '켜기'], [false, '끄기']] as const, () => voice.on, (on) => (voice.on = on), note);
  }

  hide(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }
}
