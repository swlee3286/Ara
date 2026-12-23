/**
 * 사람이 걷는 길. 도로 양쪽의 인도와 교차로 모퉁이를 이어 동네를 도는 길을 만들고, 횡단보도로 건너편과 잇는다.
 *
 * 인도의 자리는 연석을 따라 잰 거리(s)와 연석에서 떨어진 거리(d)로 적는다. 나무, 기둥, 건물을 피해 걸을 수 있는 폭은
 * 동네 전체를 미리 셈하면 오래 걸리므로 처음 쓸 때 한 토막씩 구한다.
 */
import { along, dist, distToSegment, intersect, lengthOf, offset, slice, wrapAngle } from '../map/geom';
import { crossingEnds, sidewalkOf, widthOf } from '../map/marks';
import type { RoadIndex } from '../map/roads';
import type { Terrain } from '../map/terrain';
import type { Junction, MapData, Pt3, Road } from '../map/types';
import type { Wall, Walls } from '../map/walls';
import type { Signal, Walk } from './signals';

/** 자르는 간격(m) */
const STEP = 1.25;
/** 사람 어깨의 반쪽 폭과 벽이나 기둥에서 두는 틈(m) */
const BODY = 0.3;
/** 벽과 기둥에서 조금 더 띄우는 거리(m). 점과 점 사이를 걷는 동안에도 스치지 않게 한다. */
const SPARE = 0.03;
/** 이만큼 넓게 비어 있으면 지나갈 수 있다(m). */
const SLIM = 0.15;
/** 이보다 높은 벽은 건물이라 돌아 들어갈 수 없다(m). 정류장 가림막이나 난간은 뒤로 돌아갈 수 있다. */
const HOUSE = 3.5;
/** 연석(kerb)과 인도 바깥쪽 끝(yard)에서 떨어지는 거리(m). 자리가 있으면 연석에서 easy만큼, 도는 차의 모서리가 넘어올 수 있는 굽은 곳에서는 corner만큼 떨어진다. */
const EDGE = { kerb: 0.35, easy: 0.6, corner: 0.95, yard: 0.2 };
/** 앞뒤 이만큼(m) 안에서 가장 좁은 폭에 맞춘다. 나무마다 비켜 가느라 비틀거리지 않게 한다. */
const CALM = 8;
/** 횡단보도 앞에 서는 줄의 사이와 옆 사람과의 사이(m) */
const ROW = { deep: 0.75, wide: 0.7 };

/** 도로 한쪽의 인도와 그 끝의 모퉁이. 늘 오른쪽이 인도이고 왼쪽이 차도이다. */
export interface Side {
  id: number;
  road: Road;
  /** 1이면 도로 pts 순서대로 걷는다. */
  dir: 1 | -1;
  /** 모퉁이를 돌면 이어지는 인도. 막다른 곳이면 null */
  next: Side | null;
  prev: Side | null;
  /** 이 인도에서 건널 수 있는 횡단보도 */
  gates: Gate[];
  /** 빙 돌면 제자리로 오는 교통섬인지 */
  island: boolean;
}

/** 횡단보도의 한쪽 끝 */
export interface Gate {
  crossing: Crossing;
  /** 0이면 crossing.line이 시작하는 쪽 */
  end: 0 | 1;
  side: Side;
  /** 횡단보도 가운데의 자리 */
  s: number;
}

/** 이쪽 인도에서 저쪽 인도까지 한 번에 건너는 길. 왕복 분리 도로는 횡단보도 두 토막을 이어 건넌다. */
export interface Crossing {
  id: number;
  /** 지도에 적힌 횡단보도의 차례 */
  zebras: number[];
  /** 신호가 없으면 null */
  signal: Signal | null;
  walk: Walk | null;
  line: Pt3[];
  length: number;
  width: number;
  gates: [Gate, Gate];
}

/** 인도의 모양. 자리마다 연석의 점과 바깥쪽 방향, 걸을 수 있는 폭 */
export interface Path {
  length: number;
  step: number;
  x: Float32Array;
  y: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  /** 연석에서 멀어질수록 걷는 거리가 줄어드는 정도(1/m). 모퉁이에서 + */
  bend: Float32Array;
  lo: Float32Array;
  hi: Float32Array;
  /** 걸어서 지나갈 수 있는지 */
  open: Uint8Array;
}

/** 횡단보도 앞에 서서 기다리는 자리 */
export interface Slot {
  s: number;
  d: number;
}

