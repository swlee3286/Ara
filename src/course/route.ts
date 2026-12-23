/**
 * 목적지까지 가장 빨리 가는 길을 찾는다. 차로와 차로를 잇는 길(turns)만 따라가므로 일방통행과 회전 제한이 저절로 지켜진다.
 * 그림과 상관없는 셈이라 자동 시험에서도 그대로 쓴다.
 */
import { along, bezier, dist, lengthOf, mix, nearest, slice, wrapAngle } from '../map/geom';
import { speedParts } from '../map/marks';
import type { Lane, MapData, Pt, Pt3, Road, Turn, TurnKind } from '../map/types';

/** 도로 위의 자리. s는 도로 시작점에서 잰 거리 */
export interface Place {
  road: number;
  s: number;
}

/** 도로 위에서 달리는 방향까지 정해진 자리 */
export interface Spot extends Place {
  dir: 1 | -1;
  /** 1차로가 0 */
  index: number;
}

/** 도로 하나를 달리는 토막. 거리는 모두 출발한 곳부터 길을 따라 잰다. */
export interface Leg {
  road: number;
  dir: 1 | -1;
  /** 들어선 차로와, 도로 끝에서 있어야 하는 차로 */
  enter: number;
  leave: number;
  from: number;
  to: number;
  /** 이 토막이 시작하고 끝나는 도로 위의 자리(도로 시작점에서 잰 거리) */
  s0: number;
  s1: number;
  /** 도로 끝에서 하는 회전. 길 끝에서 차를 돌리거나 목적지면 null */
  turn: Turn | null;
  /** 여기까지 오는 데 걸리는 시간(초) */
  time: number;
}

/**
 * left, right, uturn: 교차로에서 하는 회전, exitLeft, exitRight: 갈라지는 길로 나가기,
 * back: 길 끝에서 차 돌리기, arrive: 목적지
 */
export type StepKind = 'left' | 'right' | 'uturn' | 'exitLeft' | 'exitRight' | 'back' | 'arrive';

/** 운전자에게 알려 줄 행동 하나 */
export interface Step {
  kind: StepKind;
  /** 출발한 곳에서 이 행동을 하는 곳까지의 거리 */
  at: number;
  leg: number;
  /** 교차로 번호. 교차로가 아니면 -1 */
  junction: number;
  /** 지도에 이름이 있는 교차로면 그 이름, 목적지면 목적지 이름 */
  name: string;
  /** 돌고 나서 달릴 도로 이름 */
  road: string;
  /** 이 행동을 할 수 있는 차로(1차로가 0) */
  lanes: number[];
  /** 1차로부터 차례로, 차로마다 갈 수 있는 쪽 */
  ways: TurnKind[][];
}

/** 도로 하나에서 들어서는 차로와 나가는 차로, 그 끝에서 하는 회전. 이것을 이어 길을 만든다. */
export interface Link {
  enter: Lane;
  leave: Lane;
  turn: Turn | null;
}

export interface Route {
  legs: Leg[];
  steps: Step[];
  path: Pt3[];
  length: number;
  /** 걸리는 시간 어림(초) */
  seconds: number;
}

const key = (road: number, dir: number): string => `${road}:${dir}`;

/** 회전마다 더 걸리는 시간 어림(초). 신호가 있으면 기다리는 시간을 더한다. */
const TURN = { straight: 1, merge: 2, right: 6, left: 9, uturn: 25 };
const WAIT = { straight: 11, merge: 0, right: 3, left: 20, uturn: 20 };
/** 막다른 길에서 차를 돌리는 시간(초) */
const BACK = 100;
/** 이보다 덜 꺾이면 도는 것으로 치지 않는다. */
const SLIGHT = 0.42;
/** 돌 곳이 하나 늘 때마다 이만큼 돌아가는 것과 같게 본다. 뒷길로 자잘하게 꺾지 않게 한다. */
const FUSS = 9;

/** 차로를 n번 바꾸는 수고. 바꿀 거리가 짧으면 몹시 비싸게 본다. */
const changing = (n: number, room: number): number => (n === 0 ? 0 : n * 2 + Math.max(0, n * 45 - room) * 0.7);

export class Router {
  private readonly groups = new Map<string, Lane[]>();
  /** 차로마다 이어지는 회전 */
  private readonly exits: Turn[][];
  private readonly lengths: number[];
  /** 도로를 처음부터 끝까지 달리는 시간(초) */
  private readonly paces: number[];
  private readonly slow = new Set<string>();

