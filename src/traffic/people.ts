/**
 * 걷는 사람. 인도를 따라 걷고, 횡단보도 앞에서 기다렸다가 보행 신호가 켜지면 건넌다. 차도로는 다니지 않는다.
 *
 * 인도에서는 연석을 따라 잰 자리(s)와 연석에서 떨어진 거리(d)로, 횡단보도에서는 건너온 거리(t)와 옆으로 비낀 거리(e)로
 * 움직인다. 화면 코드를 쓰지 않아 자동 시험에서도 그대로 걷는다.
 */
import { distToEdge, nearest, wrapAngle } from '../map/geom';
import { Grid } from '../map/grid';
import type { BusStop, Pt, Pt3 } from '../map/types';
import type { Box, Walls } from '../map/walls';
import type { Driver, Walkers } from './cars';
import { walkAt } from './signals';
import { locate, placeOn, type Crossing, type Gate, type Path, type Side, type Slot, type Walks } from './walks';

/** 운전자 둘레 이만큼(m) 안에 이만큼까지 걸어 다닌다. */
export const THRONG = { reach: 190, most: 190 };
/** 사람이 다닐 넓이보다 이만큼 더 먼 인도까지 미리 만들어 둔다(m). */
const SOON = 160;
/** 이보다 멀어지면 치운다. 이미 지나온 뒤쪽은 더 가까워도 치워서 앞쪽을 북적이게 한다(m). */
const GONE = { ahead: 215, behind: 105 };
/** 새 사람은 운전자에게서 이만큼 떨어진 곳에 나타난다(m). 훤히 보이는 곳이면 아주 멀어야 한다. */
const APPEAR = { hidden: 35, seen: 130, first: 4 };
/** 건물에 가려 보이지 않는 곳에 두는 몫 */
const UNSEEN = 0.25;
/** 길가의 북적임과, 건물에서 그만큼 북적이는 거리(m). 가게가 늘어선 길과 역 출입구 앞이 가장 북적이고 벌판은 한산하다. */
const LIVELY = { shops: { busy: 1, reach: 18 }, homes: { busy: 0.36, reach: 45 }, works: { busy: 0.16, reach: 30 }, fields: 0.06 };
/** 가장 북적이는 곳에서도 이보다 많이 나타나지 않는다: 인도 한쪽 span의 두 배(m) 안에서 걷는 사람, 횡단보도 앞에서 찬 자리의 몫, 정류장에 선 사람 */
const FULL = { walk: 26, span: 22, gate: 0.6, stop: 7 };
/** 새로 나타나는 사람 가운데 횡단보도 앞과 버스정류장에 서는 몫 */
const SHARE = { crossing: 0.42, stop: 0.1 };
/** 횡단보도를 만난 사람이 건너려고 할 몫과, 이만큼(m) 앞에서 마음을 정한다. 교통섬에서는 거의 모두 건넌다. */
const DESIRE = { chance: 0.62, island: 0.96, before: 4 };
/** 둘이 함께 다니는 몫 */
const PAIRS = 0.22;
/** 사람 몸의 반지름과, 서 있는 차와 두는 틈(m) */
const BODY = 0.25;
const SHY = 0.3;
/** 횡단보도에 걸쳐 선 차를 이만큼(m) 앞에서부터 비켜 걷는다. */
const EARLY = 3.5;
/** 기둥을 비켜 도는 거리: 이만큼(m) 앞에서부터 몸과 기둥 사이를 이만큼 띄운다. */
const POST = { near: 1.1, gap: 0.08 };
/** 차가 이만큼(초) 안에 올 곳으로는 발을 내딛지 않는다. */
const WARY = 1.7;
/** 신호 없는 횡단보도에서는 사람들이 이만큼(초) 건너고 나면 이만큼 차를 보내 준다. */
const TURN = { people: 9, cars: 7 };
/** 건너는 사람이 이만큼(m) 안으로 다가온 차로의 차는 기다려야 하고, 이만큼 지나가면 가도 된다. */
const YIELD = { near: 7.5, past: 1.9 };

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));
const toward = (v: number, goal: number, by: number): number => (v < goal ? Math.min(goal, v + by) : Math.max(goal, v - by));

/** walk: 인도를 걷는다, line: 횡단보도 앞 줄로 간다, wait: 신호를 기다린다, cross: 건넌다, stand: 버스를 기다린다 */
type Mode = 'walk' | 'line' | 'wait' | 'cross' | 'stand';
export type Age = 'adult' | 'child' | 'old';

export class Person {
  x = 0;
  y = 0;
  heading = 0;
  /** 지금 걷는 빠르기(m/s) */
  speed = 0;
  /** 걸음의 어디쯤인지(0~1). 두 걸음에 한 바퀴 돈다. */
  phase = 0;
  mode: Mode = 'walk';
  side!: Side;
  s = 0;
  d = 0;
  /** 인도의 방향대로 걸으면 1, 거꾸로 걸으면 -1 */
  way: 1 | -1 = 1;
  /** 걸을 수 있는 폭의 어디로 걷는지(0~1). 오른쪽으로 걷는다. */
  lean = 0.5;
  /** 마주 오는 사람이나 느린 사람을 비켜 가느라 옆으로 옮긴 거리(m) */
  dodge = 0;
  /** 건너려는 횡단보도의 이쪽 끝 */
  gate: Gate | null = null;
  slot: Slot | null = null;
  /** 줄로 가는 길에 선 기둥을 돌아가려고 먼저 들르는 자리 */
  via: Slot | null = null;
  /** 건너온 거리(연석에서 0)와 옆으로 비낀 거리, 비끼려는 거리 */
  t = 0;
  e = 0;
  aim = 0;
  /** 건너기 시작할 때까지 머뭇거리는 시간(초) */
  pause = 0;
  /** 앞사람에게 막힌 시간, 차에 막힌 시간, 놀라서 멈춰 있을 시간(초) */
  stuck = 0;
  halt = 0;
  shock = 0;
  /** 방금 지나왔거나 건너지 않기로 한 횡단보도 */
  passed: Crossing | null = null;
  /** 함께 걷는 사람을 따라가면 그 사람 */
  lead: Person | null = null;
  mate: Person | null = null;
  /** 길이 바뀔 때 갑자기 옮겨 가지 않게 하는 차이(m) */
  slip: [number, number] = [0, 0];

