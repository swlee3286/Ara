/** 출발 지점. 지도에서 고른 곳과 가장 가까운 차로의 자리를 찾는다. */
import { along, dist, lengthOf, nearest, wrapAngle } from '../map/geom';
import type { Lane, MapData, Pt } from '../map/types';
import type { Pose } from './car';

export interface Start extends Pose {
  road: number;
  lane: number;
}

/** 차 가운데가 뒷바퀴 축보다 앞에 있는 거리 */
const CENTER = 1.3;
/** 교차로에서 이만큼은 떨어진 곳에 세운다. */
const MARGIN = 9;

/** 출발할 수 있는 차로. 연결로, 지하차도와 터널, 지도 끝에 걸친 길은 뺀다. */
function usable(map: MapData): Lane[] {
  const last = new Map<string, number>();
  for (const l of map.lanes) last.set(`${l.road}:${l.dir}`, Math.max(last.get(`${l.road}:${l.dir}`) ?? 0, l.index));
  return map.lanes.filter((l) => {
    const road = map.roads[l.road];
    if (road.link || l.index !== last.get(`${l.road}:${l.dir}`)) return false;
    if (road.pts.some((p) => Math.abs(p[2]) > 0.02) || road.spans.some((s) => s.structure === 'tunnel')) return false;
    return lengthOf(l.pts) > MARGIN * 2 + 4;
  });
}

export class Starts {
  private readonly lanes: Lane[];

  constructor(private readonly map: MapData) {
    this.lanes = usable(map);
  }

  /**
   * p에서 가장 가까운 맨 오른쪽 차로. heading을 주면 그쪽으로 달리는 차로만,
   * road를 주면 그 도로에서만, only를 주면 거기 맞는 차로에서만 찾는다.
   */
  near(p: Pt, { heading, road, only }: { heading?: number; road?: number; only?: (lane: Lane) => boolean } = {}): Start | null {
    let best: Start | null = null;
    let far = Infinity;
    for (const lane of this.lanes) {
      if ((road !== undefined && lane.road !== road) || (only && !only(lane))) continue;
      const total = lengthOf(lane.pts);
      const n = nearest(lane.pts, p);
      const s = Math.min(total - MARGIN, Math.max(MARGIN, n.s));
      const center = along(lane.pts, s);
      const d = dist(center.p, p);
      if (d >= far) continue;
      if (heading !== undefined && Math.abs(wrapAngle(center.heading - heading)) > Math.PI / 2) continue;
      const { p: rear } = along(lane.pts, s - CENTER);
      far = d;
      best = { x: rear[0], y: rear[1], z: rear[2], heading: center.heading, road: lane.road, lane: lane.id };
    }
    return best;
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
