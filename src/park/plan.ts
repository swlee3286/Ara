/**
 * 지금 자리에서 칸에 들어가는 길 찾기.
 *
 * 키보드로는 핸들을 끝까지 돌리거나 놓을 수만 있다. 그래서 곧게 가는 토막과 끝까지 꺾고 도는 토막만 이어 붙인다.
 * 앞의 몇 토막은 하나씩 해 보고, 칸으로 들어가는 마지막 부분은 식으로 한 번에 푼다.
 */
import { TIGHT_TURN } from '../car/car';
import { follow, ROUND, type Leg, type Room, type Spot, type Wheel } from './path';

/**
 * 마지막에 들어가는 방법. swing: 바로 돌아서 들어간다, wait: 곧게 조금 가다가 돌아서 들어간다, slide: 비스듬히 들어가 나란히 세운다.
 * bend는 나란히 세울 때 가장 크게 비스듬해지는 각도(라디안). 0이면 가운데 곧은 토막이 없게 맞춘다.
 */
interface Entry {
  kind: 'swing' | 'wait' | 'slide';
  bend: number;
}

export interface Plan {
  legs: Leg[];
  /** 걸리는 시간을 어림한 값(초). 옆에 바짝 붙거나 칸에서 치우치면 늘어난다. */
  cost: number;
  /** 가는 동안 가장 가까운 것과의 거리(m) */
  gap: number;
  /** 앞쪽 토막과 들어가는 방법. 조금 움직인 뒤에 이어서 고칠 때 쓴다. */
  lead: Leg[];
  entry: Entry;
}

/** 지금 기어와 핸들. 같은 것을 이어서 하면 시간이 덜 든다. still은 멈춰 있는지 */
export interface Hands {
  gear: Leg['gear'] | 0;
  wheel: Wheel;
  still?: boolean;
}

/** 한 번에 하는 일에 걸리는 시간(초): 1m 가기, 기어 바꾸기, 멈춰서 핸들 돌리기, 굴러가며 핸들 놓기, 멈춰 있다가 같은 기어로 조금 더 가기 */
const TIME = { meter: 0.8, gear: 5, turn: 2.5, release: 0.5, again: 1.6 };
/** 이보다 가까이 지나가면 붙은 만큼 값을 매긴다(m, m마다 초). */
const CLOSE = { from: 0.4, weight: 12 };
/**
 * 이보다 가까이는 지나가지 않는다(m). 이미 더 가까이 있으면 지금보다 slack만큼 더 붙는 데까지 봐준다.
 * 하던 길은 조금 어긋나도 keep까지는 이어 간다. 새로 찾을 때와 똑같이 따지면 겨우 지나가는 자리에서 가라, 멈추라를 되풀이한다.
 */
const MARGIN = { most: 0.2, keep: 0.12, slack: 0.03 };
/**
 * 다 들어왔을 때 옆으로 치우쳐도 되는 거리(m). 곧게 들어갈 길이 남아 있으면 가면서 바로잡을 수 있어 m마다 more씩, most까지 봐준다.
 * weight는 치우친 만큼 매기는 값. 나란히 세우는 칸은 폭이 좁아 더 꼼꼼히 맞춘다.
 */
const GOOD = { side: 0.2, more: 0.04, most: 0.3, weight: { reverse: 45, parallel: 140 } };
/** 길을 정할 때 세울 자리보다 이만큼(m) 앞이나 뒤에 서도 된다. */
const ALONG = { reverse: { short: 0.14, over: 0.1 }, parallel: { short: 0.8, over: 0.2 } };
/** 나란히 세울 때 다 돌고 나서 곧게 물러날 길이(m)와 그 가장 짧은 값. 이동안 자세를 바로잡는다. */
const SETTLE = { wish: 0.5, least: 0.36 };
/** 이보다 짧은 토막은 하지 않는다(m). 사람이 맞춰 하기 어렵다. */
const SHORT = 0.25;
/** 길을 따라 살피는 간격(m) */
const PACE = 0.22;
/** 비스듬한 정도를 바꿔 가며 해 보는 각도 */
const BENDS = [28, 34, 40, 46, 52, 58].map((deg) => (deg * Math.PI) / 180);
const WHEELS: readonly Wheel[] = [0, 1, -1];

/** 곧게 들어갈 길이 rest만큼 남았을 때 옆으로 치우쳐도 되는 거리(m) */
const slack = (rest: number): number => Math.min(GOOD.most, GOOD.side + Math.max(0, rest) * GOOD.more);

