/** 차 안팎의 둥근 모양을 만드는 도구. x는 차의 앞, y는 왼쪽, z는 위 */
import { Matrix4, Vector3 } from 'three';
import type { MeshBuilder, Rgb } from '../map/mesh';
import type { Pt } from '../map/types';

export type Vec = readonly [x: number, y: number, z: number];

/** 겉면의 감촉. 번호는 셰이더(finish.ts)의 표와 같은 순서이다. */
export const FINISHES = ['soft', 'leather', 'cloth', 'metal', 'gloss', 'paint', 'wood', 'holes'] as const;
export type Finish = (typeof FINISHES)[number];

export interface Look {
  color: Rgb;
  /** 내 차 안팎의 감촉이거나, 다른 셰이더에서 쓰는 번호 */
  finish: Finish | number;
}
export const layerOf = ({ finish }: Look): number => (typeof finish === 'number' ? finish : FINISHES.indexOf(finish));

export const vec = ([x, y, z]: Vec): Vector3 => new Vector3(x, y, z);

/**
 * 점들을 그물처럼 이은 매끈한 면. rows의 줄이 늘어서는 쪽 × 한 줄 안에서 나아가는 쪽이 바깥이다.
 * ring이면 한 줄이 고리이고, loop이면 줄들도 돌아와 이어진다. to를 주면 겉면이 그 점 쪽을 보게 한다. uv는 점마다 함께 적을 두 숫자이다.
 */
export function net(
  mesh: MeshBuilder,
  rows: readonly (readonly Vector3[])[],
  look: Look,
  { ring = false, loop = false, to, uv = () => [0, 0] }: { ring?: boolean; loop?: boolean; to?: Vector3; uv?: (row: number, k: number) => readonly [number, number] } = {},
): void {
  const [n, m] = [rows.length, rows[0].length];
  const wrap = (i: number, size: number, round: boolean) => (round ? (i + size) % size : Math.min(size - 1, Math.max(0, i)));
  const at = (i: number, j: number) => rows[wrap(i, n, loop)][wrap(j, m, ring)];
  const facing = (i: number, j: number) => at(i + 1, j).clone().sub(at(i - 1, j)).cross(at(i, j + 1).clone().sub(at(i, j - 1)));
  const normals = rows.map((row, i) => row.map((_, j) => facing(i, j)));
  normals.forEach((row, i) => {
    // 한 점으로 모인 줄은 옆 줄의 평균을 쓴다.
    if (row.some((v) => v.lengthSq() > 1e-18)) return;
    const mean = normals[i ? i - 1 : 1].reduce((sum, v) => sum.add(v.clone().normalize()), new Vector3());
    for (const v of row) v.copy(mean);
  });
  if (to) normals.forEach((row, i) => row.forEach((v, j) => v.dot(to.clone().sub(rows[i][j])) < 0 && v.negate()));
  const layer = layerOf(look);
  const id = rows.map((row, i) => row.map((p, j) => mesh.vertex(p.toArray(), normals[i][j].normalize().toArray(), ...uv(i, j), look.color, layer)));
  for (let i = 0; i < (loop ? n : n - 1); i++) {
    for (let j = 0; j < (ring ? m : m - 1); j++) {
      const [a, b, c, d] = [id[i][j], id[(i + 1) % n][j], id[(i + 1) % n][(j + 1) % m], id[i][(j + 1) % m]];
      mesh.triangle(a, b, c);
      mesh.triangle(a, c, d);
    }
  }
}

/** 점들을 부드럽게 지나는 곡선. 점 사이마다 steps개로 나눈다. */
export function curve<T extends readonly number[]>(points: readonly T[], steps: number): T[] {
  const out: T[] = [];
  const last = points.length - 1;
  for (let i = 0; i < last; i++) {
    const [a, b, c, d] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(last, i + 2)]];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push(b.map((v, q) => 0.5 * (2 * v + (c[q] - a[q]) * t + (2 * a[q] - 5 * v + 4 * c[q] - d[q]) * t * t + (3 * v - a[q] - 3 * c[q] + d[q]) * t ** 3)) as unknown as T);
    }
  }
  out.push(points[last]);
  return out;
}

/** 앞면이 normal 쪽을 보는 자리 */
export function place(at: Vec | Vector3, normal: Vec | Vector3, up: Vec = [0, 0, 1]): Matrix4 {
  const [p, z] = [at, normal].map((v) => (v instanceof Vector3 ? v.clone() : vec(v as Vec)));
  z.normalize();
  const x = vec(up).cross(z).normalize();
  return new Matrix4().makeBasis(x, z.clone().cross(x), z).setPosition(p);
}

/** 안쪽으로 inset만큼 줄인 둘레. 앞에서 볼 때 시계 반대 방향 */
export type Outline = (inset: number) => Pt[];

