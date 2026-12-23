/** 처음 화면과 Esc로 멈춘 화면, 채점 기준 */
import { spaced } from '../course/course';
import { criteria } from './criteria';
import { button, el, find } from './dom';
import { face } from './family';
import { MODES, type Mode } from './mode';
import type { Picture } from './quality';
import type { Loudness } from './sound';
import { NAME } from './title';

export type Page = 'start' | 'pause';

/** 화면에 적을 것 */
export interface State {
  page: Page;
  /** 운전하는 사람의 이름과 그 사람이 연습과 실전, 주차 연습에서 남긴 기록. 이름 없이 달리면 null */
  driver: { name: string; records: Record<Mode | 'park', string> } | null;
  /** 출발 지점의 도로 이름 */
  place: string;
  /** 달리는 시험 코스의 번호와 방법, 지금까지의 점수. 자유롭게 달리는 중이면 null */
  exam: { number: string; mode: Mode; score: string } | null;
  /** 하고 있는 주차 연습의 이름과, 도움말을 켰는지, 시범을 보고 있는지. 하지 않으면 null */
  park: { name: string; help: boolean; demo: boolean } | null;
  /** 정해 둔 목적지 이름. 없으면 빈 글자 */
  goal: string;
  /** 먼저 알릴 말 */
  note?: string;
}

export interface MenuActions {
  /** 멈춘 자리에서 계속하기 */
  resume: () => void;
  /** 목적지 없이 달리기 */
  free: () => void;
  /** 연습이나 실전을 할 시험 코스 고르기 */
  course: (mode: Mode) => void;
  /** 주차 연습 고르기 */
  park: () => void;
  /** 하던 주차 연습을 다른 칸에서 하기 */
  elsewhere: () => void;
  /** 하던 주차 연습의 시범을 보기(true), 직접 해 보기(false) */
  demo: (on: boolean) => void;
  /** 하던 주차 연습에서 도움말을 켜거나 끄기 */
  help: (on: boolean) => void;
  /** 출발 지점으로 돌아가 처음부터 */
  restart: () => void;
  /** 시험을 그만두고 결과 보기 */
  stop: () => void;
  /** 지금 자리에서 가까운 도로로 옮기기 */
  rescue: () => void;
  /** 운전하는 사람 바꾸기 */
  driver: () => void;
  /** 출발 지점 고르기 */
  pick: () => void;
  /** 네비게이션의 목적지 고르기 */
  goal: () => void;
  /** 안내 그만하기 */
  quit: () => void;
  /** 처음 화면으로 */
  home: () => void;
  /** 엔진과 바람, 알림 같은 소리의 크기 */
  sound: { loudness: Loudness };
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

const SOUNDS: [Loudness, string][] = [
  ['off', '끄기'],
  ['low', '작게'],
  ['middle', '보통'],
  ['high', '크게'],
];

/** 처음 화면에서 크게 고르는 것 */
const PARK = { name: '주차 연습', about: '마트 주차장에서 후진 주차와 평행 주차를 해 봐요.' };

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

const TITLES: Record<Page, string> = { start: NAME, pause: '잠시 멈춤' };

/** 손가락으로만 만지는 기기인지. 키보드가 없으면 운전할 수 없다고 알려 준다. */
const touchOnly = (): boolean => window.matchMedia('(hover: none) and (pointer: coarse)').matches;

const keyList = (): HTMLElement =>
  el('dl', {}, ...KEYS.map(([keys, text]) => el('div', {}, el('dt', {}, ...keys.map((k) => el('kbd', {}, k))), el('dd', {}, text))));

export class Menu {
  private readonly root = find('#menu');
  /** 채점 기준을 보고 있으면 돌아갈 화면 */
  private under: State | null = null;

  constructor(private readonly actions: MenuActions) {}

  get open(): boolean {
    return !this.root.hidden;
  }

