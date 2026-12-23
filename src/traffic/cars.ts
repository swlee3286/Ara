/**
 * 다른 차. 차로를 따라 달리며 신호와 제한속도를 지키고 앞차와 간격을 둔다.
 *
 * 교차로에는 걸리는 차가 없고, 먼저 갈 차가 다가오지 않고, 빠져나갈 자리가 있을 때만 들어간다.
 * 그래서 서로 겹치지 않고, 꼬리를 물어 뒤엉키지도 않는다. 화면 코드를 쓰지 않아 자동 시험에서도 그대로 달린다.
 */
import type { Side } from '../car/car';
import { nearest, wrapAngle } from '../map/geom';
import type { RoadIndex } from '../map/roads';
import type { Pt3, Turn, TurnKind } from '../map/types';
import type { Box, Walls } from '../map/walls';
import { MAKES, pickMake, pickPaint, type Make } from './makes';
import { TIGHT, type LaneStrip, type Line, type Net, type Range, type Strip, type TurnStrip } from './strips';

/** 운전자 둘레 이만큼(m) 안에서 least대부터 most대까지 달린다. 막히지 않게 큰길의 차로 every미터에 한 대꼴로 맞춘다. */
export const CROWD = { reach: 300, least: 20, most: 45, every: 45 };
/** 이보다 멀어진 차는 치운다(m). */
const GONE = 330;
/** 새 차는 운전자에게서 이만큼 떨어진 곳에 나타난다(m). 훤히 보이는 곳이면 아주 멀어야 한다. */
const APPEAR = { hidden: 45, seen: 230, first: 26 };
/** 편하게 멈추는 세기와 가장 세게 멈추는 세기(m/s²) */
const BRAKE = { soft: 1.4, firm: 3, hard: 8 };
/** 정지선이나 기다리는 자리 앞에 남기는 거리(m) */
const SHY = 0.7;
/** 정지선에서 이만큼 멈춰 있어야 멈춘 것으로 친다(초). */
const HALT = 0.9;
/** 앞 범퍼가 정지선을 이만큼(m) 넘어야 지나간 것으로 친다. 선에 바짝 붙어 선 차가 적색에 그냥 가지 않게 한다. */
const PASSED = 0.25;
/** 앞 범퍼가 횡단보도를 이만큼까지(m) 밟고 서게 되었어도, 건너는 사람이 있으면 마저 보내고 간다. */
const OVER = 2;
/** 횡단보도를 막고 선 차가 있으면 사람들은 횡단보도 밖으로 이만큼(m) 나가 그 앞으로 돌아 건넌다. */
const AROUND = 3.5;
/**
 * 앞차 뒤에 멈출 때 남기는 거리(m). 운전자의 차가 까닭 없이 서면 비켜 갈 수 있게 더 떨어진다(parked).
 * 중앙선을 넘어 비켜 오는 차와 마주치면 그 차가 제 차로로 돌아갈 자리를 남긴다(facing).
 */
const KEEP = { car: 2.1, driver: 3, parked: 8, facing: 15 };
/** 운전자의 차가 가로질러 오면 이만큼(초) 앞을 내다본다. */
const FORESEE = 1.2;
/** 정지선이나 교차로가 이만큼(m) 남을 때까지 서지 않고 굴러온 운전자는, 언제든 속도를 surge(m/s)만큼 더 내며 들어설 수 있다고 본다. */
const READY = { near: 6, surge: 2 };
/** 운전자가 깜빡이를 켜고 옆 차로에서 이만큼(m) 앞에 있으면 자리를 내준다. */
const POLITE = 18;
/** 교차로 뒤 이만큼(m) 안에서는 차가 새로 나타나지 않는다. 교차로를 막 나온 차로 셈에 넣지 못하기 때문이다. */
const CLEAR = 32;
/** 차가 나타날 자리를 차로에서 이만큼마다 하나씩 잡는다(m). */
const SPACE = 14;
/** 교차로를 지나 설 때 꼬리 뒤에 남아야 하는 거리(m) */
const ROOMY = 1.2;
/** 교차로에서 오래 기다린 차에게는 이만큼(초)마다 먼저 갈 차례를 한 계단씩 올려 준다. */
const PATIENCE = 10;
/**
 * 줄곧 오는 차 때문에 신호 없는 교차로에 들어가지 못하면, 이만큼 기다린 뒤(초) 다른 차가 멈춰 먼저 보내 준다.
 * 다른 까닭으로도 못 가는 차를 다 같이 기다리지 않게, every초마다 last초 동안만 비켜 준다.
 */
const LET = { after: 12, every: 24, last: 10 };
/**
 * 서 있는 운전자의 차를 비켜 갈 때: 이만큼 서 있으면 세워 둔 것으로 본다(초), 가장 바짝 붙은 거리, 옆으로 띄우는 틈, 비켜 나가는 길이,
 * 지나간 뒤 앞에 남아 있어야 하는 길이(m), 비켜 가는 동안의 빠르기(m/s)
 */
const PASS = { rest: 2.5, near: 6, gap: 0.45, short: 7, long: 24, ahead: 14, pace: 6 };
/** 비켜 나가며 옆으로 밀려 나오는 꼬리와 옆 차로의 차 사이에 남기는 틈(m). 그 차가 그대로 지나갈 수 있어야 한다. */
const SWING = 0.35;
/** 운전자의 차와 맞닿을 듯 멈춰 서로 못 갈 때: 이만큼 기다렸다가(초) 이만큼까지 물러난다(m). 뒤에는 틈을 남긴다. */
const RETREAT = { wait: 4, most: 5, pace: 1.1, gap: 0.9 };
/** 앞길을 막은 것과 두는 틈(m). 서 있는 운전자의 차 때문에 wait초 동안 못 가면, 좁은 틈으로도 천천히 지나간다. 틈이 다시 넓어지고 last초 뒤에 평소대로 달린다. */
const GAP = { easy: 0.2, slim: 0.09, wait: 6, last: 2.5, pace: 1.4 };
/** 교차로에서 시간을 어림할 때: 남이 빨리 오면 이만큼, 내가 느리게 지나가면 이만큼 [속도를 올리는 세기(m/s²), 낼 수 있는 빠르기의 몫] */
const HASTY = [2.2, 1] as const;
const LAZY = [1.3, 0.85] as const;
/** 앞길을 이만큼은 미리 정해 둔다(m). */
const PLAN = 170;
/** 지나온 길은 이만큼 남겨 둔다(m). 교차로를 막 나온 차와 걸리는지 볼 때 쓴다. */
const WAKE = 34;

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));
/** a에서 b까지 부드럽게 0에서 1로 바뀌는 값 */
const ease = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 다른 차와 사람이 알아야 하는 운전자의 차 */
export interface Driver {
  readonly box: Box;
  readonly speed: number;
  readonly signal: Side | null;
  /** 시동을 끄거나 기어를 P에 두고 세워 둔 차인지. 신호를 기다리는 차와 달리 뒤차가 비켜 간다. */
  readonly idle: boolean;
}

/** 횡단보도를 건너는 사람들 */
export interface Walkers {
  /** 이 횡단보도에서 (x, y)를 지나려는 차가 사람을 기다려야 하는지 */
  crossing(zebra: number, x: number, y: number): boolean;
  /** 이 횡단보도를 건너는 사람이 차의 바로 앞 reach(m) 안에 있는지 */
  inFront(zebra: number, box: Box, reach: number): boolean;
}

/** 차가 지나는 길의 조각: 차로 하나, 교차로 안의 회전 하나, 지도 밖으로 이어진 길 */
interface Piece {
  strip: Strip;
  /** 이 조각이 시작하는 자리. 차가 달린 거리로 잰다. */
  from: number;
  lane: LaneStrip | null;
  turn: TurnStrip | null;
  /** 교차로에 들어갈 차례를 얻었는지 */
  claimed: boolean;
  /** 옆으로 넓게 쓸고 가므로 교차로를 혼자 써야 하는지 */
  alone: boolean;
}

const endOf = ({ from, strip }: Piece): number => from + strip.length;

/** 다른 차 한 대. 기준점은 뒷바퀴 축 가운데이다. */
export class Vehicle {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  pitch = 0;
  /** 앞바퀴가 꺾인 각도 */
  steer = 0;
  speed = 0;
  accel = 0;
  signal: Side | null = null;
  /** 뒷바퀴 축이 달린 거리(m) */
  s = 0;
  /** 멈춰 있은 시간(초) */
  still = 0;
  readonly chain: Piece[] = [];
  /** 황색에 멈추지 못해 그대로 지나가기로 한 정지선과, 멈췄다가 가기로 한 정지선의 자리 */
  through = -1;
  halted = -1;
  /** 길 가운데에서 비켜 달리는 구간. out에서 왼쪽으로 width만큼 비켜 나가 back에서 돌아온다. */
  swerve: { width: number; out: Range; back: Range } | null = null;
  /** 물러나야 하는 남은 거리(m) */
  back = 0;
  /** 서 있는 운전자의 차 옆을 좁은 틈으로 지나갈 남은 시간(초) */
  slim = 0;
  /** 주차장에 시동을 끄고 세워 둔 차인지 */
  parked = false;
  /** 오래 기다려서 다른 차가 먼저 보내 주어야 하는지 */
  asks = false;
  private readonly p: Pt3 = [0, 0, 0];
  private readonly q: Pt3 = [0, 0, 0];
  private readonly r: Pt3 = [0, 0, 0];