/** 칸 안으로 뒤로 들어가는 토막들. 들어갈 수 없으면 null */
function enter({ u, v, turn }: Spot, { kind, bend: wish }: Entry, { short, over }: { short: number; over: number }): Leg[] | null {
  const legs: Leg[] = [];
  const back = (wheel: Wheel, length: number) => {
    if (length > 0.02) legs.push({ gear: -1, wheel, length });
  };
  if (kind !== 'slide') {
    // 칸과 나란해질 때까지 돌고 곧게 들어간다.
    if (Math.abs(turn) > 2.6) return null;
    const side = turn > 0 ? 1 : -1;
    const sin = Math.sin(turn);
    // 지금 바로 돌기 시작하면 옆으로 치우치는 거리
    const left = v - side * (1 - Math.cos(turn)) * ROUND;
    const first = kind === 'wait' ? left / sin : 0;
    if (first < 0 || first > 12) return null;
    const rest = u - Math.abs(sin) * ROUND - first * Math.cos(turn);
    if (rest < -over || Math.abs(left - first * sin) > slack(rest)) return null;
    back(0, first);
    back(side, Math.abs(turn) * ROUND);
    back(0, rest);
    return legs;
  }
  // 나란히 세우기: 한쪽으로 끝까지 꺾어 비스듬히 들어가다가 반대로 꺾어 나란해지고, 곧게 조금 물러난다.
  if (u < short) return null;
  const side = v > 0 ? 1 : -1;
  const lean = turn * side;
  const bend = wish || Math.acos(Math.min(1, (Math.cos(lean) + 1 - Math.abs(v) / ROUND) / 2));
  if (Math.abs(lean) > 0.6 || lean > bend || bend > 1.1) return null;
  const [sin, cos] = [Math.sin(bend), Math.cos(bend)];
  const across = Math.abs(v) - (Math.cos(lean) + 1 - 2 * cos) * ROUND;
  const ahead = u - SETTLE.wish - (2 * sin - Math.sin(lean)) * ROUND;
  // first만큼 곧게, 그다음 middle만큼 비스듬히 곧게 간다.
  let first = 0;
  let middle = across / sin;
  for (let i = 0; i < 3; i++) {
    first = Math.max(0, (ahead - middle * cos) / Math.cos(lean));
    middle = (across - first * Math.sin(lean)) / sin;
  }
  if (middle < -0.05 || (middle > 0.05 && middle < SHORT)) return null;
  const rest = SETTLE.wish + ahead - middle * cos - first * Math.cos(lean);
  if (rest < SETTLE.least) return null;
  back(0, first);
  back(-side as Wheel, (bend - lean) * ROUND);
  back(0, middle);
  back(side, bend * ROUND);
  back(0, rest);
  return legs;
}

/** 토막 하나를 하는 데 걸리는 시간(초). rolling은 앞 토막에 이어서 굴러가며 하는지 */
function effort({ gear, wheel, length }: Leg, now: Hands, rolling: boolean): number {
  const change = gear !== now.gear;
  const turn = wheel !== now.wheel;
  // 핸들을 끝까지 돌릴 때는 멈춰야 하고, 놓을 때는 굴러가면서 놓는다.
  const halt = change || now.still || (turn && wheel !== 0);
  return length * TIME.meter + (change ? TIME.gear : halt ? TIME.again : 0) + (!turn ? 0 : wheel || !rolling ? TIME.turn : TIME.release);
}

export class Planner {
  /** 세울 자리보다 앞이나 뒤에 서도 되는 거리 */
  private readonly along: { short: number; over: number };
  private readonly entries: Entry[];
  private readonly weight: number;
  /** 이보다 가까이 지나가지 않는다. */
  private margin = 0;

  constructor(private readonly room: Room) {
    const parallel = room.bay.kind === 'parallel';
    this.along = ALONG[room.bay.kind];
    this.weight = GOOD.weight[room.bay.kind];
    this.entries = [{ kind: 'swing', bend: 0 }, { kind: 'wait', bend: 0 }, ...(parallel ? [0, ...BENDS].map((bend): Entry => ({ kind: 'slide', bend })) : [])];
  }

  /** 처음부터 다시 찾는다. */
  find(spot: Spot, hands: Hands): Plan | null {
    this.margin = this.allow(MARGIN.most, spot);
    const search = new Search(this, spot, hands);
    search.leads(1, 0.3);
    if (!search.best) search.wander();
    return search.best && this.polish(search.best, spot, hands);
  }

