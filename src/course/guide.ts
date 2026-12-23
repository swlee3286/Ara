/**
 * 길 안내. 차가 길을 따라가는지 지켜보며 다음에 할 일과 남은 거리를 세고, 때가 되면 말할 문장을 만든다.
 * 길을 벗어나면 새 길을 찾는다. 화면에 그리고 소리 내는 일은 하지 않는다.
 */
import { nearest, slice } from '../map/geom';
import type { End } from '../map/goalpost';
import { speedParts } from '../map/marks';
import type { RoadIndex } from '../map/roads';
import type { Pt, Road, TurnKind } from '../map/types';
import type { Leg, Place, Route, Router, Spot, Step, StepKind } from './route';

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

/** 앞에서 제한속도가 낮아지거나 어린이보호구역이 시작하는 곳 */
export interface Lower {
  /** 거기까지 남은 거리(m) */
  distance: number;
  speed: number;
  school: boolean;
}

/** 처음 알리는 거리와 다시 알리는 거리(m) */
export const CALLS = { far: 300, near: 100 };
/** 목적지에 이만큼 다가가면 도착한 것으로 본다. 시험 코스에서는 차를 세울 수 있게 조금 일찍 알린다. */
const ARRIVED = 12;
const FINISH = 25;
/** 시험 코스에서는 이보다 멀리(m) 건너뛴 곳에 있으면 코스를 벗어난 것으로 본다. 짧은 도로는 지나는 동안 놓칠 수 있다. */
const SKIP = 150;
/** 길을 벗어난 채 이만큼 달리면 새 길을 찾는다. */
const ASTRAY = 18;
/** 교차로에서 도는 길과 이만큼(m) 가까우면 길을 따라가는 것으로 본다. */
const TURNING = 4;
/** 바로 이어지는 행동으로 묶어 말하는 거리(m) */
const CHAIN = 130;
/** 어린이보호구역에 들어섰다고 다시 말하기까지 지나야 하는 시간(초) */
const AGAIN = 60;
/** 다른 말을 한 뒤 이만큼은 기다렸다가 말한다(초). */
const PAUSE = 6;
/** 제한속도가 낮아지는 곳을 화면에 미리 보이는 거리와 말로 알리는 거리(m) */
const LOWER = { show: 250, tell: 150 };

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

/** 도로의 s 지점이 어린이보호구역 안인지 */
const inZone = ({ zones }: Road, s: number): boolean => zones.some(([a, b]) => s >= a && s <= b);

/** 어느 차로로 가야 하는지. 모든 차로에서 할 수 있으면 빈 글자 */
export function laneAdvice({ kind, lanes, ways }: Step): string {
  if (!lanes.length || lanes.length === ways.length) return '';
  if (kind === 'right' && lanes.length === 1 && lanes[0] === ways.length - 1) return '맨 오른쪽 차로로 가세요.';
  return `${lanes.map((i) => i + 1).join(', ')}차로로 가세요.`;
}

