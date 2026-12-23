/** 운전하는 동안 화면에 겹쳐 보이는 글자: 도로 이름, 제한속도, 다음에 할 일, 안내 자막, 출발 준비 순서, 짧은 알림 */
import type { Bump, Car, Refusal } from '../car/car';
import { SHORT, type Guide } from '../course/guide';
import type { Step } from '../course/route';
import type { TurnKind } from '../map/types';
import { el, find } from './dom';
import { icon, ICONS, LANE_ICONS } from './icons';
import { meters, placeOf, toGo } from './navi';

interface Task {
  keys: string[];
  text: string;
  done: (car: Car) => boolean;
}

/** 출발하기까지 할 일. 위에서부터 하나씩 끝낸다. */
const READY: Task[] = [
  { keys: ['B'], text: '안전벨트 매기', done: (car) => car.belt },
  { keys: ['Enter'], text: '시동 걸기', done: (car) => car.engine },
  { keys: ['↓', '4'], text: '브레이크를 밟은 채 기어를 D로', done: (car) => car.gear === 'D' || car.gear === 'R' },
  { keys: ['Space'], text: '주차 브레이크 풀기', done: (car) => !car.parking },
  { keys: ['↑'], text: '출발!', done: (car) => car.distance > 6 },
];

/** 시험 코스의 도착 지점에서 할 일 */
const FINISH: Task[] = [
  { keys: ['↓'], text: '오른쪽 길가에 차 세우기', done: (car) => car.speed === 0 },
  { keys: ['Space'], text: '주차 브레이크 걸기', done: (car) => car.parking },
  { keys: ['↓', '1'], text: '브레이크를 밟은 채 기어를 P로', done: (car) => car.gear === 'P' },
  { keys: ['Enter'], text: '시동 끄기', done: (car) => !car.engine },
];

const REFUSALS: Record<Refusal, string> = {
  engine: '시동이 꺼져 있어요. Enter로 시동을 거세요.',
  brake: '브레이크(↓)를 밟은 채로 기어를 바꾸세요.',
  moving: '차를 완전히 멈춘 다음에 할 수 있어요.',
  gear: '기어가 P나 N에 있어야 시동이 걸려요.',
};

export class Hud {
  private readonly root = find('#hud');
  private readonly road = find('#road');
  private readonly limit = find('#limit');
  private readonly card = find('#guide');
  private readonly line = find('#caption');
  private readonly ready = find('#ready');
  private readonly toast = find('#toast');
  private until = 0;
  private lineUntil = 0;
  private shown = '';
  private guided = '';

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  say(text: string, seconds = 3): void {
    this.toast.textContent = text;
    this.toast.classList.add('on');
    this.until = performance.now() + seconds * 1000;
  }

  /** 안내 음성과 같은 자막. 소리를 낼 수 없는 컴퓨터에서도 보인다. */
  caption(text: string): void {
    this.line.textContent = text;
    this.line.classList.add('on');
    this.lineUntil = performance.now() + 1800 + text.length * 130;
  }

  /** 제한속도와 다음에 할 일 */
  guide(guide: Guide, kmh: number): void {
    const { limit, school, step, after, distance } = guide;
    if (this.lineUntil && performance.now() > this.lineUntil) {
      this.lineUntil = 0;
      this.line.classList.remove('on');
    }
    const sign = limit ? String(limit) : '';
    if (sign && this.limit.textContent !== sign) this.limit.textContent = sign;
    this.limit.classList.toggle('on', sign !== '');
    this.limit.classList.toggle('over', limit > 0 && kmh > limit + 2);
    this.limit.classList.toggle('school', school);

    const lanes = step && step.ways.length > 1 && distance < 350 ? step : null;
    const rest = toGo(guide.left, ' 남음');
    const key = step ? [step.at, step.kind, meters(distance), after?.at, lanes !== null, rest].join() : '';
    if (key === this.guided) return;
    this.guided = key;
    this.card.classList.toggle('on', step !== null);
    if (!step) return;
    const next = after && after.kind !== 'arrive' ? `이어서 ${SHORT[after.kind]} ${meters(after.at - step.at)}` : '';
    this.card.replaceChildren(
      el('div', { className: 'turn' }, icon([{ d: ICONS[step.kind] }], 3.2), el('p', {}, el('b', {}, meters(distance)), step.kind === 'arrive' ? placeOf(step) : `${placeOf(step)} ${SHORT[step.kind]}`)),
      ...(lanes ? [laneStrip(lanes)] : []),
      el('p', { className: 'rest' }, el('span', {}, next), rest),
    );
  }

