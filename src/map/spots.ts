/** 길가의 빈자리. 도로, 건물, 단지 안 길, 정류장, 이미 세운 것을 피해 무엇을 세울 수 있는지 알아본다. */
import { dist, distToPolygon, distToSegment } from './geom';
import { Grid } from './grid';
import type { RoadIndex } from './roads';
import type { MapData, Pt } from './types';

/** 종류마다 떨어져야 하는 거리(m). 적지 않은 것은 따지지 않는다. */
export interface Room {
  road?: number;
  wall?: number;
  /** 단지 안 길과 보행로 */
  lane?: number;
  stop?: number;
  /** 이미 세운 기둥이나 낮은 간판 */
  thing?: number;
  /** 운전석에서 신호등을 보는 선 */
  sight?: number;
}

export class FreeSpots {
  private readonly buildings = new Grid<Pt[]>(32);
  private readonly lanes = new Grid<[Pt, Pt]>(32);
  private readonly stops = new Grid<Pt>(32);
  private readonly things = new Grid<Pt>(32);
  private readonly sights = new Grid<[Pt, Pt]>(32);

  constructor(
    { buildings, lines, busStops }: MapData,
    private readonly roads: RoadIndex,
  ) {
    for (const { pts } of buildings) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      this.buildings.add(pts, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    }
    for (const { kind, pts } of lines) {
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        if (kind !== 'construction') this.lanes.add([a, b], Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
      }
    }
    for (const { p } of busStops) this.stops.add(p, p[0], p[1], p[0], p[1]);
  }

  /** 이 자리에 무엇을 세웠다고 적어 둔다. */
  take(p: Pt): void {
    this.things.add(p, p[0], p[1], p[0], p[1]);
  }

  /** 운전석에서 신호등까지 가리면 안 되는 선 */
  watch(a: Pt, b: Pt): void {
    this.sights.add([a, b], Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
  }

  free(x: number, y: number, { road = 0, wall = 0, lane = 0, stop = 0, thing = 0, sight = 0 }: Room): boolean {
    if (road && this.roads.clearance(x, y, road) < road) return false;
    let ok = true;
    if (wall) this.buildings.each(x - wall, y - wall, x + wall, y + wall, (pts) => {
      if (ok && distToPolygon([x, y], pts) < wall) ok = false;
    });
    for (const [grid, reach] of [[this.lanes, lane], [this.sights, sight]] as const) {
      if (ok && reach) grid.each(x - reach, y - reach, x + reach, y + reach, ([a, b]) => {
        if (distToSegment([x, y], a, b) < reach) ok = false;
      });
    }
    for (const [grid, reach] of [[this.stops, stop], [this.things, thing]] as const) {
      if (ok && reach) grid.each(x - reach, y - reach, x + reach, y + reach, (p) => {
        if (dist(p, [x, y]) < reach) ok = false;
      });
    }
    return ok;
  }
}