export const roundRect =
  (w: number, h: number, r: number, steps = 6): Outline =>
  (inset) => {
    const round = Math.max(r - inset, 0.0003);
    const [x, y] = [w / 2 - inset - round, h / 2 - inset - round];
    return [[x, y], [-x, y], [-x, -y], [x, -y]].flatMap(([cx, cy], k) =>
      Array.from({ length: steps + 1 }, (_, i): Pt => {
        const a = ((k + i / steps) * Math.PI) / 2;
        return [cx + Math.cos(a) * round, cy + Math.sin(a) * round];
      }),
    );
  };

/** 모서리가 둥근 타원. n이 클수록 네모에 가깝다. taper는 아래로 갈수록 좁아지는 정도 */
export const oval =
  (w: number, h: number, n = 2, steps = 32, taper = 0): Outline =>
  (inset) =>
    Array.from({ length: steps }, (_, i): Pt => {
      const a = (i / steps) * Math.PI * 2;
      const pow = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / n);
      const y = pow(Math.sin(a)) * (h / 2 - inset);
      return [pow(Math.cos(a)) * (w / 2 - inset) * (1 + (taper * y) / h), y];
    });

/** 앞면이 둥글게 부푼(dome) 판. 모서리는 bevel만큼 둥글고 뒤로 depth만큼 두껍다. */
export function pad(mesh: MeshBuilder, at: Matrix4, outline: Outline, look: Look, { depth, bevel = 0.004, dome = 0 }: { depth: number; bevel?: number; dome?: number }): void {
  const ring = (inset: number, z: number, scale = 1) => outline(inset).map(([x, y]) => new Vector3(x * scale, y * scale, z).applyMatrix4(at));
  const rows: Vector3[][] = [];
  // 거의 평평한 판과 아주 작은 모서리는 점을 아낀다.
  const inner = !dome ? [0] : Math.abs(dome) < 0.003 ? [0, 0.6] : [0, 0.3, 0.55, 0.78, 0.92];
  for (const s of inner) rows.push(ring(bevel, dome * (1 - s * s), s));
  const round = bevel < 0.0016 ? 2 : bevel < 0.005 ? 3 : 5;
  for (let k = 0; k <= round; k++) {
    const a = ((k / round) * Math.PI) / 2;
    rows.push(ring(bevel * (1 - Math.sin(a)), -bevel * (1 - Math.cos(a))));
  }
  if (depth > bevel) rows.push(ring(0, -depth));
  net(mesh, rows, look, { ring: true });
}

/** 휘어진 면 위에 놓인, 모서리가 둥근 네모 판. at은 판의 가운데에서 오른쪽으로 a, 위로 b만큼 가고 앞으로 lift만큼 뜬 자리를 준다. */
export function plate(
  mesh: MeshBuilder,
  w: number,
  h: number,
  r: number,
  at: (a: number, b: number, lift: number) => Vector3,
  look: Look,
  { thick = 0.004, bevel = 0.0014, dome = 0, cols = 8, rows = dome ? 4 : 2 }: { thick?: number; bevel?: number; dome?: number; cols?: number; rows?: number } = {},
): void {
  // 손톱만 한 단추는 모서리의 점을 아낀다.
  const tiny = Math.max(w, h) < 0.045;
  const steps = tiny ? 2 : 4;
  const edge = tiny ? [0, 0.3] : [0, 0.12, 0.45];
  const corner = Array.from({ length: steps + 1 }, (_, i) => r * (1 - Math.cos((i / steps) * (Math.PI / 2))));
  const middle = Array.from({ length: cols - 1 }, (_, i) => r + ((w - 2 * r) * (i + 1)) / cols);
  const across = [...corner, ...middle, ...corner.map((v) => w - v).reverse()].map((a) => a - w / 2);
  const half = (a: number) => {
    const past = Math.max(0, Math.abs(a) - w / 2 + r);
    return h / 2 - r + Math.sqrt(Math.max(0, r * r - past * past));
  };
  /** 가장자리에서 안으로 들어온 거리만큼 둥글게 올라온다. */
  const lift = (a: number, b: number) => {
    const [x, y] = [Math.abs(a) - w / 2 + r, Math.abs(b) - h / 2 + r];
    const inside = x > 0 && y > 0 ? r - Math.hypot(x, y) : r - Math.max(x, y);
    const past = Math.max(0, bevel - inside);
    return dome * (1 - ((2 * a) / w) ** 2) * (1 - ((2 * b) / h) ** 2) - bevel + Math.sqrt(Math.max(0, bevel * bevel - past * past));
  };
  const column = (a: number, sunk: boolean) => {
    const top = half(a);
    const above = edge.map((k) => top - bevel * k);
    const down = [...above, ...Array.from({ length: rows + 1 }, (_, i) => (top - bevel) * (1 - (2 * i) / rows)), ...above.map((b) => -b).reverse()];
    return [at(a, top, -thick), ...down.map((b) => at(a, b, sunk ? -thick : lift(a, b))), at(a, -top, -thick)];
  };
  const all = [column(across[0], true), ...across.map((a) => column(a, false)), column(across[across.length - 1], true)];
  net(mesh, all.reverse(), look);
}