  /** 하던 것을 이어서 한다. 지금 자리에 맞게 길이만 고치고, 더는 맞지 않으면 null */
  keep({ lead, entry }: Plan, spot: Spot, hands: Hands): Plan | null {
    this.margin = this.allow(MARGIN.keep, spot);
    const now = this.measure(lead, entry, spot, hands);
    if (!now) return null;
    // 다듬느라 더 바짝 붙지는 않는다.
    this.margin = Math.min(MARGIN.most, now.gap);
    return this.polish(now, spot, hands);
  }

  /** 이 자리에서 움직일 때 가장 가까이 지나가도 되는 거리(m) */
  private allow(most: number, spot: Spot): number {
    return Math.min(most, this.room.gap(spot, 1) - MARGIN.slack);
  }

  /** 앞쪽 토막과 들어가는 방법을 이어 값을 매긴다. 부딪히거나 들어갈 수 없거나 most보다 비싸면 null */
  measure(lead: Leg[], entry: Entry, spot: Spot, hands: Hands, most = Infinity): Plan | null {
    let at = spot;
    for (const leg of lead) at = follow(at, leg, leg.length);
    const rest = enter(at, entry, this.along);
    if (!rest) return null;
    const legs = [...lead.filter(({ length }) => length > 0.02), ...rest];
    let [cost, now, end] = [0, hands, spot];
    for (const [i, leg] of legs.entries()) {
      cost += effort(leg, now, i > 0);
      // 하던 것을 마저 하는 토막은 짧아도 된다.
      if (leg.length < SHORT && (i || now.still || leg.gear !== now.gear || leg.wheel !== now.wheel)) cost += (SHORT - leg.length) * 6;
      now = leg;
      end = follow(end, leg, leg.length);
    }
    cost += this.weight * end.v ** 2;
    if (cost >= most) return null;
    const gap = this.nearest(legs, spot);
    if (gap < this.margin) return null;
    cost += Math.max(0, CLOSE.from - gap) * CLOSE.weight;
    return cost < most ? { legs, cost, gap, lead, entry } : null;
  }

  /** 길을 따라가는 동안 가장 가까운 것과의 거리 */
  private nearest(legs: readonly Leg[], spot: Spot): number {
    let least = CLOSE.from;
    let at = spot;
    for (const leg of legs) {
      const steps = Math.max(1, Math.ceil(leg.length / PACE));
      for (let i = 1; i <= steps; i++) {
        least = Math.min(least, this.room.gap(follow(at, leg, (leg.length * i) / steps), least));
        if (least < this.margin) return least;
      }
      at = follow(at, leg, leg.length);
    }
    return least;
  }

  /** 앞쪽 토막의 길이와 비스듬한 정도를 조금씩 바꿔 가장 나은 것을 찾는다. */
  private polish(plan: Plan, spot: Spot, hands: Hands): Plan {
    let best = plan;
    for (let step = 0.16; step > 0.015; step /= 2) {
      for (let moved = true, tries = 0; moved && tries < 4; tries++) {
        moved = false;
        for (let i = 0; i <= best.lead.length; i++) {
          if (i === best.lead.length && !best.entry.bend) continue;
          for (const by of [step, -step]) {
            const lead = best.lead.map((leg, k) => (k === i ? { ...leg, length: Math.max(0, leg.length + by) } : leg));
            const entry = i === best.lead.length ? { ...best.entry, bend: best.entry.bend + by * TIGHT_TURN } : best.entry;
            const next = this.measure(lead, entry, spot, hands, best.cost - 1e-6);
            if (!next) continue;
            best = next;
            moved = true;
          }
        }
      }
    }
    return best;
  }

  /** 그 자리에 설 수 있는지 */
  free(spot: Spot): boolean {
    return this.room.gap(spot, this.margin + 0.01) >= this.margin;
  }

  get ways(): readonly Entry[] {
    return this.entries;
  }
}

/** 넓혀 가며 찾을 때: 한 걸음(m), 같은 자리로 보는 크기(m, 라디안), 칸에서 옆으로 벗어나도 되는 거리(m), 가장 많이 해 보는 수 */
const WANDER = { stride: 0.42, cell: 0.35, angle: 0.14, far: 12, most: 9000 };

