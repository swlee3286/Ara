/**
 * 시험 코스 만들기. 출발한 곳에서 갈 수 있는 길을 무작위로 이어 후보를 200개 만들고, 조건에 맞는 것 가운데 하나를 고른다.
 * 번호가 같으면 어느 컴퓨터에서나 같은 코스가 나온다. 인터넷이나 AI 서비스는 쓰지 않는다.
 */
import type { Start, Starts } from '../car/start';
import { along, dist, nearest } from '../map/geom';
import { SOLID } from '../map/marks';
import { random } from '../map/random';
import type { Lane, MapData, Pt, Turn } from '../map/types';
import type { Goal } from './guide';
import type { Link, Route, Router } from './route';

/** 코스가 갖춰야 할 조건 */
export const WANT = { length: [3000, 5000], left: 2, right: 2, signals: 4, changes: 2 } as const;
/** 한 번에 만들어 보는 후보의 수와, 출발하는 자리마다 만들 수 있는 길의 수 */
const TRIES = 200;
const WALKS = 1000;
/** 후보 하나를 만들면서 이어 볼 수 있는 도로의 수 */
const PATIENCE = 150;

/** 차로를 한 번 바꾸는 데 넉넉한 거리(m). 30m 전부터 방향지시등을 켜고, 옮겨 간 뒤에 다시 살피는 거리까지 */
const CHANGE = 70;
/** 교차로를 막 지난 곳에서는 차로를 바꾸지 않는다(m). */
const SETTLE = 15;
/** 차를 세우는 자리가 교차로, 횡단보도, 버스정류장에서 떨어져 있어야 하는 거리(m) */
const CLEAR = { junction: 25, crosswalk: 12, bus: 15 };

/** 무작위로 고를 때 어느 길을 얼마나 자주 고르는지 */
const LIKE = { secondary: 8, tertiary: 8, residential: 1, unclassified: 1 };
const WAY: Record<Turn['kind'], number> = { straight: 1, merge: 1, left: 1, right: 1, uturn: 0.3 };
/** 아직 모자란 것(좌회전, 우회전, 차로 변경)이 들어 있는 길은 이만큼 더 자주 고른다. */
const LACK = 2.5;

export interface Facts {
  left: number;
  right: number;
  uturn: number;
  /** 지나는 신호 교차로의 수 */
  signals: number;
  /** 차로를 바꿔야 하는 도로의 수 */
  changes: number;
}

export interface Course {
  /** 숫자 여덟 개. 앞의 넷은 출발하는 자리, 다음 셋은 길, 마지막은 잘못 적지 않았는지 확인하는 숫자다. */
  number: string;
  start: Start;
  goal: Goal;
  route: Route;
  facts: Facts;
}

/** 번호를 읽기 쉽게 둘로 나눠 적는다. */
export const spaced = (number: string): string => `${number.slice(0, 4)}-${number.slice(4)}`;

/** 앞의 일곱 숫자로 만드는 확인 숫자. 하나만 잘못 적어도 달라진다. */
const check = (digits: string): number => [...digits].reduce((sum, d, i) => sum + Number(d) * [3, 7, 9, 1][i % 4], 0) % 10;

const numberOf = (start: number, walk: number): string => {
  const digits = String(start).padStart(4, '0') + String(walk).padStart(3, '0');
  return digits + check(digits);
};

const key = (road: number, dir: number): string => `${road}:${dir}`;

/** 도로 끝에서 갈 수 있는 길 하나 */
interface Move {
  leave: Lane;
  turn: Turn;
  /** 차로를 바꾸는 횟수 */
  moves: number;
  like: number;
}

export class Courses {
  private readonly map: MapData;
  /** 막다른 길이나 지도 밖으로 이어지지 않는 도로와 방향 */
  private readonly open: Set<string>;
  private readonly rests = new Map<number, number[]>();

  constructor(
    private readonly router: Router,
    private readonly starts: Starts,
  ) {
    this.map = router.map;
    this.open = this.openRoads();
  }

  /** 번호로 코스를 다시 만든다. 없는 번호면 null */
  find(number: string): Course | null {
    const digits = number.replace(/\D/g, '');
    if (digits.length !== 8 || check(digits.slice(0, 7)) !== Number(digits[7])) return null;
    const start = this.starts.at(Number(digits.slice(0, 4)));
    return start && this.trace(start, Number(digits.slice(4, 7)));
  }

