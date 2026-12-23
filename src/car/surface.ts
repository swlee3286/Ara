/** 동네에서 차가 달릴 수 있는 바닥 */
import type { RoadIndex } from '../map/roads';
import type { Terrain } from '../map/terrain';
import type { Box, Walls } from '../map/walls';
import { TYRE, WHEELBASE, type Ground, type Obstacle } from './car';

/** 노면 옆에 붙은 갓길. 지하차도와 다리에서는 노면과 같은 높이이다. */
const SHOULDER = 1.3;
/** 이보다 높은 산비탈에는 올라갈 수 없다. */
const STEEP = 0.8;

export class Surface implements Ground {
  constructor(
    private readonly roads: RoadIndex,
    private readonly terrain: Terrain,
    private readonly walls: Walls,
    /** 네모난 차에 닿는 다른 차나 사람 */
    private readonly crowd?: { hit(box: Box): 'car' | 'person' | null },
    /** 바퀴만 걸리는 낮은 턱 */
    private readonly stops?: Walls,
  ) {}

  height(x: number, y: number, z: number): number {
    const road = this.roads.at(x, y, z, SHOULDER);
    if (road && Math.abs(road.z - z) < 1.5) return road.z;
    return Math.abs(z) < 1.5 ? 0 : z;
  }

  blocked(box: Box): Obstacle | null {
    const wall = this.walls.hit(box);
    if (wall) return wall.end ? 'edge' : 'wall';
    const met = this.crowd?.hit(box);
    if (met) return met;
    const [, , east, north] = this.roads.map.bounds;
    const [c, s] = [Math.cos(box.heading), Math.sin(box.heading)];
    for (const f of [box.front, -box.back]) {
      for (const r of [box.side, -box.side]) {
        const x = box.x + c * f + s * r;
        const y = box.y + s * f - c * r;
        if (Math.abs(x) > east - 1 || Math.abs(y) > north - 1) return 'edge';
        // 산을 뚫는 터널 안은 위에 흙이 덮여 있어도 지나갈 수 있다.
        if (this.terrain.at(x, y) > STEEP && !this.roads.at(x, y, box.z, SHOULDER)) return 'hill';
      }
    }
    return this.stops?.hit(box) && this.caught(box, this.stops) ? 'curb' : null;
  }

  /** 네 바퀴 가운데 하나라도 낮은 턱에 걸리는지 */
  private caught({ x, y, z, heading }: Box, stops: Walls): boolean {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const { track, half, reach } = TYRE;
    return [0, WHEELBASE].some((f) => [track, -track].some((r) => stops.hit({ x: x + c * f + s * r, y: y + s * f - c * r, z, heading, front: reach, back: reach, side: half })));
  }
}