  constructor(
    readonly age: Age,
    /** 마음먹은 빠르기(m/s) */
    readonly pace: number,
    /** 키(m) */
    readonly tall: number,
    /** 옷차림을 정하는 번호 */
    readonly look: number,
  ) {}
}

/** 사람이 조심해야 하는 차 */
interface Hazard {
  box: Box;
  cos: number;
  sin: number;
  speed: number;
}

/** 횡단보도 가운데에서 옆으로 이만큼까지만 걷는다. 가장자리에는 멈춘 차의 앞 범퍼가 와 있다. */
const rimOf = ({ width }: Crossing): number => Math.max(0.3, width / 2 - 0.4);

const hazardOf = (box: Box, speed: number): Hazard => ({ box, speed, cos: Math.cos(box.heading), sin: Math.sin(box.heading) });

/** 인도나 횡단보도에서 사람이 나타날 만한 자리 */
interface Place {
  x: number;
  y: number;
  weight: number;
  side: Side;
  s: number;
  /** 횡단보도 앞이면 그 끝, 정류장이면 그 정류장 */
  gate: Gate | null;
  stop: BusStop | null;
}

export class People implements Walkers {
  readonly list: Person[] = [];
  most = THRONG.most;
  private readonly onSide = new Map<Side, Person[]>();
  private readonly onCrossing = new Map<Crossing, Person[]>();
  /** 지도에 적힌 횡단보도의 차례마다 건너는 길 */
  private readonly crossings = new Map<number, Crossing>();
  private readonly taken = new Set<Slot>();
  /** 신호 없는 횡단보도에서 사람들이 건너기 시작한 때와, 차를 보내 주는 때가 끝나는 시각 */
  private readonly turns = new Map<Crossing, { since: number; until: number }>();
  private hazards: Hazard[] = [];
  private places: { walk: Place[]; cross: Place[]; stop: Place[] } = { walk: [], cross: [], stop: [] };
  /** 곧 필요해질 조금 먼 인도. 한꺼번에 만들면 멈칫하므로 한 번에 하나씩 미리 만든다. */
  private soon: Side[] = [];
  private middle = { x: Infinity, y: Infinity };
  /** 건물의 벽과 역 출입구, 그 앞길의 북적임 */
  private readonly fronts = new Grid<{ pts: readonly Pt[]; busy: number; reach: number }>(32);
  private time = 0;
  private wait = 0;

  constructor(
    private readonly walks: Walks,
    private readonly walls: Walls,
    private readonly random: () => number = Math.random,
  ) {
    for (const crossing of walks.crossings) for (const zebra of crossing.zebras) this.crossings.set(zebra, crossing);
    const { buildings, places } = walks.map;
    const front = (pts: readonly Pt[], { busy, reach }: { busy: number; reach: number }) => {
      const [xs, ys] = [0, 1].map((a) => pts.map((p) => p[a]));
      this.fronts.add({ pts, busy, reach }, Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach);
    };
    for (const { kind, pts } of buildings) front(pts, kind === 'shop' ? LIVELY.shops : kind === 'factory' || kind === 'frame' ? LIVELY.works : LIVELY.homes);
    for (const { kind, p } of places) if (kind === 'subway') front([p], LIVELY.shops);
  }

  /** 운전자가 새 자리로 옮겨 가면 그 둘레를 사람으로 채운다. */
  reset(driver: Driver, time: number): void {
    this.list.length = 0;
    this.taken.clear();
    this.turns.clear();
    this.time = time;
    this.index();
    for (let i = 0; i < this.most * 5 && this.list.length < this.most; i++) this.appear(driver, true);
  }

  /** dt초 동안 걷는다. cars는 둘레의 다른 차 */
  advance(dt: number, time: number, driver: Driver, cars: readonly { box: Box; speed: number }[]): void {
    this.time = time;
    this.hazards = [driver, ...cars].map(({ box, speed }) => hazardOf(box, speed));
    this.prepare(this.soon.pop());
    this.refresh(dt, driver);
    this.index();
    this.takeTurns();
    for (const person of this.list) this.step(person, dt);
  }

  crossing(zebra: number, x: number, y: number): boolean {
    const crossing = this.crossings.get(zebra);
    const list = crossing && this.onCrossing.get(crossing);
    if (!list) return false;
    return list.some((person) => {
      const { mode, gate } = person;
      if (mode !== 'cross' && !(mode === 'wait' && this.ready(person))) return false;
      const gap = project(crossing, gate!.end, x, y)[0] - (mode === 'cross' ? person.t : -0.4);
      return gap > -YIELD.past && gap < YIELD.near;
    });
  }

  inFront(zebra: number, { x, y, heading, front, side }: Box, reach: number): boolean {
    const crossing = this.crossings.get(zebra);
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    return ((crossing && this.onCrossing.get(crossing)) ?? []).some(({ mode, speed, x: px, y: py }) => {
      const [dx, dy] = [px - x, py - y];
      const ahead = dx * cos + dy * sin - front;
      // 걷고 있는 사람은 곧 차 앞으로 올 수 있어 조금 더 넓게 본다.
      return mode === 'cross' && ahead > -0.5 && ahead < reach && Math.abs(dx * sin - dy * cos) < side + BODY + (speed > 0.3 ? 1 : SHY);
    });
  }

  /**
   * 이 횡단보도를 건너는 사람마다, (x, y)를 지나기까지 남은 거리(m, 지나갔으면 음수)와
   * within보다 가까이 다가온 뒤 지난 시간(초), 멈춰 서 있는지
   */
  passing(zebra: number, x: number, y: number, within: number): { gap: number; since: number; still: boolean }[] {
    const crossing = this.crossings.get(zebra);
    const walkers = ((crossing && this.onCrossing.get(crossing)) ?? []).filter((p) => p.mode === 'cross');
    return walkers.map(({ gate, t, pace, speed }) => {
      const gap = project(crossing!, gate!.end, x, y)[0] - t;
      return { gap, since: Math.min(t, within - gap) / pace, still: speed < 0.3 };
    });
  }