  /**
   * 새 코스를 만든다. 조건에 맞는 것이 없으면 길이, 차로 변경, 신호 교차로 순서로 조건을 풀고,
   * 같은 만큼 맞으면 최근에 달린 길과 가장 적게 겹치는 것을 고른다.
   * 가려는 쪽이 막다른 길이거나 지도 밖이면 반대쪽으로 출발한다. 갈 곳이 없으면 null
   */
  make(start: Start, recent: readonly string[] = [], chance: () => number = Math.random): Course | null {
    const past = new Map<number, number>();
    for (const number of recent) for (const { road } of this.find(number)?.route.legs ?? []) past.set(road, (past.get(road) ?? 0) + 1);
    const first = Math.floor(chance() * WALKS);
    let best: { course: Course; rank: number[] } | null = null;
    for (const from of [start, this.starts.opposite(start)]) {
      if (!from || best?.rank[0] === 0) break;
      for (let i = 0; i < TRIES; i++) {
        const course = this.trace(from, (first + i) % WALKS);
        if (!course) continue;
        const again = course.route.legs.reduce((sum, { road, from, to }) => sum + (to - from) * (past.get(road) ?? 0), 0);
        const rank = [...gradeOf(course), again];
        if (!best || less(rank, best.rank)) best = { course, rank };
      }
    }
    return best?.course ?? null;
  }

  private trace(start: Start, walk: number): Course | null {
    const route = this.walk(start, start.id * WALKS + walk);
    if (!route) return null;
    const { road, s1 } = route.legs[route.legs.length - 1];
    const [x, y] = route.path[route.path.length - 1];
    return { number: numberOf(start.id, walk), start, goal: { road, s: s1, p: [x, y], name: '도착 지점' }, route, facts: this.factsOf(route) };
  }

  private factsOf({ legs, steps }: Route): Facts {
    const count = (kind: string) => steps.filter((s) => s.kind === kind).length;
    const lit = legs.flatMap(({ turn }) => (turn && this.map.junctions[turn.junction].signal ? [turn.junction] : []));
    return { left: count('left'), right: count('right'), uturn: count('uturn'), signals: new Set(lit).size, changes: legs.filter((l) => l.enter !== l.leave).length };
  }

  /** 무작위로 길을 이어 간다. 막히면 한 갈래 물러나 다른 길로 가 본다. seed가 같으면 늘 같은 길이 나온다. */
  private walk(start: Start, seed: number): Route | null {
    const { lanes, roads } = this.map;
    const r = random(seed);
    const [least, most] = WANT.length;
    const want = least + r() * (most - least);
    const begin = { road: start.road, s: nearest(roads[start.road].pts, [start.x, start.y]).s };
    const links: Link[] = [];
    let end: { links: Link[]; at: number; far: number } | null = null;
    let tries = 0;
    /** enter 차로의 at 지점부터 이어 간다. far는 지금까지 온 거리. 넉넉히 이어졌으면 true */
    const go = (enter: Lane, at: number, far: number): boolean => {
      tries++;
      const stop = this.restOn(enter, at, r());
      const total = stop ? far + stop.at - at : 0;
      if (stop && total > (end?.far ?? 0) && total <= most) end = { links: [...links, { enter, leave: stop.lane, turn: null }], at: stop.at, far: total };
      if (total >= want) return total <= most;
      if (far > most) return false;
      for (const { leave, turn } of shuffled(this.movesFrom(enter, at, links), r)) {
        const next = lanes[turn.to];
        links.push({ enter, leave, turn });
        if (go(next, 0, far + this.router.lengthOf(enter) - at + dist(leave.pts[leave.pts.length - 1], next.pts[0]))) return true;
        links.pop();
        if (tries > PATIENCE) return false;
      }
      return false;
    };
    const first = lanes[start.lane];
    go(first, this.router.inLane(first, begin), 0);
    if (!end) return null;
    const { links: chain, at } = end as { links: Link[]; at: number };
    const { leave } = chain[chain.length - 1];
    return this.router.build(chain, begin, { road: leave.road, s: nearest(roads[leave.road].pts, along(leave.pts, at).p).s }, '도착 지점');
  }

  /** 이 차로의 at 지점에서 무리하지 않고 갈 수 있는 길. 지나온 도로로는 다시 가지 않는다. */
  private movesFrom(enter: Lane, at: number, links: readonly Link[]): Move[] {
    const { lanes, roads } = this.map;
    const used = new Set([enter.road, ...links.map((l) => l.enter.road)]);
    const count = (kind: Turn['kind']) => links.filter((l) => l.turn?.kind === kind).length;
    const lack = { left: count('left') < WANT.left, right: count('right') < WANT.right, change: links.filter((l) => l.enter !== l.leave).length < WANT.changes };
    const best = new Map<string, Move>();
    for (const leave of this.router.lanesOf(enter.road, enter.dir)) {
      const moves = Math.abs(leave.index - enter.index);
      if (!this.roomy(moves, this.router.lengthOf(leave) - at - SOLID[roads[leave.road].cls])) continue;
      for (const turn of this.router.exitsOf(leave)) {
        const { road: id, dir } = lanes[turn.to];
        const road = roads[id];
        const name = key(id, dir);
        // 유턴한 바로 다음에만 달려온 도로의 반대쪽을 달린다.
        if (!this.open.has(name) || (used.has(id) && !(turn.kind === 'uturn' && id === enter.road))) continue;
        const old = best.get(name);
        if (old && old.moves <= moves) continue;
        const wanted = Number(turn.kind !== 'straight' && lack[turn.kind as 'left' | 'right']) + Number(moves > 0 && lack.change);
        best.set(name, { leave, turn, moves, like: WAY[turn.kind] * LIKE[road.cls] * (road.shared ? 0.2 : 1) * LACK ** wanted });
      }
    }
    return [...best.values()];
  }

