/**
 * 신호등 순서. 지도만 보고 교차로마다 신호 순서와 시간을 정하고, 어느 때에 어떤 불이 켜지는지 알려 준다.
 *
 * 실제 신호 시간은 지도에 없어서 차로 수와 횡단보도 길이로 정한 추정값이다. 큰길은 양쪽 직진 다음에 양쪽 좌회전,
 * 한 차로로 들어오는 길은 한 방향씩 직진과 좌회전을 함께 보낸다. 우회전은 따로 신호가 없고 보행자에게 양보한다.
 * 화면 코드를 쓰지 않는다. 화면과 채점, 다른 차와 보행자가 모두 이것을 본다.
 */
import { bezier, dist, segmentDistance } from '../map/geom';
import { crossingEnds } from '../map/marks';
import type { Crosswalk, Junction, MapData, Pt3, StopLine, Turn } from '../map/types';

/** 황색 시간(초) */
export const YELLOW = 3;
/** 황색이 끝나고 다음 방향이 출발할 때까지 모두 적색인 시간(초). 넓은 교차로는 빠져나가는 데 오래 걸린다. */
const CLEAR = { small: 1, large: 2 };
/** 이보다 넓으면(m) 넓은 교차로로 본다. */
const LARGE = 30;
/** 교차로가 아닌 곳에 있는 보행 신호에서 차가 지나가는 시간(초) */
const MIDWAY = 40;
/** 보행 신호: 깜빡이기 전에 켜져 있는 가장 짧은 시간(초)과 깜빡이는 동안 걷는 빠르기(m/s) */
const WALK = { start: 5, pace: 1.3 };
/** 같이 녹색이 되는 두 방향은 가운데 선끼리 이만큼 떨어져 있어야 한다(m). */
export const ROOM = 2.6;

/** 한 바퀴 안에서 [켜지는 때, 꺼지는 때] */
export type Window = readonly [from: number, to: number];

/** 교차로로 들어오는 방향 하나. 정지선 하나와 짝이다. */
export interface Approach {
  /** 동네 전체에서 매긴 번호 */
  id: number;
  road: number;
  dir: 1 | -1;
  /** 직진 녹색 시간. 직진이 없는 갈래면 null */
  go: Window | null;
  /** 좌회전과 유턴 화살표 시간. 없으면 null */
  arrow: Window | null;
}

/** 한 갈래를 건너는 보행 신호. 왕복 분리 도로는 횡단보도 두 토막을 한 번에 건넌다. */
export interface Walk {
  id: number;
  crosswalks: Crosswalk[];
  /** 녹색 시간. 한 바퀴에 두 번 이상 건널 수 있는 곳도 있다. */
  green: Window[];
  /** 끝나기 전에 깜빡이는 시간(초) */
  blink: number;
}

export interface Signal {
  /** 교차로 번호. 도로 중간의 보행 신호면 -1 */
  junction: number;
  /** 한 바퀴 도는 시간(초) */
  cycle: number;
  /** 교차로마다 다르게 시작한다. */
  offset: number;
  approaches: Approach[];
  walks: Walk[];
}

export interface Lamps {
  red: boolean;
  yellow: boolean;
  arrow: boolean;
  green: boolean;
}

const within = (w: Window | null, t: number): boolean => w !== null && t >= w[0] && t < w[1];
const fading = (w: Window | null, t: number): boolean => w !== null && t >= w[1] && t < w[1] + YELLOW;
const clock = ({ cycle, offset }: Signal, time: number): number => (((time + offset) % cycle) + cycle) % cycle;

/** 이 방향의 신호등에서 켜져 있는 불. 좌회전 화살표만 켜질 때는 적색도 함께 켜진다. */
export function lampsAt(signal: Signal, { go, arrow }: Approach, time: number): Lamps {
  const t = clock(signal, time);
  const green = within(go, t);
  return {
    green,
    arrow: within(arrow, t),
    yellow: fading(go, t) || fading(arrow, t),
    red: !green && !fading(go, t),
  };
}

/** 보행 신호와 녹색이 끝날 때까지 남은 시간(초) */
export function walkAt(signal: Signal, { green, blink }: Walk, time: number): { lamp: 'stop' | 'go' | 'blink'; left: number } {
  const t = clock(signal, time);
  const now = green.find((w) => within(w, t));
  if (!now) return { lamp: 'stop', left: 0 };
  const left = now[1] - t;
  return { lamp: left <= blink ? 'blink' : 'go', left };
}

export type Say = 'go' | 'yellow' | 'stop' | 'afterStop';
/** 그때 이쪽으로 가도 되는지 묻는 것 */
export type Ask = (kind: Turn['kind'], time: number) => Say;

/** 이 방향으로 가도 되는지. 우회전은 녹색이면 바로, 적색이면 정지선에서 멈춘 뒤에 갈 수 있다. */
export function permission(signal: Signal, approach: Approach, kind: Turn['kind'], time: number): Say {
  const t = clock(signal, time);
  const own = kind === 'left' || kind === 'uturn' ? approach.arrow : approach.go;
  if (within(own, t)) return 'go';
  if (fading(own, t)) return 'yellow';
  return kind === 'right' ? 'afterStop' : 'stop';
}