  /** 네모난 차에 닿는 사람 */
  hit(box: Box): Person | null {
    if (Math.abs(box.z) > 1) return null;
    const hazard = hazardOf(box, 0);
    return this.list.find((p) => Math.abs(p.x - box.x) < 8 && Math.abs(p.y - box.y) < 8 && away(hazard, p.x, p.y) < BODY - 0.05) ?? null;
  }

  /** 차가 바로 앞까지 와서 놀란다. */
  startle(box: Box): void {
    const hazard = hazardOf(box, 0);
    for (const person of this.list) if (away(hazard, person.x, person.y) < BODY + SHY + 0.2) person.shock = 1.4;
  }

  private index(): void {
    this.onSide.clear();
    this.onCrossing.clear();
    const put = <K>(map: Map<K, Person[]>, key: K, person: Person) => {
      const list = map.get(key);
      if (list) list.push(person);
      else map.set(key, [person]);
    };
    for (const person of this.list) {
      if (person.gate && (person.mode === 'cross' || person.mode === 'wait')) put(this.onCrossing, person.gate.crossing, person);
      if (person.mode !== 'cross') put(this.onSide, person.side, person);
    }
  }

  /** 신호 없는 횡단보도에서 사람만 줄곧 건너느라 차가 갇히지 않게 번갈아 지나가게 한다. */
  private takeTurns(): void {
    const { time, turns } = this;
    for (const [crossing, list] of this.onCrossing) {
      if (crossing.signal) continue;
      const busy = list.some((p) => p.mode === 'cross');
      const turn = turns.get(crossing);
      if (busy && !turn) turns.set(crossing, { since: time, until: Infinity });
      // 건너던 사람이 모두 지나간 때부터 잰다.
      else if (turn && !busy && turn.until === Infinity) turn.until = time - turn.since > TURN.people ? time + TURN.cars : time;
    }
    for (const [crossing, { until }] of turns) if (time >= until) turns.delete(crossing);
  }

  private step(person: Person, dt: number): void {
    const { x, y } = person;
    person.shock = Math.max(0, person.shock - dt);
    let want = 0;
    if (person.shock > 0) this.backOff(person, dt);
    else if (person.mode === 'walk') want = this.stroll(person, dt);
    else if (person.mode === 'line') want = this.lineUp(person, dt);
    else if (person.mode === 'wait') this.hold(person, dt);
    else if (person.mode === 'cross') want = this.cross(person, dt);
    // 인도 끝을 스치며 도는 차에서 물러선다. 막 건너려고 연석에 선 사람도 그렇다.
    if ((person.mode !== 'cross' || person.t < 1) && person.shock <= 0) this.backOff(person, dt * 3, true);
    if (person.mode === 'cross') placeAcross(person.gate!, person.t, person.e, P);
    else placeOn(this.walks.path(person.side), person.s, person.d, P);

    // 길이 바뀌면서 생긴 차이를 조금씩 없앤다.
    const [sx, sy] = person.slip;
    const slid = Math.sqrt(sx * sx + sy * sy);
    if (slid > 0) {
      const keep = Math.max(0, 1 - Math.min(slid * 3.5, 0.9) * dt / slid);
      person.slip = slid < 0.01 ? [0, 0] : [sx * keep, sy * keep];
    }
    this.around(person, P[0] + person.slip[0], P[1] + person.slip[1]);

    const [dx, dy] = [person.x - x, person.y - y];
    const moved = Math.sqrt(dx * dx + dy * dy);
    person.speed += (Math.min(2.6, moved / dt) - person.speed) * Math.min(1, dt * 8);
    person.phase = (person.phase + moved / (0.82 * person.tall)) % 1;
    const face = want > 0 && moved > 0.15 * dt ? Math.atan2(dy, dx) : person.mode === 'wait' || person.mode === 'stand' ? this.facing(person) : person.heading;
    person.heading += clamp(wrapAngle(face - person.heading), -4.5 * dt, 4.5 * dt);
  }

  /** (x, y)로 옮긴다. 걸어가는 길 바로 앞에 기둥이 있으면 옆으로 비켜 돈다. */
  private around(person: Person, x: number, y: number): void {
    const { heading, look } = person;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    let side = 0;
    this.walls.within(x - POST.near, y - POST.near, x + POST.near, y + POST.near, ({ a, radius, low, high }) => {
      if (!radius || low > 1.6 || high < 0.3) return;
      const [dx, dy] = [x - a[0], y - a[1]];
      const [f, l] = [dx * c + dy * s, dy * c - dx * s];
      const need = radius + BODY + POST.gap - Math.abs(l);
      if (Math.abs(f) >= POST.near || need <= 0) return;
      const shift = (l > 0 || (l === 0 && look % 2) ? 1 : -1) * need * Math.cos((f / POST.near) * (Math.PI / 2)) ** 2;
      if (Math.abs(shift) > Math.abs(side)) side = shift;
    });
    [person.x, person.y] = [x - s * side, y + c * side];
  }

  /** 서 있을 때 보는 쪽: 차도. 사람마다 조금씩 다르다. */
  private facing({ side, s, look }: Person): number {
    const path = this.walks.path(side);
    const i = Math.min(path.x.length - 1, Math.max(0, Math.round(s / path.step)));
    return Math.atan2(-path.ny[i], -path.nx[i]) + ((look % 100) / 100 - 0.5) * 0.7;
  }

  // 인도 ---------------------------------------------------------------------------------------------------------------

