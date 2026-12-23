/**
 * 길 안내. 차가 길을 따라가는지 지켜보며 다음에 할 일과 남은 거리를 세고, 때가 되면 말할 문장을 만든다.
 * 길을 벗어나면 새 길을 찾는다. 화면에 그리고 소리 내는 일은 하지 않는다.
 */
import { speedParts } from '../map/marks';
import type { RoadIndex } from '../map/roads';
import type { Pt, Road } from '../map/types';
import type { Place, Route, Router, Spot, Step, StepKind } from './route';

export interface Goal extends Place {
  /** 도착하는 곳의 지도 좌표 */
  p: Pt;
  name: string;
}

export interface Where {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** 처음 알리는 거리와 다시 알리는 거리(m) */
export const CALLS = { far: 300, near: 100 };
/** 목적지에 이만큼 다가가면 도착한 것으로 본다. */
const ARRIVED = 12;
/** 길을 벗어난 채 이만큼 달리면 새 길을 찾는다. */
const ASTRAY = 18;
/** 바로 이어지는 행동으로 묶어 말하는 거리(m) */
const CHAIN = 130;
/** 어린이보호구역에 들어섰다고 다시 말하기까지 지나야 하는 시간(초) */
const AGAIN = 60;
/** 다른 말을 한 뒤 이만큼은 기다렸다가 말한다(초). */
const PAUSE = 6;

export const SHORT: Record<StepKind, string> = {
  left: '좌회전',
  right: '우회전',
  uturn: '유턴',
  exitLeft: '왼쪽 길로',
  exitRight: '오른쪽 길로',
  back: '차 돌리기',
  arrive: '도착',
};

/** 말로 알려 줄 거리. 정확한 숫자보다 알아듣기 쉬운 숫자를 쓴다. */
function away(d: number): string {
  if (d >= 100) return `${Math.max(100, Math.round(d / 50) * 50)}미터 앞`;
  return d < 35 ? '바로 앞' : `${Math.round(d / 10) * 10}미터 앞`;
}

/** 어느 차로로 가야 하는지. 모든 차로에서 할 수 있으면 빈 글자 */
export function laneAdvice({ kind, lanes, ways }: Step): string {
  if (!lanes.length || lanes.length === ways.length) return '';
  if (kind === 'right' && lanes.length === 1 && lanes[0] === ways.length - 1) return '맨 오른쪽 차로로 가세요.';
  return `${lanes.map((i) => i + 1).join(', ')}차로로 가세요.`;
}

function sentence(step: Step, d: number): string {
  const [far, where] = [away(d), step.name || '교차로'];
  switch (step.kind) {
    case 'left':
    case 'right':
    case 'uturn':
      return `${far} ${where}에서 ${SHORT[step.kind]}입니다.`;
    case 'exitLeft':
      return `${far} 왼쪽 길로 가세요.`;
    case 'exitRight':
      return `${far} 오른쪽 길로 나가세요.`;
    case 'back':
      return `${far} 길이 끝납니다. 차를 돌리세요.`;
    case 'arrive':
      return `${far}에 목적지가 있습니다.`;
  }
}

export class Guide {
  goal: Goal | null = null;
  route: Route | null = null;
  /** 달려온 거리(길을 따라 잰 것) */
  progress = 0;
  /** 지금 도로의 제한속도. 도로 밖에서는 마지막 값을 그대로 둔다. */
  limit = 0;
  /** 어린이보호구역 안인지 */
  school = false;
  private at = 0;
  private miss = 0;
  private last: Pt | null = null;
  /** 지금 행동을 몇 번 알렸는지와 마지막으로 알린 거리 */
  private called = 0;
  private calledAt = 0;
  private callee: Step | null = null;
  /** 다음 말 앞에 붙일 말 */
  private opening = '';
  /** 어린이보호구역이라고 말해야 하는지, 마지막으로 말한 뒤 지난 시간(초) */
  private warn = false;
  private rest = Infinity;
  /** 무엇이든 말한 뒤 지난 시간(초) */
  private quiet = Infinity;
  /** 새 길을 다시 찾아보기까지 남은 시간(초) */
  private retry = 0;
  /** 갈 길이 없다고 이미 말했는지 */
  private lost = false;