  constructor(
    readonly make: Make,
    readonly paint: string,
    /** 번호판에 쓸 번호 */
    readonly plate: number,
    /** 성격(0~1). 클수록 빨리 달리고 바짝 붙는다. */
    readonly temper: number,
  ) {}

  get size(): (typeof MAKES)[Make] {
    return MAKES[this.make];
  }

  get length(): number {
    return this.size.front + this.size.back;
  }

  /** 앞 범퍼와 뒤 범퍼의 자리 */
  get head(): number {
    return this.s + this.size.front;
  }

  get tail(): number {
    return this.s - this.size.back;
  }

  get box(): Box {
    const { x, y, z, heading } = this;
    const { front, back, side } = this.size;
    return { x, y, z, heading, front, back, side };
  }

  /** 길의 s 지점이 있는 조각 */
  private piece(s: number): Piece {
    const { chain } = this;
    let i = 0;
    while (i < chain.length - 1 && s > endOf(chain[i])) i++;
    return chain[i];
  }

  /** 길의 s 지점 */
  spot(s: number, out: Pt3): Pt3 {
    const { strip, from } = this.piece(s);
    return strip.spot(s - from, out);
  }

  /** 길의 s 지점에서 왼쪽으로 비켜 선 거리 */
  lean(s: number): number {
    if (!this.swerve) return 0;
    const { width, out, back } = this.swerve;
    return width * (ease(...out, s) - ease(...back, s));
  }

  /** 길의 s 지점에서 비켜 선 것까지 더한 자리 */
  place(s: number, out: Pt3): Pt3 {
    const side = this.lean(s);
    if (!side) return this.spot(s, out);
    const { r } = this;
    const { strip, from } = this.piece(s);
    strip.spot(s - from - 0.5, r);
    const [x, y] = r;
    strip.spot(s - from + 0.5, r);
    const [dx, dy] = [r[0] - x, r[1] - y];
    const way = Math.sqrt(dx * dx + dy * dy) || 1;
    strip.spot(s - from, out);
    out[0] -= (dy / way) * side;
    out[1] += (dx / way) * side;
    return out;
  }

  /** 길의 s 지점에서 낼 수 있는 빠르기 */
  pace(s: number): number {
    const { strip, from } = this.piece(s);
    return strip.pace(s - from);
  }

  /** 앞 범퍼가 길의 to에 닿기까지 걸리는 시간 어림(초). pull(m/s²)로 속도를 올리되, 자리마다 낼 수 있는 빠르기의 eager배를 넘지 않는다. */
  due(to: number, [pull, eager]: readonly [number, number]): number {
    const step = 2;
    let [v, time] = [this.speed, 0];
    for (let left = to - this.head, s = this.s + step; left > 0; left -= step, s += step) {
      const next = Math.min(Math.max(1, this.pace(s) * eager), Math.sqrt(v * v + 2 * pull * step));
      time += Math.min(step, left) / Math.max(0.5, (v + next) / 2);
      v = next;
    }
    return time;
  }

  /** 달린 거리에 맞춰 자리와 방향을 정한다. */
  settle(): void {
    const { p, q, s } = this;
    const { base } = this.size;
    this.place(s, p);
    this.place(s + base, q);
    [this.x, this.y, this.z] = p;
    this.heading = Math.atan2(q[1] - p[1], q[0] - p[0]);
    this.pitch = Math.atan2(q[2] - p[2], base);
    this.place(s + base + 1, p);
    this.steer = wrapAngle(Math.atan2(p[1] - q[1], p[0] - q[0]) - this.heading);
  }
}

/** 길 조각 위에 있는 차 */
interface On {
  car: Vehicle;
  piece: Piece;
}

/** 차로를 벗어나 다른 차의 길을 막을 수 있는 것: 운전자의 차, 비켜 가는 차 */
interface Loose {
  /** 운전자의 차면 null */
  car: Vehicle | null;
  box: Box;
  cos: number;
  sin: number;
  speed: number;
  /** 비켜 가면서 곧 지나갈 자리들 */
  next: Loose[];
}

const loosen = (car: Vehicle | null, box: Box, speed: number, next: Loose[] = []): Loose => ({ car, box, cos: Math.cos(box.heading), sin: Math.sin(box.heading), speed, next });

/** 앞길을 막고 있는 것 */
interface Block {
  gap: number;
  /** 나와 같은 쪽으로 가는 빠르기 */
  speed: number;
  /** 운전자의 차면 null */
  car: Vehicle | null;
  /** 앞에 남겨야 하는 거리 */
  keep: number;
}

/** 운전자의 차가 다가가거나 지나고 있는 교차로에서 할 수 있는 회전 */
interface Coming {
  junction: number;
  turns: Turn[];
  /** 차로 끝까지 남은 거리(m). 교차로에 들어가면 음수 */
  left: number;
  speed: number;
  /** 정지선 가까이까지 서지 않고 굴러왔는지 */
  ready: boolean;
}

/** 차로 조각과 회전 조각 */
const onLane = (lane: LaneStrip, from: number): Piece => ({ strip: lane.strip, from, lane, turn: null, claimed: false, alone: false });
const onTurn = (turn: TurnStrip, from: number, make: Make): Piece => ({ strip: turn.strip, from, lane: null, turn, claimed: false, alone: make === 'bus' && turn.strip.slowest < TIGHT });

const RANK: Record<string, number> = { secondary: 8, tertiary: 6, residential: 4, unclassified: 4 };

export class Cars {
  readonly list: Vehicle[] = [];
  /** 둘레에서 달리는 차의 수 */
  most = CROWD.most;
  /** 조각마다 그 위에 있는 차 */
  private readonly on = new Map<Strip, On[]>();
  /** 차로마다 거기서 나와 돌고 있거나 막 돌고 난 차 */
  private readonly leaving = new Map<number, On[]>();
  /** 교차로마다 들어갈 차례를 얻은 차와 아직 다가가는 차 */
  private readonly claims = new Map<number, On[]>();
  private readonly coming = new Map<number, On[]>();
  /** 운전자가 다가가거나 지나고 있는 교차로. 교차로 둘이 붙어 있으면 둘 다 들어 있다. */
  private mine: Coming[] = [];
  /** 차로를 벗어나 있을 수 있는 차. 맨 앞은 운전자의 차이다. */
  private loose: Loose[] = [];
  /** 잠시 뒤에 가 있을 곳까지 늘린 운전자의 차 */
  private soon!: Loose;
  /** 운전자의 차가 있는 차로와 그 안의 뒤 범퍼 자리 */
  private under: { lane: number; tail: number; speed: number } | null = null;
  /** 운전자가 깜빡이를 켜고 들어가려는 옆 차로 */
  private wanted = -1;
  /** 운전자의 차가 멈춰 있은 시간(초), 신호나 앞차를 기다리는 것인지, 까닭 없이 세워 둔 것인지 */
  private rest = 0;
  private queued = false;
  private parked = false;
  /** 바로 앞에 본 운전자의 차의 빠르기(m/s) */
  private pace = 0;
  private wait = 0;
  private spots: { lane: number; s: number; x: number; y: number; weight: number }[] = [];
  /** 둘레의 길에 이만큼까지 달릴 수 있다. */
  private room = 0;
  private middle = { x: Infinity, y: Infinity };

  constructor(
    private readonly net: Net,
    private readonly roads: RoadIndex,
    private readonly walls: Walls,
    private readonly random: () => number = Math.random,
  ) {}

  /** 운전자가 새 자리로 옮겨 가면 그 둘레를 차로 채운다. */
  reset(driver: Driver): void {
    this.list.length = 0;
    this.rest = 0;
    // 버스가 다닐 길은 미리 셈해 둔다. 달리다가 첫 버스가 나타날 때 셈하면 화면이 멈칫한다.
    void this.net.forBus;
    this.index();
    this.survey(driver.box);
    for (let i = 0; i < this.most * 6 && !this.full; i++) this.appear(driver, true);
  }

  /** 둘레가 이미 차로 찼는지 */
  private get full(): boolean {
    return this.list.length >= Math.min(this.most, Math.max(CROWD.least, this.room));
  }

  /** dt초 동안 달린다. time은 신호가 돌기 시작한 뒤 지난 시간(초) */
  advance(dt: number, time: number, driver: Driver, walkers: Walkers): void {
    this.refresh(dt, driver);
    this.index();
    this.rest = Math.abs(driver.speed) < 0.3 ? this.rest + dt : 0;
    this.watch(driver, time, dt);
    for (const car of this.list) car.accel = this.decide(car, time, walkers);
    for (const car of this.list) this.move(car, dt);
  }

