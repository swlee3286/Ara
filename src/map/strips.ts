/** 도로처럼 선을 따라 이어지는 띠 */
import { along, dist, lengthOf, slice } from './geom';
import type { MeshBuilder, Rgb } from './mesh';
import { WHITE } from './mesh';
import { LAYERS, layerIndex, type Layer } from './layers';
import type { Pt, Pt3 } from './types';

/** 점마다 오른쪽을 가리키는 방향. 꺾인 곳에서 폭이 줄지 않게 길이를 늘려 둔다. */
export function sideways(pts: readonly Pt3[]): Pt[] {
  const normals: Pt[] = [];
  for (let i = 1; i < pts.length; i++) {
    const len = dist(pts[i - 1], pts[i]) || 1;
    normals.push([(pts[i][1] - pts[i - 1][1]) / len, -(pts[i][0] - pts[i - 1][0]) / len]);
  }
  return pts.map((_, i): Pt => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(normals.length - 1, i)];
    const nx = a[0] + b[0];
    const ny = a[1] + b[1];
    const n = Math.hypot(nx, ny);
    if (n < 1e-6) return b;
    const k = Math.min(2, 1 / Math.max(0.01, (nx * b[0] + ny * b[1]) / n)) / n;
    return [nx * k, ny * k];
  });
}

/** 선에서 옆으로 옮긴 점. 점의 수와 순서가 그대로라 양쪽 가장자리를 짝지을 수 있다. */
export const shifted = (pts: readonly Pt3[], normals: readonly Pt[], side: number, lift = 0): Pt3[] =>
  pts.map((p, i) => [p[0] + normals[i][0] * side, p[1] + normals[i][1] * side, p[2] + lift]);

export interface StripStyle {
  color?: Rgb;
  layer?: Layer;
  /** 노면에서 띄우는 높이 */
  lift?: number;
}

/** 위를 보는 띠. left와 right는 선에서 옆으로 떨어진 거리(오른쪽 +)이고 left < right */
export function strip(mesh: MeshBuilder, pts: readonly Pt3[], left: number, right: number, style: StripStyle = {}): void {
  if (pts.length < 2) return;
  const { color = WHITE, layer = 'plain', lift = 0 } = style;
  const normals = sideways(pts);
  const l = layerIndex(layer);
  const [tw, th] = LAYERS[layer];
  const rows = [shifted(pts, normals, left, lift), shifted(pts, normals, right, lift)].map((row) =>
    row.map((p) => mesh.vertex(p, [0, 0, 1], p[0] / tw, p[1] / th, color, l)),
  );
  const points = [shifted(pts, normals, left), shifted(pts, normals, right)];
  const face = (a: [number, number], b: [number, number], c: [number, number]) => {
    const [p, q, r] = [a, b, c].map(([side, i]) => points[side][i]);
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
    if (Math.abs(area) < 1e-9) return;
    // 급하게 굽은 안쪽에서는 띠가 접힌다. 접힌 조각도 위를 보게 뒤집어 구멍이 나지 않게 한다.
    const [i, j, k] = [a, b, c].map(([side, n]) => rows[side][n]);
    if (area > 0) mesh.triangle(i, j, k);
    else mesh.triangle(i, k, j);
  };
  for (let i = 1; i < pts.length; i++) {
    face([1, i - 1], [1, i], [0, i]);
    face([1, i - 1], [0, i], [0, i - 1]);
  }
}

/** 둥근 판. 띠의 끝이나 꺾인 곳을 메운다. */
export function disc(mesh: MeshBuilder, p: readonly number[], radius: number, { color = WHITE, layer = 'plain', lift = 0 }: StripStyle = {}, sides = 12): void {
  const l = layerIndex(layer);
  const [tw, th] = LAYERS[layer];
  const at = (x: number, y: number) => mesh.vertex([x, y, (p[2] ?? 0) + lift], [0, 0, 1], x / tw, y / th, color, l);
  const middle = at(p[0], p[1]);
  const ring = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return at(p[0] + Math.cos(a) * radius, p[1] + Math.sin(a) * radius);
  });
  ring.forEach((v, i) => mesh.triangle(middle, v, ring[(i + 1) % sides]));
}

/** 다각형 둘레를 따라 양쪽으로 width만큼 퍼진 테두리 */
export function outline(mesh: MeshBuilder, polygon: readonly Pt[], width: number, style: StripStyle = {}): void {
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    if (dist(a, b) > 0.01) strip(mesh, [[a[0], a[1], 0], [b[0], b[1], 0]], -width, width, style);
    disc(mesh, [a[0], a[1], 0], width, style, 8);
  });
}

/** 점선 */
export function dashes(mesh: MeshBuilder, pts: readonly Pt3[], on: number, off: number, width: number, style: StripStyle): void {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  for (let s = off / 2; s + on * 0.6 < total; s += on + off) {
    strip(mesh, slice(pts, s, Math.min(total, s + on)), -width / 2, width / 2, style);
  }
}

export const isFlat = (a: Pt3, b: Pt3): boolean => Math.abs(a[2]) < 0.02 && Math.abs(b[2]) < 0.02;

/** 높이가 조건에 맞는 토막만 골라낸다. 토막은 도로 시작점에서 잰 거리로 돌려준다. */
export function runs(pts: readonly Pt3[], test: (a: Pt3, b: Pt3) => boolean): [from: number, to: number][] {
  const out: [number, number][] = [];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const end = s + dist(pts[i - 1], pts[i]);
    if (test(pts[i - 1], pts[i])) {
      const last = out[out.length - 1];
      if (last && last[1] === s) last[1] = end;
      else out.push([s, end]);
    }
    s = end;
  }
  return out;
}

/** 선을 step보다 길지 않은 토막으로 고르게 나눈 점들 */
export function finer(pts: readonly Pt3[], step: number): Pt3[] {
  const total = lengthOf(pts);
  const count = Math.max(1, Math.ceil(total / step));
  return Array.from({ length: count + 1 }, (_, i) => along(pts, (total * i) / count).p);
}