  /** 인도를 걷는다. 걸으려던 빠르기를 돌려준다. */
  private stroll(person: Person, dt: number): number {
    const { lead } = person;
    if (lead) return this.follow(person, lead, dt);
    let path = this.walks.path(person.side);
    const at = clamp(Math.round(person.s / path.step), 0, path.x.length - 1);
    // 막혀서 한참 서 있었으면 사람들 틈을 비집고 지나간다.
    let v = person.stuck > 1.2 ? person.pace * 0.5 : this.yieldTo(person, person.pace);
    person.stuck = v < 0.15 ? person.stuck + dt : person.stuck > 1.2 && person.stuck < 4 ? person.stuck + dt : 0;
    if (this.barred(person, person.way * v)) {
      v = 0;
      person.halt += dt;
      if (person.halt > 2.5) this.turnBack(person);
    } else person.halt = 0;

    // 조금 앞이 좁아지면 미리 비켜 걷는다.
    const soon = clamp(at + person.way * Math.round(2.2 / path.step), 0, path.x.length - 1);
    const [lo, hi] = path.open[soon] ? [Math.max(path.lo[at], path.lo[soon]), Math.min(path.hi[at], path.hi[soon])] : [path.lo[at], path.hi[at]];
    person.dodge = toward(person.dodge, 0, dt * 0.12);
    const goal = lo < hi ? clamp(lo + person.lean * (hi - lo) + person.dodge, lo, hi) : (lo + hi) / 2;
    if (v > 0) person.d = toward(person.d, goal, dt * (person.d < lo - 0.1 || person.d > hi + 0.1 ? 0.9 : 0.45));
    person.s += (person.way * v * dt) / Math.max(0.3, 1 - path.bend[at] * person.d);

    // 다음 인도로 넘어간다. 길이 끊겨 있으면 돌아선다.
    const { side } = person;
    if (person.s < 0 || person.s > path.length) {
      const next = person.way === 1 ? side.next : side.prev;
      const after = next && this.walks.path(next);
      if (next && after!.open[person.way === 1 ? 0 : after!.open.length - 1]) {
        this.spot(person, P);
        const [x, y] = P;
        person.s = person.way === 1 ? person.s - path.length : this.walks.path(next).length + person.s;
        person.side = next;
        path = this.walks.path(next);
        this.spot(person, P);
        person.slip[0] += x - P[0];
        person.slip[1] += y - P[1];
      } else this.turnBack(person);
    }
    const ahead = clamp(Math.round((person.s + person.way * 1.5) / path.step), 0, path.x.length - 1);
    if (!path.open[ahead]) this.turnBack(person);
    this.consider(person);
    return v;
  }

  /** 다른 인도로 옮긴다. 지금 서 있는 자리에서 가장 가까운 곳에 놓고, 남는 차이는 조금씩 없앤다. */
  private move(person: Person, side: Side): void {
    const { x, y } = person;
    const { s, d } = locate(this.walks.path(side), x, y);
    Object.assign(person, { side, s, d: clamp(d, 0, 3.5) });
    placeOn(this.walks.path(side), person.s, person.d, P);
    person.slip = [x - P[0], y - P[1]];
  }

  private spot(person: Person, out: number[]): void {
    if (person.mode === 'cross') placeAcross(person.gate!, person.t, person.e, out);
    else placeOn(this.walks.path(person.side), person.s, person.d, out);
  }

  private turnBack(person: Person): void {
    person.way = -person.way as 1 | -1;
    person.lean = 1 - person.lean;
    person.halt = 0;
    person.passed = null;
    const { length } = this.walks.path(person.side);
    person.s = clamp(person.s, 0, length);
  }

  /** 앞사람과 부딪히지 않게 늦추거나 비켜 간다. */
  private yieldTo(person: Person, pace: number): number {
    let v = pace;
    for (const other of this.onSide.get(person.side) ?? []) {
      if (other === person || other === person.mate || other === person.lead) continue;
      const gap = (other.s - person.s) * person.way;
      const beside = other.d - person.d;
      if (gap < -0.2 || gap > 2.2 || Math.abs(beside) > 0.6) continue;
      // 마주 오면 오른쪽으로, 같은 쪽이면 빈 쪽으로 비킨다.
      const facing = other.mode === 'walk' && other.way !== person.way;
      const away = facing ? person.way : beside > 0 || (beside === 0 && person.look > other.look) ? -1 : 1;
      person.dodge = clamp(person.dodge + away * 0.05, -0.9, 0.9);
      if (!facing && gap > 0 && gap < 0.75 && Math.abs(beside) < 0.45) v = Math.min(v, other.speed * 0.95);
    }
    return v;
  }

  /** (s, d)를 걷는 사람과 함께 걸을 자리. 나란한 자리이고, 길이 좁으면 바로 뒤이다. */
  private besideOf(s: number, d: number, way: 1 | -1, lo: number, hi: number): Slot {
    if (hi - lo <= 0.8) return { s: s - 0.85 * way, d };
    return { s: s - 0.12 * way, d: clamp(d + (d - 0.6 >= lo - 0.1 ? -0.6 : 0.6), lo, hi) };
  }

  /** 함께 걷는 사람을 따라간다. */
  private follow(person: Person, lead: Person, dt: number): number {
    // 놓치면 혼자 간다.
    if (Math.abs(lead.x - person.x) + Math.abs(lead.y - person.y) > 6) {
      person.lead = lead.mate = null;
      return 0;
    }
    if (lead.mode === 'line' || lead.mode === 'wait') this.join(person, lead.gate!);
    if (lead.mode !== 'walk') return 0;
    if (person.side !== lead.side) this.move(person, lead.side);
    person.way = lead.way;
    const path = this.walks.path(person.side);
    const at = clamp(Math.round(lead.s / path.step), 0, path.x.length - 1);
    const goal = this.besideOf(lead.s, lead.d, lead.way, path.lo[at], path.hi[at]);
    const gap = goal.s - person.s;
    const reach = dt * person.pace * 1.5;
    person.s += clamp(gap, -reach, reach);
    person.d = toward(person.d, goal.d, dt * 0.6);
    return Math.abs(gap) > 0.02 ? person.pace : 0;
  }

  /** 다가오는 횡단보도를 건널지 정한다. */
  private consider(person: Person): void {
    const { side, s, way, passed } = person;
    const gate = side.gates.find((g) => (g.s - s) * way > -0.5 && (g.s - s) * way < DESIRE.before && g.crossing !== passed && this.walks.usable(g.crossing));
    if (!gate) return;
    person.passed = gate.crossing;
    if (this.random() < (side.island ? DESIRE.island : DESIRE.chance)) this.join(person, gate);
  }

  /** 횡단보도 앞 줄의 빈자리로 간다. 자리가 없으면 그냥 지나간다. */
  private join(person: Person, gate: Gate): void {
    const slot = this.walks.slotsOf(gate).find((it) => !this.taken.has(it));
    if (!slot) return;
    this.taken.add(slot);
    if (person.side !== gate.side) this.move(person, gate.side);
    Object.assign(person, { mode: 'line', gate, slot, via: this.detour(person, slot), stuck: 0, pause: 0.2 + this.random() * 1.1 });
  }