  /** 네모난 차와 겹치는 차 */
  hit(box: Box): Vehicle | null {
    return touching(this.list, box);
  }

  /** 어느 조각에 어느 차가 있는지 적는다. */
  private index(): void {
    for (const map of [this.on, this.leaving, this.claims, this.coming]) map.clear();
    const put = <K>(map: Map<K, On[]>, key: K, item: On) => {
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    };
    for (const car of this.list) {
      let next = true;
      for (const [i, piece] of car.chain.entries()) {
        const { from, turn, claimed } = piece;
        const under = from < car.head && endOf(piece) > car.tail;
        if (under) put(this.on, piece.strip, { car, piece });
        if (!turn) continue;
        if (from < car.head && endOf(piece) + WAKE > car.tail) put(this.leaving, turn.turn.from, { car, piece });
        if (claimed) put(this.claims, turn.turn.junction, { car, piece });
        else if (next) {
          put(this.coming, turn.turn.junction, { car, piece });
          // 그다음 교차로까지 설 자리가 없으면 두 교차로를 한꺼번에 지나간다.
          next = this.berth(car, i) < car.length + ROOMY;
        }
      }
    }
  }

  /** 운전자가 어느 교차로로 가고 있는지, 차를 세워 두었는지 살핀다. */
  private watch({ box, speed, signal, idle }: Driver, time: number, dt: number): void {
    // 교차로 안에서는 도로 위의 자리를 알 수 없으므로 들어가던 때부터 달린 거리로 어림한다.
    const rolling = speed > 0.3;
    this.mine = this.mine.filter(({ left }) => left < READY.near && left > -45).map((it) => ({ ...it, left: it.left - speed * dt, speed: Math.max(1, speed), ready: rolling }));
    const own = loosen(null, box, speed);
    const quicker = dt > 0 ? clamp((speed - this.pace) / dt, 0, 3) : 0;
    this.pace = speed;
    this.soon = loosen(null, { ...box, front: box.front + Math.max(0, speed) * FORESEE + (quicker * FORESEE ** 2) / 2, back: box.back - Math.min(0, speed) * FORESEE }, speed);
    this.loose = [own, ...this.list.filter((car) => Math.abs(car.lean(car.head)) + Math.abs(car.lean(car.s)) > 0.2).map((car) => loosen(car, car.box, car.speed, car.still < HALT ? this.sweep(car) : []))];
    this.under = null;
    this.parked = this.queued = false;
    this.wanted = -1;
    const [x, y] = [box.x + own.cos * box.front, box.y + own.sin * box.front];
    const spot = this.roads.at(x, y, box.z);
    if (!spot) return;
    const { lanes } = this.net.map;
    let best = { d: 2.4, lane: -1, s: 0 };
    for (const id of this.lanesOf(spot.road.id)) {
      const { s, d } = nearest(lanes[id].pts, [x, y]);
      const { strip } = this.net.lane(id);
      strip.spot(s - 1, this.p);
      strip.spot(s + 1, this.q);
      if ((this.q[0] - this.p[0]) * own.cos + (this.q[1] - this.p[1]) * own.sin > 0 && d < best.d) best = { d, lane: id, s };
    }
    if (best.lane < 0) return;
    this.under = { lane: best.lane, tail: best.s - box.front - box.back, speed: Math.max(0, speed) };
    const { strip, end, lines } = this.net.lane(best.lane);
    if (signal && speed > 1) this.wanted = this.besides(best.lane).find((id) => lanes[id].index > lanes[best.lane].index === (signal === 'right')) ?? -1;
    const all = this.net.turnsAt[end.id].filter((t) => t.from === best.lane);
    // 교차로를 막 나왔으면 뒤 범퍼가 빠질 때까지는 그 교차로에도 있는 것으로 본다.
    if (best.s > box.front + box.back + 2) this.mine = this.mine.filter((it) => it.junction === end.id);
    const ready = rolling && Math.min(strip.length, ...lines.filter((l) => l.junction === end.id).map((l) => l.s)) - best.s < READY.near;
    if (speed >= 0.8 || ready) {
      const side = all.filter((t) => (signal === 'left' ? t.kind === 'left' || t.kind === 'uturn' : signal === 'right' ? t.kind === 'right' : t.kind === 'straight' || t.kind === 'merge'));
      this.mine = [...this.mine.filter((it) => it.junction !== end.id), { junction: end.id, turns: side.length ? side : all, left: strip.length - best.s, speed, ready }];
    }
    // 신호나 앞차 때문에 서 있는 것이면 뒤에서 기다린다.
    const kind = all.find((t) => t.kind === 'straight')?.kind ?? all[0]?.kind ?? 'straight';
    const waiting = lines.some((l) => l.s > best.s - 1 && l.s < best.s + 45 && l.ask && l.ask(l.junction < 0 ? 'straight' : kind, time) !== 'go');
    const queue = (this.on.get(strip) ?? []).some(({ car, piece }) => car.speed < 1 && car.tail - piece.from > best.s && car.tail - piece.from < best.s + 12);
    this.queued = !idle && (waiting || queue);
    this.parked = !this.queued && this.rest > PASS.rest;
  }

  /** 비켜 가는 차가 제 길이만큼 나아가는 동안 차지할 자리들 */
  private sweep(car: Vehicle): Loose[] {
    const { s } = car;
    const found: Loose[] = [];
    for (let d = 1.5; d < car.length; d += 1.5) {
      car.s = s + d;
      car.settle();
      found.push(loosen(car, car.box, car.speed));
    }
    car.s = s;
    car.settle();
    return found;
  }

  private readonly own = new Map<number, number[]>();
  private lanesOf(road: number): number[] {
    if (!this.own.size) for (const l of this.net.map.lanes) this.own.set(l.road, [...(this.own.get(l.road) ?? []), l.id]);
    return this.own.get(road) ?? [];
  }