export class Walks {
  /** 도로마다 [오른쪽, 왼쪽]. 왕복 분리 도로의 안쪽처럼 걸을 수 없는 쪽은 null */
  readonly sides: (Side | null)[] = [];
  readonly crossings: Crossing[] = [];
  private readonly paths = new Map<number, Path>();
  private readonly slots = new Map<Gate, Slot[]>();

  readonly map: MapData;

  constructor(
    private readonly roads: RoadIndex,
    signals: readonly Signal[],
    private readonly walls: Walls,
    private readonly terrain: Terrain,
  ) {
    const { map } = roads;
    this.map = map;
    for (const road of map.roads) {
      for (const dir of [1, -1] as const) {
        // 왕복 분리 도로의 왼쪽에는 인도 대신 중앙분리대가 있다.
        this.sides.push(dir === -1 && road.dual ? null : { id: this.sides.length, road, dir, next: null, prev: null, gates: [], island: false });
      }
    }
    for (const junction of map.junctions) this.link(junction);
    for (const side of this.sides) if (side) side.island = isIsland(side);
    this.addCrossings(signals);
  }

  private sideOf(road: number, dir: 1 | -1): Side | null {
    return this.sides[road * 2 + (dir === 1 ? 0 : 1)];
  }

  /** 교차로로 들어온 인도를, 모퉁이를 돌아 나가는 인도와 잇는다. 갈래는 시계 반대 방향으로 늘어서 있다. */
  private link({ id, arms, kind }: Junction): void {
    if (kind === 'edge' || kind === 'end' || arms.length < 2) return;
    const { roads } = this.map;
    arms.forEach((arm, i) => {
      const after = arms[(i + 1) % arms.length];
      const [a, b] = [arm.in >= 0 ? arm.in : arm.out, after.out >= 0 ? after.out : after.in];
      const from = this.sideOf(a, roads[a].to === id && arm.in >= 0 ? 1 : -1);
      const to = this.sideOf(b, roads[b].from === id && after.out >= 0 ? 1 : -1);
      if (!from || !to || from === to) return;
      from.next = to;
      to.prev = from;
    });
  }

  private addCrossings(signals: readonly Signal[]): void {
    const { map } = this;
    const { crosswalks, roads } = map;
    const used = new Set<number>();
    const add = (zebras: number[], signal: Signal | null, walk: Walk | null) => {
      for (const z of zebras) used.add(z);
      const own = zebras.map((z) => crosswalks[z]);
      if (own.some((c) => Math.abs(along(roads[c.road].pts, c.s).p[2]) > 0.05)) return;
      // 인도가 있는 두 끝을 찾아 그 사이를 잇는다.
      const ends = own.flatMap((c) => crossingEnds(map, c).map((p, right) => ({ p, side: this.sideOf(c.road, right ? 1 : -1), c }))).filter((e) => e.side);
      if (ends.length !== 2 || ends[0].side === ends[1].side) return;
      const [a, b] = ends;
      const inner = own.length > 1 ? own.flatMap((c) => crossingEnds(map, c)).filter((p) => p !== a.p && dist(p, a.p) > 0.01 && dist(p, b.p) > 0.01) : [];
      const line = [a.p, ...inner.sort((p, q) => dist(p, a.p) - dist(q, a.p)), b.p];
      const crossing = { id: this.crossings.length, zebras, signal, walk, line, length: lengthOf(line), width: Math.min(...own.map((c) => c.width)) } as Crossing;
      crossing.gates = ends.map(({ side, c }, end): Gate => {
        const { trim, length } = side!.road;
        const s = side!.dir === 1 ? c.s - trim[0] : length - trim[1] - c.s;
        return { crossing, end: end as 0 | 1, side: side!, s: Math.max(0.1, s) };
      }) as [Gate, Gate];
      for (const gate of crossing.gates) gate.side.gates.push(gate);
      this.crossings.push(crossing);
    };
    for (const signal of signals) for (const walk of signal.walks) add(walk.crosswalks.map((c) => crosswalks.indexOf(c)), signal, walk);
    crosswalks.forEach((c, i) => {
      if (used.has(i)) return;
      // 왕복 분리 도로는 맞은편 토막과 함께 건넌다.
      const twin = roads[c.road].dual ? crosswalks.findIndex((o, k) => k !== i && !used.has(k) && o.road !== c.road && roads[o.road].dual > 0 && dist(crossingEnds(map, o)[0], crossingEnds(map, c)[0]) < roads[c.road].dual + 4) : -1;
      add(twin < 0 ? [i] : [i, twin], null, null);
    });
    for (const side of this.sides) side?.gates.sort((a, b) => a.s - b.s);
  }

