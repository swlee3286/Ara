/** 도로 폭과 노면 선의 위치. 위에서 본 지도와 3D 화면이 함께 쓴다. */
import { along, dist, nearest } from './geom';
import type { Crosswalk, MapData, Pt3, Road, TurnKind } from './types';

export const widthOf = ({ shared, lanes }: Road, laneWidth: number): number =>
  (shared ? 1 : lanes[0] + lanes[1]) * laneWidth;

/** 보도 폭(m) */
export function sidewalkOf({ cls, link }: Road): number {
  if (link) return 2.2;
  return { secondary: 4, tertiary: 3.2, residential: 2, unclassified: 2 }[cls];
}

/** 도로 가운데 선에서 중앙선까지의 거리(오른쪽 +). 방향별 차로 수가 다르면 가운데가 아니다. */
export const centerOf = ({ shared, lanes }: Road, laneWidth: number): number =>
  shared ? 0 : ((lanes[1] - lanes[0]) / 2) * laneWidth;

/** 횡단보도가 양쪽 보도와 만나는 두 점. 도로 방향으로 볼 때 [왼쪽, 오른쪽] */
export function crossingEnds({ roads, laneWidth }: Pick<MapData, 'roads' | 'laneWidth'>, { road, s }: Crosswalk): [Pt3, Pt3] {
  const { p, heading } = along(roads[road].pts, s);
  const half = widthOf(roads[road], laneWidth) / 2;
  const [x, y] = [Math.sin(heading) * half, -Math.cos(heading) * half];
  return [[p[0] - x, p[1] - y, p[2]], [p[0] + x, p[1] + y, p[2]]];
}

/** 제한속도가 같은 토막. 어린이보호구역 안은 30으로 친다. */
export function speedParts({ spans, zones }: Road): { from: number; to: number; speed: number; guess: boolean }[] {
  return spans.flatMap(({ from, to, speed, speedSrc }) => {
    const cuts = [from, ...zones.flat().filter((s) => s > from && s < to), to].sort((a, b) => a - b);
    return cuts.slice(1).map((end, i) => {
      const middle = (cuts[i] + end) / 2;
      const zone = zones.some(([a, b]) => middle > a && middle < b);
      return { from: cuts[i], to: end, speed: zone ? Math.min(30, speed) : speed, guess: speedSrc === 'rule' };
    });
  });
}

export interface PaintLine {
  road: number;
  /**
   * center: 노란 중앙선, lane: 흰 점선, solid: 차로를 바꾸면 안 되는 곳의 흰 실선, uturn: 유턴할 수 있는 곳의 흰 점선,
   * edge: 차를 세우면 안 되는 길가의 노란 선, side: 차를 세워도 되는 길가의 흰 선
   */
  kind: 'center' | 'lane' | 'solid' | 'uturn' | 'edge' | 'side';
  from: number;
  to: number;
  /** 도로 가운데 선에서 떨어진 거리(오른쪽 +) */
  side: number;
}

/** 정지선 앞에서 차로를 바꾸지 못하게 실선으로 그리는 길이(m) */
export const SOLID: Record<Road['cls'], number> = { secondary: 40, tertiary: 30, residential: 15, unclassified: 15 };
/** 유턴할 수 있는 구간의 길이와 정지선에서 떨어진 거리(m) */
export const UTURN = { length: 20, gap: 3 };

/** 유턴할 수 있는 방향마다 중앙선이 열리는 구간 */
export function uturnZones({ roads, lanes, turns, stopLines }: MapData): { road: number; dir: 1 | -1; from: number; to: number }[] {
  const seen = new Set<string>();
  return turns.flatMap(({ kind, from }) => {
    const { road, dir } = lanes[from];
    const line = stopLines.find((l) => l.road === road && l.dir === dir && l.junction >= 0);
    if (kind !== 'uturn' || !line || seen.has(`${road}:${dir}`)) return [];
    seen.add(`${road}:${dir}`);
    const near = line.s - dir * UTURN.gap;
    const far = near - dir * Math.min(UTURN.length, roads[road].length * 0.35);
    return [{ road, dir, from: Math.min(near, far), to: Math.max(near, far) }];
  });
}

export type Range = [from: number, to: number];

/** 구간들에서 [a, b]를 도려낸다. */
export const without = (list: Range[], a: number, b: number): Range[] =>
  list.flatMap(([from, to]): Range[] => (b <= from || a >= to ? [[from, to]] : [[from, a], [b, to]].filter(([x, y]) => y - x > 0.2) as Range[]));