  /** 지금 낼 가속도(m/s²) */
  private decide(car: Vehicle, time: number, walkers: Walkers): number {
    const { speed: v, head, chain, temper } = car;
    const eager = 0.84 + temper * 0.14;
    const { pull } = car.size;
    const goal = Math.max(0.5, Math.min(car.pace(car.s) * eager, car.swerve ? PASS.pace : Infinity, car.slim ? GAP.pace : Infinity));
    let a = v > goal ? -Math.min(2, (v - goal) / 0.8) : pull * (1 - (v / goal) ** 4);

    // 앞에 느리게 가야 하는 곳이 있으면 미리 줄인다.
    const sight = (v * v) / (2 * BRAKE.soft) + v + 12;
    for (let d = 1; d < sight; d += 2) {
      const slow = car.pace(car.s + 1 + d) * eager;
      if (slow < v) {
        const need = (v * v - slow * slow) / (2 * d);
        if (need > 1.1) a = Math.min(a, -need);
      }
    }

    // 앞차, 길을 막은 운전자의 차
    const follow = (gap: number, speed: number, keep: number) => {
      if (gap < 0.3) {
        a = Math.min(a, -BRAKE.hard);
        return;
      }
      const wish = keep + Math.max(0, v * (1.5 - temper * 0.4) + (v * (v - speed)) / (2 * Math.sqrt(pull * 2)));
      a = Math.min(a, pull * (1 - (v / goal) ** 4 - (wish / gap) ** 2));
    };
    const next = this.ahead(car, sight + 30);
    if (next) follow(next.gap, next.speed, KEEP.car);
    const look = Math.min(60, sight);
    let block = this.blocked(car, look);
    if (block && !block.car && this.parked && (!next || next.gap > block.gap) && this.evade(car, block.gap, time)) block = this.blocked(car, look);
    if (block && !block.car && (car.slim || (car.still > GAP.wait && this.rest > 3))) {
      const slim = this.blocked(car, look, GAP.slim);
      if (!slim || slim.gap > block.gap + 5) [car.slim, block] = [GAP.last, slim];
    }
    if (block) follow(block.gap, block.speed, block.keep);
    if (block && !block.car && !car.back && car.still > RETREAT.wait && this.rest > 3) {
      const facing = Math.cos(this.loose[0].box.heading - car.heading) < 0.5;
      if (facing ? block.gap < 2.5 : this.parked && block.gap < PASS.near) {
        const room = this.roomBehind(car, Math.min(RETREAT.most, KEEP.parked - block.gap));
        if (room >= 1.5) car.back = room;
      }
    }
    /** 앞에 밀려 있는 차의 꼬리가 있을 자리 */
    const tailOf = (it: { gap: number; speed: number } | null) => (it && it.speed < 2.5 ? head + it.gap + it.speed ** 2 / 5 : Infinity);
    const full = Math.min(tailOf(next), block && (block.car || !this.parked) ? tailOf(block) : Infinity);
    const mine = this.wanted >= 0 ? chain.find((piece) => piece.lane?.id === this.wanted && piece.from < head && endOf(piece) > head) : null;
    if (mine) {
      const gap = mine.from + this.under!.tail - head;
      // 이미 나란히 있으면 조금 늦추고, 앞에 있으면 앞차처럼 따라간다. 운전자가 더 느리면 내 뒤로 들어오게 먼저 지나간다.
      if (gap > (this.under!.speed < v - 1 ? -1.5 : -7) && gap < POLITE) a = Math.min(a, Math.max(-2, gap < 3 ? -2 : pull * (1 - ((5 + v) / gap) ** 2)));
    }

    const stop = (at: number) => {
      const room = at - head;
      if (room <= 0.02) a = Math.min(a, v > 0.05 ? -BRAKE.hard : 0);
      else {
        const need = (v * v) / (2 * room);
        if (need > BRAKE.soft) a = Math.min(a, -need * 1.02);
        else if (need > 0.8 || room < 0.4) a = Math.min(a, 0);
      }
    };
    // 이미 밟고 있거나 막 지난 횡단보도. 거의 들어서지 않았으면 건너는 사람을 다 보내고, 더 들어갔으면 바로 앞의 사람만 기다린다.
    let held = false;
    for (const { from, lane } of chain) {
      if (from > head) break;
      for (const { id, from: near, to } of lane?.zebras ?? []) {
        const edge = from + near;
        if (edge >= head || from + to + AROUND < head) continue;
        car.spot((edge + from + to) / 2, this.p);
        const early = head - edge + (v * v) / (2 * BRAKE.hard) < OVER;
        if (!(early ? walkers.crossing(id, this.p[0], this.p[1]) : walkers.inFront(id, car.box, 0.8 + v * 0.8))) continue;
        stop(head);
        held = true;
      }
    }
    car.asks = false;
    let i = chain.findIndex((piece) => endOf(piece) > head);
    for (; i >= 0 && i < chain.length && chain[i].from < head + sight; i++) {
      const { from, lane } = chain[i];
      if (!lane) {
        a = Math.min(a, this.joining(car, chain[i]));
        continue;
      }
      const turning = chain[i + 1]?.turn ? chain[i + 1] : null;
      const hold = turning ? this.net.hold(turning.turn!.turn) : -1;
      let gate = turning ? turning.from - Math.max(0, hold) : Infinity;
      let open = !held;
      for (const line of lane.lines) {
        const at = from + line.s;
        if (at + PASSED < head) continue;
        if (line.junction >= 0) gate = Math.min(gate, at);
        if (this.passes(car, line, at, line.junction >= 0 && turning ? turning.turn!.turn.kind : 'straight', time)) continue;
        stop(at - SHY);
        open = false;
      }
      for (const { id, from: near, to } of lane.zebras) {
        const edge = from + near;
        if (edge > head + sight) break;
        if (edge < head) continue;
        const line = lane.lines.find((l) => l.s <= near && near - l.s < 9);
        const before = line && from + line.s > head ? from + line.s : edge;
        // 지나가서 온전히 설 자리가 없으면 횡단보도 위에 걸쳐 서지 않고 앞에서 기다린다. 그러다 꼬리로 교차로를 막게 되면 그냥 지나간다.
        const fits = before - SHY - car.length > from - 1;
        const need = from + to + car.length + SHY;
        if (fits && edge < gate && gate < need) gate = before;
        car.spot((edge + from + to) / 2, this.p);
        if (!(fits && full < need) && !walkers.crossing(id, this.p[0], this.p[1])) continue;
        stop(Math.max(head, before - SHY));
        if (edge < gate + 9) open = false;
      }
      if (!turning) continue;
      const room = gate - head;
      const others = this.claims.get(turning.turn!.junction.id) ?? [];
      // 걸리는 길이 없으면 그냥 들어간다. 넓게 쓸고 도는 버스가 있거나 내가 그 버스이면 차례를 얻어야 한다.
      const free = hold < 0 && !turning.alone && !others.some((it) => it.car !== car && it.piece.alone && it.car.tail < endOf(it.piece)) && !this.waited(car, turning, room);
      if (free) turning.claimed = open;
      // 들어가려다가 신호가 바뀌거나, 사람이 나서거나, 아직 안에 남은 차가 있거나, 운전자의 차가 그 길로 오면 차례를 내놓는다.
      const late = (force: number) => room < (v * v) / (2 * force);
      if (turning.claimed && !free && ((!late(BRAKE.hard) && (!open || this.barred(car, i + 1))) || (!late(BRAKE.firm) && this.mindful(car, i + 1, time)))) turning.claimed = false;
      if (!turning.claimed && this.parked && car.still > 5 && turning.turn!.turn.to === this.under!.lane) this.reroute(car, i);
      if (!turning.claimed && open && room < (v * v) / (2 * BRAKE.soft) + v * 0.6 + 3 && this.mayEnter(car, i + 1, time)) this.claim(car, turning);
      if (!turning.claimed) stop(gate - SHY);
      if (turning.claimed || !open || room >= 3) continue;
      if (turning.alone) car.asks = !this.cutsAcross(car, turning.from, endOf(turning)) && this.roomAfter(car, i + 1, time, 0);
      // 신호를 받은 차는 녹색인 동안만 기다려 주면 되므로 줄곧 부탁한다.
      else if (car.still > LET.after) car.asks = lane.lines.some((l) => l.ask && l.junction === turning.turn!.turn.junction) || (car.still - LET.after) % LET.every < LET.last;
    }
    return clamp(a, -BRAKE.hard, pull);
  }

  /** 교차로를 혼자 써야 하는 차가 나보다 먼저 와서 기다리고 있고, 나는 아직 편하게 설 수 있는지 */
  private waited(car: Vehicle, { turn }: Piece, room: number): boolean {
    if (room < car.speed ** 2 / (2 * BRAKE.soft)) return false;
    return (this.coming.get(turn!.junction.id) ?? []).some(({ car: other, piece }) => other !== car && piece.alone && other.asks && other.still > car.still);
  }

  /** 다른 차로와 하나로 모이는 곳에서, 나보다 먼저 모일 차와 앞서 있거나 나란한 운전자의 뒤로 물러서는 가속도 */
  private joining(car: Vehicle, piece: Piece): number {
    const { turn } = piece.turn ?? {};
    if (!turn) return Infinity;
    const { speed: v } = car;
    const [left, soon] = [endOf(piece) - car.head, car.due(endOf(piece), HASTY)];
    let a = Infinity;
    /** 하나로 모이면 gap 앞에 서게 될 차를 따라간다. */
    const trail = (gap: number, speed: number) => {
      if (gap < 3) a = Math.min(a, speed > v + 1 ? 0 : -2);
      else a = Math.min(a, Math.max(-2, car.size.pull * (1 - ((4 + v + (v * (v - speed)) / 3.3) / gap) ** 2)));
    };
    for (const { car: other, piece: its } of this.claims.get(turn.junction) ?? []) {
      if (other === car || its.turn!.turn.to !== turn.to || its.turn!.turn.from === turn.from) continue;
      const gap = left - (endOf(its) - other.tail);
      const first = other.due(endOf(its), HASTY);
      if (gap < POLITE && (first < soon || (first === soon && other.plate < car.plate))) trail(gap, other.speed);
    }
    const me = this.behind(car) ? undefined : this.mine.find((it) => it.junction === turn.junction);
    const their = me?.turns.find((t) => t.to === turn.to && t.from !== turn.from);
    if (me && their) {
      const { front, back } = this.loose[0].box;
      const gap = left - (me.left + this.net.turn(their.id).strip.length) - front - back;
      if (gap > -7 && gap < POLITE) trail(gap, me.speed);
    }
    return a;
  }

  /** 다음에 갈 곳을 다른 쪽으로 바꾼다. */
  private reroute(car: Vehicle, i: number): void {
    const { chain } = car;
    const ways = this.waysOf(car, chain[i].lane!.id).filter((t) => t !== chain[i + 1].turn!.turn);
    if (!ways.length) return;
    chain.splice(i + 1, Infinity, onTurn(this.net.turn(this.choose(car, ways).id), endOf(chain[i]), car.make));
    this.plan(car);
  }

  private claim(car: Vehicle, piece: Piece): void {
    piece.claimed = true;
    const { junction } = piece.turn!.turn;
    const list = this.claims.get(junction);
    if (list) list.push({ car, piece });
    else this.claims.set(junction, [{ car, piece }]);
  }

  /** 정지선(at)을 지금 넘어도 되는지 */
  private passes(car: Vehicle, { ask, rule }: Line, at: number, kind: TurnKind, time: number): boolean {
    const say = ask ? ask(kind, time) : rule === 'stop' ? 'afterStop' : 'go';
    // 지나가기로 했더라도 그 앞에서 멈추게 되었으면 다시 신호를 기다린다.
    if (say === 'go' || (car.through === at && car.speed > 0.5)) return true;
    const room = at - car.head;
    if (say === 'yellow' && car.speed ** 2 / (2 * BRAKE.firm) > room) {
      car.through = at;
      return true;
    }
    if (say !== 'afterStop') return false;
    if (car.still > HALT && room < 2.6) car.halted = at;
    return car.halted === at;
  }