/** 각진 작은 조각. 앞면과 네 옆면만 있다. 바람구멍의 날개나 작은 단추에 쓴다. */
export function block(mesh: MeshBuilder, at: Matrix4, w: number, h: number, depth: number, look: Look): void {
  const p = (x: number, y: number, z: number) => new Vector3((x * w) / 2, (y * h) / 2, z * depth).applyMatrix4(at);
  const side = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) => net(mesh, [[a, b], [c, d]], look);
  side(p(-1, -1, 0), p(-1, 1, 0), p(1, -1, 0), p(1, 1, 0));
  side(p(1, -1, -1), p(1, -1, 0), p(1, 1, -1), p(1, 1, 0));
  side(p(-1, 1, -1), p(-1, 1, 0), p(-1, -1, -1), p(-1, -1, 0));
  side(p(1, 1, -1), p(1, 1, 0), p(-1, 1, -1), p(-1, 1, 0));
  side(p(-1, -1, -1), p(-1, -1, 0), p(1, -1, -1), p(1, -1, 0));
}

/** 두 둘레를 잇는 띠: 창틀이나 파인 곳의 벽. 앞에서 볼 때 a가 바깥, b가 안쪽이다. */
export function rim(mesh: MeshBuilder, at: Matrix4, rings: readonly [pts: Pt[], z: number][], look: Look): void {
  net(mesh, [...rings].reverse().map(([pts, z]) => pts.map(([x, y]) => new Vector3(x, y, z).applyMatrix4(at))), look, { ring: true });
}

/** 길을 따라 뻗은 막대. 단면은 옆으로 wide, 위아래로 tall(반쪽)인 둥근 모양이고 길 위의 비율 t에 따라 바꿀 수 있다. */
export function bar(
  mesh: MeshBuilder,
  path: readonly Vec[],
  wide: number | ((t: number) => number),
  tall: number | ((t: number) => number),
  look: Look,
  { up = [0, 0, 1] as Vec, sides = 12, n = 2, closed = false }: { up?: Vec; sides?: number; n?: number; closed?: boolean } = {},
): void {
  const at = path.map(vec);
  const last = at.length - 1;
  const size = (v: number | ((t: number) => number), t: number) => (typeof v === 'number' ? v : v(t));
  const rows = at.map((p, i) => {
    const [before, after] = closed ? [at[(i + last) % at.length], at[(i + 1) % at.length]] : [at[Math.max(0, i - 1)], at[Math.min(last, i + 1)]];
    const way = after.clone().sub(before).normalize();
    const side = vec(up).cross(way).normalize();
    const over = way.clone().cross(side);
    const [a, b] = [size(wide, i / last), size(tall, i / last)];
    return Array.from({ length: sides }, (_, k) => {
      const q = (k / sides) * Math.PI * 2;
      const pow = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / n);
      return p.clone().addScaledVector(side, pow(Math.cos(q)) * a).addScaledVector(over, -pow(Math.sin(q)) * b);
    });
  });
  if (!closed) {
    rows.unshift(rows[0].map(() => at[0].clone()));
    rows.push(rows[rows.length - 1].map(() => at[last].clone()));
  }
  net(mesh, rows, look, { ring: true, loop: closed });
}

/** 바느질 자국. 길을 따라 짧은 실을 놓는다. face는 겉면이 보는 쪽 */
export function stitches(mesh: MeshBuilder, path: readonly Vector3[], face: (i: number) => Vector3, look: Look, { long = 0.0045, wide = 0.0011, gap = 0.0085 } = {}): void {
  let left = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const length = a.distanceTo(b);
    const way = b.clone().sub(a).normalize();
    const n = face(i).normalize();
    const side = n.clone().cross(way).normalize();
    for (; left < length; left += gap) {
      const p = a.clone().addScaledVector(way, left);
      const corner = (f: number, s: number) => p.clone().addScaledVector(way, f * long).addScaledVector(side, s * wide + f * wide * 0.5).toArray();
      const layer = layerOf(look);
      const [q, r, s, t] = [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)].map((c) => mesh.vertex(c, n.toArray(), 0, 0, look.color, layer));
      mesh.triangle(q, r, s);
      mesh.triangle(q, s, t);
    }
    left -= length;
  }
}