/** 교차로, 횡단보도, 버스정류장에서 이만큼(m) 안에는 차를 세우지 않는다. 법으로 정한 거리(5, 10, 10m)보다 조금 넉넉하다. */
const KEEP = { junction: 20, crosswalk: 11, bus: 13 };
/** 차를 세울 수 있는 곳으로 치는 가장 짧은 길이(m) */
const BAY = 16;

/**
 * 길가에 차를 세워도 되는 구간. [from→to 방향으로 달릴 때의 길가, 반대 방향의 길가]
 * 큰길, 교차로와 횡단보도, 버스정류장 둘레, 어린이보호구역, 다리와 지하차도, 터널은 뺀다.
 */
export function stopZones({ junctions, crosswalks, busStops, laneWidth }: MapData, road: Road): [Range[], Range[]] {
  if (road.link || road.shared || road.cls === 'secondary') return [[], []];
  // 도로가 그대로 이어지는 곳에서는 떨어질 까닭이 없다.
  const keep = (id: number) => (['cross', 'merge', 'split'].includes(junctions[id].kind) ? KEEP.junction : 0);
  let free: Range[] = [[road.trim[0] + keep(road.from), road.length - road.trim[1] - keep(road.to)]];
  for (const { from, to, structure } of road.spans) if (structure !== 'ground') free = without(free, from, to);
  for (const [from, to] of road.zones) free = without(free, from, to);
  for (const c of crosswalks) if (c.road === road.id) free = without(free, c.s - c.width / 2 - KEEP.crosswalk, c.s + c.width / 2 + KEEP.crosswalk);
  const half = widthOf(road, laneWidth) / 2;
  return ([1, -1] as const).map((dir, i) => {
    if (!road.lanes[i]) return [];
    let own = free;
    for (const stop of busStops) {
      const { s } = nearest(road.pts, stop.p);
      const { p, heading } = along(road.pts, s);
      const kerb = [p[0] + Math.sin(heading) * half * dir, p[1] - Math.cos(heading) * half * dir];
      if (dist(kerb, stop.p) < 9) own = without(own, s - KEEP.bus, s + KEEP.bus);
    }
    return own.filter(([a, b]) => b - a >= BAY);
  }) as [Range[], Range[]];
}

