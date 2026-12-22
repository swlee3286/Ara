/** 가로수, 숲과 단지 안의 나무, 가로등을 놓을 자리 */
import type { Cells } from './cells';
import { along, dist, distToPolygon, distToSegment, insidePolygon, signedArea } from './geom';
import { Grid } from './grid';
import { OUTSIDE } from './ground';
import { widthOf } from './marks';
import { random } from './random';
import { medianGaps } from './roadmarks';
import type { RoadIndex } from './roads';
import type { Terrain } from './terrain';
import type { Crosswalk, MapData, Pt } from './types';
import type { Walls } from './walls';

/** street: 가로수, broad: 넓은 잎 나무, pine: 소나무, bush: 떨기나무, lamp: 가로등 */
export type PlantKind = 'street' | 'broad' | 'pine' | 'bush' | 'lamp';

export interface Plant {
  x: number;
  y: number;
  z: number;
  size: number;
  /** 가로등은 팔이 뻗는 방향 */
  turn: number;
  /** 0~1. 잎 색을 조금씩 다르게 한다. */
  tone: number;
}

export type Plants = Record<PlantKind, Plant[]>;
export const noPlants = (): Plants => ({ street: [], broad: [], pine: [], bush: [], lamp: [] });

/** signs는 나무가 가리면 안 되는 낮은 간판의 자리 */
export function placePlants(map: MapData, roads: RoadIndex, terrain: Terrain, cells: Cells<Plants>, walls: Walls, signs: readonly Pt[]): void {
  const r = random(20260224);
  const buildings = new Grid<Pt[]>(32);
  for (const { pts } of map.buildings) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    buildings.add(pts, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  }
  const service = new Grid<[Pt, Pt]>(32);
  for (const { kind, pts } of map.lines) {
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      if (kind !== 'construction') service.add([a, b], Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
    }
  }
  const stops = new Grid<Pt>(32);
  for (const p of [...map.busStops.map((b) => b.p), ...signs]) stops.add(p, p[0], p[1], p[0], p[1]);

  /** 건물, 단지 안 길, 정류장이나 간판과 떨어진 자리인지 */
  const free = (x: number, y: number, wall: number, lane: number, stop: number): boolean => {
    let ok = true;
    buildings.each(x - wall, y - wall, x + wall, y + wall, (pts) => {
      if (ok && distToPolygon([x, y], pts) < wall) ok = false;
    });
    if (ok) service.each(x - lane, y - lane, x + lane, y + lane, ([a, b]) => {
      if (distToSegment([x, y], a, b) < lane) ok = false;
    });
    if (ok && stop) stops.each(x - stop, y - stop, x + stop, y + stop, (p) => {
      if (dist(p, [x, y]) < stop) ok = false;
    });
    return ok;
  };
  const put = (kind: PlantKind, x: number, y: number, z: number, size: number, turn = r() * Math.PI * 2) =>
    cells.at(x, y)[kind].push({ x, y, z, size, turn, tone: r() });

  const crossings = new Map<number, Crosswalk[]>();
  for (const c of map.crosswalks) crossings.set(c.road, [...(crossings.get(c.road) ?? []), c]);
  for (const road of map.roads) {
    if (road.link || (road.cls !== 'secondary' && road.cls !== 'tertiary')) continue;
    const half = widthOf(road, map.laneWidth) / 2;
    const marks = crossings.get(road.id) ?? [];
    const clear = (s: number) =>
      road.spans.every((p) => p.structure === 'ground' || s < p.from - 14 || s > p.to + 14) && marks.every((c) => Math.abs(c.s - s) > c.width / 2 + 2);
    const row = (side: number, step: number, start: number, use: (x: number, y: number, heading: number, s: number) => void) => {
      for (let s = road.trim[0] + start; s < road.length - road.trim[1] - 4; s += step) {
        if (!clear(s)) continue;
        const { p, heading } = along(road.pts, s);
        if (Math.abs(p[2]) > 0.02) continue;
        use(p[0] + Math.sin(heading) * side, p[1] - Math.cos(heading) * side, heading, s);
      }
    };
    for (const k of road.dual ? [1] : [-1, 1]) {
      row(k * (half + 1.35), 9, 6, (x, y) => {
        if (roads.clearance(x, y, 1.2) < 1.2 || !free(x, y, 2.4, 3.6, 7) || terrain.at(x, y) > 0.2) return;
        put('street', x, y, 0, 0.85 + r() * 0.35);
        walls.pole([x, y], 0.16);
      });
      row(k * (half + 0.75), 36, 10.5, (x, y, heading) => {
        if (roads.clearance(x, y, 0.6) < 0.6 || !free(x, y, 1.2, 3, 5)) return;
        put('lamp', x, y, 0, 1, heading + (k * Math.PI) / 2);
        walls.pole([x, y], 0.12);
      });
    }
    // 중앙분리대의 떨기나무
    const gap = road.dual - half * 2;
    const cuts = medianGaps(map, road);
    if (gap > 2.4) {
      row(-half - gap / 2, 5, 9, (x, y, _, s) => {
        if (cuts.every(([a, b]) => s < a - 1.5 || s > b + 1.5) && roads.clearance(x, y, 1) >= 1) put('bush', x + r() - 0.5, y + r() - 0.5, 0, 0.7 + r() * 0.5);
      });
    }
  }

  // 지도 밖이 허허벌판으로 보이지 않게 가장자리를 숲으로 두른다. 밖으로 나가는 길은 비워 둔다.
  const [west, south, east, north] = map.bounds;
  const exits = map.junctions
    .filter((j) => j.kind === 'edge')
    .map((j) => {
      const road = map.roads[Math.max(...j.arms.map((a) => Math.max(a.in, a.out)))];
      const start = road.from === j.id;
      const { p, heading } = along(road.pts, start ? 0 : road.length);
      const way = heading + (start ? Math.PI : 0);
      return { p, q: [p[0] + Math.cos(way) * OUTSIDE, p[1] + Math.sin(way) * OUTSIDE] as Pt, w: widthOf(road, map.laneWidth) / 2 + 5 };
    });
  for (let n = 0; n < 7500; n++) {
    const out = 6 + r() ** 1.6 * 110;
    const t = r() * 2 - 1;
    const [x, y] = [
      [t * (east + out), south - out],
      [t * (east + out), north + out],
      [west - out, t * (north + out)],
      [east + out, t * (north + out)],
    ][n % 4];
    if (exits.some(({ p, q, w }) => distToSegment([x, y], p, q) < w) || !free(x, y, 6, 4, 0)) continue;
    put(r() < 0.4 ? 'pine' : 'broad', x, y, 0, 0.8 + r() * 0.6);
  }

  // 산과 숲
  const { cols, rows, step, x0, y0, heights } = terrain;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const h = heights[j * cols + i];
      if (h < 1.2) continue;
      const x = x0 + (i + r() - 0.5) * step;
      const y = y0 + (j + r() - 0.5) * step;
      const z = terrain.at(x, y);
      if (z < 0.8 || roads.clearance(x, y, 6) < 6) continue;
      put(r() < 0.42 ? 'pine' : 'broad', x, y, z - 0.3, 0.8 + r() * 0.6);
    }
  }

  // 단지, 공원, 학교 터의 나무
  const blocked = map.areas.filter((a) => a.kind === 'pitch' || a.kind === 'water' || a.kind === 'parking');
  for (const area of map.areas) {
    const spacing = { apartment: 190, park: 130, school: 420, grass: 260 }[area.kind as string];
    if (!spacing) continue;
    const xs = area.pts.map((p) => p[0]);
    const ys = area.pts.map((p) => p[1]);
    const [x1, y1, x2, y2] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const count = Math.round((((x2 - x1) * (y2 - y1)) / spacing) * 0.8);
    if (Math.abs(signedArea(area.pts)) < 200) continue;
    for (let n = 0; n < count; n++) {
      const p: Pt = [x1 + r() * (x2 - x1), y1 + r() * (y2 - y1)];
      if (!insidePolygon(p, area.pts) || (area.holes ?? []).some((h) => insidePolygon(p, h))) continue;
      if (terrain.at(p[0], p[1]) > 0.1 || roads.clearance(p[0], p[1], 4.5) < 4.5 || !free(p[0], p[1], 3.6, 4, 8)) continue;
      if (blocked.some((b) => insidePolygon(p, b.pts))) continue;
      const kind = r();
      put(kind < 0.55 ? 'broad' : kind < 0.75 ? 'pine' : 'bush', p[0], p[1], 0, 0.6 + r() * 0.45);
    }
  }
}
