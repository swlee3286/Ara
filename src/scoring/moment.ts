/**
 * 판정에 쓰는 한순간. 차가 도로의 어디에서 무엇을 하고 있는지 한 번만 셈해 두고 모든 판정이 함께 쓴다.
 * 고개를 언제 돌렸는지, 방향지시등을 어디서 켰는지, 조금 전에 얼마나 빨랐는지도 기억한다.
 */
import { BODY, WHEELBASE, type Bump, type Car, type Side } from '../car/car';
import { wrapAngle } from '../map/geom';
import type { TurnKind } from '../map/types';
import type { Box } from '../map/walls';
import type { FailId, FaultId } from './items';
import { Track, type Passage } from './track';
import type { Way, Ways } from './ways';

/** 뒷바퀴 축에서 차 가운데까지, 차 가운데에서 앞바퀴 축과 범퍼까지, 바퀴 바깥쪽까지의 거리(m) */
const MIDDLE = (BODY.front - BODY.back) / 2;
const AXLE = WHEELBASE - MIDDLE;
export const HALF = BODY.front - MIDDLE;
const TYRE = 0.86;
/** 이만큼(초) 지난 일까지 기억하고, 이만큼마다 한 번씩 적는다. */
const MEMORY = 12;
const EVERY = 0.1;
/** 방향지시등을 껐다가 이만큼(초) 안에 같은 쪽을 다시 켜면 줄곧 켜 둔 것으로 본다. 돌고 나서 저절로 꺼진 것을 바로 다시 켤 때가 있다. */
const FLICK = 2.5;
/** 옆길은 갈라진 뒤 이만큼(m) 가는 동안 큰길과 겹쳐 있을 수 있다. */
const BRANCH = 45;

/** 둘레의 다른 차와 사람 */
export interface Around {
  readonly cars: readonly { readonly x: number; readonly y: number; readonly z: number; readonly speed: number; readonly box: Box }[];
  readonly people: readonly { readonly x: number; readonly y: number }[];
  /** 횡단보도(zebra)를 건너는 사람마다, (x, y)를 지나기까지 남은 거리와 within보다 가까이 다가온 뒤 지난 시간, 멈춰 서 있는지 */
  passing(zebra: number, x: number, y: number, within: number): { gap: number; since: number; still: boolean }[];
  /** 상자에 닿는 벽이나 기둥이 있는지 */
  wall(box: Box): boolean;
}

/** 길 안내에서 알아야 하는 것 */
export interface Plan {
  /** 도착 지점에 닿았는지와, 거기까지 남은 거리(m) */
  readonly arrived: boolean;
  readonly left: number;
  /** 길이 막혀 차를 돌리라고 안내하는 중인지 */
  readonly back: boolean;
  /** 이 교차로에서 어느 쪽으로 가라고 안내했는지. 안내에 없는 교차로면 null */
  kindAt(junction: number): TurnKind | null;
  /** 안내한 길에 이 도로가 곧 나오는지 */
  passes(road: number): boolean;
}

/** 화면이나 시험이 건네주는 것 */
export interface Scene {
  readonly car: Car;
  /** 지난번부터 고개를 돌려 본 쪽들 */
  readonly looks: readonly Side[];
  readonly bump: Bump | null;
  /** 신호 시계(초) */
  readonly clock: number;
  readonly plan: Plan;
}

/** 켜져 있거나 방금 끈 방향지시등 */
export interface Lamp {
  side: Side;
  /** 켠 때(초)와 그때까지 달린 거리(m) */
  seconds: number;
  run: number;
}

/** 앞에 있는 차나 사람 */
export interface Ahead {
  gap: number;
  /** 내가 가는 쪽으로 가는 빠르기 */
  speed: number;
  what: 'car' | 'person';
}

/** 감점이나 실격을 적는다. why는 운전자에게 보여 줄 까닭 */
export type Mark = (id: FaultId | FailId, why: string) => void;