/** 노면의 선. 교차로 쪽 정지선이나 횡단보도 앞까지만 그린다. */
export function paintLines(map: MapData): PaintLine[] {
  const { roads, lanes, turns, junctions, stopLines, crosswalks, laneWidth } = map;
  const paint = roads.map(({ trim, length }): Range => [trim[0], length - trim[1]]);
  const cut = (id: number, junction: number, s: number, margin: number) => {
    if (junction < 0) return;
    const { from, to, length } = roads[id];
    const range = paint[id];
    if (from === to ? s < length / 2 : from === junction) range[0] = Math.max(range[0], s + margin);
    else range[1] = Math.min(range[1], s - margin);
  };
  // 옆길이 붙거나 갈라질 뿐인 곳에서는 본길 차선이 끊기지 않는다.
  for (const { junction, kind, from, to } of turns) {
    if (kind !== 'straight' || junctions[junction].kind !== 'merge') continue;
    const [a, b] = [roads[lanes[from].road], roads[lanes[to].road]];
    if (widthOf(a, laneWidth) !== widthOf(b, laneWidth)) continue;
    for (const [road, atEnd] of [[a, lanes[from].dir === 1], [b, lanes[to].dir === -1]] as const) {
      paint[road.id][atEnd ? 1 : 0] = atEnd ? road.length : 0;
    }
  }
  for (const c of crosswalks) cut(c.road, c.junction, c.s, c.width / 2 + 0.6);
  for (const l of stopLines) cut(l.road, l.junction, l.s, 0);
  const zones = uturnZones(map);

  const out: PaintLine[] = [];
  for (const road of roads) {
    const own = stopLines.filter((l) => l.road === road.id);
    const walks = crosswalks.filter((c) => c.road === road.id);
    let parts: Range[] = [[paint[road.id][0], Math.max(paint[road.id][0] + 0.1, paint[road.id][1])]];
    // 도로 중간의 횡단보도에서는 정지선에서 정지선까지 비운다.
    for (const c of walks.filter((c) => c.junction < 0)) {
      const [a, b] = [1, -1].map((dir) => own.find((l) => l.junction < 0 && l.dir === dir && Math.abs(l.s - c.s) < 10)?.s ?? c.s - dir * (c.width / 2 + 0.6));
      parts = without(parts, a, b);
    }
    const [f, b] = road.lanes;
    const half = widthOf(road, laneWidth) / 2;
    const add = (kind: PaintLine['kind'], [from, to]: Range, side: number) => to - from > 0.2 && out.push({ road: road.id, kind, from, to, side });
    const center = centerOf(road, laneWidth);
    const middle = f && b && !road.shared ? (f + b > 2 ? [center - 0.2, center + 0.2] : [center]) : road.dual ? [-half + 0.25] : [];
    let closed = parts;
    for (const z of zones.filter((z) => z.road === road.id)) {
      closed = without(closed, z.from, z.to);
      add('uturn', [z.from, z.to], f && b ? center : -half + 0.25);
    }
    for (const side of middle) for (const part of closed) add('center', part, side);
    if (!road.link && (road.cls === 'secondary' || road.cls === 'tertiary')) {
      let edges: Range[] = [[road.trim[0], road.length - road.trim[1]]];
      for (const c of walks) edges = without(edges, c.s - c.width / 2 - 0.4, c.s + c.width / 2 + 0.4);
      stopZones(map, road).forEach((free, i) => {
        // 왕복 분리 도로의 왼쪽은 길가가 아니다.
        if (i && road.dual) return;
        const side = i ? -half + 0.3 : half - 0.3;
        for (const part of free) add('side', part, side);
        for (const part of free.reduce((rest, [a, b]) => without(rest, a, b), edges)) add('edge', part, side);
      });
    }
    if (road.shared) continue;
    for (let i = 1; i < f + b; i++) {
      if (f && b && i === b) continue;
      const side = -half + i * laneWidth;
      const dir = i > b ? 1 : -1;
      for (const [from, to] of parts) {
        // 정지선으로 다가가는 쪽 끝
        const end = dir === 1 ? to : from;
        const stops = own.some((l) => l.dir === dir && Math.abs(l.s - end) < 0.3);
        const solid = stops ? Math.min(SOLID[road.cls], (to - from) / 2) : 0;
        add('solid', dir === 1 ? [to - solid, to] : [from, from + solid], side);
        add('lane', dir === 1 ? [from, to - solid] : [from + solid, to], side);
      }
    }
  }
  return out;
}

export interface LaneArrow {
  road: number;
  dir: 1 | -1;
  /** 도로 시작점에서 잰 위치 */
  s: number;
  p: Pt3;
  heading: number;
  kinds: Set<TurnKind>;
  /** 정지선에 가장 가까운 화살표 */
  first: boolean;
}

/** 차로마다 갈 수 있는 방향을 알려 주는 화살표의 자리. 정지선 뒤 7m부터 놓는다. */
export function laneArrows({ roads, lanes, turns, junctions, stopLines }: MapData): LaneArrow[] {
  const kinds = new Map<number, Set<TurnKind>>();
  for (const t of turns) kinds.set(t.from, (kinds.get(t.from) ?? new Set()).add(t.kind));
  const stopAt = new Map(stopLines.filter((l) => l.junction >= 0).map((l) => [`${l.road}:${l.dir}`, l.s]));
  return lanes.flatMap((lane) => {
    const set = kinds.get(lane.id);
    const road = roads[lane.road];
    if (!set || road.shared || road.link || road.cls === 'residential' || road.cls === 'unclassified') return [];
    if (junctions[lane.dir === 1 ? road.to : road.from].kind !== 'cross') return [];
    const stop = stopAt.get(`${lane.road}:${lane.dir}`);
    const length = road.length - road.trim[0] - road.trim[1];
    const left = stop === undefined ? 2 : lane.dir === 1 ? road.length - road.trim[1] - stop : stop - road.trim[0];
    return [7, 37, 67]
      .map((back) => length - left - back)
      .filter((s, i) => s > (i ? 30 : 4))
      .map((s, i): LaneArrow => ({
        road: road.id,
        dir: lane.dir,
        s: lane.dir === 1 ? road.trim[0] + s : road.length - road.trim[1] - s,
        ...along(lane.pts, s),
        kinds: set,
        first: i === 0,
      }));
  });
}