  constructor(readonly map: MapData) {
    const { roads, lanes, turns, stopLines } = map;
    this.exits = lanes.map(() => []);
    for (const t of turns) this.exits[t.from].push(t);
    this.lengths = lanes.map((l) => lengthOf(l.pts));
    for (const l of lanes) this.groups.set(key(l.road, l.dir), [...(this.groups.get(key(l.road, l.dir)) ?? []), l].sort((a, b) => a.index - b.index));
    this.paces = roads.map((road) => {
      // 양쪽 차가 한 차로를 함께 쓰는 좁은 길은 천천히 달린다.
      const pace = road.shared ? 0.5 : road.cls === 'residential' || road.cls === 'unclassified' ? 0.7 : 0.85;
      return speedParts(road).reduce((sum, { from, to, speed }) => sum + (to - from) / ((speed / 3.6) * pace), 0);
    });
    for (const l of stopLines) if (l.rule === 'stop') this.slow.add(key(l.road, l.dir));
  }

  lanesOf(road: number, dir: 1 | -1): readonly Lane[] {
    return this.groups.get(key(road, dir)) ?? [];
  }

  /** 차로 끝에서 할 수 있는 회전 */
  exitsOf(lane: Lane): readonly Turn[] {
    return this.exits[lane.id];
  }

  lengthOf(lane: Lane): number {
    return this.lengths[lane.id];
  }

  /** 도로 위의 자리를 차로를 따라 잰 거리로 바꾼다. */
  inLane(lane: Lane, { road, s }: Place): number {
    return nearest(lane.pts, along(this.map.roads[road].pts, s).p).s;
  }

  private turnCost(turn: Turn, from: Lane): number {
    const { signal } = this.map.junctions[turn.junction];
    const stop = this.slow.has(key(from.road, from.dir)) ? 4 : 0;
    return TURN[turn.kind] + stop + (signal ? WAIT[turn.kind] : 0) + (turn.kind === 'straight' || turn.kind === 'merge' ? 0 : FUSS);
  }

  /** 길이 끝나 차를 돌려야 하면 반대쪽 맨 오른쪽 차로 */
  private around(lane: Lane): Lane | null {
    const road = this.map.roads[lane.road];
    const { kind } = this.map.junctions[lane.dir === 1 ? road.to : road.from];
    if (kind !== 'end' && kind !== 'edge') return null;
    return this.lanesOf(lane.road, lane.dir === 1 ? -1 : 1).at(-1) ?? null;
  }

  /** start에서 갈 수 있는 모든 도로와 방향 */
  reach(start: Spot): Set<string> {
    const seen = new Set<string>();
    const queue = this.lanesOf(start.road, start.dir).slice(0, 1);
    while (queue.length) {
      const lane = queue.pop()!;
      const name = key(lane.road, lane.dir);
      if (seen.has(name)) continue;
      seen.add(name);
      for (const l of this.lanesOf(lane.road, lane.dir)) for (const t of this.exits[l.id]) queue.push(this.map.lanes[t.to]);
      const back = this.around(lane);
      if (back) queue.push(back);
    }
    return seen;
  }

