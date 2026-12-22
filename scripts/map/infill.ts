/** 건물 모양이 지도에 없는 동네와 학교를 채운다. 실제 건물을 하나하나 옮긴 것이 아니라 길을 따라 그럴듯하게 세운 것이다. */
import { along, centroid, dist, distToEdge, distToPolygon, distToSegment, insidePolygon, lengthOf, signedArea } from '../../src/map/geom';
import { Grid } from '../../src/map/grid';
import { sidewalkOf, widthOf } from '../../src/map/marks';
import { random } from '../../src/map/random';
import { RoadIndex } from '../../src/map/roads';
import type { Area, Building, BuildingKind, MapData, Pt } from '../../src/map/types';
import { crosses } from './clear';
import type { Town } from './extras';
import { LEVEL_HEIGHT } from './rules';

/** 터 하나의 크기(m): 길을 따라 난 너비, 깊이, 옆 건물과의 사이 */
const LOTS: Record<Town['종류'], { wide: [number, number]; deep: [number, number]; gap: number; back: number }> = {
  빌라: { wide: [11, 15], deep: [10, 13], gap: 1.8, back: 0.5 },
  주택: { wide: [9, 13], deep: [8, 11], gap: 2.6, back: 0.35 },
  상가: { wide: [18, 28], deep: [15, 20], gap: 2.5, back: 0 },
  공장: { wide: [18, 30], deep: [14, 20], gap: 4, back: 0.4 },
};
/** 이런 땅에는 세우지 않는다. */
const KEEP = new Set<Area['kind']>(['apartment', 'site', 'bare', 'wood', 'park', 'school', 'pitch', 'parking', 'water']);
const LANE = { service: 2.2, construction: 4.5, stream: 6, path: 1.5 };

const box = (pts: readonly Pt[]): [number, number, number, number] => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

const rectangle = ([x, y]: Pt, heading: number, long: number, deep: number): Pt[] => {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]): Pt => [x + (c * i * long - s * j * deep) / 2, y + (s * i * long + c * j * deep) / 2]);
};

/** 새 건물이 들어갈 자리가 비어 있는지 살핀다. */
class Ground {
  private readonly roads: RoadIndex;
  private readonly buildings = new Grid<Pt[]>(40);
  private readonly lines = new Grid<{ a: Pt; b: Pt; half: number }>(40);
  private readonly kept = new Grid<Pt[]>(80);

  constructor(map: MapData) {
    this.roads = new RoadIndex(map);
    for (const { pts } of map.buildings) this.occupy(pts);
    for (const { kind, pts, width } of map.lines) {
      const half = width ? width / 2 : LANE[kind];
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        const [x0, y0, x1, y1] = box([a, b]);
        this.lines.add({ a, b, half }, x0 - half, y0 - half, x1 + half, y1 + half);
      }
    }
    for (const { kind, pts } of map.areas) if (KEEP.has(kind)) this.kept.add(pts, ...box(pts));
  }

  occupy(pts: Pt[]): void {
    this.buildings.add(pts, ...box(pts));
  }

  /** road는 노면, gap은 이웃 건물에서 떨어질 거리 */
  free(pts: Pt[], road: number, gap: number): boolean {
    const edge = pts.flatMap((a, i): Pt[] => {
      const b = pts[(i + 1) % pts.length];
      const n = Math.max(1, Math.round(dist(a, b) / 3));
      return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    });
    const spots = [...edge, centroid(pts)];
    if (spots.some((p) => this.roads.clearance(p[0], p[1], road + 1) < road)) return false;
    let clear = true;
    const [x0, y0, x1, y1] = box(pts);
    this.kept.each(x0, y0, x1, y1, (area) => {
      if (clear && spots.some((p) => insidePolygon(p, area))) clear = false;
    });
    this.lines.each(x0 - 2, y0 - 2, x1 + 2, y1 + 2, ({ a, b, half }) => {
      if (clear && (spots.some((p) => distToSegment(p, a, b) < half + 0.7) || crosses(pts, [a, b]))) clear = false;
    });
    this.buildings.each(x0 - gap, y0 - gap, x1 + gap, y1 + gap, (other) => {
      if (clear && (crosses(pts, other) || spots.some((p) => distToPolygon(p, other) < gap) || other.some((p) => distToPolygon(p, pts) < gap))) clear = false;
    });
    return clear;
  }
}