/** 넓혀 가며 찾을 때의 한 걸음 */
interface Step extends Hands {
  at: Spot;
  cost: number;
  length: number;
  from: Step | null;
}

/** 걸어온 길을 토막으로 묶는다. */
function trace(last: Step): Leg[] {
  const legs: Leg[] = [];
  for (let step: Step | null = last; step?.from; step = step.from) {
    const { gear, wheel, length } = step;
    const next = legs[0];
    if (next && next.gear === gear && next.wheel === wheel) next.length += length;
    else legs.unshift({ gear: gear as Leg['gear'], wheel, length });
  }
  return legs;
}

/** 값이 가장 작은 것이 맨 앞에 오는 더미 */
function give(heap: Step[], step: Step): void {
  let i = heap.push(step) - 1;
  for (let up = (i - 1) >> 1; i > 0 && heap[up].cost > step.cost; i = up, up = (i - 1) >> 1) heap[i] = heap[up];
  heap[i] = step;
}
function take(heap: Step[]): Step {
  const first = heap[0];
  const last = heap.pop()!;
  if (!heap.length) return first;
  let i = 0;
  for (;;) {
    let down = i * 2 + 1;
    if (down >= heap.length) break;
    if (down + 1 < heap.length && heap[down + 1].cost < heap[down].cost) down++;
    if (heap[down].cost >= last.cost) break;
    heap[i] = heap[down];
    i = down;
  }
  heap[i] = last;
  return first;
}

/** 앞쪽 토막을 하나씩 바꿔 가며 가장 나은 길을 고른다. */
class Search {
  best: Plan | null = null;

  constructor(
    private readonly planner: Planner,
    private readonly spot: Spot,
    private readonly hands: Hands,
  ) {
    this.attempt([]);
  }

  private attempt(lead: Leg[]): void {
    for (const entry of this.planner.ways) {
      this.best = this.planner.measure(lead, entry, this.spot, this.hands, this.best?.cost) ?? this.best;
    }
  }

  /** 앞으로 한두 토막 갔다가 들어가는 길을 모두 해 본다. */
  leads(gear: Leg['gear'], step: number): void {
    for (const wheel of WHEELS) {
      this.stretch(this.spot, { gear, wheel }, step, 15, (at, length) => {
        const first: Leg = { gear, wheel, length };
        this.attempt([first]);
        for (const other of WHEELS) {
          if (other !== wheel) this.stretch(at, { gear, wheel: other }, step, 15, (_, next) => this.attempt([first, { gear, wheel: other, length: next }]));
        }
      });
    }
  }

  /** 앞뒤로 여러 번 오가야 하는 자리에서 가장 덜 번거로운 길을 넓혀 가며 찾는다. */
  wander(): void {
    const open: Step[] = [{ at: this.spot, ...this.hands, cost: 0, length: 0, from: null }];
    const seen = new Set<number>();
    for (let count = 0; open.length && count < WANDER.most; count++) {
      const step = take(open);
      if (this.best && step.cost >= this.best.cost) return;
      const { u, v, turn } = step.at;
      const key = [u / WANDER.cell, v / WANDER.cell, turn / WANDER.angle].reduce((sum, value) => sum * 256 + Math.round(value) + 128, 0) * 9 + (step.gear + 1) * 3 + step.wheel + 1;
      if (seen.has(key)) continue;
      seen.add(key);
      if (step.from) this.attempt(trace(step));
      for (const gear of [1, -1] as const) {
        for (const wheel of WHEELS) {
          const at = follow(step.at, { gear, wheel }, WANDER.stride);
          if (Math.abs(at.v) > WANDER.far || !this.planner.free(at)) continue;
          give(open, { at, gear, wheel, cost: step.cost + effort({ gear, wheel, length: WANDER.stride }, step, step.from !== null), length: WANDER.stride, from: step });
        }
      }
    }
  }

  /** 막힐 때까지 조금씩 늘려 간다. */
  private stretch(from: Spot, leg: Pick<Leg, 'gear' | 'wheel'>, step: number, most: number, use: (at: Spot, length: number) => void): void {
    const limit = leg.wheel ? Math.min(most, 1.75 * ROUND) : most;
    for (let length = step; length <= limit; length += step) {
      const at = follow(from, leg, length);
      if (!this.planner.free(at)) return;
      // 이미 찾은 길보다 오래 걸리면 더 볼 것이 없다.
      if (this.best && length * TIME.meter > this.best.cost) return;
      use(at, length);
    }
  }
}