  /** 줄까지 곧장 가는 길에 기둥이 있으면, 먼저 들러 돌아갈 자리 */
  private detour({ side, s, d }: Person, to: Slot): Slot | null {
    const path = this.walks.path(side);
    const free = (a: Slot, b: Slot) => {
      const n = Math.ceil(Math.hypot(b.s - a.s, b.d - a.d) / 0.2);
      for (let i = 1; i <= n; i++) {
        placeOn(path, a.s + ((b.s - a.s) * i) / n, a.d + ((b.d - a.d) * i) / n, Q);
        if (!this.walls.clear(Q[0], Q[1], 0.2)) return false;
      }
      return true;
    };
    if (free({ s, d }, to)) return null;
    const ways = [to.s, s, (s + to.s) / 2].flatMap((at) => [d, to.d, 0.6, 1.2, 1.8, 2.4].map((deep) => ({ s: at, d: deep })));
    return ways.find((way) => free({ s, d }, way) && free(way, to)) ?? null;
  }

  /** 줄에 선다. */
  private lineUp(person: Person, dt: number): number {
    const to = person.via ?? person.slot!;
    const [ds, dd] = [to.s - person.s, to.d - person.d];
    const far = Math.sqrt(ds * ds + dd * dd);
    if (far < 0.05) {
      if (person.via) person.via = null;
      else person.mode = 'wait';
      return 0;
    }
    const v = Math.min(person.pace, 0.25 + far * 1.5);
    if (this.barred(person, Math.sign(ds) * v)) return 0;
    const go = Math.min(1, (v * dt) / far);
    person.s += ds * go;
    person.d += dd * go;
    return v;
  }

  // 횡단보도 -----------------------------------------------------------------------------------------------------------

  /** 지금 건너기 시작해도 되는지 */
  private ready({ gate, pace }: Person): boolean {
    const { signal, walk, length } = gate!.crossing;
    if (!signal || !walk) {
      const turn = this.turns.get(gate!.crossing);
      return !turn || (turn.until === Infinity && this.time - turn.since < TURN.people);
    }
    const { lamp, left } = walkAt(signal, walk, this.time);
    return lamp === 'go' && left > length / pace + 0.5;
  }

  /** 신호를 기다린다. 신호가 없으면 차가 멈추거나 지나갈 때까지 기다린다. */
  private hold(person: Person, dt: number): void {
    const { lead, gate } = person;
    const together = lead && lead.gate?.crossing === gate!.crossing && (lead.mode === 'line' || lead.mode === 'wait');
    if (!this.ready(person) || together) return;
    if (!gate!.crossing.signal && !this.roadClear(gate!.crossing, person.pace)) return;
    if (gate!.crossing.signal && this.barred(person, 0.6)) return;
    person.pause -= dt;
    if (person.pause > 0) return;
    this.taken.delete(person.slot!);
    const { crossing, end } = gate!;
    const rim = rimOf(crossing);
    const [t, e] = project(crossing, end, person.x, person.y);
    // 오른쪽으로 건넌다.
    const aim = lead?.gate?.crossing === crossing ? clamp(lead.aim + 0.6, 0.2, rim) : 0.25 + this.random() * (rim - 0.25);
    person.slip = [0, 0];
    Object.assign(person, { mode: 'cross', slot: null, t, e, aim, stuck: 0 });
  }

  private cross(person: Person, dt: number): number {
    const { gate } = person;
    const { crossing } = gate!;
    const { signal, walk, length } = crossing;
    let v = person.pace;
    // 깜빡이기 시작했거나 꺼졌으면 서두른다.
    if (signal && walk) {
      const { lamp, left } = walkAt(signal, walk, this.time);
      if (lamp !== 'go' && left < (length - person.t) / person.pace + 0.5) v *= 1.45;
    }
    for (const other of this.onCrossing.get(crossing) ?? []) {
      if (other === person || other.mode !== 'cross' || other.gate !== gate) continue;
      const gap = other.t - person.t;
      if (gap <= 0 || gap > 0.9 || Math.abs(other.e - person.e) > 0.45) continue;
      if (gap < 0.7) v = Math.min(v, other.speed);
      // 차를 돌아가느라 횡단보도 밖에 있는 사람은 그대로 간다.
      if (Math.abs(person.aim) <= crossing.width / 2) person.aim = clamp(person.aim + (other.e > person.e ? -0.02 : 0.02), 0.1, rimOf(crossing));
    }
    this.goAround(person);
    const danger = this.barred(person, v);
    if (danger === 'wait') {
      v = 0;
      person.halt += dt;
    } else {
      person.halt = 0;
      if (danger === 'run') v *= 1.5;
    }
    // 횡단보도 앞을 비껴 서 있었으면 차도로 내려서기 전에 먼저 안쪽으로 들어온다.
    const half = crossing.width / 2;
    const beside = Math.abs(person.e) > half && Math.abs(person.aim) <= half;
    if (beside && person.t > -0.5) v = Math.min(v, 0.05);
    person.t += v * dt;
    const e = toward(person.e, person.aim, dt * (beside || person.halt > 0 ? 0.8 : 0.5 * Math.min(1, v)));
    if (!this.sidesInto(person, e)) person.e = e;

    // 인도의 걸을 수 있는 폭 안까지 들어간 뒤에 돌아 걷는다.
    const there = crossing.gates[1 - gate!.end];
    const path = this.walks.path(there.side);
    const at = clamp(Math.round(there.s / path.step), 0, path.x.length - 1);
    if (person.t > length + clamp(0.9 + ((person.look % 10) / 10) * 0.8, path.lo[at], path.hi[at])) {
      const way = this.random() < 0.5 ? 1 : -1;
      placeAcross(gate!, person.t, person.e, P);
      [person.x, person.y] = [P[0] + person.slip[0], P[1] + person.slip[1]];
      Object.assign(person, { mode: 'walk', gate: null, dodge: 0, passed: crossing, way });
      this.move(person, there.side);
      person.lean = leanOf(way, this.random());
    }
    return v;
  }