  constructor(
    private readonly router: Router,
    private readonly roads: RoadIndex,
    private readonly say: (text: string) => void,
    /** 목적지에 닿았을 때 */
    private readonly onArrive: () => void = () => {},
  ) {}

  /** 목적지를 정한다. 갈 수 없는 곳이면 하던 안내를 그대로 두고 false */
  begin(goal: Goal, car: Where): boolean {
    const here = this.locate(car, 60);
    const route = here && this.router.find(here, goal, goal.name);
    if (!route) return false;
    this.stop();
    this.goal = goal;
    this.take(route, '안내를 시작합니다.');
    this.last = [car.x, car.y];
    return true;
  }

  stop(): void {
    this.goal = this.route = this.callee = null;
    this.progress = this.at = this.miss = this.retry = 0;
    this.opening = '';
    this.lost = false;
  }

  /** 차를 다른 곳으로 옮겼을 때. 목적지는 그대로 두고 그 자리에서 다시 시작한다. */
  moved(car: Where): void {
    this.last = null;
    this.rest = Infinity;
    if (this.goal && !this.begin(this.goal, car)) this.stop();
  }

  /** 지금 해야 할 일. 교차로를 지나는 동안에는 그 교차로에서 하는 일 */
  get step(): Step | null {
    return this.route?.steps.find((s) => s.leg >= this.at) ?? null;
  }

  /** 그다음에 할 일 */
  get after(): Step | null {
    const { step, route } = this;
    return step && route ? (route.steps[route.steps.indexOf(step) + 1] ?? null) : null;
  }

  /** 지금 할 일까지 남은 거리 */
  get distance(): number {
    return Math.max(0, (this.step?.at ?? 0) - this.progress);
  }

  /** 목적지까지 남은 거리(m)와 시간(초) */
  get left(): { distance: number; seconds: number } {
    if (!this.route) return { distance: 0, seconds: 0 };
    const { legs, length, seconds } = this.route;
    const { from, to, time } = legs[this.at];
    const end = legs[this.at + 1]?.time ?? seconds;
    const done = time + ((end - time) * (this.progress - from)) / Math.max(1, to - from);
    return { distance: Math.max(0, length - this.progress), seconds: Math.max(0, seconds - done) };
  }

  /** 차가 있는 도로. reach를 주면 도로에서 벗어나 있어도 그만큼 떨어진 곳까지 찾는다. */
  locate({ x, y, z, heading }: Where, reach = 0.8): Spot | null {
    const found = this.roads.at(x, y, z, 0.8) ?? this.roads.at(x, y, z, reach);
    return found && this.router.spotAt(found.road, found.s, [x, y], heading);
  }

  /** 1초에 몇 번씩 부른다. dt는 지난번부터 흐른 시간(초) */
  update(car: Where, dt: number): void {
    const here = this.locate(car);
    const junction = Math.abs(car.z) < 0.5 ? this.roads.junctionAt(car.x, car.y) : null;
    const p: Pt = [car.x, car.y];
    const gone = this.last ? Math.hypot(p[0] - this.last[0], p[1] - this.last[1]) : 0;
    this.last = p;
    this.rest += dt;
    this.quiet += dt;
    if (here && !junction) this.watchLimit(this.router.map.roads[here.road], here.s);
    let text = '';
    if (this.route) {
      this.follow(here, junction?.id ?? -1, gone);
      this.retry -= dt;
      if (this.miss > ASTRAY && here && !junction && this.retry <= 0) this.search(here);
      text = this.speak();
    }
    if (this.warn && !text && this.quiet > PAUSE) {
      this.warn = false;
      this.rest = 0;
      text = '어린이보호구역입니다. 시속 30킬로미터 이하로 달리세요.';
    }
    if (!text) return;
    this.quiet = 0;
    this.say(text);
  }