/** 이 정지선을 보고 있는 신호에 묻는 것. 신호등을 따르는 선이 아니면 null */
export function asker(signals: readonly Signal[], { road, dir, junction, s, rule }: StopLine): Ask | null {
  if (rule !== 'signal') return null;
  const signal = signals.find((g) => (junction >= 0 ? g.junction === junction : g.junction < 0 && g.walks.some((w) => w.crosswalks.some((c) => c.road === road && Math.abs(c.s - s) < 10))));
  const approach = signal?.approaches.find((a) => a.road === road && a.dir === dir);
  return signal && approach ? (kind, time) => permission(signal, approach, kind, time) : null;
}

/** 함께 녹색이 되는 방향들. 방향은 들어오는 갈래의 차례로 적는다. */
interface Phase {
  go: number[];
  arrow: number[];
  /** 함께 건너는 갈래 */
  walk: number[];
}

/** 들어오는 갈래 하나에서 갈 수 있는 길 */
interface Entry {
  arm: number;
  road: number;
  dir: 1 | -1;
  lanes: number;
  through: Turn[];
  left: Turn[];
  /** 곧장 가면 나오는 갈래 */
  ahead: number;
}

/** 두 회전 경로 사이의 가장 가까운 거리 */
export function gapBetween(map: MapData, a: Turn, b: Turn): number {
  const [p, q] = [a, b].map((t) => pathOf(map, t));
  let best = Infinity;
  for (let i = 1; i < p.length; i++) for (let k = 1; k < q.length; k++) best = Math.min(best, segmentDistance(p[i - 1], p[i], q[k - 1], q[k]));
  return best;
}

function pathOf({ lanes }: MapData, { from, to, ctrl }: Turn): Pt3[] {
  const [a, b] = [lanes[from].pts, lanes[to].pts];
  return bezier(a[a.length - 1], ctrl, b[0], 16);
}

const clearOf = (map: MapData, a: readonly Turn[], b: readonly Turn[]): boolean => a.every((s) => b.every((t) => gapBetween(map, s, t) >= ROOM));

export function planSignals(map: MapData): Signal[] {
  const { lanes, stopLines, crosswalks } = map;
  const turnsAt = new Map<number, Turn[]>();
  for (const turn of map.turns) turnsAt.set(turn.junction, [...(turnsAt.get(turn.junction) ?? []), turn]);
  const number = { approach: 0, walk: 0 };
  const signals: Signal[] = [];

  const add = (junction: number, entries: Entry[], phases: Phase[], crossings: Map<number, Crosswalk[]>, large: boolean, seed: number) => {
    const clear = large ? CLEAR.large : CLEAR.small;
    const approaches = entries.map(({ road, dir }): Approach => ({ id: number.approach++, road, dir, go: null, arrow: null }));
    const walks = new Map<number, Walk>();
    for (const [arm, own] of crossings) walks.set(arm, { id: number.walk++, crosswalks: own, green: [], blink: acrossOf(map, own) / WALK.pace });
    let at = 0;
    phases.forEach(({ go, arrow, walk }, i) => {
      const vehicles = [...new Set([...go, ...arrow])];
      const need = [...vehicles.map((k) => greenFor(map, entries[k], go.includes(k))), ...walk.map((arm) => walks.get(arm)!.blink + WALK.start)];
      const end = at + Math.ceil(Math.max(...need));
      for (const k of go) approaches[k].go = [at, end];
      for (const k of arrow) approaches[k].arrow = [at, end];
      for (const arm of walk) {
        const { green } = walks.get(arm)!;
        // 앞 차례에도 건너던 곳은 차가 바뀌는 동안 멈추지 않고 이어서 건넌다.
        if (i && phases[i - 1].walk.includes(arm)) green[green.length - 1] = [green[green.length - 1][0], end];
        else green.push([at, end]);
      }
      at = end + (vehicles.length ? YELLOW : 0) + clear;
    });
    signals.push({ junction, cycle: at, offset: (seed * 37) % at, approaches, walks: [...walks.values()] });
  };

  for (const junction of map.junctions) {
    if (!junction.signal || junction.kind !== 'cross') continue;
    const turns = turnsAt.get(junction.id) ?? [];
    const entries: Entry[] = [];
    junction.arms.forEach(({ in: road }, arm) => {
      const own = turns.filter((t) => lanes[t.from].road === road && armOf(map, junction, t) !== null);
      const line = stopLines.find((l) => l.junction === junction.id && l.road === road);
      if (road < 0 || !line || !own.length) return;
      const through = own.filter((t) => t.kind === 'straight');
      const left = own.filter((t) => t.kind === 'left' || t.kind === 'uturn');
      const count = map.roads[road].lanes[line.dir === 1 ? 0 : 1];
      const ahead = through.length ? armOf(map, junction, through[through.length - 1])! : -1;
      entries.push({ arm, road, dir: line.dir, lanes: count, through, left, ahead });
    });
    const crossings = new Map<number, Crosswalk[]>();
    junction.arms.forEach((arm, i) => {
      const own = crosswalks.filter((c) => c.junction === junction.id && c.signal && (c.road === arm.in || c.road === arm.out));
      if (own.length) crossings.set(i, own);
    });
    add(junction.id, entries, phasesOf(map, junction, entries, crossings), crossings, sizeOf(junction) > LARGE, junction.id);
  }

  // 도로 중간의 보행 신호: 양쪽 차가 가다가 함께 멈추고 사람이 건넌다.
  crosswalks.forEach((crosswalk, i) => {
    if (crosswalk.junction >= 0 || !crosswalk.signal) return;
    const entries = stopLines
      .filter((l) => l.junction < 0 && l.road === crosswalk.road && Math.abs(l.s - crosswalk.s) < 10)
      .map(({ road, dir }): Entry => ({ arm: -1, road, dir, lanes: map.roads[road].lanes[dir === 1 ? 0 : 1], through: [], left: [], ahead: -1 }));
    const crossings = new Map([[0, [crosswalk]]]);
    add(-1, entries, [{ go: entries.map((_, k) => k), arrow: [], walk: [] }, { go: [], arrow: [], walk: [0] }], crossings, false, i);
  });
  return signals;
}

