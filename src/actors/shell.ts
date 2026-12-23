/**
 * 차체처럼 여러 높이의 둘레를 이어 만드는 껍데기.
 *
 * 둘레의 자리는 t로, 높이는 h로 잰다. t는 앞 가운데(0)에서 앞 모서리(1), 옆면을 지나 뒤 모서리(2), 뒤 가운데(3)까지이고
 * 왼쪽과 오른쪽은 똑같다. x는 앞, y는 왼쪽, z는 위
 */
import { Vector3 } from 'three';
import type { MeshBuilder } from '../map/mesh';
import { layerOf, type Look } from '../ui/model';

/** 한 높이의 둘레 */
export interface Ring {
  /** 앞 가운데 끝과, 앞쪽 곡선이 옆면과 만나는 자리의 x */
  nose: number;
  fore: number;
  /** 뒤쪽 곡선이 옆면과 만나는 자리와, 뒤 가운데 끝의 x */
  aft: number;
  tail: number;
  /** 옆면 가운데의 반쪽 폭과, 앞뒤 모서리에서 좁아지는 길이 */
  wide: number;
  pinch?: number;
  /** 앞과 뒤가 각진 정도. 2면 타원이고 클수록 네모에 가깝다. */
  bend?: readonly [number, number];
  z: number | ((x: number, y: number) => number);
}

/** 점들을 부드럽게 지나는 높낮이. 점은 [x, z]이고 x가 커지는 순서 */
export function line(...points: readonly (readonly [number, number])[]): (x: number) => number {
  return (x) => {
    const last = points.length - 1;
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[last][0]) return points[last][1];
    const i = points.findIndex(([px]) => px > x) - 1;
    const [[x0, z0], [x1, z1]] = [points[i], points[i + 1]];
    const slope = (k: number) => {
      if (k === 0 || k === last) return 0;
      const [a, b] = [points[k - 1], points[k + 1]];
      return (b[1] - a[1]) / (b[0] - a[0]);
    };
    const [t, w] = [(x - x0) / (x1 - x0), x1 - x0];
    const [t2, t3] = [t * t, t * t * t];
    return z0 * (2 * t3 - 3 * t2 + 1) + slope(i) * w * (t3 - 2 * t2 + t) + z1 * (3 * t2 - 2 * t3) + slope(i + 1) * w * (t3 - t2);
  };
}

/** 둘레의 t 자리. 왼쪽 절반만 셈한다. */
export function on({ nose, fore, aft, tail, wide, pinch = 0, bend = [2.6, 3], z }: Ring, t: number): Vector3 {
  let [x, y] = [0, wide - pinch];
  if (t < 1) {
    x = fore + (nose - fore) * (1 - t ** bend[0]) ** (1 / bend[0]);
    y *= t;
  } else if (t > 2) {
    const f = 3 - t;
    x = aft + (tail - aft) * (1 - f ** bend[1]) ** (1 / bend[1]);
    y *= f;
  } else {
    x = fore + (aft - fore) * (t - 1);
    y = wide - pinch * (2 * t - 3) ** 2;
  }
  return new Vector3(x, y, typeof z === 'number' ? z : z(x, y));
}

/** 겉면의 한 구역. t와 h의 범위를 look으로 칠한다. 나중 것이 앞의 것을 덮는다. */
export interface Patch {
  t: readonly [number, number];
  h: readonly [number, number];
  look: Look;
  /** 한쪽에만 칠할 때. 1이면 왼쪽, -1이면 오른쪽 */
  side?: 1 | -1;
}

/** 범위 안을 고르게 나눈 자리와 구역의 끝을 모두 지나는 눈금 */
function marks(steps: readonly number[], edges: readonly number[]): number[] {
  const [low, high] = [steps[0], steps[steps.length - 1]];
  const all = [...edges.filter((v) => v > low && v < high), ...steps].sort((a, b) => a - b);
  // 구역의 끝과 아주 가까운 눈금은 뺀다.
  const kept = all.filter((v) => edges.includes(v) || v === low || v === high || !edges.some((e) => Math.abs(e - v) < (e > 0.9 && e < 1.1 ? 0.004 : 0.012)));
  return [...new Set(kept)];
}

/**
 * 껍데기 한 겹을 담는다. at(t, h)는 왼쪽 겉면의 한 점, ts와 hs는 눈금이다.
 * 무늬 자리(uv)에는 구역 안에서의 자리(앞에서 뒤로, 아래에서 위로 0~1)를 담는다.
 */
export function shell(mesh: MeshBuilder, at: (t: number, h: number) => Vector3, ts: readonly number[], hs: readonly number[], patches: readonly Patch[]): void {
  const [tt, hh] = [marks(ts, patches.flatMap((p) => [...p.t])), marks(hs, patches.flatMap((p) => [...p.h]))];
  const grid = hh.map((h) => tt.map((t) => at(t, h)));
  const n = tt.length;
  const flip = (v: Vector3) => new Vector3(v.x, -v.y, v.z);
  // 앞뒤 가운데에서는 건너편의 점까지 이어서 기운 정도를 셈한다.
  const point = (i: number, j: number) => (j < 0 && ts[0] === 0 ? flip(grid[i][-j]) : j >= n && ts[ts.length - 1] === 3 ? flip(grid[i][2 * n - 2 - j]) : grid[i][Math.min(n - 1, Math.max(0, j))]);
  const normals = grid.map((row, i) =>
    row.map((_, j) => {
      const [up, down] = [grid[Math.min(grid.length - 1, i + 1)][j], grid[Math.max(0, i - 1)][j]];
      // 줄이 한 점으로 모인 곳에서는 바로 앞줄의 이웃한 점을 쓴다.
      const row = point(i, j + 1).distanceToSquared(point(i, j - 1)) > 1e-10 ? i : Math.max(0, i - 1);
      return point(row, j + 1).clone().sub(point(row, j - 1)).cross(up.clone().sub(down)).normalize();
    }),
  );
  const middle = (list: number[], k: number) => (list[k] + list[k + 1]) / 2;
  for (const side of [1, -1] as const) {
    const ids = new Map<string, number>();
    for (let i = 0; i < hh.length - 1; i++) {
      for (let j = 0; j < n - 1; j++) {
        const [h, t] = [middle(hh, i), middle(tt, j)];
        const k = patches.findLastIndex((p) => (p.side ?? side) === side && t > p.t[0] && t < p.t[1] && h > p.h[0] && h < p.h[1]);
        if (k < 0) continue;
        const { look, t: [t0, t1], h: [h0, h1] } = patches[k];
        const id = (a: number, b: number) => {
          const key = `${k},${a},${b}`;
          let found = ids.get(key);
          if (found === undefined) {
            const [p, q] = [grid[a][b], normals[a][b]];
            found = mesh.vertex([p.x, p.y * side, p.z], [q.x, q.y * side, q.z], (tt[b] - t0) / (t1 - t0), (hh[a] - h0) / (h1 - h0), look.color, layerOf(look));
            ids.set(key, found);
          }
          return found;
        };
        const [a, b, c, d] = [id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i + 1, j)];
        if (side === 1) {
          mesh.triangle(a, b, c);
          mesh.triangle(a, c, d);
        } else {
          mesh.triangle(a, c, b);
          mesh.triangle(a, d, c);
        }
      }
    }
  }
}
