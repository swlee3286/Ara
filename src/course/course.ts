/**
 * 시험 코스 만들기. 출발한 곳에서 갈 수 있는 길을 무작위로 이어 후보를 200개 만들고, 조건에 맞는 것 가운데 하나를 고른다.
 * 번호가 같으면 어느 컴퓨터에서나 같은 코스가 나온다. 인터넷이나 AI 서비스는 쓰지 않는다.
 */
import type { Start, Starts } from '../car/start';
import { along, dist, nearest } from '../map/geom';
import { SOLID, stopZones } from '../map/marks';
import { random } from '../map/random';
import type { Lane, MapData, Road, Turn } from '../map/types';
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
/** 마칠 때 세운 차의 앞뒤에 남겨야 하는 거리(m). 차를 세워도 되는 구간의 끝에서 잰다. */
const ROOM = 6;

/** 무작위로 고를 때 어느 길을 얼마나 자주 고르는지. 골목은 큰길로 나오기까지 이만큼(m) 더 달려야 할 때마다 1/e로 줄인다. */
const LIKE = 8;
const ALLEY = 100;
const WAY: Record<Turn['kind'], number> = { straight: 1, merge: 1, left: 1, right: 1, uturn: 0.3 };
/** 골목에서 마칠 수 있을 때 정말 거기서 마칠 확률 */
const HOME = 0.2;
/** 코스에서 골목이 차지해도 되는 비율과, 그보다 많은 골목 1m를 겹치는 길 몇 m로 칠지 */
const WINDING = { free: 0.1, weight: 3 };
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

/** 새 코스를 만들 때 바라는 것 */
export interface Wish {
  /** 최근에 달린 코스의 번호. 이것들과 덜 겹치게 만든다. */
  recent?: readonly string[];
  /** 고르지 않을 번호 */
  skip?: ReadonlySet<string>;
  /** 0에서 1 사이의 숫자를 무작위로 내놓는 것 */
  chance?: () => number;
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
/** 골목이 아닌 길 */
const isBig = ({ cls }: Road): boolean => cls === 'secondary' || cls === 'tertiary';

/** 도로 끝에서 갈 수 있는 길 하나 */
interface Move {
  leave: Lane;
  turn: Turn;
  /** 차로를 바꾸는 횟수 */
  moves: number;
  /** 가려는 도로 번호와, 이 길을 얼마나 자주 고를지 */
  road: number;
  like: number;
}

/** 길을 이어 가는 동안 지금까지 이은 것 */
interface Past {
  roads: Set<number>;
  left: number;
  right: number;
  changes: number;
}

export class Courses {
  private readonly map: MapData;
  /** 막다른 길이나 지도 밖으로 이어지지 않는 도로와 방향마다, 큰길로 나오기까지 달려야 하는 거리(m). 큰길이면 0 */
  private readonly open: Map<string, number>;
  private readonly rests = new Map<number, number[]>();
  private readonly ways = new Map<number, Move[]>();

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
   * 가려는 쪽이 막다른 길이거나 지도 밖이면 반대쪽으로 출발한다. 좌회전과 우회전도 모자란 길밖에 없으면 null
   */
  make(start: Start, { recent = [], skip = new Set(), chance = Math.random }: Wish = {}): Course | null {
    const past = new Map<number, number>();
    for (const number of recent) for (const { road } of this.find(number)?.route.legs ?? []) past.set(road, (past.get(road) ?? 0) + 1);
    const first = Math.floor(chance() * WALKS);
    let best: { course: Course; rank: number[] } | null = null;
    for (const from of [start, this.starts.opposite(start)]) {
      if (!from || best?.rank[0] === 0) break;
      for (let i = 0; i < TRIES; i++) {
        const course = this.trace(from, (first + i) % WALKS);
        if (!course || skip.has(course.number)) continue;
        const again = course.route.legs.reduce((sum, { road, from, to }) => sum + (to - from) * (past.get(road) ?? 0), 0);
        const rank = [...gradeOf(course), again + this.windingOf(course.route)];
        if (rank[0] < NONE && (!best || less(rank, best.rank))) best = { course, rank };
      }
    }
    return best?.course ?? null;
  }