  /** 횡단보도에 걸쳐 선 차가 앞에 있으면 그 앞이나 뒤로 비켜 걷는다. */
  private goAround(person: Person): void {
    const { crossing, end } = person.gate!;
    const { x, y, t } = person;
    for (const { box, cos, sin, speed } of this.hazards) {
      if (speed > 0.3 || Math.abs(box.x - x) > 10 || Math.abs(box.y - y) > 10 || Math.abs(box.z) > 1.5) continue;
      const corners = [box.front, -box.back].flatMap((f) => [box.side, -box.side].map((r) => project(crossing, end, box.x + cos * f + sin * r, box.y + sin * f - cos * r)));
      const [along, across] = [0, 1].map((axis) => corners.map((corner) => corner[axis]));
      if (Math.max(...along) < t - BODY || Math.min(...along) > t + EARLY) continue;
      const room = BODY + SHY + 0.15;
      const [low, high] = [Math.min(...across) - room, Math.max(...across) + room];
      if (person.aim <= low || person.aim >= high) continue;
      const most = crossing.width / 2 + 3;
      const ways = [low, high].filter((e) => Math.abs(e) < most).sort((a, b) => Math.abs(a - person.e) - Math.abs(b - person.e));
      if (ways.length) person.aim = ways[0];
    }
  }

  /** 옆으로 e까지 비끼면 곁에 있는 차에 닿는지 */
  private sidesInto({ gate, x, y, t }: Person, e: number): boolean {
    placeAcross(gate!, t, e, Q);
    return this.hazards.some((hazard) => {
      if (Math.abs(hazard.box.x - x) > 10 || Math.abs(hazard.box.y - y) > 10 || Math.abs(hazard.box.z) > 1.5) return false;
      const next = away(hazard, Q[0], Q[1]);
      return next < BODY + SHY / 2 && next < away(hazard, x, y);
    });
  }

  /** 신호 없는 횡단보도로 다가오는 차가 없는지. 멈춘 차는 기다려 주는 것으로 본다. */
  private roadClear({ line, length }: Crossing, pace: number): boolean {
    const [a, b] = [line[0], line[line.length - 1]];
    const [vx, vy] = [b[0] - a[0], b[1] - a[1]];
    return this.hazards.every(({ box, cos, sin, speed }) => {
      if (speed < 0.6 || Math.abs(box.z) > 2) return true;
      // 차가 곧장 가면 횡단보도에 닿는 곳
      const den = cos * vy - sin * vx;
      if (Math.abs(den) < 1e-6) return true;
      const [ox, oy] = [a[0] - box.x, a[1] - box.y];
      const far = (ox * vy - oy * vx) / den - box.front;
      const at = (ox * sin - oy * cos) / den;
      if (far < -box.front - box.back - 2 || at < -0.15 || at > 1.15) return true;
      return far / speed > length / pace + 1;
    });
  }

  /**
   * 앞(ahead 방향)으로 한 걸음 더 가면 차에 닿는지. ahead는 인도에서는 s가 늘어나는 쪽, 횡단보도에서는 건너는 쪽이 +
   * wait: 멈춰야 한다, run: 이미 차 앞이므로 얼른 벗어나야 한다
   */
  private barred(person: Person, ahead: number): 'wait' | 'run' | null {
    const { x, y } = person;
    if (!this.hazards.some(({ box }) => Math.abs(box.x - x) < 45 && Math.abs(box.y - y) < 45)) return null;
    const sign = ahead < 0 ? -1 : 1;
    if (person.mode === 'walk' || person.mode === 'line') placeOn(this.walks.path(person.side), person.s + sign * 0.6, person.d, Q);
    else placeAcross(person.gate!, (person.mode === 'cross' ? person.t : -person.d) + 0.7, person.mode === 'cross' ? person.e : 0, Q);
    let run = false;
    for (const hazard of this.hazards) {
      const { box, cos, sin, speed } = hazard;
      const [dx, dy] = [x - box.x, y - box.y];
      if (Math.abs(dx) > 45 || Math.abs(dy) > 45 || Math.abs(box.z) > 1.5) continue;
      const next = away(hazard, Q[0], Q[1]);
      if (next < BODY + SHY && next < away(hazard, x, y) - 0.02) return 'wait';
      if (person.mode !== 'cross' && person.mode !== 'wait') continue;
      if (speed < 0.8) continue;
      const wide = box.side + BODY + 0.35;
      const reach = box.front + speed * WARY + 0.8;
      const inside = (px: number, py: number) => {
        const [f, r] = [(px - box.x) * cos + (py - box.y) * sin, (px - box.x) * sin - (py - box.y) * cos];
        return f > box.front - 0.2 && f < reach && Math.abs(r) < wide;
      };
      if (inside(x, y)) run = true;
      else if (inside(Q[0], Q[1])) return 'wait';
    }
    return run ? 'run' : null;
  }

