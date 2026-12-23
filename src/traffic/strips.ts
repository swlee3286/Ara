/**
 * 다른 차가 따라 달리는 선. 차로 하나나 교차로 안의 회전 하나를 고른 간격으로 잘라 두어 어느 자리든 바로 찾는다.
 * 자리마다 낼 수 있는 빠르기, 차로에 있는 정지선과 횡단보도, 회전끼리 서로 걸리는 범위도 여기서 셈한다.
 * 동네 전체를 미리 셈하면 오래 걸리므로 처음 쓸 때 하나씩 만든다.
 */
import { along, bezier, dist, intersect, lengthOf, nearest, wrapAngle } from '../map/geom';
import { speedParts } from '../map/marks';
import type { Crosswalk, Junction, Lane, MapData, Pt3, Road, StopLine, Turn } from '../map/types';
import { asker, ROOM, type Ask, type Signal } from './signals';

/** 자르는 간격(m) */
const STEP = 1;
/** 굽은 길에서 옆으로 쏠리는 세기를 이만큼(m/s²)으로 묶는다. */
const SWAY = 2;
/** 꺾인 곳을 이만큼(m) 앞뒤로 고르게 펴서 차가 홱 돌지 않게 한다. */
const SOFT = 4;
/** 제한속도를 모르는 좁은 길의 빠르기(km/h) */
const NARROW = 30;
/** 회전끼리 걸리는지 볼 때 교차로 앞뒤의 차로를 이만큼 함께 살핀다(m). */
const AROUND = 30;
/** 나란히 가는 두 길의 가운데 선 사이. 버스 두 대가 스치지 않을 만큼(m) */
const ABREAST = 3.1;
/** 지도 끝에서 길 밖으로 더 달려 나가는 길이(m) */
const BEYOND = 240;
/** 이보다 느리게 돌아야 하는(m/s) 좁은 모퉁이에서는 버스가 옆 차로까지 쓸고 간다. */
export const TIGHT = 5.2;

export class Strip {
  readonly length: number;
  private readonly step: number;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  /** 자리마다 낼 수 있는 가장 빠른 속도(m/s) */
  private readonly fast: Float64Array;
  /** 가장 느리게 지나야 하는 곳의 빠르기(m/s). 급하게 도는 길일수록 작다. */
  readonly slowest: number;

  /** soft이면 꺾인 곳을 둥글게 편다. limit는 s 지점의 제한속도(m/s) */
  constructor(pts: readonly Pt3[], soft: boolean, limit: (s: number) => number) {
    const at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + dist(pts[i - 1], pts[i]));
    this.length = at[at.length - 1];
    const n = Math.max(1, Math.round(this.length / STEP));
    this.step = this.length / n;
    [this.x, this.y, this.z, this.fast] = Array.from({ length: 4 }, () => new Float64Array(n + 1));
    for (let i = 0, k = 1; i <= n; i++) {
      const s = i * this.step;
      while (k < pts.length - 1 && at[k] < s) k++;
      const t = at[k] > at[k - 1] ? Math.min(1, (s - at[k - 1]) / (at[k] - at[k - 1])) : 0;
      [this.x, this.y, this.z].forEach((list, axis) => (list[i] = pts[k - 1][axis] + (pts[k][axis] - pts[k - 1][axis]) * t));
    }
    if (soft) for (const list of [this.x, this.y, this.z]) smooth(list, Math.round(SOFT / this.step));

    const way = (i: number) => Math.atan2(this.y[i + 1] - this.y[i], this.x[i + 1] - this.x[i]);
    const span = Math.max(1, Math.round((soft ? 5 : 1.5) / this.step));
    for (let i = 0; i <= n; i++) {
      const [a, b] = [Math.max(0, i - span), Math.min(n - 1, i + span)];
      const bend = b > a ? Math.abs(wrapAngle(way(b) - way(a))) / ((b - a) * this.step) : 0;
      this.fast[i] = Math.min(limit(i * this.step), Math.sqrt(SWAY / Math.max(bend, 1e-4)));
    }
    this.slowest = Math.min(...this.fast);
  }

  /** s 지점의 자리를 out에 담는다. */
  spot(s: number, out: Pt3): Pt3 {
    const last = this.x.length - 1;
    const at = Math.min(last, Math.max(0, s / this.step));
    const i = Math.min(last - 1, Math.floor(at));
    const t = at - i;
    out[0] = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out[1] = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    out[2] = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    return out;
  }

  /** s 지점에서 낼 수 있는 빠르기(m/s) */
  pace(s: number): number {
    return this.fast[Math.min(this.fast.length - 1, Math.max(0, Math.round(s / this.step)))];
  }
}

