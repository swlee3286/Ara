/**
 * 산 모양 만들기.
 *
 * 지도에는 땅 높이가 없고 숲의 범위와 산꼭대기 높이만 있다.
 * 숲 가장자리와 길에서 멀어질수록 높아지게 하고, 산꼭대기 가까이에서는 지도에 적힌 높이를 따른다.
 */
import { along, dist } from './geom';
import { isSunk, type RoadIndex } from './roads';
import type { MapData, Pt } from './types';

const STEP = 10;
/** 이 동네 평지의 해발 높이(m). 산 높이에서 뺀다. */
const BASE = 15;
/** 산꼭대기가 없는 숲의 높이 */
const LOW_HILL = 16;
const SLOPE = 0.72;
/** 땅 위 터널을 덮는 흙의 높이 */
export const COVER = 8.4;

export class Terrain {
  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly cols: number,
    readonly rows: number,
    readonly heights: Float32Array,
    readonly step = STEP,
  ) {}

  /** 한 지점의 높이. 네 귀퉁이 값을 고르게 섞는다. */
  at(x: number, y: number): number {
    const fx = (x - this.x0) / this.step;
    const fy = (y - this.y0) / this.step;
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    if (i < 0 || j < 0 || i >= this.cols - 1 || j >= this.rows - 1) return 0;
    const [u, v] = [fx - i, fy - j];
    const h = this.heights;
    const k = j * this.cols + i;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + this.cols] * (1 - u) + h[k + this.cols + 1] * u) * v;
  }
}

/** 한 줄에서 가장 가까운 0까지의 거리 제곱(Felzenszwalb의 거리 변환) */
function transform(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

/** open이 1인 칸마다 가장 가까운 0인 칸까지의 거리(m) */
function distances(open: Uint8Array, cols: number, rows: number, step: number): Float32Array {
  const big = 1e9;
  const n = Math.max(cols, rows);
  const grid = Float64Array.from(open, (o) => (o ? big : 0));
  const [f, d, v, z] = [new Float64Array(n), new Float64Array(n), new Int32Array(n), new Float64Array(n + 1)];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) f[j] = grid[j * cols + i];
    transform(f, rows, d, v, z);
    for (let j = 0; j < rows; j++) grid[j * cols + i] = d[j];
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) f[i] = grid[j * cols + i];
    transform(f, cols, d, v, z);
    for (let i = 0; i < cols; i++) grid[j * cols + i] = d[i];
  }
  return Float32Array.from(grid, (g) => Math.sqrt(g) * step);
}

/** 부드럽게 오르내리는 굴곡. -1 ~ 1 */
const bumps = (x: number, y: number): number =>
  (Math.sin(x / 37 + Math.sin(y / 53)) + Math.sin(y / 41 + Math.sin(x / 61) * 1.3) + Math.sin((x + y) / 23)) / 3;