  /** 인도의 모양 */
  path(side: Side): Path {
    let made = this.paths.get(side.id);
    if (!made) this.paths.set(side.id, (made = this.make(side)));
    return made;
  }

  /** 이미 만들어 둔 인도인지 */
  ready(side: Side): boolean {
    return this.paths.has(side.id);
  }

  /** 연석의 점들. 끝에 모퉁이를 이어 붙인다. */
  private kerb({ road, dir, next }: Side): { pts: Pt3[]; corner: number } {
    const half = widthOf(road, this.map.laneWidth) / 2;
    const own = offset(slice(road.pts, road.trim[0], road.length - road.trim[1]), half * dir);
    if (dir === -1) own.reverse();
    const corner = lengthOf(own);
    if (!next) return { pts: own, corner };
    const { polygon } = this.map.junctions[dir === 1 ? road.to : road.from];
    const start = this.startOf(next);
    const end = own[own.length - 1];
    const find = (p: Pt3) => polygon.reduce((best, q, i) => (dist(q, p) < dist(polygon[best], p) ? i : best), 0);
    const turn: Pt3[] = [];
    if (polygon.length > 2) {
      const [a, b] = [find(end), find(start)];
      if (dist(polygon[a], end) < 1 && dist(polygon[b], start) < 1) {
        const count = (b - a + polygon.length) % polygon.length;
        // 다각형을 거의 한 바퀴 돌게 되면 잘못 맞춘 것이므로 곧장 잇는다.
        if (count < polygon.length * 0.75) for (let i = 1; i < count; i++) turn.push([...polygon[(a + i) % polygon.length], 0] as unknown as Pt3);
      }
    }
    return { pts: [...own, ...turn, start], corner };
  }

  private startOf({ road, dir }: Side): Pt3 {
    const { p, heading } = along(road.pts, dir === 1 ? road.trim[0] : road.length - road.trim[1]);
    const half = (widthOf(road, this.map.laneWidth) / 2) * dir;
    return [p[0] + Math.sin(heading) * half, p[1] - Math.cos(heading) * half, p[2]];
  }

  /** 인도가 시작하는 곳과 끝나는 곳에서 걸어가는 방향 */
  private wayAtStart({ road, dir }: Side): number {
    return along(road.pts, dir === 1 ? road.trim[0] : road.length - road.trim[1]).heading + (dir === 1 ? 0 : Math.PI);
  }

  private wayAtEnd(side: Side): number {
    const { pts } = this.kerb(side);
    const end = pts[pts.length - 1];
    const before = pts.findLast((p) => dist(p, end) > 0.3) ?? pts[0];
    return Math.atan2(end[1] - before[1], end[0] - before[0]);
  }

