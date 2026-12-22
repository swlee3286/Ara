/** 도로에 걸친 건물을 길 밖으로 옮긴다. 지도의 건물과 도로는 따로 그려져 조금씩 겹친 곳이 있다. */
import { dist, distToPolygon, insidePolygon, intersect } from '../../src/map/geom';
import type { Building, Junction, Pt, Road } from '../../src/map/types';
import { LANE_WIDTH } from './rules';

/** 노면 가장자리와 건물 사이에 두는 거리(m) */
const GAP = 0.8;

interface Strip {
  a: Pt;
  b: Pt;
  half: number;
}

/** 땅 위를 달리는 도로를 짧은 띠로 나눈다. 지하차도와 터널 위에는 건물이 있어도 된다. */
function strips(roads: Road[]): Strip[] {
  return roads.flatMap(({ pts, spans, shared, lanes }) => {
    const half = ((shared ? 1 : lanes[0] + lanes[1]) * LANE_WIDTH) / 2;
    let s = 0;
    return pts.slice(1).flatMap((b, i): Strip[] => {
      const a = pts[i];
      const at = (s += dist(a, b)) - dist(a, b) / 2;
      const hidden = Math.min(a[2], b[2]) < -1 || spans.some((p) => p.structure === 'tunnel' && at > p.from && at < p.to);
      return hidden ? [] : [{ a: [a[0], a[1]], b: [b[0], b[1]], half }];
    });
  });
}

/** 띠에서 벗어나려면 건물을 어느 쪽으로 얼마나 옮겨야 하는지 */
function overlap(pts: Pt[], { a, b, half }: Strip): Pt | null {
  const len = dist(a, b);
  if (len < 0.01) return null;
  const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  // 띠 길이 안에 들어오는 건물 부분만 잰다. y는 왼쪽이 +
  const local = pts.map((p): Pt => [(p[0] - a[0]) * ux + (p[1] - a[1]) * uy, (p[1] - a[1]) * ux - (p[0] - a[0]) * uy]);
  let low = Infinity;
  let high = -Infinity;
  local.forEach((p, i) => {
    const q = local[(i + 1) % local.length];
    const points = [p];
    for (const x of [0, len]) if (p[0] < x !== q[0] < x) points.push([x, p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0])]);
    for (const [x, y] of points) {
      if (x < -0.001 || x > len + 0.001) continue;
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  });
  const reach = half + GAP;
  if (low >= reach || high <= -reach || low > high) return null;
  const left = reach - low;
  const right = high + reach;
  const move = left < right ? left : -right;
  return [-uy * move, ux * move];
}

/** 두 다각형이 겹치는지 */
export const crosses = (a: readonly Pt[], b: readonly Pt[]): boolean =>
  a.some((p) => insidePolygon(p, b)) ||
  b.some((p) => insidePolygon(p, a)) ||
  a.some((p, i) => b.some((q, k) => intersect(p, a[(i + 1) % a.length], q, b[(k + 1) % b.length]) !== null));

/** 건물을 옮기고, 옮긴 건물과 거리(m)를 돌려준다. */
export function clearRoads(buildings: Building[], roads: Road[], junctions: Junction[]): { building: Building; moved: number }[] {
  const all = strips(roads);
  const out: { building: Building; moved: number }[] = [];
  for (const building of buildings) {
    const box = (pts: Pt[]) => {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    };
    const b = box(building.pts);
    const margin = 20;
    const near = all.filter(
      (s) =>
        Math.max(s.a[0], s.b[0]) > b[0] - margin &&
        Math.min(s.a[0], s.b[0]) < b[2] + margin &&
        Math.max(s.a[1], s.b[1]) > b[1] - margin &&
        Math.min(s.a[1], s.b[1]) < b[3] + margin,
    );
    if (near.length === 0) continue;
    const shift: Pt = [0, 0];
    const moved = () => building.pts.map((p): Pt => [p[0] + shift[0], p[1] + shift[1]]);
    for (let round = 0; round < 12; round++) {
      const pts = moved();
      const push = near.map((s) => overlap(pts, s)).filter((v) => v !== null);
      if (push.length === 0) break;
      const most = push.reduce((x, y) => (Math.hypot(...y) > Math.hypot(...x) ? y : x));
      shift[0] += most[0] * 1.01;
      shift[1] += most[1] * 1.01;
    }
    const center: Pt = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    for (const j of junctions) {
      if (j.polygon.length < 3 || distToPolygon(center, j.polygon) > dist(center, [b[0], b[1]]) || !crosses(moved(), j.polygon)) continue;
      const away = dist(center, j.p) || 1;
      for (let k = 0; k < 20 && crosses(moved(), j.polygon); k++) {
        shift[0] += ((center[0] - j.p[0]) / away) * 0.5;
        shift[1] += ((center[1] - j.p[1]) / away) * 0.5;
      }
    }
    const distance = Math.hypot(...shift);
    if (distance === 0) continue;
    const by = (p: Pt): Pt => [p[0] + shift[0], p[1] + shift[1]];
    building.pts = building.pts.map(by);
    if (building.holes) building.holes = building.holes.map((h) => h.map(by));
    out.push({ building, moved: distance });
  }
  return out;
}