  /** 앞차까지의 거리와 앞차의 빠르기 */
  private ahead(car: Vehicle, reach: number): { gap: number; speed: number } | null {
    const { head } = car;
    let best = reach;
    let speed = -1;
    const see = (rear: number, other: Vehicle) => {
      // 나보다 앞 범퍼가 앞에 있는 차만 앞차이다.
      if (rear + other.length <= head || rear - head >= best) return;
      best = rear - head;
      speed = other.speed;
    };
    for (const { strip, from, turn } of car.chain) {
      if (from > head + best) break;
      for (const other of this.on.get(strip) ?? []) if (other.car !== car) see(from + other.car.tail - other.piece.from, other.car);
      if (!turn) continue;
      // 같은 차로에서 다른 쪽으로 도는 차도, 꼬리가 내 길을 벗어날 때까지는 앞차이다.
      for (const { car: other, piece } of this.leaving.get(turn.turn.from) ?? []) {
        if (other === car || piece.turn === turn) continue;
        const rear = other.tail - piece.from;
        const until = this.net.clash(piece.turn!.turn, turn.turn)?.[1];
        // 긴 버스는 도는 동안 옆을 쓸고 가므로 더 벗어날 때까지 기다린다.
        const long = car.make === 'bus' || other.make === 'bus' ? 4 : 0;
        if (until !== undefined && rear < until + long) see(from + rear, other);
      }
    }
    return speed < 0 ? null : { gap: best, speed };
  }

  /** 차로를 벗어난 차가 앞길을 막고 있으면 거기까지의 거리와, 그 차가 같은 쪽으로 가는 빠르기 */
  private blocked(car: Vehicle, reach: number, gap = GAP.easy): Block | null {
    // 비켜 가는 동안에는 마주 오는 차도 살핀다.
    const others = car.swerve ? [this.loose[0], ...this.list.map((other) => loosen(other, other.box, other.speed))] : this.loose;
    let best: Block | null = null;
    for (const it of others) {
      // 가로질러 오는 운전자의 차는 곧 갈 곳까지 본다.
      const loose = !it.car && Math.abs(Math.cos(it.box.heading - car.heading)) < 0.9 ? this.soon : it;
      const { car: other, box, cos, sin, speed, next } = loose;
      const [dx, dy] = [box.x - car.x, box.y - car.y];
      if (other === car || Math.hypot(dx, dy) > reach + 14) continue;
      const past = other && dx * Math.cos(car.heading) + dy * Math.sin(car.heading) < 0;
      if (past && !car.swerve) continue;
      const most = best?.gap ?? reach;
      let way = past ? null : this.meets(car, loose, car.head, car.head + most, gap);
      // 비켜 나가는 차는 꼬리가 반대쪽으로 밀려 나온다. 아직 그 꼬리보다 뒤에 있으면 곧 쓸고 갈 자리를 비워 둔다.
      if (dx * cos + dy * sin > car.size.front + box.back) for (const later of next) way = this.meets(car, later, car.head, way?.s ?? car.head + most, gap) ?? way;
      // 내가 비켜 나갈 때는 이미 옆에 있는 차가 지나갈 틈을 남긴다.
      if (!way && (!other || car.swerve) && Math.abs(box.z - car.z) < 2.5) {
        const side = this.flank(car, it.box, other ? SWING : 0);
        if (side < most) best = { gap: side, speed: 0, car: other, keep: KEEP.car };
      }
      if (!way) continue;
      const toward = way.dx * cos + way.dy * sin;
      best = { gap: Math.max(0, way.s - car.head - 0.2), speed: Math.max(0, speed * toward), car: other, keep: !other ? (this.queued ? KEEP.driver : KEEP.parked) : toward < -0.5 && other.swerve && !car.swerve ? KEEP.facing : KEEP.car };
    }
    return best;
  }

  /** 앞은 비었지만 길을 따라 더 가면 옆구리가 box에 margin보다 가까워지거나, 이미 그럴 때 더 파고들게 되는 데까지의 거리 */
  private flank(car: Vehicle, box: Box, margin: number): number {
    const now = between(car.box, box);
    if (now > 3) return Infinity;
    const { s } = car;
    let far = Infinity;
    for (let d = 0.3; d < car.length && far === Infinity; d += 0.4) {
      car.s = s + d;
      car.settle();
      if (between(car.box, box) < Math.min(margin, now - 0.02)) far = d - 0.3;
    }
    car.s = s;
    car.settle();
    return far;
  }

  /** 길의 from부터 to까지에서 양옆에 gap만큼 틈을 두고 지나갈 수 없는 첫 자리와 거기서 달리는 방향 */
  private meets(car: Vehicle, { box, cos, sin }: Loose, from: number, to: number, gap: number): { s: number; dx: number; dy: number } | null {
    const { p, q } = this;
    const wide = car.size.side + gap;
    car.place(from - 0.8, p);
    for (let s = from; s <= to; s += 0.8) {
      car.place(s, q);
      const [x, y] = [q[0] - p[0], q[1] - p[1]];
      const way = Math.sqrt(x * x + y * y) || 1;
      const [dx, dy] = [x / way, y / way];
      const same = Math.abs(dx * cos + dy * sin);
      const across = Math.abs(dx * sin - dy * cos);
      const [ox, oy] = [q[0] - box.x, q[1] - box.y];
      const f = ox * cos + oy * sin;
      const r = Math.abs(ox * sin - oy * cos);
      if (r < box.side + wide * same + 0.1 * across && f < box.front + wide * across + 0.1 && f > -box.back - wide * across - 0.1 && Math.abs(q[2] - box.z) < 2.5) return { s, dx, dy };
      [p[0], p[1]] = q;
    }
    return null;
  }

  /** 많아야 want미터까지, 뒤에 다른 차가 없어 물러날 수 있는 거리 */
  private roomBehind(car: Vehicle, want: number): number {
    const { s } = car;
    const { box: mine, cos, sin } = this.loose[0];
    // 운전자의 차가 옆이나 앞에 있으면 바짝 붙어 있어도 물러날수록 멀어진다.
    const middle = (mine.front - mine.back) / 2;
    const beside = (mine.x + cos * middle - car.x) * Math.cos(car.heading) + (mine.y + sin * middle - car.y) * Math.sin(car.heading) > -car.size.back;
    const others = this.list.filter((other) => other !== car).map((other) => other.box);
    let room = 0;
    for (let d = 0.5; d <= want; d += 0.5) {
      car.s = s - d;
      car.settle();
      const rear = { ...car.box, front: 0 };
      if (overlap(rear, mine, beside ? 0.1 : RETREAT.gap * 2) || others.some((other) => overlap(rear, other, RETREAT.gap * 2))) break;
      room = d;
    }
    car.s = s;
    car.settle();
    return room;
  }

  /** gap 앞에 서 있는 운전자의 차를 옆 차로로 옮기거나 중앙선 쪽으로 비켜 지나간다. 그럴 수 있으면 true */
  private evade(car: Vehicle, gap: number, time: number): boolean {
    if (car.swerve || car.speed > 9 || gap < PASS.near || gap > 30) return false;
    const { chain } = car;
    const i = chain.findIndex((piece) => piece.lane && piece.from < car.head + 1 && endOf(piece) > car.head + gap);
    if (i < 0) return false;
    const { box } = this.loose[0];
    const { strip, from, lane } = chain[i];
    // 내 길에서 본 운전자의 차: 어디서 어디까지이고 왼쪽으로 얼마나 나와 있는지
    const middle = nearest(lane!.lane.pts, [box.x + ((box.front - box.back) / 2) * this.loose[0].cos, box.y + ((box.front - box.back) / 2) * this.loose[0].sin]).s;
    strip.spot(middle - 0.5, this.p);
    strip.spot(middle + 0.5, this.q);
    const way = Math.atan2(this.q[1] - this.p[1], this.q[0] - this.p[0]);
    strip.spot(middle, this.p);
    const [c, s] = [Math.cos(way), Math.sin(way)];
    let [left, last] = [-Infinity, -Infinity];
    for (const f of [box.front, -box.back]) {
      for (const r of [box.side, -box.side]) {
        const [dx, dy] = [box.x + this.loose[0].cos * f + this.loose[0].sin * r - this.p[0], box.y + this.loose[0].sin * f - this.loose[0].cos * r - this.p[1]];
        last = Math.max(last, from + middle + dx * c + dy * s);
        left = Math.max(left, dy * c - dx * s);
      }
    }
    const width = left + car.size.side + PASS.gap;
    const gate = this.gateOf(car, i);
    const length = clamp(gap + 1.5, PASS.short, PASS.long);
    const start = Math.max(car.s + car.size.base, from + 0.5);
    const before = { chain: [...chain], swerve: car.swerve };
    const beside = width > 0.8 ? this.beside(lane!) : null;
    /** 비켜 나가는 길이와 옆으로 더 띄우는 거리. 굽은 길에서 모서리가 닿으면 다른 것을 해 본다. */
    let aim: (long: number, more: number) => Vehicle['swerve'];
    if (beside) {
      // 옆 차로로 옮긴다.
      if (gate < start + length + 1 || !this.vacant(car, beside)) return false;
      const here = clamp(car.s - from, 2, strip.length);
      strip.spot(here, this.p);
      const { s: at, d } = nearest(beside.lane.pts, [this.p[0], this.p[1]]);
      chain.splice(i, Infinity, onLane(beside, from + here - at));
      const edge = Math.max(from, chain[i].from);
      aim = (long) => ({ width: beside.lane.index < lane!.lane.index ? -d : d, out: [edge - 1e-3, edge], back: [start, start + long] });
    } else {
      if (width > 3.4 || (width > 0.8 && !this.clearAhead(car, lane!, from, last + 16))) return false;
      if (gate < last + PASS.ahead && !this.aloneThrough(car, i, time)) return false;
      aim = (long, more) => ({ width: width + more, out: [start, start + long], back: [last + 2, last + 14] });
    }
    for (const [long, more] of [[length, 0], [length * 0.75, 0], [length * 0.75, 0.35], [length * 0.6, 0.5]]) {
      car.swerve = aim(Math.max(5, long), more);
      if (this.grazes(car, last + 4)) continue;
      this.plan(car);
      return true;
    }
    chain.splice(0, Infinity, ...before.chain);
    car.swerve = before.swerve;
    return false;
  }

