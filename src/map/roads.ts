/** 어떤 지점이 어느 도로 위에 있는지, 노면에서 얼마나 떨어져 있는지 찾는다. */
import { along, dist, distToPolygon, distToSegment, insidePolygon } from './geom';
import { Grid } from './grid';
import { widthOf } from './marks';
import type { Junction, MapData, Pt3, Road, Structure } from './types';

/** 지도 밖으로 이어 그리는 도로의 길이 */
const OUTSIDE = 260;

/** 지도 끝에서 밖으로 이어지는 길. p에서 나가 q까지 곧게 뻗는다. */
export interface Exit {
  road: Road;
  /** 도로의 시작점 쪽인지 */
  start: boolean;
  p: Pt3;
  q: Pt3;
  half: number;
}

export function exits(map: MapData): Exit[] {
  return map.junctions
    .filter((j) => j.kind === 'edge')
    .map((j) => {
      const road = map.roads[Math.max(...j.arms.map((a) => Math.max(a.in, a.out)))];
      const start = road.from === j.id;
      const { p, heading } = along(road.pts, start ? 0 : road.length);
      const reach = start ? -OUTSIDE : OUTSIDE;
      const q: Pt3 = [p[0] + Math.cos(heading) * reach, p[1] + Math.sin(heading) * reach, p[2]];
      return { road, start, p, q, half: widthOf(road, map.laneWidth) / 2 };
    });
}

/** 도로를 점과 점 사이로 나눈 조각 */
export interface Piece {
  road: Road;
  a: Pt3;
  b: Pt3;
  /** 도로 시작점에서 a까지의 거리 */
  s: number;
  length: number;
  half: number;
  structure: Structure;
}

export interface RoadSpot {
  road: Road;
  s: number;
  /** 도로 가운데 선에서 떨어진 거리(오른쪽 +) */
  side: number;
  z: number;
}

/** 땅보다 낮은 길. 지하차도는 위쪽 땅과 따로 다룬다. */
export const isSunk = (piece: Piece): boolean => Math.min(piece.a[2], piece.b[2]) < -0.02;

export class RoadIndex {
  readonly pieces: Piece[] = [];
  private readonly grid = new Grid<Piece>(32);
  private readonly junctions = new Grid<Junction>(64);

  constructor(readonly map: MapData) {
    for (const road of map.roads) {
      const half = widthOf(road, map.laneWidth) / 2;
      let s = 0;
      for (let i = 1; i < road.pts.length; i++) {
        const [a, b] = [road.pts[i - 1], road.pts[i]];
        const length = dist(a, b);
        const middle = s + length / 2;
        const structure = road.spans.find((span) => middle >= span.from && middle <= span.to)?.structure ?? 'ground';
        const piece: Piece = { road, a, b, s, length, half, structure };
        this.pieces.push(piece);
        this.grid.add(piece, Math.min(a[0], b[0]) - half, Math.min(a[1], b[1]) - half, Math.max(a[0], b[0]) + half, Math.max(a[1], b[1]) + half);
        s += length;
      }
    }
    for (const j of map.junctions) {
      if (j.polygon.length < 3) continue;
      const xs = j.polygon.map((p) => p[0]);
      const ys = j.polygon.map((p) => p[1]);
      this.junctions.add(j, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    }
  }

  /** 땅 위 노면 가장자리까지의 거리. 노면 안이면 음수이고, reach보다 멀면 reach를 돌려준다. */
  clearance(x: number, y: number, reach: number, count: (piece: Piece) => boolean = (p) => !isSunk(p)): number {
    let best = reach;
    this.grid.each(x - reach, y - reach, x + reach, y + reach, (piece) => {
      if (count(piece)) best = Math.min(best, distToSegment([x, y], piece.a, piece.b) - piece.half);
    });
    this.junctions.each(x - reach, y - reach, x + reach, y + reach, (j) => {
      if (Math.abs(j.p[2]) > 0.05) return;
      best = Math.min(best, insidePolygon([x, y], j.polygon) ? -1 : distToPolygon([x, y], j.polygon));
    });
    return best;
  }

  /** 가까이에 있는 도로 조각. 지하차도는 뺀다. */
  near(x: number, y: number, reach: number): Set<Piece> {
    const found = new Set<Piece>();
    this.grid.each(x - reach, y - reach, x + reach, y + reach, (piece) => {
      if (!isSunk(piece)) found.add(piece);
    });
    return found;
  }

  /** 점이 올라가 있는 도로. 위아래로 겹친 곳에서는 높이가 가까운 쪽을 고른다. only를 주면 그 도로에서만 찾는다. */
  at(x: number, y: number, z: number, margin = 0, only = -1): RoadSpot | null {
    let best: RoadSpot | null = null;
    let score = Infinity;
    this.grid.each(x - margin, y - margin, x + margin, y + margin, (piece) => {
      const { a, b, length, half, road, s } = piece;
      if (length === 0 || (only >= 0 && road.id !== only)) return;
      const ux = (b[0] - a[0]) / length;
      const uy = (b[1] - a[1]) / length;
      const t = Math.min(length, Math.max(0, (x - a[0]) * ux + (y - a[1]) * uy));
      const dx = x - a[0] - ux * t;
      const dy = y - a[1] - uy * t;
      const d = Math.hypot(dx, dy);
      if (d > half + margin) return;
      const height = a[2] + ((b[2] - a[2]) * t) / length;
      const value = d / half + Math.abs(height - z) * 10;
      if (value >= score) return;
      score = value;
      best = { road, s: s + t, side: ux * dy - uy * dx > 0 ? -d : d, z: height };
    });
    return best;
  }

  /** 점이 들어 있는 교차로 */
  junctionAt(x: number, y: number): Junction | null {
    let found: Junction | null = null;
    this.junctions.each(x, y, x, y, (j) => {
      if (insidePolygon([x, y], j.polygon)) found = j;
    });
    return found;
  }
}