/** 이 길로 나가는 갈래 */
function armOf({ lanes }: MapData, { arms }: Junction, { to }: Turn): number | null {
  const i = arms.findIndex((a) => a.out === lanes[to].road);
  return i < 0 ? null : i;
}

function sizeOf({ polygon }: Junction): number {
  const [xs, ys] = [polygon.map((p) => p[0]), polygon.map((p) => p[1])];
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** 이쪽 보도에서 저쪽 보도까지 건너는 거리. 왕복 분리 도로는 가운데 분리대도 지난다. */
function acrossOf(map: MapData, crossing: Crosswalk[]): number {
  const ends = crossing.flatMap((c) => crossingEnds(map, c));
  return Math.max(...ends.flatMap((a) => ends.map((b) => dist(a, b))));
}

/** 차로 수와 도로 등급으로 정한 녹색 시간(초) */
function greenFor({ roads }: MapData, { arm, road, lanes, through, left }: Entry, go: boolean): number {
  if (arm < 0) return MIDWAY;
  const big = roads[road].cls === 'secondary';
  if (!go) return through.length ? (lanes >= 3 ? 13 : 10) : 13;
  if (lanes === 1) return through.length && left.length ? 13 : 15;
  return lanes >= 3 ? 32 : big ? 25 : 21;
}

/** 부딪히지 않는 방향끼리 묶어 차례를 정한다. */
function phasesOf(map: MapData, junction: Junction, entries: Entry[], crossings: Map<number, Crosswalk[]>): Phase[] {
  const phases: Phase[] = [];
  const all = (i: number): Phase => ({ go: entries[i].through.length || !entries[i].left.length ? [i] : [], arrow: entries[i].left.length ? [i] : [], walk: [] });
  const done = new Set<number>();
  // 넓은 길부터 짝을 짓는다.
  const order = entries.map((_, i) => i).sort((a, b) => entries[b].lanes - entries[a].lanes || a - b);
  for (const i of order) {
    if (done.has(i)) continue;
    const a = entries[i];
    const k = entries.findIndex((e, n) => n !== i && !done.has(n) && e.arm === a.ahead && e.ahead === a.arm);
    done.add(i);
    if (k < 0) {
      phases.push(all(i));
      continue;
    }
    done.add(k);
    const b = entries[k];
    // 좌회전할 차가 직진할 차와 한 차로에 서면 뒤차가 갇히므로 한 방향씩 함께 보낸다.
    const single = [a, b].some((e) => e.lanes === 1 && e.left.length > 0);
    if (single || !clearOf(map, a.through, b.through) || !clearOf(map, a.left, b.left)) {
      phases.push(all(i), all(k));
      continue;
    }
    phases.push({ go: [i, k], arrow: [], walk: [] });
    const arrow = [i, k].filter((n) => entries[n].left.length);
    if (arrow.length) phases.push({ go: [], arrow, walk: [] });
  }

  // 차가 곧장 가거나 왼쪽으로 돌아 지나가는 갈래는 건널 수 없다. 우회전하는 차는 보행자를 기다린다.
  const covered = new Set<number>();
  for (const phase of phases) {
    const busy = new Set<number>();
    for (const [list, kind] of [[phase.go, 'through'], [phase.arrow, 'left']] as const) {
      for (const i of list) {
        busy.add(entries[i].arm);
        for (const turn of entries[i][kind]) busy.add(armOf(map, junction, turn)!);
      }
    }
    phase.walk = [...crossings.keys()].filter((arm) => !busy.has(arm));
    for (const arm of phase.walk) covered.add(arm);
  }
  // 건널 때가 없는 갈래가 있으면 차를 모두 세우고 한꺼번에 건너게 한다.
  if (covered.size < crossings.size) {
    for (const phase of phases) phase.walk = [];
    phases.push({ go: [], arrow: [], walk: [...crossings.keys()] });
  }
  return phases;
}