function kindOf(town: Town['종류'], main: boolean, r: number): BuildingKind {
  if (town === '상가') return 'shop';
  if (town === '공장') return 'factory';
  // 큰길가에는 1층에 가게가 든 집이 많다.
  return r < (main ? 0.55 : town === '빌라' ? 0.1 : 0.04) ? 'shop' : 'house';
}

/** 길 양쪽으로 터를 나눠 가며 세우고, 길에서 먼 안쪽 빈자리도 듬성듬성 채운다. */
export function fillTowns(map: MapData, towns: Town[]): Building[] {
  const ground = new Ground(map);
  const out: Building[] = [];
  const streets = [
    ...map.roads
      .filter((road) => !road.link && road.pts.every((p) => Math.abs(p[2]) < 0.05))
      .map((road) => ({
        pts: road.pts.map((p): Pt => [p[0], p[1]]),
        half: widthOf(road, map.laneWidth) / 2 + sidewalkOf(road),
        from: road.trim[0] + 1.5,
        to: road.length - road.trim[1] - 1.5,
        main: road.cls === 'secondary' || road.cls === 'tertiary',
      }))
      .sort((a, b) => b.half - a.half),
    ...map.lines.filter((l) => l.kind === 'service').map(({ pts }) => ({ pts, half: LANE.service + 0.7, from: 1, to: lengthOf(pts) - 1, main: false })),
  ];
  towns.forEach(({ 종류, 층, 둘레 }, index) => {
    const [x0, y0, x1, y1] = box(둘레);
    const local = streets.filter(({ pts }) => {
      const [a0, b0, a1, b1] = box(pts);
      return a1 > x0 - 45 && a0 < x1 + 45 && b1 > y0 - 45 && b0 < y1 + 45;
    });
    const r = random(index * 101 + 7);
    const lot = LOTS[종류];
    const between = ([a, b]: readonly [number, number]) => a + (b - a) * r();
    const build = (pts: Pt[], main: boolean) => {
      const levels = 층[0] + Math.floor(r() * (층[1] - 층[0] + 1));
      ground.occupy(pts);
      out.push({ kind: kindOf(종류, main, r()), name: '', height: levels * LEVEL_HEIGHT, levels, levelsSrc: 'rule', pts });
    };
    for (const { pts, half, from, to, main } of local) {
      for (const side of [1, -1]) {
        for (let s = from + r() * 3; s < to; ) {
          const [wide, deep, setback] = [between(lot.wide), between(lot.deep), 0.3 + r() * 0.9];
          const { p, heading } = along(pts, Math.min(to, s + wide / 2));
          const away = (half + setback + deep / 2) * side;
          const center: Pt = [p[0] + Math.sin(heading) * away, p[1] - Math.cos(heading) * away];
          const shape = rectangle(center, heading, wide, deep);
          if (insidePolygon(center, 둘레) && ground.free(shape, 2.2, lot.gap)) {
            build(shape, main);
            s += wide + lot.gap + 0.2;
          } else {
            s += 2.5;
          }
        }
      }
    }
    if (!lot.back) return;
    const step = lot.wide[1] + lot.gap;
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) {
        const center: Pt = [x + (r() - 0.5) * 5, y + (r() - 0.5) * 5];
        if (r() > lot.back || !insidePolygon(center, 둘레)) continue;
        // 가장 가까운 길과 나란히 세운다.
        let near = { d: 45, heading: 0 };
        for (const street of local) {
          for (let i = 1; i < street.pts.length; i++) {
            const [a, b] = [street.pts[i - 1], street.pts[i]];
            const d = distToSegment(center, a, b);
            if (d < near.d) near = { d, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
          }
        }
        if (near.d >= 45) continue;
        const shape = rectangle(center, near.heading, between(lot.wide), between(lot.deep));
        if (ground.free(shape, 2.2, lot.gap)) build(shape, false);
      }
    }
  });
  return out;
}

/** 둘러싸는 가장 좁은 네모. 긴 쪽의 방향과 크기 */
function frameOf(pts: readonly Pt[]): { center: Pt; heading: number; long: number; short: number } {
  let best = { center: [0, 0] as Pt, heading: 0, long: Infinity, short: Infinity };
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const [x0, y0, x1, y1] = box(pts.map((p): Pt => [p[0] * c + p[1] * s, p[1] * c - p[0] * s]));
    const [w, h] = [x1 - x0, y1 - y0];
    if (w * h >= best.long * best.short) return;
    const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
    best = { center: [mx * c - my * s, mx * s + my * c], heading: w >= h ? t : t + Math.PI / 2, long: Math.max(w, h), short: Math.min(w, h) };
  });
  return best;
}

