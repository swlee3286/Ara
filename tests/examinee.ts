/**
 * 판정 시험에 쓰는 운전자. 정한 선을 정한 빠르기로 그대로 따라가고, 신호와 고개와 방향지시등은 시키는 대로만 쓴다.
 * 바르게도 틀리게도 운전할 수 있다.
 */
import { BODY, Car, type Bump, type Side } from '../src/car/car';
import { bezier, dist } from '../src/map/geom';
import { RoadIndex } from '../src/map/roads';
import type { MapData, Pt, Pt3, TurnKind } from '../src/map/types';
import type { Box } from '../src/map/walls';
import { Judge } from '../src/scoring/judge';
import type { Around } from '../src/scoring/moment';
import { Ways } from '../src/scoring/ways';
import { planSignals, type Say } from '../src/traffic/signals';

const STEP = 0.05;
/** 빠르기를 바꾸는 세기(m/s²) */
const PULL = 2;
const FLAT = { height: () => 0, blocked: () => null };

/** 서 있거나 heading 쪽으로 곧게 달리는 다른 차 */
export interface Other {
  x: number;
  y: number;
  heading: number;
  speed: number;
}

/** 횡단보도를 건너는 사람. (x, y)를 지나기까지 남은 거리와 그렇게 가까워진 뒤 지난 시간, 멈춰 서 있는지 */
export interface Walker {
  zebra: number;
  gap: (x: number, y: number) => number;
  since: number;
  still?: boolean;
}

type Act = [at: number, act: () => void];

/** 두 점을 부드럽게 잇는 선. 들어갈 때와 나올 때의 방향(도)을 준다. */
export function curve(a: Pt, inward: number, b: Pt, outward: number, reach = 0.45): Pt[] {
  const far = dist(a, b) * reach;
  const [p, q] = [inward, outward].map((deg) => (deg * Math.PI) / 180);
  return bezier([...a, 0] as Pt3, [a[0] + Math.cos(p) * far, a[1] + Math.sin(p) * far, b[0] - Math.cos(q) * far, b[1] - Math.sin(q) * far], [...b, 0] as Pt3, 40).map(([x, y]): Pt => [x, y]);
}

export class Examinee {
  readonly car = new Car(FLAT);
  readonly ways: Ways;
  readonly judge: Judge;
  look: Side | null = null;
  clock = 0;
  others: Other[] = [];
  walkers: Walker[] = [];
  walls: Box[] = [];
  plan = { arrived: false, left: 1000, back: false, kinds: {} as Record<number, TurnKind> };
  private bump: Bump | null = null;

  constructor(map: MapData) {
    this.ways = new Ways(new RoadIndex(map), planSignals(map));
    const { others, walkers } = { others: () => this.others, walkers: () => this.walkers };
    const around: Around = {
      get cars() {
        return others().map((o) => ({ ...o, z: 0, box: { ...o, z: 0, ...BODY } }));
      },
      people: [],
      passing: (zebra, x, y) => walkers().filter((w) => w.zebra === zebra).map(({ gap, since, still = false }) => ({ gap: gap(x, y), since, still })),
      wall: ({ x, y }) => this.walls.some((w) => Math.abs(w.x - x) < w.front && Math.abs(w.y - y) < w.side),
    };
    this.judge = new Judge(this.ways, around);
  }

  /** 적힌 감점과 실격의 이름표 */
  get marks(): string[] {
    return this.judge.notes.map((n) => n.id);
  }

  /** 뒷바퀴 축을 p에 두고 세워 놓는다. 방향은 도 */
  at([x, y]: Pt, heading: number): this {
    this.car.place({ x, y, z: 0, heading: (heading * Math.PI) / 180 });
    this.judge.place(this.car);
    return this;
  }