  /** 비켜 선 채로 지나게 되는 신호 없는 교차로를 혼자 쓸 수 있으면 차례를 얻는다. */
  private aloneThrough(car: Vehicle, i: number, time: number): boolean {
    const { chain } = car;
    const { from, lane } = chain[i];
    if (lane!.lines.some((l) => from + l.s > car.head)) return false;
    // 왼쪽으로 비켜 선 채 좌회전하면 모퉁이를 가로지르게 되므로 다른 쪽으로 간다.
    const way = this.net.exits[lane!.id].find((t) => t.kind !== 'left');
    if (!way) return false;
    if (chain[i + 1].turn?.turn.kind === 'left') {
      chain.splice(i + 1, Infinity, onTurn(this.net.turn(way.id), endOf(chain[i]), car.make));
      this.plan(car);
    }
    const turning = chain[i + 1];
    if (!turning.turn) return false;
    const { claimed, alone } = turning;
    Object.assign(turning, { claimed: false, alone: true });
    if (this.mayEnter(car, i + 1, time)) this.claim(car, turning);
    else Object.assign(turning, { claimed, alone });
    return turning.alone;
  }

  /** 차로 i에서 앞 범퍼가 넘으면 안 되는 첫 자리: 정지선이나 교차로 앞 */
  private gateOf({ chain, head }: Vehicle, i: number): number {
    const { from, lane, strip } = chain[i];
    const turn = chain[i + 1]?.turn?.turn;
    const lines = lane!.lines.map((l) => from + l.s).filter((at) => at > head);
    return Math.min(from + strip.length - (turn ? Math.max(0, this.net.hold(turn)) : 0), ...lines);
  }

  /** 지금부터 to까지 가는 동안 운전자의 차에 닿거나, 옆 차로에 나란히 있거나 곧 따라올 차와 너무 가까워지는지 */
  private grazes(car: Vehicle, to: number): boolean {
    const { s, x, y, z, heading, pitch, steer, size } = car;
    const [c, q] = [Math.cos(heading), Math.sin(heading)];
    const beside = this.list.flatMap((other) => {
      const [dx, dy] = [other.x - x, other.y - y];
      const [ahead, side] = [dx * c + dy * q, Math.abs(dx * q - dy * c)];
      const front = other.size.front + other.speed * 2.4;
      return other !== car && side > 2 && side < 6 && Math.abs(other.z - z) < 2.5 && ahead - other.size.back < size.front && ahead + front > -size.back ? [{ ...other.box, front }] : [];
    });
    let hit = false;
    for (car.s = s; car.s < to && !hit; car.s += 0.6) {
      car.settle();
      hit = overlap(car.box, this.loose[0].box, 0.15) || beside.some((other) => overlap(car.box, other, SWING));
    }
    Object.assign(car, { s, x, y, z, heading, pitch, steer });
    return hit;
  }

  /** 같은 쪽으로 가는 옆 차로. 왼쪽이 먼저이다. */
  private besides(id: number): number[] {
    const { lanes } = this.net.map;
    const { road, dir, index } = lanes[id];
    return this.lanesOf(road)
      .filter((other) => lanes[other].dir === dir && Math.abs(lanes[other].index - index) === 1)
      .sort((a, b) => lanes[a].index - lanes[b].index);
  }

  private beside({ id }: LaneStrip): LaneStrip | null {
    const near = this.besides(id).find((other) => this.net.open[other]);
    return near === undefined ? null : this.net.lane(near);
  }

  /** 옆 차로에 끼어들 자리가 있는지 */
  private vacant(car: Vehicle, { strip, lane }: LaneStrip): boolean {
    const at = nearest(lane.pts, [car.x, car.y]).s;
    const [tail, head] = [at - car.size.back, at + car.size.front];
    for (const { car: other, piece } of this.on.get(strip) ?? []) {
      const [back, front] = [other.tail - piece.from, other.head - piece.from];
      if (front > tail - 4 - other.speed * 2.4 && back < head + 12) return false;
    }
    // 뒤쪽 교차로에서 이 차로로 막 들어오려는 차
    return tail > 45 || ![...this.claims.values()].some((list) => list.some(({ piece }) => piece.turn!.turn.to === lane.id));
  }

  /** 중앙선을 넘어 to까지 갔다가 돌아올 동안 마주 오는 차가 없는지 */
  private clearAhead(car: Vehicle, { lane, strip }: LaneStrip, from: number, to: number): boolean {
    const { lanes } = this.net.map;
    const id = this.lanesOf(lane.road).find((l) => lanes[l].dir !== lane.dir && lanes[l].index === 0);
    if (id === undefined) return false;
    const other = this.net.lane(id).strip;
    /** 내 차로의 자리와 마주 보는 반대쪽 차로의 자리 */
    const facing = (s: number) => other.length * (1 - (s - from) / strip.length);
    const [near, far] = [facing(car.tail), facing(to)];
    // 오래 기다릴수록 짧은 틈에도 나선다. 마주 오던 차는 자리를 남기고 멈춰 준다.
    const haste = clamp(1 - (car.still - 15) / 60, 0.5, 1);
    if (far < 50 && [...this.claims.values()].some((list) => list.some(({ piece }) => piece.turn!.turn.to === id))) return false;
    return (this.on.get(other) ?? []).every(({ car: it, piece }) => it.tail - piece.from > near + 2 || it.head - piece.from < far - (25 + it.speed * 9) * haste);
  }

  /** 걸리는 곳에 이미 들어가 있는 차가, 내가 거기 닿을 때까지 빠져나가지 못할 것 같은지 */
  private barred(car: Vehicle, i: number): boolean {
    const piece = car.chain[i];
    const { turn, junction } = piece.turn!;
    return (this.claims.get(junction.id) ?? []).some(({ car: other, piece: its }) => {
      if (other === car || !its.claimed || its.turn!.turn.from === turn.from || other.head < its.from) return false;
      const range = this.share(other, its, piece);
      const left = range ? its.from + range[1] + 1 - other.tail : 0;
      if (left <= 0) return false;
      const mine = this.net.clash(turn, its.turn!.turn);
      return other.due(its.from + range![1] + 1 + other.length, LAZY) > car.due(piece.from + (mine?.[0] ?? 0), HASTY);
    });
  }

  /** 다른 차가 자기 길(its)에서 내 길(piece)과 걸리는 범위 */
  private share(other: Vehicle, its: Piece, piece: Piece): Range | null {
    return its.alone || piece.alone ? [0, its.strip.length + other.length] : this.net.clash(its.turn!.turn, piece.turn!.turn);
  }

  /** i번째 조각(회전)으로 들어가도 되는지 */
  private mayEnter(car: Vehicle, i: number, time: number, depth = 0): boolean {
    const piece = car.chain[i];
    const { turn, junction, strip } = piece.turn!;
    const { net } = this;
    const clear = (range: Range) => this.clearing(car, piece, range);
    // 먼저 차례를 얻은 차가 걸리는 곳을 다 지나갔거나, 내가 지나간 한참 뒤에야 오는지
    for (const { car: other, piece: its } of this.claims.get(junction.id) ?? []) {
      if (other === car || !its.claimed || its.turn!.turn.from === turn.from) continue;
      const range = this.share(other, its, piece);
      if (!range || other.tail > its.from + range[1]) continue;
      const own: Range | null = its.alone || piece.alone ? [0, strip.length] : net.clash(turn, its.turn!.turn);
      if (!own || other.due(its.from + range[0], HASTY) < clear(own) + 2) return false;
    }

    // 먼저 갈 차가 곧 닿는지
    if (this.waited(car, piece, Infinity)) return false;
    const mine = this.rank(car, i, time);
    for (const { car: other, piece: its } of this.coming.get(junction.id) ?? []) {
      if (other === car || its.turn!.turn.from === turn.from || (other.speed < 1 && !other.asks)) continue;
      const theirs = net.clash(its.turn!.turn, turn);
      const own = theirs && net.clash(turn, its.turn!.turn);
      if (own && other.asks && mine < 11 && other.still > car.still) return false;
      if (!own || other.speed < 1 || other.due(its.from + theirs[0], HASTY) > clear(own) + 1) continue;
      // 그사이 갈 쪽을 바꾼 차는 이 길로 오지 않는다. 그 앞의 교차로에서 신호에 멈출 차도 마찬가지이다.
      const at = other.chain.indexOf(its);
      const held = other.chain.findIndex((p) => p.turn && !p.claimed);
      if (at >= 0 && (held === at || this.order(other, held, time) > 1) && this.rank(other, at, time) > mine) return false;
    }
    if (this.mindful(car, i, time)) return false;
    if (this.cutsAcross(car, piece.from - 4, piece.from + strip.length + 3)) return false;

    if (junction.kind !== 'cross') return true;
    return this.roomAfter(car, i, time, depth);
  }