/** 판정 하나. 달리는 동안 줄곧 지켜본다. */
export interface Rule {
  watch(now: Moment, mark: Mark): void;
}

export class Moment {
  car!: Car;
  looks: readonly Side[] = [];
  bump: Bump | null = null;
  plan!: Plan;
  clock = 0;
  dt = 0;
  /** 시작한 뒤 지난 시간(초)과 달린 거리(m). 뒤로 간 거리는 뺀다. */
  seconds = 0;
  run = 0;
  /** 앞으로 가는 빠르기(m/s) */
  v = 0;
  /** 켜 둔 방향지시등과 마지막으로 끈 방향지시등 */
  lamp: Lamp | null = null;
  gone: (Lamp & { off: { seconds: number; run: number } }) | null = null;
  /** 이번에 다른 길로 옮겨 갔으면 그 일과, 지금 길에 들어선 뒤 달린 거리(m). 처음부터 있던 길이면 Infinity */
  passage: Passage | null = null;
  since = Infinity;
  /** 차 가운데의 자리. 길 위가 아니면 뜻이 없다. */
  q = 0;
  u = 0;
  /** 바퀴의 왼쪽 끝과 오른쪽 끝, 앞 범퍼, 길에서 왼쪽으로 틀어진 각도 */
  lo = 0;
  hi = 0;
  nose = 0;
  askew = 0;
  /** 앞 범퍼 가운데의 지도 좌표 */
  front = { x: 0, y: 0 };
  private readonly looked: Record<Side, number> = { left: -Infinity, right: -Infinity };
  private readonly track: Track;
  private trail: { seconds: number; run: number; v: number }[] = [];
  private view: Ahead | null | undefined;

  constructor(
    readonly ways: Ways,
    readonly around: Around,
  ) {
    this.track = new Track(ways);
  }

  /** 달리고 있는 길. 교차로 안이거나 도로 밖이면 null */
  get way(): Way | null {
    return this.track.way;
  }

  /** 지나고 있는 교차로와 들어온 길 */
  get inside(): Track['inside'] {
    return this.track.inside;
  }

  /** 차를 다른 곳에 옮겨 놓았다. moving이면 달리던 길 위에 다시 놓은 것이다. */
  place(car: Car, moving: boolean): void {
    this.track.place(this.middleOf(car));
    this.trail = [];
    this.since = moving ? 0 : Infinity;
    this.lamp = this.gone = this.passage = null;
    this.looked.left = this.looked.right = -Infinity;
  }

  private middleOf({ x, y, z, heading }: Car): { x: number; y: number; z: number; heading: number } {
    return { x: x + Math.cos(heading) * MIDDLE, y: y + Math.sin(heading) * MIDDLE, z, heading };
  }

  step({ car, looks, bump, clock, plan }: Scene, dt: number): void {
    const { track } = this;
    Object.assign(this, { car, looks, bump, clock, plan, dt, v: car.speed, view: undefined });
    this.seconds += dt;
    this.run += car.speed * dt;
    for (const side of looks) this.looked[side] = this.seconds;
    this.watchLamp(car.signal);
    const last = this.trail.at(-1);
    if (!last || this.seconds - last.seconds >= EVERY - 1e-6) {
      this.trail.push({ seconds: this.seconds, run: this.run, v: this.v });
      if (this.trail[0].seconds < this.seconds - MEMORY) this.trail.shift();
    }

    this.passage = track.move(this.middleOf(car));
    this.since = this.passage ? 0 : this.since + car.speed * dt;
    this.front = { x: car.x + Math.cos(car.heading) * BODY.front, y: car.y + Math.sin(car.heading) * BODY.front };
    if (!track.way) return;
    const { q, u } = track.spot;
    this.askew = wrapAngle(car.heading - track.way.heading(q));
    const [c, s] = [Math.cos(this.askew), Math.sin(this.askew)];
    const [fore, rear] = [u - AXLE * s, u + MIDDLE * s];
    const wide = TYRE * Math.abs(c);
    Object.assign(this, { q, u, lo: Math.min(fore, rear) - wide, hi: Math.max(fore, rear) + wide, nose: q + HALF * c });
  }