  private make(side: Side): Path {
    const { pts, corner } = this.kerb(side);
    const line = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 0.02);
    if (line.length < 2) line.push([line[0][0] + 0.1, line[0][1], line[0][2]]);
    const length = lengthOf(line);
    const n = Math.max(1, Math.round(length / STEP));
    const step = length / n;
    const make = () => new Float32Array(n + 1);
    const path: Path = { length, step, x: make(), y: make(), nx: make(), ny: make(), bend: make(), lo: make(), hi: make(), open: new Uint8Array(n + 1) };
    const z = make();
    for (let i = 0, k = 1, s = 0; i <= n; i++) {
      while (k < line.length - 1 && s + dist(line[k - 1], line[k]) < i * step) s += dist(line[k - 1], line[k++]);
      const t = Math.min(1, (i * step - s) / Math.max(1e-6, dist(line[k - 1], line[k])));
      [path.x[i], path.y[i], z[i]] = [0, 1, 2].map((a) => line[k - 1][a] + (line[k][a] - line[k - 1][a]) * t);
    }
    const way = (i: number) => {
      const [a, b] = [Math.max(0, i - 1), Math.min(n, i + 1)];
      return Math.atan2(path.y[b] - path.y[a], path.x[b] - path.x[a]);
    };
    // 앞뒤 인도와 꺾여 만나면 그 둘레도 모퉁이이다.
    const joints = [
      { at: 0, turn: side.prev ? way(0) - this.wayAtEnd(side.prev) : 0 },
      { at: n, turn: side.next ? this.wayAtStart(side.next) - way(n) : 0 },
    ].filter(({ turn }) => Math.abs(wrapAngle(turn)) > 0.2);
    const wide = [sidewalkOf(side.road), side.next ? sidewalkOf(side.next.road) : sidewalkOf(side.road)];
    const gaps: [number, number][][] = [];
    for (let i = 0; i <= n; i++) {
      const heading = way(i);
      [path.nx[i], path.ny[i]] = [Math.sin(heading), -Math.cos(heading)];
      const [a, b] = [Math.max(0, i - 2), Math.min(n, i + 2)];
      path.bend[i] = b > a ? -wrapAngle(way(b) - way(a)) / ((b - a) * step) : 0;
      const s = i * step;
      const w = s <= corner || length - corner < 0.1 ? wide[0] : wide[0] + ((wide[1] - wide[0]) * (s - corner)) / (length - corner);
      // 모퉁이가 급하면 안쪽으로 너무 들어가 길이 꼬이지 않게 한다.
      const most = Math.min(w - EDGE.yard, path.bend[i] > 0.02 ? Math.max(1, 0.75 / path.bend[i]) : Infinity);
      const flat = Math.abs(z[i]) < 0.05 && this.terrain.at(path.x[i] + path.nx[i], path.y[i] + path.ny[i]) < 0.2;
      const runs = flat ? this.gapsAt(path.x[i], path.y[i], path.nx[i], path.ny[i], most) : [];
      const shy = Math.abs(path.bend[i]) > 0.03 || joints.some(({ at }) => Math.abs(i - at) < 3) ? EDGE.corner : EDGE.easy;
      for (const run of runs) run[0] = Math.max(run[0], Math.min(shy, run[1] - 0.5));
      gaps.push(runs);
    }
    const free = weave(gaps);
    free.forEach((run, i) => (path.open[i] = run ? 1 : 0));
    closeShort(path);
    this.calm(path, free);
    return path;
  }

  /** 연석의 한 점에서 바깥쪽으로 가며 벽과 기둥에 걸리지 않는 폭들. 앞뒤로 반 토막까지 살펴 사이에 선 기둥을 놓치지 않는다. */
  private gapsAt(x: number, y: number, nx: number, ny: number, most: number): [number, number][] {
    const walls: Wall[] = [];
    const [ex, ey] = [x + nx * most, y + ny * most];
    const [x0, x1, y0, y1] = [Math.min(x, ex) - 1.2, Math.max(x, ex) + 1.2, Math.min(y, ey) - 1.2, Math.max(y, ey) + 1.2];
    this.walls.within(x0, y0, x1, y1, (wall) => {
      const { a, b, radius: r } = wall;
      const off = Math.max(a[0], b[0]) + r < x0 || Math.min(a[0], b[0]) - r > x1 || Math.max(a[1], b[1]) + r < y0 || Math.min(a[1], b[1]) - r > y1;
      if (!off && wall.low < 1.6 && wall.high > 0.3) walls.push(wall);
    });
    const [tx, ty] = [(-ny * STEP) / 2, (nx * STEP) / 2];
    // 옆에 다른 도로가 붙어 있는 곳만 그 노면을 피한다.
    const busy = this.onRoad(ex, ey) || this.onRoad((x + ex) / 2, (y + ey) / 2) || this.onRoad(x + nx * EDGE.kerb, y + ny * EDGE.kerb);
    const found: [number, number][] = [];
    const fine = 0.12;
    if (!walls.length && !busy) {
      const to = EDGE.kerb + Math.floor((most - EDGE.kerb) / fine) * fine;
      return to - EDGE.kerb > SLIM ? [[EDGE.kerb, to]] : [];
    }
    let from = -1;
    const close = (to: number) => {
      if (from >= 0 && to - from > SLIM) found.push([from, to]);
      from = -1;
    };
    let d = EDGE.kerb;
    for (; d <= most; d += fine) {
      const p = [x + nx * d, y + ny * d];
      // 다른 도로 너머의 땅은 이 인도가 아니다.
      if (busy && this.onRoad(p[0], p[1])) break;
      const [a, b] = [[p[0] - tx, p[1] - ty], [p[0] + tx, p[1] + ty]] as const;
      const hit = walls.filter((w) => Math.min(distToSegment(a, w.a, w.b), distToSegment(b, w.a, w.b), distToSegment(w.a, a, b), distToSegment(w.b, a, b)) < BODY + SPARE + w.radius);
      if (hit.some((w) => !w.radius && w.high > HOUSE)) break;
      if (hit.length) close(d - fine);
      else if (from < 0) from = d;
    }
    close(d - fine);
    return found;
  }

  /** 차가 다니는 노면이거나 바로 그 가장자리인지 */
  private onRoad(x: number, y: number): boolean {
    return this.roads.clearance(x, y, 0.3) < 0.25;
  }

  /** 앞뒤에서 가장 좁은 폭에 맞춘 뒤 고르게 편다. */
  private calm({ lo, hi, open, step }: Path, free: readonly ([number, number] | null)[]): void {
    const n = free.length - 1;
    const tight = (i: number, reach: number): [number, number] => {
      let [a, b] = [-Infinity, Infinity];
      for (let k = Math.max(0, i - reach); k <= Math.min(n, i + reach); k++) {
        if (!open[k]) continue;
        a = Math.max(a, free[k]![0]);
        b = Math.min(b, free[k]![1]);
      }
      return [a, b];
    };
    const far = Math.round(CALM / step);
    const chosen = free.map((run, i): [number, number] => {
      if (!open[i]) return [NaN, NaN];
      for (const reach of [far, Math.round(far / 2), 1]) {
        const [a, b] = tight(i, reach);
        if (b - a > 0.45) return [a, b];
      }
      return run!;
    });
    const spread = Math.max(1, Math.round(3 / step));
    for (let i = 0; i <= n; i++) {
      let [a, b, count] = [0, 0, 0];
      for (let k = Math.max(0, i - spread); k <= Math.min(n, i + spread); k++) {
        if (!open[k]) continue;
        [a, b, count] = [a + chosen[k][0], b + chosen[k][1], count + 1];
      }
      [lo[i], hi[i]] = count ? [a / count, b / count] : [1, 1];
      if (!open[i]) continue;
      // 고르게 펴느라 기둥 안으로 들어가지 않게 한다.
      const [near, far] = free[i]!;
      [lo[i], hi[i]] = [Math.max(lo[i], near), Math.min(hi[i], far)];
      if (lo[i] > hi[i]) lo[i] = hi[i] = (near + far) / 2;
    }
  }

  /** 연석에서 볼 때 건물 벽 너머에 있는 자리인지 */
  private housed(path: Path, s: number, p: Pt3): boolean {
    const kerb: Pt3 = [0, 0, 0];
    placeOn(path, s, 0, kerb);
    let found = false;
    this.walls.within(Math.min(kerb[0], p[0]), Math.min(kerb[1], p[1]), Math.max(kerb[0], p[0]), Math.max(kerb[1], p[1]), (w) => {
      found ||= !w.radius && w.high > HOUSE && w.low < 1.6 && intersect(kerb, p, w.a, w.b) !== null;
    });
    return found;
  }

  /** 양쪽 끝에 사람이 설 자리가 있어 건널 수 있는지 */
  usable({ gates }: Crossing): boolean {
    return gates.every((gate) => this.slotsOf(gate).length >= 4 && this.openAt(gate));
  }

  private openAt({ side, s }: Gate): boolean {
    const { open, step } = this.path(side);
    return open[Math.min(open.length - 1, Math.round(s / step))] === 1;
  }

  /** 횡단보도 앞에서 기다리는 자리. 앞줄부터이고, 건너는 쪽의 오른쪽이 먼저이다. */
  slotsOf(gate: Gate): Slot[] {
    let made = this.slots.get(gate);
    if (made) return made;
    made = [];
    const path = this.path(gate.side);
    const half = gate.crossing.width / 2;
    // 건너는 방향
    const { line, length } = gate.crossing;
    const [here, there] = gate.end === 0 ? [line[0], line[line.length - 1]] : [line[line.length - 1], line[0]];
    const [dx, dy] = [(there[0] - here[0]) / length, (there[1] - here[1]) / length];
    const deep = sidewalkOf(gate.side.road) - EDGE.yard;
    const p: Pt3 = [0, 0, 0];
    for (let d = 0.6; d <= Math.min(deep, 2.9); d += ROW.deep) {
      const row: Slot[] = [];
      for (let e = -half + 0.2; e <= half; e += ROW.wide) {
        const s = gate.s + e;
        if (s < 0 || s > path.length || !path.open[Math.round(s / path.step)]) continue;
        placeOn(path, s, d, p);
        // 모퉁이에서는 인도가 돌아가므로 횡단보도 앞을 벗어난 자리는 뺀다.
        const [ox, oy] = [p[0] - here[0], p[1] - here[1]];
        if (Math.abs(ox * dy - oy * dx) > half + 0.2) continue;
        if (this.walls.clear(p[0], p[1], BODY) && !this.onRoad(p[0], p[1]) && !this.housed(path, s, p)) row.push({ s, d });
      }
      made.push(...row.sort((a, b) => Math.abs(a.s - gate.s - half * 0.4) - Math.abs(b.s - gate.s - half * 0.4)));
    }
    this.slots.set(gate, made);
    return made;
  }
}