  /** 제한속도와 어린이보호구역을 새로 읽는다. */
  private watchLimit(road: Road, s: number): void {
    const before = this.school;
    this.limit = speedParts(road).find((p) => s >= p.from - 0.01 && s <= p.to + 0.01)?.speed ?? this.limit;
    this.school = road.zones.some(([a, b]) => s >= a && s <= b);
    this.warn = this.school && (this.warn || (!before && this.rest > AGAIN));
  }

  private take(route: Route, opening: string): void {
    Object.assign(this, { route, opening, progress: 0, at: 0, miss: 0, called: 0, callee: null });
  }

  private search(here: Spot): void {
    const { goal } = this;
    const route = goal && this.router.find(here, goal, goal.name);
    this.retry = 5;
    if (route) this.take(route, '경로를 다시 찾았습니다.');
    else if (!this.lost) this.say('여기서는 목적지로 가는 길이 없습니다. 차를 돌리세요.');
    this.lost = !route;
  }

  /** 차가 길의 어디쯤에 있는지 센다. */
  private follow(here: Spot | null, junction: number, gone: number): void {
    const { legs } = this.route!;
    // 교차로 안에서는 가로지르는 도로 위에 있는 것처럼 보일 수 있어 바로 다음 토막까지만 살핀다.
    const ahead = Math.min(legs.length, this.at + (junction >= 0 ? 2 : 9));
    for (let i = this.at; here && i < ahead; i++) {
      const { road, dir, from, to, s0, s1 } = legs[i];
      if (road !== here.road || dir !== here.dir) continue;
      const t = Math.abs(s1 - s0) < 0.1 ? 1 : (here.s - s0) / (s1 - s0);
      this.at = i;
      // 아직 교차로 안이면 도로가 시작하는 곳까지 남은 만큼 뺀다.
      this.progress = Math.max(legs[i - 1]?.to ?? 0, from + (to - from) * Math.min(1, t));
      this.miss = 0;
      return;
    }
    const { turn, to } = legs[this.at];
    if (junction >= 0 && (turn?.junction === junction || legs[this.at - 1]?.turn?.junction === junction)) {
      if (turn?.junction === junction) this.progress = to;
      this.miss = 0;
      return;
    }
    this.miss += gone;
  }

  /** 지금 말해야 할 것이 있으면 그 문장 */
  private speak(): string {
    const { step, distance, after } = this;
    if (!step) return '';
    if (step.kind === 'arrive' && distance <= ARRIVED && this.miss === 0) {
      this.stop();
      this.onArrive();
      return '목적지에 도착했습니다. 안내를 마칩니다.';
    }
    if (step !== this.callee) Object.assign(this, { callee: step, called: 0 });
    let text = '';
    const near = distance <= CALLS.near && this.called < 2 && (!this.called || this.calledAt - distance >= 45);
    if (this.miss === 0 && distance > 0 && (near || (distance <= CALLS.far && !this.called))) {
      const chained = after && after.at - step.at < CHAIN && after.kind !== 'arrive' ? `이어서 바로 ${SHORT[after.kind]}${/로$/.test(SHORT[after.kind]) ? ' 가세요' : '입니다'}.` : '';
      text = [sentence(step, distance), near && this.called ? chained : laneAdvice(step) || chained].filter(Boolean).join(' ');
      this.called = near ? 2 : 1;
      this.calledAt = distance;
    }
    if (!this.opening) return text;
    const opening = this.opening;
    this.opening = '';
    const { distance: left } = this.left;
    const total = left >= 950 ? `${(left / 1000).toFixed(1)}킬로미터` : `${Math.round(left / 10) * 10}미터`;
    return `${opening} ${text || (opening.startsWith('안내') ? `목적지까지 ${total}입니다.` : '')}`.trim();
  }
}