  /** 꼬리까지 회전 길(piece)의 range를 다 지나가는 데 걸리는 시간(초) */
  private clearing(car: Vehicle, piece: Piece, range: Range): number {
    return car.due(piece.from + range[1] + 1 + car.length, LAZY);
  }

  /** i번째 조각(회전)을 지나는 동안 운전자의 차가 그 길로 들어올 것 같은지 */
  private mindful(car: Vehicle, i: number, time: number): boolean {
    const { net } = this;
    const piece = car.chain[i];
    const { turn, junction } = piece.turn!;
    const me = this.mine.find((it) => it.junction === junction.id);
    if (!me || (this.behind(car) && me.turns.some((t) => t.from === turn.from))) return false;
    // 녹색이면 다른 길에서 오는 운전자는 멈춘다. 같은 길의 옆 차로는 나와 함께 녹색이다.
    const green = me.left >= 0 && this.rank(car, i, time) >= 11;
    const pace = me.speed + (me.ready ? READY.surge : 0);
    return me.turns.some((t) => {
      const theirs = t.from !== turn.from ? net.clash(t, turn) : null;
      const own = theirs && net.clash(turn, t);
      if (!own || (green && net.map.lanes[t.from].road !== net.map.lanes[turn.from].road)) return false;
      // 같은 차로로 들어가면 내가 속도를 낼 때까지 뒤에서 덮치지 않을 만큼 더 벌린다.
      const spare = t.to === turn.to ? 3.5 : 1.5;
      return me.left + theirs[1] + 5 > 0 && (me.left + theirs[0]) / pace < this.clearing(car, piece, own) + spare;
    });
  }

  /** 교차로에서 먼저 갈 차례. 클수록 먼저 가고, 오래 기다리면 조금씩 커진다. */
  private rank(car: Vehicle, i: number, time: number): number {
    const rank = this.order(car, i, time);
    return rank > 0 && rank < 10 ? Math.min(10, rank + car.still / PATIENCE) : rank;
  }

  private order(car: Vehicle, i: number, time: number): number {
    const { turn } = car.chain[i].turn!;
    const lane = car.chain[i - 1]?.lane;
    const line = lane?.lines.find((l) => l.junction === turn.junction);
    const say = line?.ask ? line.ask(turn.kind, time) : line?.rule === 'stop' ? 'afterStop' : null;
    if (say === 'go' || say === 'yellow') return turn.kind === 'right' ? 11 : 12;
    if (say) return say === 'stop' ? 0 : 1;
    const road = this.net.map.roads[this.net.map.lanes[turn.from].road];
    return RANK[road.cls] - (road.link ? 2 : 0) + (turn.kind === 'straight' ? 0.5 : turn.kind === 'right' ? 0.3 : 0);
  }

  /** 운전자의 차가 바로 내 뒤에서 따라오는지 */
  private behind(car: Vehicle): boolean {
    const { box } = this.loose[0];
    return (box.x - car.x) * Math.cos(car.heading) + (box.y - car.y) * Math.sin(car.heading) < 0;
  }

  /** 운전자의 차가 몇 초 안에 내 길의 [from, to]를 가로지르는지. 나란히 가는 것은 앞차로 보고 따라가면 된다. */
  private cutsAcross(car: Vehicle, from: number, to: number): boolean {
    const { box, speed } = this.loose[0];
    if (Math.hypot(box.x - car.x, box.y - car.y) > to - car.s + 40) return false;
    const [p, q] = [this.p, this.q];
    const middle = (box.front - box.back) / 2;
    for (let s = Math.max(from, car.head); s < to; s += 1.5) {
      car.spot(s, p);
      car.spot(s + 1, q);
      const way = Math.atan2(q[1] - p[1], q[0] - p[0]);
      if (Math.abs(Math.cos(way - box.heading)) > 0.82) continue;
      for (let t = 0; t <= (speed > 0.8 ? 3 : 0); t += 0.4) {
        const far = middle + speed * t;
        if (Math.hypot(p[0] - box.x - Math.cos(box.heading) * far, p[1] - box.y - Math.sin(box.heading) * far) < 2.6) return true;
      }
    }
    return false;
  }

  /** i번째 조각(회전)을 지난 차로에서 그다음 교차로나 신호 앞까지 설 수 있는 길이(m). 그 앞에서 걸릴 것이 없으면 끝이 없다. */
  private berth({ chain }: Vehicle, i: number): number {
    const lane = chain[i + 1]?.lane;
    if (!lane) return Infinity;
    const after = chain[i + 2]?.turn;
    const hold = after ? this.net.hold(after.turn) : -1;
    if (hold < 0 && !lane.lines.length) return Infinity;
    return Math.min(lane.strip.length - Math.max(0, hold), ...lane.lines.filter((l) => l.ask || l.rule === 'stop').map((l) => l.s)) - SHY;
  }

  /** 교차로를 지난 차로에 꼬리까지 들어갈 자리가 있는지. 차로가 짧으면 그다음 교차로에도 함께 들어갈 수 있어야 한다. */
  private roomAfter(car: Vehicle, i: number, time: number, depth: number): boolean {
    const { chain } = car;
    const need = car.length + ROOMY;
    const { turn, junction } = chain[i].turn!;
    const next = chain[i + 1];
    if (!next?.lane) return true;
    let taken = 0;
    for (const { car: other, piece } of this.claims.get(junction.id) ?? []) {
      // 같은 차로에서 내 뒤를 따라오는 차는 먼저 차례를 얻었더라도 나보다 뒤에 선다.
      if (piece.turn!.turn.from === turn.from && other.head - piece.from < car.head - chain[i].from) continue;
      if (other !== car && piece.claimed && piece.turn!.turn.to === turn.to && other.tail < endOf(piece)) taken += other.length + 2.4;
    }
    for (const { car: other, piece } of this.on.get(next.strip) ?? []) {
      // 앞차가 지금 멈추기 시작하면 설 자리
      if (other !== car && other.tail >= piece.from && other.tail - piece.from + other.speed ** 2 / 5 - 2 < need + taken) return false;
    }
    const { under } = this;
    if (under?.lane === next.lane.id && !this.behind(car) && under.tail + under.speed ** 2 / 5 - (this.parked ? KEEP.parked : KEEP.driver) < need + taken) return false;
    if (this.berth(car, i) >= need + taken) return true;
    const after = chain[i + 2];
    const { lines } = next.lane;
    const kind = after?.turn?.turn.kind ?? 'straight';
    if (taken || depth > 2 || !after?.turn) return !taken && !after?.turn;
    if (lines.some((l) => (l.ask ? l.ask(kind, time) !== 'go' : l.rule === 'stop'))) return false;
    if (!after.claimed && !this.mayEnter(car, i + 2, time, depth + 1)) return false;
    if (!after.claimed) this.claim(car, after);
    return true;
  }

  private move(car: Vehicle, dt: number): void {
    // 물러나는 사이에 뒤에 차가 와서 서면 그만둔다.
    if (car.back > 0 && this.roomBehind(car, 0.5) < 0.5) car.back = 0;
    if (car.back > 0) {
      const step = Math.min(car.back, RETREAT.pace * dt);
      car.back -= step;
      car.s -= step;
      car.speed = 0;
      car.settle();
      return;
    }
    const before = car.speed;
    car.speed = Math.max(0, before + car.accel * dt);
    // 아주 느리게 기어가지 않고 멈춘다.
    if (car.speed < 0.12 && car.accel <= 0.05) car.speed = 0;
    car.still = car.speed === 0 ? car.still + dt : 0;
    car.slim = Math.max(0, car.slim - dt);
    car.s += ((before + car.speed) / 2) * dt;
    if (car.swerve && car.s > car.swerve.back[1]) car.swerve = null;
    const { chain } = car;
    while (chain.length > 1 && endOf(chain[0]) < car.tail - WAKE) chain.shift();
    this.plan(car);
    car.settle();
    const turning = chain.find((p) => p.turn && endOf(p) > car.s + 1 && p.from < car.head + 32);
    const kind = turning?.turn!.turn.kind;
    const { swerve } = car;
    if (swerve) car.signal = (car.s + car.size.base < swerve.back[0]) === swerve.width > 0 ? 'left' : 'right';
    else car.signal = kind === 'left' || kind === 'right' ? kind : null;
  }