/** 지도 끝을 지나 곧장 더 달려 나가는 길의 두 끝 */
function beyond({ pts }: Lane): [Pt3, Pt3] {
  const { p, heading } = along(pts, Infinity);
  return [p, [p[0] + Math.cos(heading) * BEYOND, p[1] + Math.sin(heading) * BEYOND, p[2]]];
}

/** 양 끝은 그대로 두고 앞뒤 reach개의 평균으로 바꾼다. */
function smooth(list: Float64Array, reach: number): void {
  const from = list.slice();
  const last = list.length - 1;
  for (let i = 1; i < last; i++) {
    const r = Math.min(reach, i, last - i);
    let sum = 0;
    for (let k = i - r; k <= i + r; k++) sum += from[k];
    list[i] = sum / (2 * r + 1);
  }
}

/** 차로 위의 정지선 */
export interface Line {
  /** 차로 시작점에서 잰 자리 */
  s: number;
  rule: StopLine['rule'];
  /** 교차로 번호. 도로 중간이면 -1 */
  junction: number;
  /** 그때 이쪽으로 가도 되는지. 신호가 없으면 null */
  ask: Ask | null;
}

/** 차로가 지나는 횡단보도 */
export interface Zebra {
  /** 지도에 적힌 차례 */
  id: number;
  from: number;
  to: number;
}

export interface LaneStrip {
  id: number;
  strip: Strip;
  lane: Lane;
  road: Road;
  /** 달려가는 쪽의 교차로 */
  end: Junction;
  lines: Line[];
  zebras: Zebra[];
}

export interface TurnStrip {
  id: number;
  strip: Strip;
  turn: Turn;
  junction: Junction;
}

/** 회전 길에서 다른 회전과 걸리는 범위. 회전이 시작되는 곳에서 잰다. */
export type Range = readonly [from: number, to: number];

function push<T>(map: Map<number, T[]>, key: number, item: T): void {
  const list = map.get(key);
  if (list) list.push(item);
  else map.set(key, [item]);
}

/** 갈 곳이 없는 차로(dead)와 그런 차로로만 이어지는 차로를 거꾸로 찾아 나가며 빼고 남는 회전과 차로 */
function reachable(all: readonly Turn[][], dead: Set<number>): { ways: Turn[][]; open: boolean[] } {
  for (let before = -1; before !== dead.size; ) {
    before = dead.size;
    all.forEach((list, lane) => {
      if (list.length && list.every((t) => dead.has(t.to))) dead.add(lane);
    });
  }
  return { ways: all.map((list) => list.filter((t) => !dead.has(t.to))), open: all.map((_, lane) => !dead.has(lane)) };
}

export class Net {
  /** 차로마다 고를 수 있는 회전. 유턴, 막다른 길로 가는 것, 다른 길과 너무 붙어 있는 것은 뺀다. */
  readonly exits: Turn[][];
  /** 교차로마다 있는 회전 */
  readonly turnsAt: Turn[][];
  private readonly lanes = new Map<number, LaneStrip>();
  private readonly turns = new Map<number, TurnStrip>();
  private readonly clashes = new Map<number, Range | null>();
  private readonly holds = new Map<number, number>();
  private readonly runs = new Map<number, { x: number[]; y: number[]; from: number; length: number }>();
  private readonly outsides = new Map<number, Strip>();
  /** 도로마다 있는 정지선과, 차례를 적어 둔 횡단보도 */
  private readonly stops = new Map<number, StopLine[]>();
  private readonly crosswalks = new Map<number, (readonly [id: number, crosswalk: Crosswalk])[]>();
  private wide: { ways: Turn[][]; open: boolean[] } | null = null;

  constructor(
    readonly map: MapData,
    private readonly signals: readonly Signal[],
  ) {
    const { lanes, turns, roads, junctions, tight, stopLines, crosswalks } = map;
    for (const line of stopLines) push(this.stops, line.road, line);
    crosswalks.forEach((crosswalk, id) => push(this.crosswalks, crosswalk.road, [id, crosswalk]));
    this.turnsAt = junctions.map(() => []);
    const all: Turn[][] = lanes.map(() => []);
    for (const t of turns) {
      this.turnsAt[t.junction].push(t);
      if (t.kind !== 'uturn' && !tight.turns.includes(t.id)) all[t.from].push(t);
    }
    // 끝이 막힌 길과, 지도 밖에서 큰길과 엇갈리는 길은 다니지 않는다.
    const leaves = (l: Lane) => junctions[l.dir === 1 ? roads[l.road].to : roads[l.road].from].kind === 'edge';
    const crossed = this.crossed(lanes.filter(leaves));
    const dead = new Set(lanes.filter((l) => roads[l.road].shared || tight.lanes.includes(l.id) || (!all[l.id].length && !leaves(l)) || crossed.has(l)).map((l) => l.id));
    ({ ways: this.exits, open: this.open } = reachable(all, dead));
  }