  /** 골목을 맴도는 정도. 겹치는 길을 피하느라 골목만 고르지 않게, 골목이 많은 만큼(m) 겹치는 길로 친다. */
  private windingOf({ legs, length }: Route): number {
    const alley = legs.reduce((sum, { road, from, to }) => sum + (isBig(this.map.roads[road]) ? 0 : to - from), 0);
    return Math.max(0, alley - length * WINDING.free) * WINDING.weight;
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
    /** 지나온 도로와, 지금까지 한 좌회전, 우회전, 차로 변경의 수 */
    const past: Past = { roads: new Set([start.road]), left: 0, right: 0, changes: 0 };
    let end: { links: Link[]; at: number; far: number } | null = null;
    let tries = 0;
    /** enter 차로의 at 지점부터 이어 간다. far는 지금까지 온 거리. 넉넉히 이어졌으면 true */
    const go = (enter: Lane, at: number, far: number): boolean => {
      tries++;
      const stop = this.restOn(enter, at, r());
      const total = stop ? far + stop.at - at : 0;
      if (stop && total > (end?.far ?? 0) && total <= most) end = { links: [...links, { enter, leave: stop.lane, turn: null }], at: stop.at, far: total };
      if (Math.max(far, total) > most) return false;
      // 골목이면 되도록 큰길까지 더 가서 마친다.
      if (total >= want && (isBig(this.map.roads[enter.road]) || r() < HOME)) return true;
      for (const { leave, turn, road } of shuffled(this.movesFrom(enter, at, past), r)) {
        const next = lanes[turn.to];
        const fresh = !past.roads.has(road);
        const count = (by: 1 | -1) => {
          if (turn.kind === 'left' || turn.kind === 'right') past[turn.kind] += by;
          if (leave !== enter) past.changes += by;
        };
        links.push({ enter, leave, turn });
        past.roads.add(road);
        count(1);
        if (go(next, 0, far + this.router.lengthOf(enter) - at + dist(leave.pts[leave.pts.length - 1], next.pts[0]))) return true;
        links.pop();
        if (fresh) past.roads.delete(road);
        count(-1);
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
  private movesFrom(enter: Lane, at: number, { roads, left, right, changes }: Past): Move[] {
    const list: Move[] = [];
    for (const move of this.waysFrom(enter, at)) {
      const { kind } = move.turn;
      // 유턴한 바로 다음에만 달려온 도로의 반대쪽을 달린다.
      if (roads.has(move.road) && !(kind === 'uturn' && move.road === enter.road)) continue;
      let { like } = move;
      if ((kind === 'left' && left < WANT.left) || (kind === 'right' && right < WANT.right)) like *= LACK;
      if (move.moves && changes < WANT.changes) like *= LACK;
      list.push({ ...move, like });
    }
    return list;
  }

  /** 이 차로의 at 지점에서 도로 끝까지 가는 동안 차로를 바꿔 갈 수 있는 길. 같은 도로로 가는 길이 여럿이면 차로를 가장 덜 바꾸는 것 */
  private waysFrom(enter: Lane, at: number): Move[] {
    const known = at === 0 && this.ways.get(enter.id);
    if (known) return known;
    const { lanes, roads } = this.map;
    const best = new Map<string, Move>();
    for (const leave of this.router.lanesOf(enter.road, enter.dir)) {
      const moves = Math.abs(leave.index - enter.index);
      if (!this.roomy(moves, this.router.lengthOf(leave) - at - SOLID[roads[leave.road].cls])) continue;
      for (const turn of this.router.exitsOf(leave)) {
        const { road, dir } = lanes[turn.to];
        const name = key(road, dir);
        if (!this.open.has(name) || (best.get(name)?.moves ?? Infinity) <= moves) continue;
        const alley = this.open.get(name)!;
        const like = alley ? Math.exp(-alley / ALLEY) * (roads[road].shared ? 0.3 : 1) : LIKE;
        best.set(name, { leave, turn, moves, road, like: like * WAY[turn.kind] });
      }
    }
    const list = [...best.values()];
    if (at === 0) this.ways.set(enter.id, list);
    return list;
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
    const road = this.map.roads[lane.road];
    const free = stopZones(this.map, road)[lane.dir === 1 ? 0 : 1];
    const list: number[] = [];
    for (let at = 5; free.length && at < this.router.lengthOf(lane); at += 10) {
      const { s } = nearest(road.pts, along(lane.pts, at).p);
      if (free.some(([a, b]) => s >= a + ROOM && s <= b - ROOM)) list.push(at);
    }
    this.rests.set(lane.id, list);
    return list;
  }

  private openRoads(): Map<string, number> {
    const { lanes, roads } = this.map;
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
    const alley = new Map([...next.keys()].map((name) => [name, isBig(roads[parseInt(name)]) ? 0 : Infinity]));
    for (let changed = true; changed; ) {
      changed = false;
      for (const [name, to] of next) {
        const far = roads[parseInt(name)].length + Math.min(...[...to].map((k) => alley.get(k) ?? Infinity));
        if (far >= alley.get(name)!) continue;
        alley.set(name, far);
        changed = true;
      }
    }
    return alley;
  }
}

/** 풀어 줄 수 없는 조건이 모자란 단계 */
const NONE = 4;

/** 조건에 얼마나 맞는지. 앞의 숫자는 풀어야 하는 조건의 단계(0이면 모두 맞음), 뒤는 길이가 벗어난 만큼(500m 단위) */
export function gradeOf({ route: { length }, facts }: Course): [level: number, lack: number] {
  const [least, most] = WANT.length;
  const lack = Math.max(0, least - length, length - most);
  if (facts.left < WANT.left || facts.right < WANT.right) return [NONE, Math.ceil(lack / 500)];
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