/** 자리마다 비어 있는 폭들 가운데 하나씩 고른다. 넓은 곳이 좋지만, 기둥의 이쪽저쪽을 오가지 않고 앞뒤로 이어지는 것이 먼저이다. */
function weave(gaps: readonly (readonly [number, number][])[]): ([number, number] | null)[] {
  const cost: number[][] = [];
  const back: number[][] = [];
  gaps.forEach((runs, i) => {
    const before = gaps[i - 1] ?? [];
    back.push([]);
    cost.push(
      runs.map(([a, b], k) => {
        let [least, from] = [before.length ? Infinity : 0, -1];
        before.forEach(([c, d], n) => {
          // 0.2m는 겹쳐야 이어진 것으로 본다.
          const total = cost[i - 1][n] + Math.max(0, Math.max(a, c) + 0.2 - Math.min(b, d)) * 8;
          if (total < least) [least, from] = [total, n];
        });
        back[i][k] = from;
        return least - Math.min(1, b - a);
      }),
    );
  });
  const chosen: ([number, number] | null)[] = gaps.map(() => null);
  for (let i = gaps.length - 1, k = -1; i >= 0; i--) {
    if (!gaps[i].length) {
      k = -1;
      continue;
    }
    if (k < 0) k = cost[i].indexOf(Math.min(...cost[i]));
    chosen[i] = gaps[i][k];
    k = back[i][k];
  }
  return chosen;
}