  /** 다른 차가 다닐 수 있는 차로인지 */
  readonly open: boolean[];

  /** 버스가 다닐 수 있는 차로인지와 거기서 고를 수 있는 회전. 좁은 모퉁이와, 그런 모퉁이를 돌 수밖에 없게 되는 길은 뺀다. */
  get forBus(): { ways: Turn[][]; open: boolean[] } {
    if (this.wide) return this.wide;
    const ways = this.exits.map((list) => list.filter((t) => this.turn(t.id).strip.slowest >= TIGHT));
    const dead = new Set(this.map.lanes.filter(({ id }) => !this.open[id] || (this.exits[id].length > 0 && !ways[id].length)).map(({ id }) => id));
    return (this.wide = reachable(ways, dead));
  }

  lane(id: number): LaneStrip {
    let made = this.lanes.get(id);
    if (!made) this.lanes.set(id, (made = this.makeLane(this.map.lanes[id])));
    return made;
  }

  turn(id: number): TurnStrip {
    let made = this.turns.get(id);
    if (!made) this.turns.set(id, (made = this.makeTurn(this.map.turns[id])));
    return made;
  }

  /** 지도 끝으로 나가는 차로의 바깥쪽 */
  outside({ id, lane, strip }: LaneStrip): Strip {
    let made = this.outsides.get(id);
    if (made) return made;
    const pace = strip.pace(strip.length);
    this.outsides.set(id, (made = new Strip(beyond(lane), false, () => pace)));
    return made;
  }

  /** 지도 밖에서 서로 엇갈리는 차로들 가운데 작은 길의 것 */
  private crossed(leaving: readonly Lane[]): Set<Lane> {
    const { roads } = this.map;
    const size = ({ road }: Lane) => {
      const { cls, link, lanes } = roads[road];
      return { secondary: 30, tertiary: 20, residential: 10, unclassified: 0 }[cls] - (link ? 5 : 0) + lanes[0] + lanes[1];
    };
    const kept: Lane[] = [];
    for (const lane of [...leaving].sort((a, b) => size(b) - size(a))) {
      if (kept.every((other) => other.road === lane.road || !intersect(...beyond(other), ...beyond(lane)))) kept.push(lane);
    }
    return new Set(leaving.filter((lane) => !kept.includes(lane)));
  }

  private makeLane(lane: Lane): LaneStrip {
    const { roads, junctions } = this.map;
    const road = roads[lane.road];
    const { pts, dir } = lane;
    const parts = speedParts(road);
    const inside = road.length - road.trim[0] - road.trim[1];
    const total = Math.max(0.1, lengthOf(pts));
    const limit = (s: number) => {
      const on = (s / total) * inside;
      const at = dir === 1 ? road.trim[0] + on : road.length - road.trim[1] - on;
      const speed = parts.find((p) => at >= p.from && at <= p.to)?.speed ?? NARROW;
      return (road.cls === 'residential' || road.cls === 'unclassified' ? Math.min(speed, NARROW) : speed) / 3.6;
    };
    const place = (s: number) => nearest(pts, along(road.pts, s).p).s;
    const lines = (this.stops.get(road.id) ?? [])
      .filter((l) => l.dir === dir)
      .map((l): Line => ({ s: place(l.s), rule: l.rule, junction: l.junction, ask: asker(this.signals, l) }))
      .sort((a, b) => a.s - b.s);
    const zebras = (this.crosswalks.get(road.id) ?? [])
      .map(([id, c]): Zebra => {
        const ends = [place(c.s - c.width / 2), place(c.s + c.width / 2)];
        return { id, from: Math.min(...ends), to: Math.max(...ends) };
      })
      .sort((a, b) => a.from - b.from);
    return { id: lane.id, strip: new Strip(pts, true, limit), lane, road, end: junctions[dir === 1 ? road.to : road.from], lines, zebras };
  }

  private makeTurn(turn: Turn): TurnStrip {
    const [a, b] = [this.lane(turn.from), this.lane(turn.to)];
    const limit = Math.min(a.strip.pace(a.strip.length), b.strip.pace(0));
    return { id: turn.id, turn, junction: this.map.junctions[turn.junction], strip: new Strip(this.pathOf(turn), false, () => limit) };
  }

