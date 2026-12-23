/** 지도 좌표(x 동쪽, y 북쪽)에서 쓰는 기하 계산 */
import type { Pt, Pt3 } from './types';

type Vec = readonly number[];

export function dist(a: Vec, b: Vec): number {
  // 아주 많이 부르는 셈이라 느린 Math.hypot을 쓰지 않는다. 제곱근은 어느 브라우저에서나 끝자리까지 같다.
  const [x, y] = [a[0] - b[0], a[1] - b[1]];
  return Math.sqrt(x * x + y * y);
}

/** 모든 성분(높이 포함)을 함께 섞는다. */
export function mix<T extends Vec>(a: T, b: T, t: number): T {
  return a.map((v, i) => v + (b[i] - v) * t) as unknown as T;
}

export function lengthOf(pts: readonly Vec[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) sum += dist(pts[i - 1], pts[i]);
  return sum;
}

/** -π ~ π로 맞춘 각도 */
export function wrapAngle(a: number): number {
  const t = a % (2 * Math.PI);
  if (t > Math.PI) return t - 2 * Math.PI;
  if (t <= -Math.PI) return t + 2 * Math.PI;
  return t;
}

export interface Along<T extends Vec> {
  p: T;
  /** 진행 방향(라디안) */
  heading: number;
}

/** 선을 따라 s미터 간 지점. 범위를 벗어나면 끝점을 돌려준다. */
export function along<T extends Vec>(pts: readonly T[], s: number): Along<T> {
  let left = Math.max(0, s);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = dist(a, b);
    if (left <= d || i === pts.length - 1) {
      return {
        p: mix(a, b, d === 0 ? 0 : Math.min(1, left / d)),
        heading: Math.atan2(b[1] - a[1], b[0] - a[0]),
      };
    }
    left -= d;
  }
  throw new Error('점이 두 개 이상 있어야 합니다.');
}

/** 선의 a미터부터 b미터까지를 잘라 낸다. */
export function slice<T extends Vec>(pts: readonly T[], a: number, b: number): T[] {
  const out: T[] = [along(pts, a).p];
  let s = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    s += dist(pts[i - 1], pts[i]);
    if (s > a + 0.05 && s < b - 0.05) out.push(pts[i]);
  }
  out.push(along(pts, b).p);
  return out;
}

/** 선을 오른쪽으로 d미터 옮긴다. 음수면 왼쪽. 안쪽으로 급하게 굽어 방향이 뒤집히는 점은 뺀다. */
export function offset(pts: readonly Pt3[], d: number): Pt3[] {
  if (d === 0) return pts.map((p) => [...p] as Pt3);
  const normals: Pt[] = [];
  for (let i = 1; i < pts.length; i++) {
    const len = dist(pts[i - 1], pts[i]) || 1;
    normals.push([(pts[i][1] - pts[i - 1][1]) / len, -(pts[i][0] - pts[i - 1][0]) / len]);
  }
  const moved = pts.map((p, i): Pt3 => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(normals.length - 1, i)];
    let nx = a[0] + b[0];
    let ny = a[1] + b[1];
    const n = Math.hypot(nx, ny);
    if (n < 1e-6) return [p[0] + b[0] * d, p[1] + b[1] * d, p[2]];
    nx /= n;
    ny /= n;
    // 꺾인 곳에서 폭이 줄지 않게 늘리되, 뾰족하게 튀어나오지 않도록 두 배까지만 허용한다.
    const k = Math.min(2, 1 / Math.max(0.01, nx * b[0] + ny * b[1]));
    return [p[0] + nx * d * k, p[1] + ny * d * k, p[2]];
  });
  const out = [moved[0]];
  for (let i = 1; i < moved.length; i++) {
    const [nx, ny] = normals[i - 1];
    // 법선이 오른쪽이므로 진행 방향은 (-ny, nx)
    const forward = (q: Pt3) => (moved[i][0] - q[0]) * -ny + (moved[i][1] - q[1]) * nx > 0.05;
    if (i === moved.length - 1) {
      while (out.length > 1 && !forward(out[out.length - 1])) out.pop();
      out.push(moved[i]);
    } else if (forward(out[out.length - 1])) out.push(moved[i]);
  }
  return out;
}