  /** 차에서 한 걸음 물러난다. moving이면 움직이는 차만 피한다. */
  private backOff(person: Person, dt: number, moving = false): void {
    const { x, y } = person;
    for (const hazard of this.hazards) {
      const { box, cos, sin, speed } = hazard;
      const [dx, dy] = [x - box.x, y - box.y];
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12 || Math.abs(box.z) > 1.5 || (moving && Math.abs(speed) < 0.2)) continue;
      if (away(hazard, x, y) > BODY + SHY) continue;
      const [f, r] = [dx * cos + dy * sin, dy * cos - dx * sin];
      // 앞에 있으면 앞으로, 옆에 있으면 옆으로
      const front = f > box.front - 0.1 && !moving;
      const push = dt * 0.5;
      person.slip = [person.slip[0] + (front ? cos : -sin * Math.sign(r)) * push, person.slip[1] + (front ? sin : cos * Math.sign(r)) * push];
    }
  }

  // 나타나고 사라지기 ---------------------------------------------------------------------------------------------------

  private refresh(dt: number, driver: Driver): void {
    const { x, y, heading } = driver.box;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const gone = (p: Person) => {
      const [dx, dy] = [p.x - x, p.y - y];
      const limit = dx * c + dy * s > -20 ? GONE.ahead : GONE.behind;
      return dx * dx + dy * dy > limit * limit;
    };
    for (let i = this.list.length - 1; i >= 0; i--) {
      const person = this.list[i];
      // 함께 걷는 사람은 함께 사라진다.
      if (!gone(person.lead ?? person)) continue;
      if (person.slot) this.taken.delete(person.slot);
      this.list.splice(i, 1);
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.1;
    for (let i = 0; i < 3 && this.list.length < this.most; i++) this.appear(driver, false);
  }

  private appear({ box }: Driver, first: boolean): boolean {
    if (Math.hypot(box.x - this.middle.x, box.y - this.middle.y) > 30) this.survey(box);
    const { random, places } = this;
    const roll = random();
    const list = roll < SHARE.crossing && places.cross.length ? places.cross : roll < SHARE.crossing + SHARE.stop && places.stop.length ? places.stop : places.walk;
    if (!list.length) return false;
    const [c, s] = [Math.cos(box.heading), Math.sin(box.heading)];
    for (let tries = 0; tries < 10; tries++) {
      const place = list[Math.floor(random() * list.length)];
      const [dx, dy] = [place.x - box.x, place.y - box.y];
      const d = Math.sqrt(dx * dx + dy * dy);
      const behind = dx * c + dy * s < -10;
      if (d > (behind ? GONE.behind - 10 : THRONG.reach) || random() > place.weight * (behind ? 0.4 : 1)) continue;
      if (d < (first ? APPEAR.first : APPEAR.hidden)) continue;
      const hidden = this.walls.between([box.x, box.y], [place.x, place.y]);
      // 건물 뒤에는 적게 두어, 같은 수로도 운전자가 보는 길이 북적이게 한다.
      if (hidden ? random() > UNSEEN : !first && d < APPEAR.seen) continue;
      if (this.crowded(place)) continue;
      return this.enter(place);
    }
    return false;
  }

  /** 그 자리에 어울리는 만큼 이미 있는지 */
  private crowded({ side, s, gate, stop, weight, x, y }: Place): boolean {
    if (gate) {
      const slots = this.walks.slotsOf(gate);
      return slots.filter((slot) => this.taken.has(slot)).length > slots.length * FULL.gate * weight;
    }
    if (stop) return this.list.filter((p) => p.mode === 'stand' && Math.abs(p.x - x) < 10 && Math.abs(p.y - y) < 10).length >= FULL.stop;
    return this.list.filter((p) => p.mode === 'walk' && p.side === side && Math.abs(p.s - s) < FULL.span).length >= Math.max(1, weight * FULL.walk);
  }

  private enter({ side, s, gate, stop, x, y }: Place): boolean {
    const { random } = this;
    const zone = side.road.zones.length > 0;
    const person = makePerson(random, zone);
    const path = this.walks.path(side);
    const way = random() < 0.5 ? 1 : -1;
    const at = clamp(s + (random() - 0.5) * 8, 0, path.length);
    const i = clamp(Math.round(at / path.step), 0, path.x.length - 1);
    if (!path.open[i]) return false;
    Object.assign(person, { side, s: at, way, lean: leanOf(way, random()), phase: random() });
    person.d = path.lo[i] + person.lean * (path.hi[i] - path.lo[i]);
    if (gate) {
      const free = this.walks.slotsOf(gate).filter((it) => !this.taken.has(it));
      // 앞줄부터 채운다.
      const slot = free[Math.floor(random() ** 1.6 * free.length)];
      if (!slot) return false;
      this.taken.add(slot);
      Object.assign(person, { mode: 'wait', gate, slot, s: slot.s, d: slot.d, pause: 0.2 + random() * 1.1 });
    } else if (stop) {
      const spot = this.standAt(path, s, x, y);
      if (!spot) return false;
      Object.assign(person, { mode: 'stand', s: spot[0], d: spot[1] });
    }
    this.spot(person, P);
    if (this.list.some((o) => Math.abs(o.x - P[0]) < 0.6 && Math.abs(o.y - P[1]) < 0.6)) {
      if (person.slot) this.taken.delete(person.slot);
      return false;
    }
    [person.x, person.y] = P;
    person.heading = person.mode === 'walk' ? this.along(path, i, way) : this.facing(person);
    this.list.push(person);
    if (person.mode === 'walk' && random() < PAIRS) this.pair(person, zone);
    return true;
  }

  private along({ x, y }: Path, i: number, way: 1 | -1): number {
    const [a, b] = [Math.max(0, i - 1), Math.min(x.length - 1, i + 1)];
    return Math.atan2((y[b] - y[a]) * way, (x[b] - x[a]) * way);
  }

  /** 함께 걷는 사람을 옆에 둔다. */
  private pair(lead: Person, zone: boolean): void {
    const mate = makePerson(this.random, zone, lead.pace);
    const { side, s, d, way, heading, x, y } = lead;
    const path = this.walks.path(side);
    const i = clamp(Math.round(s / path.step), 0, path.x.length - 1);
    Object.assign(mate, { side, way, heading, x, y, lead, phase: this.random(), ...this.besideOf(s, d, way, path.lo[i], path.hi[i]) });
    this.spot(mate, P);
    [mate.x, mate.y] = P;
    lead.mate = mate;
    this.list.push(mate);
  }

  /** 정류장 둘레에서 서 있을 빈자리 */
  private standAt(path: Path, s: number, x: number, y: number): [number, number] | null {
    for (let tries = 0; tries < 8; tries++) {
      const [at, d] = [s + (this.random() - 0.5) * 11, 0.55 + this.random() * 1.6];
      const i = Math.round(at / path.step);
      if (at < 0 || at > path.length || !path.open[i]) continue;
      placeOn(path, at, d, P);
      if (Math.hypot(P[0] - x, P[1] - y) < 9 && this.walls.clear(P[0], P[1], 0.32) && !this.list.some((o) => Math.hypot(o.x - P[0], o.y - P[1]) < 0.65)) return [at, d];
    }
    return null;
  }

  private prepare(side: Side | undefined): void {
    if (!side) return;
    this.walks.path(side);
    for (const { crossing } of side.gates) this.walks.usable(crossing);
  }

  /** 둘레에서 사람이 나타날 만한 자리를 모은다. */
  private survey({ x, y }: Box): void {
    this.middle = { x, y };
    this.soon = [];
    const reach = THRONG.reach + 30;
    const far = reach + SOON;
    const places: typeof this.places = { walk: [], cross: [], stop: [] };
    const { map } = this.walks;
    for (const side of this.walks.sides) {
      if (!side) continue;
      const { road } = side;
      const [a, b] = [road.pts[0], road.pts[road.pts.length - 1]];
      if (Math.min(a[0], b[0]) - far > x + road.length || Math.max(a[0], b[0]) + far < x - road.length) continue;
      const { d } = nearest(road.pts, [x, y]);
      if (d > reach) {
        if (d < far && !this.walks.ready(side)) this.soon.push(side);
        continue;
      }
      const path = this.walks.path(side);
      const base = { secondary: 1, tertiary: 1, residential: 0.6, unclassified: 0.35 }[road.cls] * (road.link ? 0.3 : 1);
      for (let s = 3; s < path.length; s += 9) {
        const i = Math.round(s / path.step);
        if (!path.open[i]) continue;
        const [px, py] = [path.x[i], path.y[i]];
        if (Math.hypot(px - x, py - y) > reach) continue;
        places.walk.push({ x: px, y: py, weight: base * this.lively(px, py), side, s, gate: null, stop: null });
      }
      for (const gate of side.gates) {
        if (!this.walks.usable(gate.crossing)) continue;
        const i = clamp(Math.round(gate.s / path.step), 0, path.x.length - 1);
        const [px, py] = [path.x[i], path.y[i]];
        if (Math.hypot(px - x, py - y) < reach) places.cross.push({ x: px, y: py, weight: Math.min(1, 0.2 + this.lively(px, py) * 2.5), side, s: gate.s, gate, stop: null });
      }
    }
    for (const stop of map.busStops) {
      if (Math.hypot(stop.p[0] - x, stop.p[1] - y) > reach) continue;
      const found = this.beside(stop, new Set(places.walk.map((place) => place.side)));
      if (found) places.stop.push({ x: stop.p[0], y: stop.p[1], weight: 0.8, ...found, gate: null, stop });
    }
    this.places = places;
  }

  /** 정류장이 서 있는 인도 */
  private beside({ p }: BusStop, sides: Iterable<Side>): { side: Side; s: number } | null {
    let best: { side: Side; s: number } | null = null;
    let least = 16;
    for (const side of sides) {
      const { road, dir } = side;
      const near = nearest(road.pts, p);
      if (near.side !== dir || near.d > least) continue;
      const s = dir === 1 ? near.s - road.trim[0] : road.length - road.trim[1] - near.s;
      if (s > 0 && s < this.walks.path(side).length) [best, least] = [{ side, s }, near.d];
    }
    return best;
  }

  /** 길가의 한 곳이 얼마나 북적이는지 */
  private lively(x: number, y: number): number {
    let found: number = LIVELY.fields;
    this.fronts.each(x, y, x, y, ({ pts, busy, reach }) => {
      if (busy > found && distToEdge([x, y], pts) < reach) found = busy;
    });
    return found;
  }
}

