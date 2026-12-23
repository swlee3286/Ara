/** 출발 지점. 지도에서 고른 곳과 가장 가까운 차로의 자리를 찾는다. */
import { along, dist, lengthOf, nearest, wrapAngle } from '../map/geom';
import { without, type Range } from '../map/marks';
import type { Lane, MapData, Pt } from '../map/types';
import type { Pose } from './car';

export interface Start extends Pose {
  road: number;
  lane: number;
  /** 동네 전체에서 매긴 자리 번호. 코스 번호에 쓴다. */
  id: number;
}

/** 차 가운데가 뒷바퀴 축보다 앞에 있는 거리 */
const CENTER = 1.3;
/** 교차로에서 이만큼은 떨어진 곳에 세운다. */
const MARGIN = 9;
/** 횡단보도와 정지선에서 차 가운데까지 떨어뜨리는 거리(m). 범퍼가 선에 닿지 않는다. */
const CLEAR = 3.5;
/** 이보다 짧은 구간(m)에서는 출발하지 않는다. */
const LEAST = 4;
/** 출발할 수 있는 자리 사이의 거리. 자리마다 네 자리 번호를 붙일 수 있게 띄엄띄엄 둔다. */
const EVERY = 20;

/** 출발할 수 있는 차로. 연결로, 지하차도와 터널, 지도 끝에 걸친 길은 뺀다. */
function usable(map: MapData): Lane[] {
  const last = new Map<string, number>();
  for (const l of map.lanes) last.set(`${l.road}:${l.dir}`, Math.max(last.get(`${l.road}:${l.dir}`) ?? 0, l.index));
  return map.lanes.filter((l) => {
    const road = map.roads[l.road];
    if (road.link || l.index !== last.get(`${l.road}:${l.dir}`)) return false;
    return road.pts.every((p) => Math.abs(p[2]) <= 0.02) && road.spans.every((s) => s.structure !== 'tunnel');
  });
}

/** 차로에서 차를 세워 둘 수 있는 구간. 교차로에 가까운 곳과 정지선 너머, 횡단보도 위는 뺀다. 차로를 따라 잰다. */
function clearOf({ roads, crosswalks, stopLines }: MapData, { road, dir, pts }: Lane): Range[] {
  const length = lengthOf(pts);
  const at = (s: number) => nearest(pts, along(roads[road].pts, s).p).s;
  let list: Range[] = [[MARGIN, length - MARGIN]];
  for (const c of crosswalks) {
    if (c.road !== road) continue;
    const s = at(c.s);
    const [a, b] = [s - c.width / 2 - CLEAR, s + c.width / 2 + CLEAR];
    // 교차로에 딸린 횡단보도면 교차로와 횡단보도 사이에도 세우지 않는다.
    list = without(list, c.junction >= 0 && s < length / 2 ? 0 : a, c.junction >= 0 && s >= length / 2 ? length : b);
  }
  for (const l of stopLines) if (l.road === road && l.dir === dir) list = without(list, at(l.s) - CLEAR, l.junction >= 0 ? length : at(l.s) + CLEAR);
  return list.filter(([a, b]) => b - a >= LEAST);
}

/** 차로의 한 구간에 고르게 늘어놓은 자리들. from은 구간이 시작하는 곳, first는 첫 자리의 번호 */
interface Row {
  lane: Lane;
  first: number;
  count: number;
  from: number;
  length: number;
}

export class Starts {
  private readonly rows: Row[] = [];
  /** 자리의 수 */
  readonly count: number;

  constructor(private readonly map: MapData) {
    let first = 0;
    for (const lane of usable(map)) {
      for (const [from, to] of clearOf(map, lane)) {
        const count = 1 + Math.max(1, Math.round((to - from) / EVERY));
        this.rows.push({ lane, first, count, from, length: to - from });
        first += count;
      }
    }
    this.count = first;
  }

  /** 번호가 가리키는 자리 */
  at(id: number): Start | null {
    const row = this.rows.find((r) => id >= r.first && id < r.first + r.count);
    return row ? this.spot(row, id - row.first) : null;
  }

  private spot({ lane, first, count, from, length }: Row, k: number): Start {
    const s = from + (length * k) / (count - 1);
    const { p } = along(lane.pts, s - CENTER);
    return { x: p[0], y: p[1], z: p[2], heading: along(lane.pts, s).heading, road: lane.road, lane: lane.id, id: first + k };
  }

  /**
   * p에서 가장 가까운 맨 오른쪽 차로. heading을 주면 그쪽으로 달리는 차로만,
   * road를 주면 그 도로에서만, only를 주면 거기 맞는 차로에서만 찾는다.
   */
  near(p: Pt, { heading, road, only }: { heading?: number; road?: number; only?: (lane: Lane) => boolean } = {}): Start | null {
    let best: { row: Row; s: number } | null = null;
    let far = Infinity;
    for (const row of this.rows) {
      const { lane, from, length } = row;
      if ((road !== undefined && lane.road !== road) || (only && !only(lane))) continue;
      const s = Math.min(length, Math.max(0, nearest(lane.pts, p).s - from));
      const center = along(lane.pts, s + from);
      const d = dist(center.p, p);
      if (d >= far) continue;
      if (heading !== undefined && Math.abs(wrapAngle(center.heading - heading)) > Math.PI / 2) continue;
      far = d;
      best = { row, s };
    }
    return best && this.spot(best.row, Math.round((best.s / best.row.length) * (best.row.count - 1)));
  }

  /** 같은 도로의 반대 방향. 한쪽으로만 다니는 길이면 옆에 나란한 반대쪽 차도를 찾는다. */
  opposite(start: Start): Start | null {
    const p: Pt = [start.x, start.y];
    const back = start.heading + Math.PI;
    const same = this.near(p, { heading: back, road: start.road });
    if (same) return same;
    const { dual } = this.map.roads[start.road];
    if (!dual) return null;
    const other = this.near(p, { heading: back });
    return other && dist([other.x, other.y], p) < dual + 25 ? other : null;
  }
}