  find(start: Spot, goal: Place, name = ''): Route | null {
    const { lanes } = this.map;
    const first = this.lanesOf(start.road, start.dir)[start.index] ?? this.lanesOf(start.road, start.dir).at(-1);
    if (!first) return null;
    const begin = this.inLane(first, start);

    interface Visit {
      cost: number;
      /** 앞의 차로와 거기서 옮겨 탄 차로, 거기서 한 회전 */
      prev: number;
      leave: number;
      turn: Turn | null;
      done: boolean;
    }
    const visits = new Map<number, Visit>();
    const heap = new Heap();
    const push = (lane: Lane, cost: number, prev: number, leave: number, turn: Turn | null) => {
      const old = visits.get(lane.id);
      if (old && old.cost <= cost) return;
      visits.set(lane.id, { cost, prev, leave, turn, done: false });
      heap.push(cost, lane.id);
    };

    let best = Infinity;
    /** 목적지가 있는 도로에 들어선 차로(출발한 차로에서 곧장 가면 -1)와 서는 차로 */
    let end: { id: number; last: Lane } | null = null;
    /** lane에 들어서 at 지점부터 달릴 때 이어지는 모든 길 */
    const spread = (lane: Lane, at: number, cost: number, id: number) => {
      const total = this.lengths[lane.id];
      const room = total - at;
      const pace = this.paces[lane.road] / Math.max(1, this.map.roads[lane.road].length);
      const group = this.lanesOf(lane.road, lane.dir);
      if (lane.road === goal.road) {
        const last = group[group.length - 1];
        const stop = this.inLane(last, goal);
        if (stop > at + 4) {
          const all = cost + (stop - at) * pace + changing(last.index - lane.index, stop - at);
          if (all < best) [best, end] = [all, { id, last }];
        }
      }
      for (const out of group) {
        const passed = cost + room * pace + changing(Math.abs(out.index - lane.index), room);
        for (const turn of this.exits[out.id]) push(lanes[turn.to], passed + this.turnCost(turn, out), id, out.id, turn);
      }
      const back = this.around(lane);
      if (back) push(back, cost + room * pace + BACK, id, group[0].id, null);
    };
    // 출발한 차로는 도중에서 시작하므로 따로 다룬다(-1).
    spread(first, begin, 0, -1);
    for (let id = heap.pop(); id !== null; id = heap.pop()) {
      const visit = visits.get(id)!;
      if (visit.done) continue;
      if (visit.cost >= best) break;
      visit.done = true;
      spread(lanes[id], 0, visit.cost, id);
    }
    if (!end) return null;

    // 목적지에서 거꾸로 더듬어 온 길을 차례로 늘어놓는다.
    const { id: arrived, last } = end as { id: number; last: Lane };
    const chain: Link[] = [];
    let leave = last;
    let turn: Turn | null = null;
    for (let id = arrived; id !== -1; ) {
      chain.unshift({ enter: lanes[id], leave, turn });
      const visit = visits.get(id)!;
      [leave, turn, id] = [lanes[visit.leave], visit.turn, visit.prev];
    }
    chain.unshift({ enter: first, leave, turn });
    return this.build(chain, start, goal, name);
  }

  /** 정해진 차례대로 도로를 이어 길을 만든다. */
  build(chain: readonly Link[], start: Place, goal: Place, name: string): Route {
    const { roads, junctions, lanes } = this.map;
    const path: Pt3[] = [];
    const legs: Leg[] = [];
    let far = 0;
    const add = (pts: readonly Pt3[]) => {
      for (const p of pts) {
        const step = path.length ? dist(path[path.length - 1], p) : 0;
        // 겹친 점은 방향을 알 수 없으므로 뺀다.
        if (path.length && step < 0.05) continue;
        far += step;
        path.push(p);
      }
    };
    let time = 0;
    chain.forEach(({ enter, leave, turn }, i) => {
      const [first, final] = [i === 0, i === chain.length - 1];
      const at = first ? this.inLane(enter, start) : 0;
      const [a, b] = [this.lengths[enter.id], this.lengths[leave.id]];
      const to = final ? (this.inLane(leave, goal) * a) / b : a;
      const road = roads[enter.road];
      const ends = [road.trim[0], road.length - road.trim[1]];
      if (enter.dir === -1) ends.reverse();
      if (i) time += chain[i - 1].turn ? this.turnCost(chain[i - 1].turn!, chain[i - 1].leave) * 0.8 : BACK / 2;
      const from = far;
      add(lead(enter, leave, at, Math.max(at + 0.5, to), a, b));
      legs.push({ road: enter.road, dir: enter.dir, enter: enter.index, leave: leave.index, from, to: far, s0: first ? start.s : ends[0], s1: final ? goal.s : ends[1], turn, time });
      time += (this.paces[road.id] * (to - at)) / Math.max(1, a);
      if (turn) {
        const next = lanes[turn.to];
        add(bezier(leave.pts[leave.pts.length - 1], turn.ctrl, next.pts[0], 12));
      }
    });

    const steps: Step[] = [];
    legs.forEach((leg, i) => {
      const group = this.lanesOf(leg.road, leg.dir);
      const next = legs[i + 1];
      if (!next) {
        steps.push({ kind: 'arrive', at: far, leg: i, junction: -1, name, road: roads[leg.road].name, lanes: [], ways: [] });
        return;
      }
      // 갈아탄 길이 연결로면 그 끝에서 만나는 도로 이름을 알려 준다.
      const after = legs.slice(i + 1).find((l) => !roads[l.road].link) ?? next;
      const base = { at: leg.to, leg: i, road: roads[after.road].name };
      if (!leg.turn) {
        steps.push({ ...base, kind: 'back', junction: -1, name: '', lanes: [], ways: [] });
        return;
      }
      const { junction: id, kind: way } = leg.turn;
      if (way === 'straight' || way === 'merge') return;
      // 길이 조금 휜 것뿐이면 돈다고 알려 주지 않는다.
      const bend = wrapAngle(along(lanes[leg.turn.to].pts, 3).heading - along(lanes[leg.turn.from].pts, Infinity).heading);
      if (way !== 'uturn' && Math.abs(bend) < SLIGHT) return;
      const spot = junctions[id];
      const usable = group.filter((l) => this.exits[l.id].some((t) => lanes[t.to].road === next.road && lanes[t.to].dir === next.dir)).map((l) => l.index);
      // 교통섬 옆으로 도는 길은 그 교차로에서 도는 것으로 알려 준다.
      const home = spot.kind === 'cross' ? spot : spot.parent >= 0 ? junctions[spot.parent] : null;
      const before = steps.at(-1);
      // 교통섬 옆길로 들어선 뒤 그 끝에서 같은 쪽으로 한 번 더 꺾는 것은 한 번 도는 것이다.
      if (before && before.kind === way && before.leg === i - 1 && roads[leg.road].link && roads[leg.road].length < 90) return;
      const kind: StepKind = home || way === 'uturn' ? way : way === 'left' ? 'exitLeft' : 'exitRight';
      const ways = group.map((l) => [...new Set(this.exits[l.id].map((t) => t.kind))]);
      steps.push({ ...base, kind, junction: home?.id ?? id, name: home?.named ? home.name : '', lanes: usable, ways });
    });
    return { legs, steps, path, length: far, seconds: time };
  }