/** finish는 시험 코스의 도착 지점에서 할 일. 시험 코스가 아니면 빈 글자 */
function sentence(step: Step, d: number, finish: string): string {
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
      return finish ? `${far} 도착 지점입니다. ${finish}` : `${far}에 목적지가 있습니다.`;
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
  /** 다음에 돌기 전에 제한속도가 낮아지는 곳. 가까이 없으면 null */
  lower: Lower | null = null;
  /** 시험 코스를 따라가는 중인지. 시험 코스에서는 정해진 길에서 벗어나면 그 길로 돌아가게 한다. */
  onCourse = false;
  /** 시험 코스의 도착 지점에 닿았는지. 차를 세우고 마무리하는 동안에도 안내는 남아 있다. */
  arrived = false;
  /** 코스로 돌아가는 데 쓰는 토막의 수. 그 뒤부터가 시험 코스이다. */
  private lead = 0;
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
  /** 제한속도가 낮아지는 곳(도로 번호와 방향, 자리)과, 마지막으로 미리 말해 준 곳, 그 뒤로 지난 시간(초) */
  private lowerAt = '';
  private foretold = { at: '', ago: Infinity };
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

  /** 시험 코스를 따라간다. from은 아직 달리지 않은 첫 토막. 지금 자리에서 갈 길이 없으면 달리는 동안 계속 찾는다. */
  follow(goal: Goal, course: Route, car: Where, from = 0): void {
    const here = this.on(course.legs[from], car) ?? this.locate(car, 60);
    const found = here && this.router.rejoin(here, course.legs.slice(from), goal, goal.name);
    this.stop();
    this.goal = goal;
    this.onCourse = true;
    this.last = [car.x, car.y];
    this.take(found?.route ?? course, '안내를 시작합니다.', found?.lead ?? from);
    if (!found) Object.assign(this, { at: from, progress: course.legs[from].from, miss: Infinity, opening: '' });
  }

  stop(): void {
    this.goal = this.route = this.callee = null;
    this.progress = this.at = this.lead = this.miss = this.retry = 0;
    this.opening = '';
    this.lost = this.onCourse = this.arrived = false;
  }

  /** 차를 다른 곳으로 옮겼을 때. 목적지나 시험 코스는 그대로 두고 그 자리에서 다시 시작한다. */
  moved(car: Where): void {
    this.last = this.lower = null;
    this.rest = this.foretold.ago = Infinity;
    const { goal, route } = this;
    if (goal && route && this.onCourse) this.follow(goal, route, car, route.legs.length - this.remaining.length);
    else if (goal && !this.begin(goal, car)) this.stop();
  }

  /** 도착하는 자리 */
  get end(): End | null {
    const { goal, route } = this;
    return goal && route && { road: goal.road, s: goal.s, dir: route.legs[route.legs.length - 1].dir };
  }

  /** 시험 코스에서 아직 달리지 않은 토막들. 달리던 토막도 넣는다. */
  get remaining(): Leg[] {
    return this.route?.legs.slice(Math.max(this.at, this.lead)) ?? [];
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

  /** 길이 막혀 차를 돌리라고 안내하는 중인지 */
  get back(): boolean {
    return this.lost || (this.step?.kind === 'back' && this.distance < 60);
  }

  /** 이 교차로에서 어느 쪽으로 가라고 안내하는지. 안내에 없는 교차로면 null */
  kindAt(junction: number): TurnKind | null {
    return this.route?.legs.slice(this.at).find(({ turn }) => turn?.junction === junction)?.turn!.kind ?? null;
  }

  /** 곧 지날 길에 이 도로가 있는지 */
  passes(road: number): boolean {
    return this.route?.legs.slice(this.at, this.at + 3).some((leg) => leg.road === road) ?? false;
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

  /** 차가 이 토막을 달리고 있으면 도로 위의 자리. 다른 도로와 겹친 곳에서 옆 도로에 더 가까워도 알아본다. */
  private on({ road, dir }: Leg, { x, y, z, heading }: Where): Spot | null {
    const found = this.roads.at(x, y, z, 0.8, road);
    const spot = found && this.router.spotAt(found.road, found.s, [x, y], heading);
    return spot?.dir === dir ? spot : null;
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
    this.foretold.ago += dt;
    if (here && !junction) this.watchLimit(this.router.map.roads[here.road], here.s);
    let text = '';
    if (this.route) this.track(car, here, junction?.id ?? -1, gone);
    if (!junction) this.lower = here && this.lookAhead(here);
    if (this.route && !this.arrived) {
      this.retry -= dt;
      if (this.miss > ASTRAY && here && !junction && this.retry <= 0) this.search(here);
      text = this.speak();
    }
    if (!text && this.quiet > PAUSE) text = this.foretell();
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
    this.school = inZone(road, s);
    this.warn = this.school && (this.warn || (!before && this.rest > AGAIN));
  }

  /** 달리는 길을 따라 앞을 살펴 제한속도가 낮아지는 곳을 찾는다. 다음에 도는 곳까지만 본다. */
  private lookAhead(here: Spot): Lower | null {
    const { roads } = this.router.map;
    const legs = this.route?.legs ?? [];
    const follows = this.miss === 0 && legs[this.at]?.road === here.road;
    const until = follows && this.step && this.step.kind !== 'arrive' ? this.distance : Infinity;
    // 지금 자리부터 이 도로의 끝까지, 그리고 이어서 달릴 도로들
    const ahead: Pick<Leg, 'road' | 'dir' | 's0' | 's1' | 'from'>[] = [{ ...here, s0: here.s, s1: here.dir === 1 ? roads[here.road].length : 0, from: this.progress }];
    if (follows) ahead.push(...legs.slice(this.at + 1, this.at + 6));
    let before = { speed: 0, school: false };
    for (const { road: id, dir, s0, s1, from: begin } of ahead) {
      const road = roads[id];
      const parts = speedParts(road).filter((p) => (dir === 1 ? p.to > s0 && p.from < s1 : p.from < s0 && p.to > s1));
      if (dir === -1) parts.reverse();
      for (const { from, to, speed } of parts) {
        const distance = begin - this.progress + Math.max(0, dir === 1 ? from - s0 : s0 - to);
        const school = inZone(road, (from + to) / 2);
        if (distance > Math.min(until, LOWER.show)) return null;
        if (before.speed && (speed <= before.speed - 10 || (school && !before.school))) {
          this.lowerAt = `${id}:${dir}:${Math.round(from)}`;
          return { distance, speed, school };
        }
        before = { speed, school };
      }
    }
    return null;
  }

  /** 제한속도가 낮아지는 곳을 미리 한 번 말해 준다. */
  private foretell(): string {
    const { lower, lowerAt, foretold } = this;
    if (!lower || lower.distance > LOWER.tell || (lowerAt === foretold.at && foretold.ago < AGAIN)) return '';
    this.foretold = { at: lowerAt, ago: 0 };
    const { distance, speed, school } = lower;
    if (!school) return `${away(distance)}부터 제한속도가 시속 ${speed}킬로미터입니다.`;
    this.warn = false;
    this.rest = 0;
    return `${away(distance)}부터 어린이보호구역입니다. 시속 ${speed}킬로미터 이하로 달리세요.`;
  }

  private take(route: Route, opening: string, lead = 0): void {
    Object.assign(this, { route, opening, lead, progress: 0, at: 0, miss: 0, called: 0, callee: null });
  }

  private search(here: Spot): void {
    const { goal, onCourse } = this;
    this.retry = 5;
    if (!goal) return;
    // 달리던 토막은 이미 지나친 것으로 보고 그다음 토막부터 돌아갈 곳을 찾는다.
    const rest = this.at >= this.lead && this.remaining.length > 1 ? this.remaining.slice(1) : this.remaining;
    const back = onCourse ? this.router.rejoin(here, rest, goal, goal.name) : null;
    const route = onCourse ? back?.route : this.router.find(here, goal, goal.name);
    if (route) this.take(route, onCourse ? '코스로 돌아가는 길을 안내합니다.' : '경로를 다시 찾았습니다.', back?.lead);
    else if (!this.lost) this.say(`여기서는 ${onCourse ? '코스로 돌아가는' : '목적지로 가는'} 길이 없습니다. 차를 돌리세요.`);
    this.lost = !route;
  }

  /** 차가 길의 어디쯤에 있는지 센다. */
  private track(car: Where, here: Spot | null, junction: number, gone: number): void {
    const { legs, path } = this.route!;
    const { turn, to } = legs[this.at];
    // 교차로 안에서는 가로지르는 도로 위에 있는 것처럼 보일 수 있어 바로 다음 토막까지만 살핀다.
    const ahead = Math.min(legs.length, this.at + (junction >= 0 ? 2 : 9));
    for (let i = this.at; here && i < ahead; i++) {
      const { road, dir, from } = legs[i];
      if (this.onCourse && i > this.at + 1 && from > this.progress + SKIP) break;
      if (road === here.road && dir === here.dir) return this.reached(i, here);
    }
    for (const i of [this.at, this.at + 1]) {
      const spot = legs[i] && this.on(legs[i], car);
      if (spot) return this.reached(i, spot);
    }
    // 넓거나 비스듬한 교차로에서는 도는 동안 다른 도로 위에 있는 것처럼 보일 수 있다.
    const bend = turn && nearest(slice(path, to, legs[this.at + 1].from), [car.x, car.y]);
    if (bend && bend.d < TURNING) {
      this.progress = Math.max(this.progress, to + bend.s);
      this.miss = 0;
    } else if (junction >= 0 && turn?.junction === junction) {
      this.progress = to;
      this.miss = 0;
    } else if (junction >= 0 && legs[this.at - 1]?.turn?.junction === junction) {
      this.miss = 0;
    } else {
      this.miss += gone;
    }
  }

  /** i번째 토막의 도로 위에 있다. */
  private reached(i: number, { s }: Spot): void {
    const { legs } = this.route!;
    const { from, to, s0, s1 } = legs[i];
    const t = Math.abs(s1 - s0) < 0.1 ? 1 : (s - s0) / (s1 - s0);
    this.at = i;
    // 아직 교차로 안이면 도로가 시작하는 곳까지 남은 만큼 뺀다.
    this.progress = Math.max(legs[i - 1]?.to ?? 0, from + (to - from) * Math.min(1, t));
    this.miss = 0;
  }

  /** 지금 말해야 할 것이 있으면 그 문장 */
  private speak(): string {
    const { step, distance, after, onCourse } = this;
    if (!step) return '';
    if (step.kind === 'arrive' && distance <= (onCourse ? FINISH : ARRIVED) && this.miss === 0) {
      if (onCourse) this.arrived = true;
      else this.stop();
      this.onArrive();
      return onCourse ? '도착 지점입니다. 오른쪽 길가에 차를 세우고 시동을 끄세요.' : '목적지에 도착했습니다. 안내를 마칩니다.';
    }
    if (step !== this.callee) Object.assign(this, { callee: step, called: 0 });
    let text = '';
    const near = distance <= CALLS.near && this.called < 2 && (!this.called || this.calledAt - distance >= 45);
    if (this.miss === 0 && distance > 0 && (near || (distance <= CALLS.far && !this.called))) {
      const next = after?.kind === 'arrive' ? (onCourse ? '도착 지점' : '') : after ? SHORT[after.kind] : '';
      const chained = next && after!.at - step.at < CHAIN ? `이어서 바로 ${next}${/로$/.test(next) ? ' 가세요' : '입니다'}.` : '';
      const finish = onCourse ? (this.wide(step) ? '맨 오른쪽 차로로 가세요.' : '오른쪽 길가에 세울 준비를 하세요.') : '';
      text = [sentence(step, distance, finish), near && this.called ? chained : laneAdvice(step) || chained].filter(Boolean).join(' ');
      this.called = near ? 2 : 1;
      this.calledAt = distance;
    }
    if (!this.opening) return text;
    const opening = this.opening;
    this.opening = '';
    const { distance: left } = this.left;
    const total = left >= 950 ? `${(left / 1000).toFixed(1)}킬로미터` : `${Math.round(left / 10) * 10}미터`;
    return `${opening} ${text || (opening.startsWith('안내') ? `${onCourse ? '도착 지점' : '목적지'}까지 ${total}입니다.` : '')}`.trim();
  }

  /** 이 행동을 하는 도로가 같은 쪽으로 여러 차로인지 */
  private wide({ leg }: Step): boolean {
    const { road, dir } = this.route!.legs[leg];
    return this.router.lanesOf(road, dir).length > 1;
  }
}
