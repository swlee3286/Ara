/** 처음 화면, Esc로 멈춘 화면, 시험 코스를 다 달린 뒤의 화면 */
import { spaced } from '../course/course';
import { button, el, find } from './dom';
import { meters } from './navi';
import type { Picture } from './quality';

export type Page = 'start' | 'pause' | 'done';

/** 화면에 적을 것 */
export interface State {
  page: Page;
  /** 출발 지점의 도로 이름 */
  place: string;
  /** 달리는 시험 코스의 번호. 자유롭게 달리는 중이면 빈 글자 */
  course: string;
  /** 정해 둔 목적지 이름. 없으면 빈 글자 */
  goal: string;
  /** 출발한 뒤 달린 거리(m)와 시간(초) */
  trip: { distance: number; seconds: number };
  /** 먼저 알릴 말 */
  note?: string;
}

export interface MenuActions {
  /** 멈춘 자리에서 계속하기 */
  resume: () => void;
  /** 목적지 없이 달리기 */
  free: () => void;
  /** 시험 코스 고르기 */
  course: () => void;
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
  /** 처음 화면으로 */
  home: () => void;
  /** 안내 음성을 켰는지, 이 컴퓨터에서 소리를 낼 수 있는지 */
  voice: { on: boolean; readonly able: boolean };
  /** 그림을 얼마나 곱게 그릴지 */
  picture: Picture;
  /** 얼마나 부드럽게 그리고 있었는지. 아직 달리지 않았으면 빈 글자 */
  readonly report: string;
  /** 느릴 수밖에 없는 브라우저이면 어떻게 하면 되는지. 괜찮으면 빈 글자 */
  readonly advice: string;
}

const PICTURES: [Picture, string][] = [
  ['auto', '자동'],
  ['high', '높음'],
  ['middle', '보통'],
  ['low', '낮음'],
  ['least', '최하'],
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

const TITLES: Record<Page, string> = { start: '우리 동네 도로주행', pause: '잠시 멈춤', done: '코스를 끝까지 달렸어요' };

const lasted = (seconds: number): string => {
  const s = Math.round(seconds);
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`;
};

/** 손가락으로만 만지는 기기인지. 키보드가 없으면 운전할 수 없다고 알려 준다. */
const touchOnly = (): boolean => window.matchMedia('(hover: none) and (pointer: coarse)').matches;

const keyList = (): HTMLElement =>
  el('dl', {}, ...KEYS.map(([keys, text]) => el('div', {}, el('dt', {}, ...keys.map((k) => el('kbd', {}, k))), el('dd', {}, text))));

export class Menu {
  private readonly root = find('#menu');

  constructor(private readonly actions: MenuActions) {}

  get open(): boolean {
    return !this.root.hidden;
  }

  show(state: State): void {
    const { page, place, course, goal, trip, note = '' } = state;
    const [first, ...others] = this.buttons(state);
    const line = (title: string, text: string) => el('p', { className: 'place' }, title, el('b', {}, text));
    this.root.replaceChildren(
      el(
        'div',
        { className: 'card' },
        el('h1', {}, TITLES[page]),
        page === 'start' && line('출발 지점: ', place),
        page !== 'start' && course !== '' && line('시험 코스: ', spaced(course)),
        page === 'pause' && !course && goal !== '' && line('목적지: ', goal),
        page === 'done' && line('달린 거리: ', meters(trip.distance)),
        page === 'done' && line('걸린 시간: ', lasted(trip.seconds)),
        ...[note, this.actions.advice].filter(Boolean).map((text) => el('p', { className: 'note' }, text)),
        touchOnly() && el('p', { className: 'note' }, '키보드가 있는 PC에서 운전할 수 있어요.'),
        el('div', { className: others.length % 2 ? 'buttons' : 'buttons pairs' }, first, ...others),
        ...(page === 'done' ? [] : [this.pictures(), this.voices(), keyList()]),
      ),
    );
    this.root.hidden = false;
    first.focus();
  }

  private buttons({ page, course, goal }: State): HTMLButtonElement[] {
    const { actions } = this;
    const home = button('처음 화면으로', actions.home);
    if (page === 'start') {
      return [
        button('시험 코스로 달리기', actions.course, 'main'),
        button('자유롭게 달리기', actions.free),
        button('목적지 정하고 달리기', actions.goal),
        button('출발 지점 바꾸기', actions.pick),
      ];
    }
    if (page === 'done') return [button('새 코스로 달리기', actions.course, 'main'), button('같은 코스 다시 달리기', actions.restart), home];
    const resume = button('계속하기', actions.resume, 'main');
    const rescue = button('가까운 도로로 옮기기', actions.rescue);
    if (course) return [resume, rescue, button('코스 처음부터 다시', actions.restart), button('다른 코스 고르기', actions.course), home];
    return [
      resume,
      button(goal ? '목적지 바꾸기' : '목적지 고르기', actions.goal),
      ...(goal ? [button('안내 그만하기', actions.quit)] : []),
      rescue,
      button('처음부터 다시', actions.restart),
      home,
    ];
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