/** 양쪽이 막힌 짧은 토막은 갇히는 곳이므로 함께 막는다. */
function closeShort({ open, step }: Path): void {
  const last = open.length - 1;
  for (let i = 1; i <= last; i++) {
    if (!open[i] || open[i - 1]) continue;
    let end = i;
    while (end < last && open[end + 1]) end++;
    if (end < last && (end - i) * step < 8) open.fill(0, i, end + 1);
    i = end;
  }
}

/** 연결로로 둘러싸여 몇 토막 만에 제자리로 돌아오는 땅 */
function isIsland(side: Side): boolean {
  let [length, link] = [0, false];
  for (let at: Side | null = side, i = 0; at && i < 6; at = at.next, i++) {
    if (i > 0 && at === side) return link && length < 220;
    length += at.road.length - at.road.trim[0] - at.road.trim[1];
    link ||= at.road.link;
  }
  return false;
}

/** 인도의 (s, d) 자리 */
export function placeOn({ x, y, nx, ny, step }: Path, s: number, d: number, out: number[]): void {
  const last = x.length - 1;
  const at = Math.min(last, Math.max(0, s / step));
  const i = Math.min(last - 1, Math.floor(at));
  const t = at - i;
  out[0] = x[i] + (x[i + 1] - x[i]) * t + (nx[i] + (nx[i + 1] - nx[i]) * t) * d;
  out[1] = y[i] + (y[i + 1] - y[i]) * t + (ny[i] + (ny[i + 1] - ny[i]) * t) * d;
  out[2] = 0;
}

/** (x, y)와 가장 가까운 연석의 자리와 거기서 떨어진 거리 */
export function locate({ x, y, nx, ny, step }: Path, px: number, py: number): { s: number; d: number } {
  let best = 0;
  let least = Infinity;
  for (let i = 0; i < x.length; i++) {
    const far = (x[i] - px) ** 2 + (y[i] - py) ** 2;
    if (far < least) [best, least] = [i, far];
  }
  const [dx, dy] = [px - x[best], py - y[best]];
  // 연석을 따라가는 방향은 바깥쪽 방향을 왼쪽으로 돌린 것이다.
  const s = best * step + dy * nx[best] - dx * ny[best];
  return { s: Math.min((x.length - 1) * step, Math.max(0, s)), d: dx * nx[best] + dy * ny[best] };
}