  refuse(why: Refusal): void {
    this.say(REFUSALS[why]);
  }

  bump({ what, speed }: Bump, gear: Car['gear']): void {
    const back = gear === 'R' ? '기어를 D로 바꿔 앞으로 나오세요.' : '브레이크를 밟고 2번(R)으로 뒤로 물러나세요.';
    if (what === 'edge') this.say(`여기서 지도가 끝나요. ${back}`, 4);
    else if (what === 'hill') this.say(`산이라 더 갈 수 없어요. ${back}`, 4);
    else if (what === 'person') this.say(`사람이 있어서 차가 멈췄어요! 지나갈 때까지 기다려 주세요.`, 4);
    else if (what === 'car') this.say(`${speed > 2 ? '쿵! 다른 차에 부딪혔어요.' : '다른 차에 닿았어요.'} ${gear === 'R' ? '기어를 D로 바꿔 떨어지세요.' : '먼저 보내거나 뒤로(R) 물러나세요.'}`, 4);
    else this.say(speed > 2 ? `쿵! 부딪혔어요. ${back}` : `앞이 막혔어요. ${back}`, 4);
  }

  /** 가속 페달을 밟는데 차가 움직이지 않는 까닭 */
  explain(car: Car): void {
    if (!car.engine) this.refuse('engine');
    else if (car.gear === 'P' || car.gear === 'N') this.say(`기어가 ${car.gear}에 있어요. 브레이크(↓)를 밟고 4번(D)을 누르세요.`);
    else if (car.parking) this.say('주차 브레이크가 걸려 있어요. Space로 푸세요.');
  }

  /** arrived는 시험 코스의 도착 지점에 닿았는지 */
  update(car: Car, road: string, arrived: boolean): void {
    if (this.until && performance.now() > this.until) {
      this.until = 0;
      this.toast.classList.remove('on');
    }
    // 이름 없는 길로 들어서면 앞의 이름이 그대로 옅어지며 사라진다.
    if (road && this.road.textContent !== road) this.road.textContent = road;
    this.road.classList.toggle('on', road !== '');

    const tasks = arrived ? FINISH : READY;
    const done = tasks.map((task) => task.done(car));
    // 출발하면 사라지고, 도착한 뒤에는 끝까지 남는다.
    const over = !arrived && done[done.length - 1];
    const key = `${arrived}${over}${done}`;
    if (key === this.shown) return;
    this.shown = key;
    this.ready.classList.toggle('on', !over);
    if (over) return;
    const now = done.indexOf(false);
    this.ready.replaceChildren(
      ...tasks.map(({ keys, text }, i) =>
        el(
          'li',
          { className: done[i] ? 'done' : i === now ? 'now' : '' },
          el('span', { className: 'keys' }, ...keys.map((k) => el('kbd', {}, k))),
          text,
        ),
      ),
    );
  }
}

const WAY: Partial<Record<Step['kind'], TurnKind>> = { left: 'left', exitLeft: 'left', right: 'right', exitRight: 'right', uturn: 'uturn' };

/** 1차로부터 늘어놓은 차로 그림. 가야 할 차로를 밝게 칠한다. */
function laneStrip({ kind, lanes, ways }: Step): HTMLElement {
  return el(
    'ol',
    { className: 'lanes' },
    ...ways.map((kinds, i) => {
      const on = lanes.includes(i);
      // 겹쳐 그릴 때 밝은 화살표가 위에 오게 한다.
      const paths = kinds.map((k) => ({ d: LANE_ICONS[k], dim: on && k !== WAY[kind] })).sort((a, b) => Number(b.dim) - Number(a.dim));
      return el('li', { className: on ? 'on' : '' }, icon(paths, 2.8));
    }),
  );
}
