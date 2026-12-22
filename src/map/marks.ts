/** 도로 폭과 노면 선의 위치. 위에서 본 지도와 3D 화면이 함께 쓴다. */
import { along } from './geom';
import type { Crosswalk, MapData, Pt3, Road } from './types';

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

export interface PaintLine {
  road: number;
  /** center: 노란 중앙선, lane: 흰 차선 */
  kind: 'center' | 'lane';
  from: number;
  to: number;
  /** 도로 가운데 선에서 떨어진 거리(오른쪽 +) */
  side: number;
}

/** 중앙선과 차선. 교차로 쪽 정지선이나 횡단보도 앞까지만 그린다. */
export function paintLines(map: MapData): PaintLine[] {
  const { roads, lanes, turns, junctions, stopLines, crosswalks, laneWidth } = map;
  const paint = roads.map(({ trim, length }): [number, number] => [trim[0], length - trim[1]]);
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

  const out: PaintLine[] = [];
  for (const road of roads) {
    const [from, end] = paint[road.id];
    const to = Math.max(from + 0.1, end);
    const [f, b] = road.lanes;
    const half = widthOf(road, laneWidth) / 2;
    const add = (kind: PaintLine['kind'], side: number) => out.push({ road: road.id, kind, from, to, side });
    if (f && b && !road.shared) {
      const c = centerOf(road, laneWidth);
      if (f + b > 2) {
        add('center', c - 0.2);
        add('center', c + 0.2);
      } else add('center', c);
    } else if (road.dual) add('center', -half + 0.25);
    if (road.shared) continue;
    for (let i = 1; i < f + b; i++) if (!(f && b) || i !== b) add('lane', -half + i * laneWidth);
  }
  return out;
}