  show(state: State): void {
    const { page, driver, place, exam, park, goal, note = '' } = state;
    const others = this.buttons(state);
    // 시험 코스를 달리는 두 가지 방법이나, 계속하기
    const first = page === 'start' ? this.modes(driver?.records) : [others.shift()!];
    const line = (title: string, text: string) => el('p', { className: 'place' }, title, el('b', {}, text));
    this.under = null;
    this.root.replaceChildren(
      el(
        'div',
        { className: 'card' },
        page === 'start' && this.driver(driver?.name),
        el('h1', {}, TITLES[page]),
        page === 'start' && line('출발 지점: ', place),
        exam && line(`${MODES[exam.mode].name} 코스: `, spaced(exam.number)),
        exam && exam.score !== '' && line('지금 점수: ', exam.score),
        park && line(park.demo ? '시범 보는 중: ' : '주차 연습: ', park.name),
        !exam && page === 'pause' && goal !== '' && line('목적지: ', goal),
        ...[note, this.actions.advice].filter(Boolean).map((text) => el('p', { className: 'note' }, text)),
        touchOnly() && el('p', { className: 'note' }, '키보드가 있는 PC에서 운전할 수 있어요.'),
        el('div', { className: others.length % 2 ? 'buttons' : 'buttons pairs' }, ...first, ...others),
        this.pictures(),
        this.sounds(),
        this.voices(),
        keyList(),
      ),
    );
    this.root.hidden = false;
    this.root.scrollTop = 0;
    first[0].focus();
  }

  /** 채점 기준을 보인다. */
  private explain(state: State): void {
    const close = button('돌아가기', () => this.back());
    this.under = state;
    this.root.replaceChildren(el('div', { className: 'card wide' }, el('div', { className: 'title' }, el('h1', {}, '채점 기준'), close), criteria()));
    this.root.scrollTop = 0;
    close.focus();
  }

  /** 채점 기준을 보고 있었으면 앞의 화면으로 돌아가고 true */
  back(): boolean {
    if (!this.under) return false;
    this.show(this.under);
    return true;
  }

  /** 운전하는 사람. 누르면 바꿀 수 있다. */
  private driver(name = '이름 없음'): HTMLElement {
    const chip = button('', this.actions.driver, 'driver');
    chip.append(face(), el('b', {}, name), el('small', {}, '운전자 바꾸기'));
    return chip;
  }

  /** 크게 고르는 것: 연습과 실전, 주차 연습 */
  private modes(records?: Record<Mode | 'park', string>): HTMLButtonElement[] {
    const card = (kind: Mode | 'park', { name, about }: { name: string; about: string }, choose: () => void) => {
      const choice = button('', choose, `mode ${kind}`);
      choice.append(el('b', {}, name), el('span', {}, about));
      if (records?.[kind]) choice.append(el('em', {}, records[kind]));
      return choice;
    };
    return [...(['practice', 'real'] as const).map((mode) => card(mode, MODES[mode], () => this.actions.course(mode))), card('park', PARK, this.actions.park)];
  }

  private buttons(state: State): HTMLButtonElement[] {
    const { page, exam, park, goal } = state;
    const { actions } = this;
    const home = button('처음 화면으로', actions.home);
    const rules = button('채점 기준', () => this.explain(state));
    if (page === 'start') {
      return [
        button('자유롭게 달리기', actions.free),
        button('목적지 정하고 달리기', actions.goal),
        button('출발 지점 바꾸기', actions.pick),
        rules,
      ];
    }
    const resume = button('계속하기', actions.resume, 'main');
    if (park) {
      const { demo, help } = park;
      return [
        resume,
        button('처음부터 다시', actions.restart),
        button(demo ? '직접 해 보기' : '시범 보기', () => actions.demo(!demo)),
        button('다른 칸에서 하기', actions.elsewhere),
        ...(demo ? [] : [button(help ? '도움말 끄기' : '도움말 켜기', () => actions.help(!help))]),
        button('다른 주차 고르기', actions.park),
        home,
      ];
    }
    const rescue = button('가까운 도로로 옮기기', actions.rescue);
    if (exam) {
      return [
        resume,
        // 실전에서는 차를 옮길 수 없다.
        ...(exam.mode === 'practice' ? [rescue] : []),
        button('여기서 끝내고 결과 보기', actions.stop),
        button('코스 처음부터 다시', actions.restart),
        button('다른 코스 고르기', () => actions.course(exam.mode)),
        rules,
        home,
      ];
    }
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

  /** 소리의 크기. 고르면 그 크기로 한 번 들려준다. */
  private sounds(): HTMLElement {
    const { sound } = this.actions;
    return this.row('소리', SOUNDS, () => sound.loudness, (loudness) => (sound.loudness = loudness), () => '');
  }

  private voices(): HTMLElement {
    const { voice } = this.actions;
    const note = () => (voice.able ? '' : '이 컴퓨터에는 한국어 목소리가 없어 글자로만 나와요.');
    return this.row('안내 음성', [[true, '켜기'], [false, '끄기']] as const, () => voice.on, (on) => (voice.on = on), note);
  }

  hide(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
    this.under = null;
  }
}