  /** 앞길을 정해 둔다. */
  private plan(car: Vehicle): void {
    const { chain } = car;
    const { net } = this;
    for (let last = chain[chain.length - 1]; endOf(last) < car.head + PLAN; last = chain[chain.length - 1]) {
      const from = endOf(last);
      if (last.turn) {
        chain.push(onLane(net.lane(last.turn.turn.to), from));
        continue;
      }
      if (!last.lane) return;
      const ways = this.waysOf(car, last.lane.id);
      if (!ways.length) {
        chain.push({ strip: net.outside(last.lane), from, lane: null, turn: null, claimed: false, alone: false });
        return;
      }
      chain.push(onTurn(net.turn(this.choose(car, ways).id), from, car.make));
    }
  }

  /** 차로에서 고를 수 있는 회전 */
  private waysOf({ make }: Vehicle, lane: number): readonly Turn[] {
    const { exits, forBus } = this.net;
    // 다른 차를 비켜 가느라 버스가 다니지 않는 차로로 들어섰으면 어디로든 나간다.
    return make === 'bus' && forBus.open[lane] ? forBus.ways[lane] : exits[lane];
  }

  /** 갈림길에서 갈 쪽. 큰길을 좋아하고, 버스는 좁은 모퉁이를 피한다. */
  private choose(car: Vehicle, ways: readonly Turn[]): Turn {
    const { roads, lanes } = this.net.map;
    const { net } = this;
    const big = car.make === 'bus';
    const tight = ({ id }: Turn) => net.turn(id).strip.slowest < TIGHT;
    const weights = ways.map((way) => {
      const road = roads[lanes[way.to].road];
      const size = { secondary: 3, tertiary: 2.4, residential: big ? 0.05 : 0.5, unclassified: big ? 0.05 : 0.5 }[road.cls];
      const after = net.exits[way.to];
      // 그 차로에서는 다음에 좁게 돌 수밖에 없는 길도 피한다.
      const poor = !big ? 1 : tight(way) ? 0.001 : after.length && after.every(tight) ? 0.01 : 1;
      return size * (way.kind === 'straight' || way.kind === 'merge' ? 2.2 : 1) * poor;
    });
    let left = this.random() * weights.reduce((sum, w) => sum + w, 0);
    return ways[Math.max(0, weights.findIndex((w) => (left -= w) <= 0))];
  }

  /** 멀어진 차를 치우고 모자란 만큼 새로 들인다. */
  private refresh(dt: number, driver: Driver): void {
    const { list } = this;
    const { x, y } = driver.box;
    for (let i = list.length - 1; i >= 0; i--) {
      const car = list[i];
      const last = car.chain[car.chain.length - 1];
      const over = !last.lane && !last.turn && car.head > endOf(last) - 2;
      if (over || Math.hypot(car.x - x, car.y - y) > GONE) list.splice(i, 1);
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.25;
    if (Math.hypot(x - this.middle.x, y - this.middle.y) > 40) this.survey(driver.box);
    if (this.full) return;
    this.index();
    this.appear(driver, false);
  }

  /** 차 한 대가 나타난다. first이면 아직 아무도 보지 않은 때이다. */
  private appear({ box }: Driver, first: boolean): boolean {
    const { spots, random, net } = this;
    if (!spots.length) return false;
    const [c, s] = [Math.cos(box.heading), Math.sin(box.heading)];
    for (let tries = 0; tries < 12; tries++) {
      const spot = spots[Math.floor(random() * spots.length)];
      const [dx, dy] = [spot.x - box.x, spot.y - box.y];
      const d = Math.hypot(dx, dy);
      // 앞쪽에 더 자주 나타난다.
      if (d > CROWD.reach || random() > spot.weight * (dx * c + dy * s > 0 ? 1 : 0.6)) continue;
      if (d < (first ? APPEAR.first : APPEAR.hidden)) continue;
      if (!first && d < APPEAR.seen && !this.walls.between([box.x, box.y], [spot.x, spot.y])) continue;
      const lane = net.lane(spot.lane);
      const make = pickMake(random, lane.road);
      if (make === 'bus' && !net.forBus.open[lane.id]) continue;
      const car = new Vehicle(make, pickPaint(random, make), Math.floor(random() * 1e6), random());
      car.chain.push(onLane(lane, 0));
      car.s = spot.s;
      this.plan(car);
      const room = this.gateOf(car, 0) - SHY - car.head;
      if (car.tail < 0.5 || room < 2 || !this.fits(car, lane) || car.chain.some((piece) => piece.alone)) continue;
      car.settle();
      // 바로 앞에 멈추거나 느리게 가야 할 곳이 있어도 편하게 줄일 수 있는 빠르기로 나타난다.
      const slow = Math.min(...[0, 6, 12, 18, 24].map((d) => car.pace(car.s + d)));
      car.speed = Math.min(slow * 0.8, Math.sqrt(2 * BRAKE.soft * room));
      this.list.push(car);
      this.index();
      return true;
    }
    return false;
  }

  /** 같은 차로의 다른 차와 넉넉히 떨어져 있고, 횡단보도나 정지선을 밟지 않는 자리인지 */
  private fits(car: Vehicle, { strip, lines, zebras }: LaneStrip): boolean {
    for (const { car: other, piece } of this.on.get(strip) ?? []) {
      const [tail, head] = [other.tail - piece.from, other.head - piece.from];
      if (head > car.tail - 12 - other.speed * 1.6 && tail < car.head + 14) return false;
    }
    return lines.every((l) => l.s < car.tail || l.s > car.head + 1) && zebras.every((z) => z.to < car.tail - 0.5 || z.from > car.head + 1);
  }

  /** 둘레의 차로에서 차가 나타날 만한 자리를 모으고, 몇 대나 달릴 만한지 어림한다. */
  private survey({ x, y }: Box): void {
    this.middle = { x, y };
    this.spots = [];
    let wide = 0;
    const p: Pt3 = [0, 0, 0];
    const { net } = this;
    for (const lane of net.map.lanes) {
      if (!net.open[lane.id]) continue;
      const [a, b] = [lane.pts[0], lane.pts[lane.pts.length - 1]];
      const reach = CROWD.reach + 45 + Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (Math.hypot(a[0] - x, a[1] - y) > reach) continue;
      const { strip, road } = net.lane(lane.id);
      const weight = { secondary: 1, tertiary: 0.7, residential: 0.16, unclassified: 0.16 }[road.cls];
      const { kind } = net.map.junctions[lane.dir === 1 ? road.from : road.to];
      for (let s = kind === 'cross' || kind === 'merge' ? CLEAR + 5 : 8; s < strip.length - 6; s += SPACE) {
        strip.spot(s, p);
        const d = Math.hypot(p[0] - x, p[1] - y);
        if (d < CROWD.reach + 45) this.spots.push({ lane: lane.id, s, x: p[0], y: p[1], weight });
        if (d < CROWD.reach) wide += SPACE * weight;
      }
    }
    this.room = wide / CROWD.every;
  }

  private readonly p: Pt3 = [0, 0, 0];
  private readonly q: Pt3 = [0, 0, 0];
}

/** 두 네모 사이의 틈(m). 겹치면 0보다 작다. */
export function between(a: Box, b: Box): number {
  const shape = ({ x, y, heading, front, back, side }: Box) => {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const middle = (front - back) / 2;
    return { x: x + c * middle, y: y + s * middle, c, s, long: (front + back) / 2, wide: side };
  };
  const [p, q] = [shape(a), shape(b)];
  const [dx, dy] = [q.x - p.x, q.y - p.y];
  const [same, across] = [Math.abs(p.c * q.c + p.s * q.s), Math.abs(p.c * q.s - p.s * q.c)];
  return Math.max(
    Math.abs(dx * p.c + dy * p.s) - p.long - q.long * same - q.wide * across,
    Math.abs(dy * p.c - dx * p.s) - p.wide - q.long * across - q.wide * same,
    Math.abs(dx * q.c + dy * q.s) - q.long - p.long * same - p.wide * across,
    Math.abs(dy * q.c - dx * q.s) - q.wide - p.long * across - p.wide * same,
  );
}

/** 두 네모가 겹치거나 margin보다 가까운지 */
export const overlap = (a: Box, b: Box, margin = 0): boolean => between(a, b) < margin;

/** 네모에 닿는 차 한 대 */
export const touching = (cars: readonly Vehicle[], box: Box): Vehicle | null =>
  cars.find((car) => Math.abs(car.x - box.x) < 16 && Math.abs(car.y - box.y) < 16 && Math.abs(car.z - box.z) < 2.5 && overlap(car.box, box)) ?? null;