/** 네모에 가까운 터는 건물이 동서로 길게 놓여 남쪽을 보도록 긴 쪽을 다시 고른다. */
function facingSouth(frame: ReturnType<typeof frameOf>): ReturnType<typeof frameOf> {
  const { center, heading, long, short } = frame;
  if (short < long * 0.7 || Math.abs(Math.cos(heading)) > Math.SQRT1_2) return frame;
  return { center, heading: heading + Math.PI / 2, long: short, short: long };
}

/**
 * 건물이 없는 학교에 교사(校舍)와 강당을 세우고 운동장을 만든다.
 * 우리나라 학교는 대개 북쪽에 건물이 서고 남쪽에 운동장이 있다.
 */
export function buildSchools(map: MapData): { buildings: Building[]; areas: Area[] } {
  const ground = new Ground({ ...map, areas: [] });
  const buildings: Building[] = [];
  const areas: Area[] = [];
  for (const { kind, name = '', pts } of map.areas) {
    if (kind !== 'school' || /대학교/.test(name) || map.buildings.some((b) => insidePolygon(centroid(b.pts), pts))) continue;
    const { center, heading, long, short } = facingSouth(frameOf(pts));
    const small = Math.abs(signedArea(pts)) < 3500;
    // v가 북쪽(똑바로 동서로 놓였으면 어느 쪽이든)을 향하게 한다.
    const flip = Math.cos(heading) < 0 ? -1 : 1;
    const [ux, uy] = [Math.cos(heading) * flip, Math.sin(heading) * flip];
    const at = (u: number, v: number): Pt => [center[0] + ux * u - uy * v, center[1] + uy * u + ux * v];
    const place = (u: number, v: number, w: number, d: number): Pt[] => rectangle(at(u, v), Math.atan2(uy, ux), w, d);
    const fits = (shape: Pt[]): boolean => shape.every((p) => insidePolygon(p, pts) && distToEdge(p, pts) > 1.5) && ground.free(shape, 2.5, 3);
    const add = (shape: Pt[], levels: number, title: string) => {
      ground.occupy(shape);
      buildings.push({ kind: 'school', name: title, height: levels * 3.4, levels, levelsSrc: 'rule', pts: shape });
    };
    /** 북쪽 끝에서 안으로, 큰 것에서 작은 것으로 옮겨 가며 들어맞는 자리를 찾는다. */
    const seek = (sizes: [number, number][], us: number[], from: number): { shape: Pt[]; u: number; v: number; w: number; d: number } | null => {
      for (const [w, d] of sizes) {
        for (let v = from - d / 2; v > -short / 2 + d / 2; v -= 3) {
          for (const u of us) {
            const shape = place(u, v, w, d);
            if (fits(shape)) return { shape, u, v, w, d };
          }
        }
      }
      return null;
    };
    const top = short / 2 - 5;
    if (small) {
      const room = seek([0.7, 0.6, 0.5, 0.4].map((k): [number, number] => [long * k, Math.min(16, short * k)]), [0, long * 0.1, -long * 0.1], short / 2 - 2);
      if (room) add(room.shape, 3, name);
      continue;
    }
    const main = seek([90, 78, 66, 54, 44, 34].filter((w) => w < long).map((w): [number, number] => [w, 15]), [0, long * 0.08, -long * 0.08, long * 0.16, -long * 0.16], top);
    if (!main) continue;
    add(main.shape, 5, name);
    // 끝에서 남쪽으로 꺾인 교실
    for (const end of [1, -1]) {
      const wing = place(main.u + (main.w / 2 - 7) * end, main.v - main.d / 2 - 14.2, 14, 28);
      if (!wing.every((p) => insidePolygon(p, pts))) continue;
      buildings.push({ kind: 'school', name: '', height: 4 * 3.4, levels: 4, levelsSrc: 'rule', pts: wing });
      ground.occupy(wing);
      const gym = place(main.u - (main.w / 2 - 13) * end, main.v - main.d / 2 - 17, 30, 24);
      if (fits(gym)) add(gym, 3, '');
      break;
    }
    const field = seek([[80, 45], [68, 40], [56, 34], [44, 28], [34, 22]], [0, long * 0.1, -long * 0.1, long * 0.2, -long * 0.2], main.v - main.d / 2 - 8);
    if (field) areas.push({ kind: 'pitch', pts: field.shape });
  }
  return { buildings, areas };
}