  /** 지금 자리에서 어느 도로를 어느 방향, 몇 차로로 달리고 있는지 */
  spotAt(road: Road, s: number, p: Pt, heading: number): Spot {
    const way = along(road.pts, s).heading;
    const dir = Math.cos(way - heading) >= 0 || !this.lanesOf(road.id, -1).length ? 1 : -1;
    const group = this.lanesOf(road.id, dir);
    let [index, best] = [0, Infinity];
    for (const lane of group) {
      const { d } = nearest(lane.pts, p);
      if (d < best) [best, index] = [d, lane.index];
    }
    return { road: road.id, s, dir, index };
  }
}

/** 한 도로에서 달리는 선. 차로를 옮겨야 하면 앞쪽에서 비스듬히 옮겨 간다. */
function lead(enter: Lane, leave: Lane, from: number, to: number, a: number, b: number): Pt3[] {
  if (enter === leave) return slice(enter.pts, from, to);
  const length = to - from;
  const [begin, span] = [Math.min(12, length * 0.15), Math.min(40 * Math.abs(leave.index - enter.index), length * 0.6)];
  const points: Pt3[] = [];
  const n = Math.max(6, Math.ceil(length / 5));
  for (let i = 0; i <= n; i++) {
    const s = from + (length * i) / n;
    const t = Math.min(1, Math.max(0, (s - from - begin) / span));
    points.push(mix(along(enter.pts, s).p, along(leave.pts, (s * b) / a).p, t * t * (3 - 2 * t)));
  }
  return points;
}

/** 값이 가장 작은 것부터 꺼내는 더미 */
class Heap {
  private readonly items: [cost: number, id: number][] = [];

  push(cost: number, id: number): void {
    const { items } = this;
    let i = items.length;
    items.push([cost, id]);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (items[up][0] <= items[i][0]) break;
      [items[up], items[i]] = [items[i], items[up]];
      i = up;
    }
  }

  pop(): number | null {
    const { items } = this;
    const top = items[0];
    if (!top) return null;
    const last = items.pop()!;
    if (items.length) {
      items[0] = last;
      for (let i = 0; ; ) {
        const [l, r] = [i * 2 + 1, i * 2 + 2];
        let small = i;
        if (l < items.length && items[l][0] < items[small][0]) small = l;
        if (r < items.length && items[r][0] < items[small][0]) small = r;
        if (small === i) break;
        [items[small], items[i]] = [items[i], items[small]];
        i = small;
      }
    }
    return top[1];
  }
}