  /** room 안에서 차로를 n번 바꿀 수 있는지 */
  private roomy(n: number, room: number): boolean {
    return n === 0 || room >= SETTLE + n * CHANGE;
  }

  /** 이 도로에서 시험을 마치고 차를 세울 자리. 맨 오른쪽 차로에서 찾는다. */
  private restOn(enter: Lane, at: number, luck: number): { lane: Lane; at: number } | null {
    const lane = this.router.lanesOf(enter.road, enter.dir).at(-1)!;
    const free = this.restsOf(lane).filter((s) => s > at + 40 && this.roomy(lane.index - enter.index, s - at));
    return free.length ? { lane, at: free[Math.floor(luck * free.length)] } : null;
  }

  /** 차를 세울 수 있는 자리들. 차로 시작점에서 잰 거리 */
  private restsOf(lane: Lane): number[] {
    const known = this.rests.get(lane.id);
    if (known) return known;
    const { roads, crosswalks, busStops } = this.map;
    const road = roads[lane.road];
    const walks = crosswalks.filter((c) => c.road === road.id);
    const list: number[] = [];
    const total = this.router.lengthOf(lane);
    for (let at = CLEAR.junction; !road.link && !road.shared && at <= total - CLEAR.junction; at += 10) {
      const { p } = along(lane.pts, at);
      const { s } = nearest(road.pts, p);
      const spot: Pt = [p[0], p[1]];
      if (Math.abs(p[2]) > 0.02 || road.zones.some(([a, b]) => s > a - 5 && s < b + 5)) continue;
      if (walks.some((c) => Math.abs(c.s - s) < c.width / 2 + CLEAR.crosswalk) || busStops.some((b) => dist(b.p, spot) < CLEAR.bus)) continue;
      list.push(at);
    }
    this.rests.set(lane.id, list);
    return list;
  }

  private openRoads(): Set<string> {
    const { lanes } = this.map;
    const next = new Map<string, Set<string>>();
    for (const lane of lanes) {
      const name = key(lane.road, lane.dir);
      const to = next.get(name) ?? new Set();
      for (const turn of this.router.exitsOf(lane)) to.add(key(lanes[turn.to].road, lanes[turn.to].dir));
      next.set(name, to);
    }
    // 막다르거나 지도 끝에 닿는 도로를 없애고, 그 때문에 갈 곳이 없어진 도로를 다시 없앤다.
    for (let before = -1; before !== next.size; ) {
      before = next.size;
      for (const [name, to] of next) if (![...to].some((k) => next.has(k))) next.delete(name);
    }
    return new Set(next.keys());
  }
}

/** 조건에 얼마나 맞는지. 앞의 숫자는 풀어야 하는 조건의 단계(0이면 모두 맞음), 뒤는 길이가 벗어난 만큼(500m 단위) */
export function gradeOf({ route: { length }, facts }: Course): [level: number, lack: number] {
  const [least, most] = WANT.length;
  const lack = Math.max(0, least - length, length - most);
  if (facts.left < WANT.left || facts.right < WANT.right) return [4, Math.ceil(lack / 500)];
  if (facts.signals < WANT.signals) return [3, Math.ceil(lack / 500)];
  if (facts.changes < WANT.changes) return [2, Math.ceil(lack / 500)];
  return lack ? [1, Math.ceil(lack / 500)] : [0, 0];
}

/** 자주 고를 것이 앞에 오기 쉽게 섞는다. */
function shuffled(moves: readonly Move[], r: () => number): Move[] {
  return moves
    .map((move) => ({ move, at: -Math.log(1 - r()) / move.like }))
    .sort((a, b) => a.at - b.at)
    .map(({ move }) => move);
}

/** 앞의 숫자부터 차례로 견준다. */
function less(a: readonly number[], b: readonly number[]): boolean {
  const i = a.findIndex((v, k) => v !== b[k]);
  return i >= 0 && a[i] < b[i];
}