export interface Nearest {
  /** 선 시작점에서 잰 거리 */
  s: number;
  d: number;
  /** 진행 방향의 오른쪽이면 1, 왼쪽이면 -1 */
  side: 1 | -1;
}

export function nearest(pts: readonly Vec[], p: Vec): Nearest {
  let best: Nearest = { s: 0, d: Infinity, side: 1 };
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = dist(a, b);
    if (len > 0) {
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      const t = Math.min(len, Math.max(0, (p[0] - a[0]) * ux + (p[1] - a[1]) * uy));
      const d = Math.hypot(a[0] + ux * t - p[0], a[1] + uy * t - p[1]);
      if (d < best.d) {
        const cross = ux * (p[1] - a[1]) - uy * (p[0] - a[0]);
        best = { s: s + t, d, side: cross > 0 ? -1 : 1 };
      }
    }
    s += len;
  }
  return best;
}

export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
}

/** 두 선분이 만나는 위치. 각 선분에서의 비율(0~1)을 돌려준다. */
export function intersect(a: Vec, b: Vec, c: Vec, d: Vec): { t: number; u: number } | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

export function segmentDistance(a: Vec, b: Vec, c: Vec, d: Vec): number {
  if (intersect(a, b, c, d)) return 0;
  return Math.min(
    distToSegment(a, c, d),
    distToSegment(b, c, d),
    distToSegment(c, a, b),
    distToSegment(d, a, b),
  );
}

export function insidePolygon(p: Vec, poly: readonly Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  }
  return inside;
}

/** 다각형 테두리까지의 거리 */
export function distToEdge(p: Vec, poly: readonly Vec[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    best = Math.min(best, distToSegment(p, poly[i], poly[(i + 1) % poly.length]));
  }
  return best;
}

/** 다각형까지의 거리. 안쪽이면 0 */
export const distToPolygon = (p: Vec, poly: readonly Vec[]): number => (insidePolygon(p, poly) ? 0 : distToEdge(p, poly));

/** 넓이. 반시계 방향이면 + */
export function signedArea(poly: readonly Vec[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/** 다각형을 바깥으로 d만큼 넓힌다. 뾰족한 모서리가 너무 길게 나가지 않게 한다. */
export function grow(poly: readonly Pt[], d: number): Pt[] {
  const way = signedArea(poly) > 0 ? 1 : -1;
  const ring = poly.filter((p, i) => dist(p, poly[(i + 1) % poly.length]) > 0.01);
  const normals = ring.map((a, i): Pt => {
    const b = ring[(i + 1) % ring.length];
    const len = dist(a, b);
    return [((b[1] - a[1]) / len) * way, (-(b[0] - a[0]) / len) * way];
  });
  return ring.map((p, i) => {
    const [a, b] = [normals[(i + ring.length - 1) % ring.length], normals[i]];
    const k = d / Math.max(0.4, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
  });
}

export function centroid(poly: readonly Vec[]): Pt {
  const area = signedArea(poly);
  if (Math.abs(area) < 1e-6) {
    const n = poly.length;
    return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  }
  let x = 0;
  let y = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const k = a[0] * b[1] - b[0] * a[1];
    x += (a[0] + b[0]) * k;
    y += (a[1] + b[1]) * k;
  }
  return [x / (6 * area), y / (6 * area)];
}

/** 3차 베지어 곡선 위의 점들. 높이는 양 끝 사이를 고르게 잇는다. */
export function bezier(a: Pt3, ctrl: readonly number[], b: Pt3, steps: number): Pt3[] {
  const out: Pt3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const m = 1 - t;
    const w = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
    out.push([
      w[0] * a[0] + w[1] * ctrl[0] + w[2] * ctrl[2] + w[3] * b[0],
      w[0] * a[1] + w[1] * ctrl[1] + w[2] * ctrl[3] + w[3] * b[1],
      a[2] + (b[2] - a[2]) * t,
    ]);
  }
  return out;
}

const COMPASS = ['동', '북동', '북', '북서', '서', '남서', '남', '남동'];

/** 방향 이름. 예: 북동쪽 */
export const compass = (angle: number): string => `${COMPASS[(Math.round(angle / (Math.PI / 4)) + 8) % 8]}쪽`;