  /** 회전 길. 바깥 차로에서 옆길로 빠지는 길이 옆 차로에서 곧장 가는 길에 너무 붙으면 가운데를 바깥쪽으로 조금 민다. */
  private pathOf(turn: Turn): Pt3[] {
    const { lanes } = this.map;
    const curve = ({ from, to, ctrl }: Turn) => bezier(lanes[from].pts[lanes[from].pts.length - 1], ctrl, lanes[to].pts[0], 24);
    const path = curve(turn);
    const own = lanes[turn.from];
    const inner = turn.kind === 'right' ? this.turnsAt[turn.junction].find(({ kind, from, to }) => kind === 'straight' && to !== turn.to && lanes[from].road === own.road && lanes[from].dir === own.dir && lanes[from].index === own.index - 1) : null;
    if (!inner) return path;
    const other = [...curve(inner), ...lanes[inner.to].pts.slice(1)];
    const last = path.length - 1;
    const push = path.map(([x, y], i) => {
      const { s, d } = nearest(other, [x, y]);
      const { heading } = along(other, s);
      // 양 끝은 차로에 이어져 있으므로 그대로 둔다.
      const short = Math.max(0, ABREAST - d) * Math.min(1, (3 * i) / last, (3 * (last - i)) / last);
      return [Math.sin(heading) * short, -Math.cos(heading) * short];
    });
    const even = (i: number, axis: number) => [-2, -1, 0, 1, 2].reduce((sum, k) => sum + (push[i + k]?.[axis] ?? 0), 0) / 5;
    return path.map(([x, y, z], i) => [x + even(i, 0), y + even(i, 1), z]);
  }

  /** 회전 길에 앞뒤 차로를 조금씩 붙인 점들 */
  private run({ id, strip, turn }: TurnStrip) {
    let made = this.runs.get(id);
    if (made) return made;
    const [a, b] = [this.lane(turn.from).strip, this.lane(turn.to).strip];
    const [before, after] = [Math.min(AROUND, a.length), Math.min(AROUND, b.length)];
    made = { x: [], y: [], from: -before, length: strip.length };
    const p: Pt3 = [0, 0, 0];
    for (let s = -before; s <= strip.length + after; s += STEP) {
      if (s < 0) a.spot(a.length + s, p);
      else if (s <= strip.length) strip.spot(s, p);
      else b.spot(s - strip.length, p);
      made.x.push(p[0]);
      made.y.push(p[1]);
    }
    this.runs.set(id, made);
    return made;
  }

  /** a로 도는 길에서 b로 도는 길과 너무 가까운 범위. 멀리 떨어져 있으면 null */
  clash(a: Turn, b: Turn): Range | null {
    const key = a.id * 8192 + b.id;
    const known = this.clashes.get(key);
    if (known !== undefined) return known;
    const [p, q] = [this.run(this.turn(a.id)), this.run(this.turn(b.id))];
    // 같은 차로에서 나왔거나 같은 차로로 들어가면 그 차로에서는 앞뒤로 늘어서므로 걸리는 것이 아니다.
    const [skipBefore, skipAfter] = [a.from === b.from, a.to === b.to];
    const useful = (run: typeof p, i: number) => {
      const s = run.from + i * STEP;
      return !(skipBefore && s < 0) && !(skipAfter && s > run.length);
    };
    let [from, to] = [Infinity, -Infinity];
    for (let i = 0; i < p.x.length; i++) {
      if (!useful(p, i)) continue;
      for (let k = 0; k < q.x.length; k++) {
        const [dx, dy] = [p.x[i] - q.x[k], p.y[i] - q.y[k]];
        if (dx * dx + dy * dy >= ROOM * ROOM || !useful(q, k)) continue;
        const s = p.from + i * STEP;
        from = Math.min(from, s);
        to = Math.max(to, s);
        break;
      }
    }
    const range: Range | null = from <= to ? [from, to] : null;
    this.clashes.set(key, range);
    return range;
  }

  /** 차례를 기다릴 때 앞 범퍼를 차로 끝에서 이만큼 뒤에 세운다(m). 다른 차로에서 오는 차와 걸릴 것이 없으면 -1 */
  hold(turn: Turn): number {
    let known = this.holds.get(turn.id);
    if (known !== undefined) return known;
    known = -1;
    for (const other of this.turnsAt[turn.junction]) {
      if (other.from === turn.from) continue;
      const range = this.clash(turn, other);
      if (range) known = Math.max(known, 0.4 - Math.min(0, range[0]));
    }
    this.holds.set(turn.id, known);
    return known;
  }
}