export function buildTerrain(map: MapData, roads: RoadIndex): Terrain {
  const [minX, minY, maxX, maxY] = map.bounds;
  const x0 = Math.floor(minX / STEP) * STEP;
  const y0 = Math.floor(minY / STEP) * STEP;
  const cols = Math.ceil((maxX - x0) / STEP) + 1;
  const rows = Math.ceil((maxY - y0) / STEP) + 1;
  const open = new Uint8Array(cols * rows);

  /** 다각형 안의 칸을 채운다. 구멍은 짝수 번째 경계로 저절로 빠진다. */
  const fill = (rings: readonly (readonly Pt[])[], value: 0 | 1, grow = 0) => {
    const ys = rings[0].map((p) => p[1]);
    const from = Math.max(0, Math.ceil((Math.min(...ys) - y0) / STEP));
    const to = Math.min(rows - 1, Math.floor((Math.max(...ys) - y0) / STEP));
    for (let j = from; j <= to; j++) {
      const y = y0 + j * STEP;
      const cuts: number[] = [];
      for (const ring of rings) {
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length];
          if (a[1] > y !== b[1] > y) cuts.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]));
        });
      }
      cuts.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cuts.length; c += 2) {
        const i0 = Math.max(0, Math.ceil((cuts[c] - grow - x0) / STEP));
        const i1 = Math.min(cols - 1, Math.floor((cuts[c + 1] + grow - x0) / STEP));
        for (let i = i0; i <= i1; i++) open[j * cols + i] = value;
      }
    }
  };
  /** 선에서 reach 안쪽인 칸을 평지로 만든다. */
  const flatten = (a: readonly number[], b: readonly number[], reach: number) => {
    const n = Math.max(1, Math.ceil(dist(a, b) / (STEP / 2)));
    for (let k = 0; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n;
      const y = a[1] + ((b[1] - a[1]) * k) / n;
      for (let i = Math.ceil((x - reach - x0) / STEP); i <= Math.floor((x + reach - x0) / STEP); i++) {
        for (let j = Math.ceil((y - reach - y0) / STEP); j <= Math.floor((y + reach - y0) / STEP); j++) {
          if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
          if (Math.hypot(x0 + i * STEP - x, y0 + j * STEP - y) <= reach) open[j * cols + i] = 0;
        }
      }
    }
  };

  const peaks = map.labels.filter((l) => l.kind === 'peak');
  for (const { p } of peaks) {
    // 산꼭대기가 숲으로 표시된 범위에서 살짝 벗어난 곳도 산으로 본다.
    fill([Array.from({ length: 16 }, (_, i): Pt => [p[0] + 90 * Math.cos((i * Math.PI) / 8), p[1] + 90 * Math.sin((i * Math.PI) / 8)])], 1);
  }
  for (const a of map.areas) if (a.kind === 'wood') fill([a.pts, ...(a.holes ?? [])], 1);
  for (const a of map.areas) if (a.kind !== 'wood' && a.kind !== 'park' && a.kind !== 'grass') fill([a.pts], 0, 4);
  for (const b of map.buildings) {
    fill([b.pts], 0);
    b.pts.forEach((p, i) => flatten(p, b.pts[(i + 1) % b.pts.length], 9));
  }
  for (const piece of roads.pieces) {
    if (piece.structure !== 'tunnel' || isSunk(piece)) flatten(piece.a, piece.b, piece.half + 9);
  }
  for (const line of map.lines) {
    // 숲속 오솔길은 산을 깎지 않는다.
    if (line.kind === 'construction' || line.kind === 'path') continue;
    for (let i = 1; i < line.pts.length; i++) flatten(line.pts[i - 1], line.pts[i], 7);
  }
  for (const stop of map.busStops) flatten(stop.p, stop.p, 10);

  const away = distances(open, cols, rows, STEP);
  const heights = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const d = away[k] - STEP * 0.5;
      if (d <= 0) continue;
      const [x, y] = [x0 + i * STEP, y0 + j * STEP];
      let cap = LOW_HILL;
      for (const { p, ele } of peaks) {
        const high = (ele ?? 60) - BASE;
        cap = Math.max(cap, LOW_HILL + (high * 1.25 - LOW_HILL) * Math.exp(-(((x - p[0]) ** 2 + (y - p[1]) ** 2) / 330 ** 2)));
      }
      const h = cap * (1 - Math.exp((-SLOPE * d) / cap));
      heights[k] = Math.max(0, h + bumps(x, y) * Math.min(4, h * 0.12));
    }
  }
  // 능선이 칼날처럼 서지 않게 이웃과 섞는다. 평지로 정한 칸은 그대로 둔다.
  for (let round = 0; round < 2; round++) {
    const before = heights.slice();
    for (let j = 1; j < rows - 1; j++) {
      for (let i = 1; i < cols - 1; i++) {
        const k = j * cols + i;
        if (!open[k]) continue;
        heights[k] = (before[k] * 4 + before[k - 1] + before[k + 1] + before[k - cols] + before[k + cols]) / 8;
      }
    }
  }
  coverTunnels(map, roads, heights, x0, y0, cols, rows);
  return new Terrain(x0, y0, cols, rows, heights);
}

/** 땅 위 높이로 지나는 터널은 그 위에 흙을 덮는다. */
function coverTunnels(map: MapData, roads: RoadIndex, heights: Float32Array, x0: number, y0: number, cols: number, rows: number): void {
  for (const road of map.roads) {
    for (const span of road.spans) {
      if (span.structure !== 'tunnel' || road.pts.some((p) => p[2] < -0.02)) continue;
      const half = roads.pieces.find((p) => p.road === road)!.half;
      for (let s = span.from + 5; s <= span.to - 5; s += 4) {
        const { p, heading } = along(road.pts, s);
        const reach = half + 30;
        for (let i = Math.max(0, Math.ceil((p[0] - reach - x0) / STEP)); i <= Math.min(cols - 1, (p[0] + reach - x0) / STEP); i++) {
          for (let j = Math.max(0, Math.ceil((p[1] - reach - y0) / STEP)); j <= Math.min(rows - 1, (p[1] + reach - y0) / STEP); j++) {
            const [dx, dy] = [x0 + i * STEP - p[0], y0 + j * STEP - p[1]];
            if (Math.abs(dx * Math.cos(heading) + dy * Math.sin(heading)) > STEP) continue;
            const side = Math.abs(-dx * Math.sin(heading) + dy * Math.cos(heading));
            const cover = COVER - Math.max(0, side - half - 8) * 0.6;
            const k = j * cols + i;
            if (cover <= heights[k]) continue;
            // 바로 위는 반드시 덮고, 옆 비탈은 다른 길이나 건물이 없을 때만 만든다.
            if (side > half + 4 && !freeOf(map, roads, dx + p[0], dy + p[1])) continue;
            heights[k] = cover;
          }
        }
      }
    }
  }
}

function freeOf(map: MapData, roads: RoadIndex, x: number, y: number): boolean {
  if (roads.clearance(x, y, 12, (p) => p.structure !== 'tunnel') < 12) return false;
  return !map.buildings.some((b) => b.pts.some((p) => Math.abs(p[0] - x) < 14 && Math.abs(p[1] - y) < 14));
}
