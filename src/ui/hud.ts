/** 운전하는 동안 화면에 겹쳐 보이는 글자: 도로 이름, 제한속도, 점수, 다음에 할 일, 감점한 까닭, 안내 자막, 출발 준비 순서, 짧은 알림 */
import type { Bump, Car, Refusal, Side } from '../car/car';
import { SHORT, type Guide } from '../course/guide';
import type { Step } from '../course/route';
import type { TurnKind } from '../map/types';
import { isFail, nameOf } from '../scoring/items';
import type { Note } from '../scoring/judge';
import { el, find } from './dom';
import { icon, ICONS, LANE_ICONS } from './icons';
import { meters, placeOf, toGo } from './navi';

interface Task {
  keys: string[];
  text: string;
  /** seen은 출발하기 전에 살핀 쪽 */
  done: (car: Car, seen: ReadonlySet<Side>) => boolean;
}

/** 이만큼(m) 가면 출발한 것으로 보고 할 일을 지운다. 켜 둔 방향지시등을 끄라는 말은 far까지 남긴다. */
const GONE = { near: 6, far: 80 };

/** 출발하기까지 할 일. 위에서부터 하나씩 끝낸다. */
const [BELT, ENGINE, GEAR, PARKING, GO]: Task[] = [
  { keys: ['B'], text: '안전벨트 매기', done: (car) => car.belt },
  { keys: ['Enter'], text: '시동 걸기', done: (car) => car.engine },
  { keys: ['↓', '4'], text: '브레이크를 밟은 채 기어를 D로', done: (car) => car.gear === 'D' || car.gear === 'R' },
  { keys: ['Space'], text: '주차 브레이크 풀기', done: (car) => !car.parking },
  { keys: ['↑'], text: '출발!', done: (car) => car.distance > GONE.near },
];
const READY = [BELT, ENGINE, GEAR, PARKING, GO];
/** 시험 코스에서는 신호를 켜고 양쪽을 살핀 다음에 출발한다. */
const EXAM: Task[] = [
  BELT,
  ENGINE,
  GEAR,
  { keys: ['Z'], text: '왼쪽 방향지시등 켜기', done: (car) => car.signal === 'left' },
  { keys: ['Q', 'E'], text: '왼쪽과 오른쪽 살피기', done: (_, seen) => seen.size > 1 },
  PARKING,
  GO,
];
const OFF: Task[] = [{ keys: ['Z'], text: '방향지시등 끄기', done: (car) => car.signal !== 'left' || car.distance > GONE.far }];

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

/** 할 일 목록. plain은 출발할 때만, exam은 시험 코스의 처음과 끝에, none은 보이지 않는다. */
export type List = 'plain' | 'exam' | 'none';

/** 감점한 까닭을 한 번에 이만큼까지, 이만큼(초) 동안 보여 준다. */
const NOTES = { count: 3, seconds: 8 };

export class Hud {
  private readonly root = find('#hud');
  private readonly road = find('#road');
  private readonly limit = find('#limit');
  private readonly lower = find('#lower');
  private readonly points = find('#score');
  private readonly notes = find('#notes');
  private readonly card = find('#guide');
  private readonly line = find('#caption');
  private readonly ready = find('#ready');
  private readonly toast = find('#toast');
  private until = 0;
  private lineUntil = 0;
  private shown = '';
  private guided = '';
  private lowered = '';
  private list: List = 'plain';
  /** 떠 있는 감점 카드를 언제 지울지(신호 시계로 잰다). 새것부터 */
  private ends: number[] = [];

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  /** 새로 출발한다. */
  begin(list: List): void {
    this.list = list;
    this.shown = '';
    this.ends = [];
    this.notes.replaceChildren();
  }

  /** 점수. 채점하지 않으면 빈 글자 */
  score(text: string, failed = false): void {
    if (this.points.textContent !== text) this.points.textContent = text;
    this.points.classList.toggle('on', text !== '');
    this.points.classList.toggle('fail', failed);
  }