  /** 바르게 출발할 준비를 한다. 빠뜨릴 것을 적으면 그것만 하지 않는다. */
  ready(...skip: ('belt' | 'left' | 'right' | 'signal' | 'parking')[]): this {
    const { car } = this;
    const doing = (what: (typeof skip)[number]) => !skip.includes(what);
    car.belt = doing('belt');
    car.engine = true;
    car.gear = 'D';
    this.wait(0.2);
    if (doing('left')) this.glance('left');
    if (doing('right')) this.glance('right');
    if (doing('signal')) car.signal = 'left';
    if (doing('parking')) car.parking = false;
    return this.wait(0.2);
  }

  /** 준비를 마치고 출발해서 방향지시등까지 끈 것으로 친다. */
  off(p: Pt, heading: number): this {
    this.at(p, heading).ready();
    this.go([p, [p[0] + Math.cos(this.car.heading) * 25, p[1] + Math.sin(this.car.heading) * 25]], 30, [[15, () => (this.car.signal = null)]]);
    return this;
  }

  /** 잠깐 그쪽을 본다. */
  glance(side: Side): this {
    this.look = side;
    this.wait(0.3);
    this.look = null;
    return this;
  }

  /** seconds초 동안 그대로 둔다. */
  wait(seconds: number, each: () => void = () => {}): this {
    for (let t = 0; t < seconds - 1e-6; t += STEP) {
      each();
      this.tick();
    }
    return this;
  }

  /** 부딪힌다. */
  hit(what: Bump['what']): this {
    this.bump = { what, speed: this.car.speed };
    this.car.speed = 0;
    return this.wait(STEP);
  }

  /** path를 따라 kmh로 달린다. acts는 달린 거리마다 할 일, end는 끝에서의 빠르기(km/h) */
  go(path: Pt[], kmh: number, acts: Act[] = [], end = kmh): this {
    const { car } = this;
    const left = [...acts].sort((a, b) => a[0] - b[0]);
    const lengths = [0];
    for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + dist(path[i - 1], path[i]));
    const total = lengths.at(-1)!;
    let i = 1;
    for (let s = 0; ; ) {
      while (left.length && left[0][0] <= s) left.shift()![1]();
      while (i < path.length - 1 && lengths[i] <= s) i++;
      const [a, b] = [path[i - 1], path[i]];
      const t = Math.min(1, (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1]));
      Object.assign(car, { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      if (s >= total) break;
      const goal = Math.min(kmh / 3.6, Math.sqrt((end / 3.6) ** 2 + 2 * PULL * Math.max(0, total - s)));
      car.speed += Math.min(PULL * STEP, Math.max(-(PULL + 0.4) * STEP, goal - car.speed));
      if (end === 0 && total - s < 0.05) car.speed = 0;
      this.tick();
      if (car.speed === 0) break;
      s += car.speed * STEP;
    }
    return this;
  }

  /** path의 끝에 멈춘다. */
  stop(path: Pt[], kmh: number, acts: Act[] = []): this {
    this.go(path, kmh, acts, 0);
    this.car.speed = 0;
    return this.wait(STEP);
  }

  private tick(): void {
    for (const o of this.others) Object.assign(o, { x: o.x + Math.cos(o.heading) * o.speed * STEP, y: o.y + Math.sin(o.heading) * o.speed * STEP });
    this.clock += STEP;
    const { car, look, bump, clock, plan } = this;
    this.judge.watch({ car, looks: look ? [look] : [], bump, clock, plan: { ...plan, kindAt: (junction) => plan.kinds[junction] ?? null, passes: () => true } }, STEP);
    this.bump = null;
  }

  /** 이 길의 n번째 정지선에서 그쪽 신호가 say로 바뀌는 때(초) */
  when(road: number, dir: 1 | -1, kind: TurnKind, say: Say, n = 0): number {
    const ask = this.ways.of(road, dir).stops[n].ask!;
    for (let t = 200; t < 500; t += 0.05) if (ask(kind, t) === say && ask(kind, t - 0.05) !== say) return t;
    throw new Error(`${kind} 신호가 ${say}이(가) 되는 때가 없다`);
  }
}