  private watchLamp(side: Side | null): void {
    const { lamp, seconds, run } = this;
    if (lamp?.side === (side ?? undefined)) return;
    if (lamp) this.gone = { ...lamp, off: { seconds, run } };
    const { gone } = this;
    if (side && gone?.side === side && seconds - gone.off.seconds < FLICK) this.lamp = { side, seconds: gone.seconds, run: gone.run };
    else this.lamp = side && { side, seconds, run };
  }

  /** 막 갈라진 옆길로 돌고 있는지 */
  get slipping(): boolean {
    return this.track.slipping(this.middleOf(this.car));
  }

  /** 갈라진 지 얼마 안 되어 안내받은 옆길로 가는 중일 수 있는지. 두 길이 겹쳐 있어서 아직 큰길에 있는 것처럼 보인다. */
  get leaving(): boolean {
    const { way, since, plan } = this;
    return way !== null && since < BRANCH && !plan.passes(way.road.id);
  }

  /** 그쪽을 본 뒤 지난 시간(초). 보고 있으면 0 */
  sinceLook(side: Side): number {
    return this.seconds - this.looked[side];
  }

  /** 그만큼(초) 전에 달려온 거리와 빠르기 */
  ago(time: number): { run: number; v: number } {
    const { trail } = this;
    let i = trail.length - 1;
    while (i > 0 && trail[i].seconds > this.seconds - time) i--;
    return trail[i] ?? { run: this.run, v: this.v };
  }

  /** 내 앞길에 있는 가장 가까운 차나 사람. 45m 앞까지 살핀다. */
  get ahead(): Ahead | null {
    if (this.view === undefined) this.view = this.search();
    return this.view;
  }

  private search(): Ahead | null {
    const { way, car, around, front } = this;
    const [c, s] = [Math.cos(car.heading), Math.sin(car.heading)];
    let best: Ahead | null = null;
    const met = (gap: number, off: number, wide: number, speed: number, what: Ahead['what']) => {
      if (gap > -1.5 && gap < 45 && Math.abs(off) < BODY.side + wide && gap < (best?.gap ?? Infinity)) best = { gap, speed, what };
    };
    for (const other of around.cars) {
      const [dx, dy] = [other.x - front.x, other.y - front.y];
      if (Math.abs(dx) > 60 || Math.abs(dy) > 60 || Math.abs(other.z - car.z) > 2.5) continue;
      const { box } = other;
      // 같은 길 위의 차는 길을 따라 재고, 길이 끝난 곳 너머나 다른 길의 차는 내가 보는 쪽으로 곧게 잰다.
      const on = way?.at(box.x, box.y, box.z, 0);
      const spot = on && on.q > 0.01 && on.q < way!.road.length - 0.01 ? on : null;
      const turn = wrapAngle(box.heading - (spot ? way!.heading(spot.q) : car.heading));
      const [tc, ts] = [Math.cos(turn), Math.sin(turn)];
      const [f, r] = spot ? [spot.q - this.nose, spot.u - this.u] : [dx * c + dy * s, dx * s - dy * c];
      const middle = (box.front - box.back) / 2;
      const long = (box.front + box.back) / 2;
      met(f + middle * tc - long * Math.abs(tc) - box.side * Math.abs(ts), r - middle * ts, box.side * Math.abs(tc) + long * Math.abs(ts) + 0.15, other.speed * tc, 'car');
    }
    if (Math.abs(car.z) < 1) {
      for (const { x, y } of around.people) {
        const [dx, dy] = [x - front.x, y - front.y];
        if (Math.abs(dx) < 45 && Math.abs(dy) < 45) met(dx * c + dy * s - 0.25, dx * s - dy * c, 0.35, 0, 'person');
      }
    }
    return best;
  }
}