const P: Pt3 = [0, 0, 0];
const Q: Pt3 = [0, 0, 0];

/** 인도에서 오른쪽으로 걷게 하는 자리(0~1). 인도의 방향대로 걸으면 오른쪽은 연석에서 먼 쪽이다. */
const leanOf = (way: 1 | -1, roll: number): number => (way === 1 ? 0.52 + roll * 0.48 : roll * 0.48);

function makePerson(random: () => number, zone: boolean, pace?: number): Person {
  const roll = random();
  const age: Age = roll < (zone ? 0.34 : 0.1) ? 'child' : roll > 0.87 ? 'old' : 'adult';
  const tall = age === 'child' ? 1.12 + random() * 0.38 : age === 'old' ? 1.52 + random() * 0.18 : 1.55 + random() * 0.27;
  const own = age === 'child' ? 1.15 + random() * 0.35 : age === 'old' ? 0.8 + random() * 0.25 : 1.12 + random() * 0.42;
  return new Person(age, pace ?? own, tall, Math.floor(random() * 1e6));
}

/** 건너는 쪽에서 본 오른쪽 */
function rightOf({ line }: Crossing, end: 0 | 1): [number, number] {
  const [a, b] = end === 0 ? [line[0], line[line.length - 1]] : [line[line.length - 1], line[0]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.sqrt(dx * dx + dy * dy) || 1e-6;
  return [dy / length, -dx / length];
}

/** 횡단보도에서 t만큼 건너와 오른쪽으로 e만큼 비낀 자리. end에서 출발한다. */
function placeAcross({ crossing, end }: Gate, t: number, e: number, out: number[]): void {
  const { line } = crossing;
  const n = line.length;
  const at = (i: number) => line[end === 0 ? i : n - 1 - i];
  const [rx, ry] = rightOf(crossing, end);
  let left = t;
  for (let i = 1; i < n; i++) {
    const [a, b] = [at(i - 1), at(i)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.sqrt(dx * dx + dy * dy) || 1e-6;
    if (left <= length || i === n - 1) {
      out[0] = a[0] + (dx * left) / length + rx * e;
      out[1] = a[1] + (dy * left) / length + ry * e;
      out[2] = 0;
      return;
    }
    left -= length;
  }
}

/** (x, y)가 end에서 건너온 거리와 오른쪽으로 비낀 거리 */
function project(crossing: Crossing, end: 0 | 1, x: number, y: number): [t: number, e: number] {
  const { line } = crossing;
  const n = line.length;
  const at = (i: number) => line[end === 0 ? i : n - 1 - i];
  const [rx, ry] = rightOf(crossing, end);
  let from = 0;
  for (let i = 1; i < n; i++) {
    const [a, b] = [at(i - 1), at(i)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.sqrt(dx * dx + dy * dy) || 1e-6;
    const t = ((x - a[0]) * dx + (y - a[1]) * dy) / length;
    if (t <= length || i === n - 1) return [from + t, (x - a[0] - (dx * t) / length) * rx + (y - a[1] - (dy * t) / length) * ry];
    from += length;
  }
  return [0, 0];
}

/** 네모난 차에서 점까지의 거리. 안이면 음수 */
function away({ box, cos, sin }: Hazard, x: number, y: number): number {
  const [dx, dy] = [x - box.x, y - box.y];
  const f = dx * cos + dy * sin;
  const outF = Math.max(f - box.front, -box.back - f);
  const outR = Math.abs(dx * sin - dy * cos) - box.side;
  return outF > 0 && outR > 0 ? Math.sqrt(outF * outF + outR * outR) : Math.max(outF, outR);
}