  /** 감점이나 실격과 그 까닭을 잠시 보여 준다. */
  mark({ id, points, why }: Note, time: number): void {
    const fail = isFail(id);
    this.notes.prepend(
      el(
        'li',
        { className: fail ? 'fail' : '' },
        el('b', {}, fail ? '실격' : `−${points}`),
        el('p', {}, el('strong', {}, nameOf(id)), why, fail && el('small', {}, '진짜 시험은 여기서 끝나요. 연습이니 계속 달리세요.')),
      ),
    );
    this.ends = [time + NOTES.seconds, ...this.ends].slice(0, NOTES.count);
    this.sweep(time);
    // 점수가 바뀐 것이 눈에 띄게 한다.
    this.points.classList.remove('hit');
    void this.points.offsetWidth;
    this.points.classList.add('hit');
  }

  /** 때가 지난 감점 카드를 지운다. */
  private sweep(time: number): void {
    while (this.ends.length && this.ends[this.ends.length - 1] < time) this.ends.pop();
    while (this.notes.children.length > this.ends.length) this.notes.lastElementChild!.remove();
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
    // 계기판의 숫자가 제한속도를 넘으면 바로 빨갛게 한다. 어린이보호구역에서는 그대로 실격이 될 수 있다.
    this.limit.classList.toggle('over', limit > 0 && Math.round(kmh) > limit);
    this.limit.classList.toggle('school', school);
    this.foretell(guide);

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

  /** 앞에서 제한속도가 낮아지는 곳 */
  private foretell({ lower }: Guide): void {
    const key = lower ? `${lower.speed}${lower.school}${meters(lower.distance)}` : '';
    if (key === this.lowered) return;
    this.lowered = key;
    this.lower.classList.toggle('on', lower !== null);
    this.lower.classList.toggle('school', lower?.school ?? false);
    if (lower) this.lower.replaceChildren(el('b', {}, String(lower.speed)), `${meters(lower.distance)} 앞`);
  }

  refuse(why: Refusal): void {
    this.say(REFUSALS[why]);
  }

  bump({ what, speed }: Bump, gear: Car['gear']): void {
    const back = gear === 'R' ? '기어를 D로 바꿔 앞으로 나오세요.' : '브레이크를 밟고 2번(R)으로 뒤로 물러나세요.';
    if (what === 'curb') {
      // 턱에 바퀴를 댄 채로 서 있으면 줄곧 조금씩 닿는다.
      if (speed > 0.3) this.say(gear === 'R' ? '뒷바퀴가 턱에 닿았어요. 다 들어온 거예요.' : '바퀴가 턱에 닿았어요. 기어를 바꿔 물러나세요.', 3);
    } else if (what === 'edge') this.say(`여기서 지도가 끝나요. ${back}`, 4);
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

  /** arrived는 시험 코스의 도착 지점에 닿았는지, seen은 출발하기 전에 살핀 쪽, time은 신호 시계(초) */
  update(car: Car, road: string, arrived: boolean, seen: ReadonlySet<Side>, time: number): void {
    if (this.until && performance.now() > this.until) {
      this.until = 0;
      this.toast.classList.remove('on');
    }
    // 이름 없는 길로 들어서면 앞의 이름이 그대로 옅어지며 사라진다.
    if (road && this.road.textContent !== road) this.road.textContent = road;
    this.road.classList.toggle('on', road !== '');

    this.sweep(time);

    const { list } = this;
    const gone = list === 'exam' && car.distance > GONE.near;
    const tasks = arrived ? FINISH : gone ? OFF : list === 'exam' ? EXAM : READY;
    const done = tasks.map((task) => task.done(car, seen));
    // 출발하면 사라지고, 도착한 뒤에는 끝까지 남는다.
    const over = list === 'none' || (!arrived && done[done.length - 1]);
    const key = [arrived, gone, over, done].join();
    if (key === this.shown) return;
    this.shown = key;
    this.ready.classList.toggle('on', !over);
    this.root.classList.toggle('waiting', list === 'exam' && !gone && !arrived);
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
