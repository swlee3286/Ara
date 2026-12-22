/** 고운 화면에서만 더하는 것: 솟은 연석, 앞으로 나온 가게 간판, 벽 아래와 길가의 때, 맨홀 */
import { CELL, Cells, meshCells } from '../cells';
import { along, dist, distToSegment, slice } from '../geom';
import { Grid } from '../grid';
import { isFlat, sidewalkOf } from '../ground';
import { LAYERS } from '../layers';
import { widthOf } from '../marks';
import { rgb, shade, type MeshBuilder, type Rgb } from '../mesh';
import type { Plants } from '../plants';
import { random } from '../random';
import type { RoadIndex } from '../roads';
import { runs, shifted, sideways, strip } from '../strips';
import type { MapData, Pt, Pt3, Road } from '../types';

const STONE = rgb('#cfcdc6');
const KERB = { height: 0.14, width: 0.2 };
/** 한 조각의 길이. 멀리 있는 조각은 그리지 않는다. */
const PIECE = CELL / 4;

export interface Extras {
  solids: Cells<MeshBuilder>;
  /** 땅 색에 곱해 어둡게 하는 얼룩 */
  stains: Cells<MeshBuilder>;
}

/** 선을 따라 옆으로 색이 번지는 띠. rows는 [옆으로 떨어진 거리, 곱할 색]을 왼쪽부터 늘어놓은 것 */
function band(mesh: MeshBuilder, pts: readonly Pt3[], rows: readonly (readonly [side: number, tint: Rgb])[]): void {
  if (pts.length < 2) return;
  const normals = sideways(pts);
  const lines = rows.map(([side, tint]) => shifted(pts, normals, side).map((p) => mesh.vertex([p[0], p[1], 0], [0, 0, 1], 0, 0, tint, 0)));
  for (let k = 1; k < lines.length; k++) {
    for (let i = 1; i < pts.length; i++) {
      const [l0, l1, r0, r1] = [lines[k - 1][i - 1], lines[k - 1][i], lines[k][i - 1], lines[k][i]];
      mesh.triangle(r0, r1, l1);
      mesh.triangle(r0, l1, l0);
    }
  }
}

const gray = (v: number): Rgb => [v, v, v];
const CLEAR = gray(1);

function patch(mesh: MeshBuilder, [x, y]: Pt, heading: number, along: number, across: number, tint: Rgb): void {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const at = (f: number, r: number): Pt3 => [x + c * f + s * r, y + s * f - c * r, 0];
  mesh.quad([at(-along, across), at(along, across), at(along, -across), at(-along, -across)], { color: tint });
}

function kerbs(map: MapData, roads: RoadIndex, solids: Cells<MeshBuilder>): void {
  const service = new Grid<[Pt, Pt]>(32);
  for (const { kind, pts } of map.lines) {
    if (kind !== 'service') continue;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      service.add([a, b], Math.min(a[0], b[0]) - 4, Math.min(a[1], b[1]) - 4, Math.max(a[0], b[0]) + 4, Math.max(a[1], b[1]) + 4);
    }
  }
  const open = (p: Pt): boolean => {
    let hit = false;
    service.each(p[0], p[1], p[0], p[1], ([a, b]) => {
      if (distToSegment(p, a, b) < 3.6) hit = true;
    });
    return hit || roads.clearance(p[0], p[1], 0.5) < 0.05;
  };
  for (const road of map.roads) {
    const half = widthOf(road, map.laneWidth) / 2;
    for (const [from, to] of runs(road.pts, isFlat)) {
      const [start, end] = [Math.max(from, road.trim[0] + 0.6), Math.min(to, road.length - road.trim[1] - 0.6)];
      for (const side of [1, -1] as const) {
        let run = NaN;
        for (let s = start; s <= end + 1.5; s += 1.5) {
          const { p, heading } = along(road.pts, Math.min(s, end));
          const w = (half + KERB.width + 0.12) * side;
          const blocked = s > end || open([p[0] + Math.sin(heading) * w, p[1] - Math.cos(heading) * w]);
          if (!blocked && Number.isNaN(run)) run = s;
          const last = Math.min(s, end);
          if (!Number.isNaN(run) && (blocked || last - run >= PIECE)) {
            if (last - run > 3) kerb(solids, slice(road.pts, run, blocked ? last - 1.5 : last), half, side);
            run = blocked ? NaN : last;
          }
        }
      }
    }
  }
}

function kerb(solids: Cells<MeshBuilder>, pts: Pt3[], half: number, side: 1 | -1): void {
  const mesh = solids.at(pts[0][0], pts[0][1]);
  const normals = sideways(pts);
  const { height, width } = KERB;
  const edge = shifted(pts, normals, half * side);
  const [w] = LAYERS.concrete;
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = side === 1 ? [edge[i], edge[i - 1]] : [edge[i - 1], edge[i]];
    const d = dist(a, b);
    mesh.quad([[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], height], [a[0], a[1], height]], {
      color: shade(STONE, 0.78),
      top: STONE,
      layer: 'concrete',
      uv: [s / w, 0.1, (s + d) / w, 0.13],
    });
    s += d;
  }
  const [left, right] = side === 1 ? [half, half + width] : [-half - width, -half];
  strip(mesh, pts, left, right, { color: STONE, layer: 'concrete', lift: height });
}

function stainsOf(map: MapData, roads: RoadIndex, plants: Cells<Plants>, stains: Cells<MeshBuilder>): void {
  const r = random(77);
  const flatParts = (pts: readonly Pt3[], from: number, to: number, use: (part: Pt3[], mesh: MeshBuilder) => void) => {
    for (const [a, b] of runs(pts, isFlat)) {
      for (let s = Math.max(a, from); s < Math.min(b, to) - 0.5; s += PIECE) {
        const part = slice(pts, s, Math.min(b, to, s + PIECE));
        use(part, stains.at(part[0][0], part[0][1]));
      }
    }
  };
  // 차로 가운데에 떨어진 기름때와 바퀴 자국
  for (const lane of map.lanes) {
    flatParts(lane.pts, 0, Infinity, (part, mesh) => {
      const dark = 0.86 + r() * 0.05;
      band(mesh, part, [[-1.15, CLEAR], [-0.8, gray(0.95)], [-0.45, gray(0.99)], [0, gray(dark)], [0.45, gray(0.99)], [0.8, gray(0.95)], [1.15, CLEAR]]);
    });
    for (let s = 14 + r() * 40; ; s += 38 + r() * 60) {
      const total = lane.pts.reduce((sum, p, i) => sum + (i ? dist(lane.pts[i - 1], p) : 0), 0);
      if (s > total - 6) break;
      const { p, heading } = along(lane.pts, s);
      if (Math.abs(p[2]) > 0.02) continue;
      const mesh = stains.at(p[0], p[1]);
      const side = (r() - 0.5) * 1.3;
      const q: Pt = [p[0] + Math.sin(heading) * side, p[1] - Math.cos(heading) * side];
      if (r() < 0.45) patch(mesh, q, heading, 2 + r() * 5, 0.5 + r() * 0.7, gray(0.8 + r() * 0.08));
      else manhole(mesh, q);
    }
  }
  // 연석 앞에 쌓인 먼지와 연석 뒤의 그늘
  for (const road of map.roads) gutters(road, widthOf(road, map.laneWidth) / 2, flatParts);
  // 벽 아래 그늘
  for (const { pts } of map.buildings) {
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const length = dist(a, b);
      if (length < 0.3) return;
      const mesh = stains.at(a[0], a[1]);
      const line: Pt3[] = [[a[0], a[1], 0], [b[0], b[1], 0]];
      band(mesh, line, [[-1.7, CLEAR], [-0.5, gray(0.86)], [0, gray(0.66)], [0.5, gray(0.86)], [1.7, CLEAR]]);
    });
  }
  // 가로수 둘레의 흙
  for (const { value } of plants.map.values()) {
    for (const { x, y } of value.street) {
      let best = { d: Infinity, heading: 0 };
      for (const { a, b, half } of roads.near(x, y, 12)) {
        const d = distToSegment([x, y], a, b) - half;
        if (d < best.d) best = { d, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
      }
      const mesh = stains.at(x, y);
      patch(mesh, [x, y], best.heading, 0.62, 0.62, gray(0.72));
      patch(mesh, [x, y], best.heading, 0.52, 0.52, [0.52, 0.44, 0.36]);
    }
  }
}

function gutters(
  road: Road,
  half: number,
  flatParts: (pts: readonly Pt3[], from: number, to: number, use: (part: Pt3[], mesh: MeshBuilder) => void) => void,
): void {
  const wide = sidewalkOf(road);
  flatParts(road.pts, road.trim[0], road.length - road.trim[1], (part, mesh) => {
    band(mesh, part, [[half - 1, CLEAR], [half - 0.3, gray(0.9)], [half, gray(0.74)]]);
    band(mesh, part, [[-half, gray(0.74)], [-half + 0.3, gray(0.9)], [-half + 1, CLEAR]]);
    band(mesh, part, [[half + 0.2, gray(0.72)], [half + 0.55, CLEAR]]);
    if (!road.dual) band(mesh, part, [[-half - 0.55, CLEAR], [-half - 0.2, gray(0.72)]]);
    // 보도와 풀밭이 만나는 곳
    band(mesh, part, [[half + wide - 0.12, CLEAR], [half + wide, gray(0.78)], [half + wide + 0.35, CLEAR]]);
    if (!road.dual) band(mesh, part, [[-half - wide - 0.35, CLEAR], [-half - wide, gray(0.78)], [-half - wide + 0.12, CLEAR]]);
  });
}

function manhole(mesh: MeshBuilder, [x, y]: Pt): void {
  const disc = (radius: number, tint: Rgb) => {
    const middle = mesh.vertex([x, y, 0], [0, 0, 1], 0, 0, tint, 0);
    const ring = Array.from({ length: 20 }, (_, i) => {
      const a = (i / 20) * Math.PI * 2;
      return mesh.vertex([x + Math.cos(a) * radius, y + Math.sin(a) * radius, 0], [0, 0, 1], 0, 0, tint, 0);
    });
    ring.forEach((v, i) => mesh.triangle(middle, v, ring[(i + 1) % 20]));
  };
  disc(0.42, gray(0.82));
  disc(0.33, gray(0.7));
}

/** 가게 간판 띠를 벽 앞으로 꺼낸다. 벽 무늬에서 간판이 그려진 높이만 잘라 쓴다. */
export function signBand(mesh: MeshBuilder, a: Pt, b: Pt, n: Pt, layer: keyof typeof LAYERS, color: Rgb, across: number): void {
  const [z0, z1, out] = [2.04, 2.96, 0.24];
  const tall = LAYERS[layer][1];
  const at = (p: Pt, d: number, z: number): Pt3 => [p[0] + n[0] * d, p[1] + n[1] * d, z];
  mesh.quad([at(a, out, z0), at(b, out, z0), at(b, out, z1), at(a, out, z1)], { color, layer, uv: [0, z0 / tall, across, z1 / tall] });
  const steel = rgb('#8f9396');
  mesh.quad([at(a, out, z1), at(b, out, z1), at(b, 0, z1), at(a, 0, z1)], { color: steel });
  mesh.quad([at(a, 0, z0), at(b, 0, z0), at(b, out, z0), at(a, out, z0)], { color: shade(steel, 0.7) });
  mesh.quad([at(a, 0, z0), at(a, out, z0), at(a, out, z1), at(a, 0, z1)], { color: steel });
  mesh.quad([at(b, out, z0), at(b, 0, z0), at(b, 0, z1), at(b, out, z1)], { color: steel });
}

export function buildExtras(map: MapData, roads: RoadIndex, plants: Cells<Plants>, solids: Cells<MeshBuilder>): Extras {
  const stains = meshCells();
  kerbs(map, roads, solids);
  stainsOf(map, roads, plants, stains);
  return { solids, stains };
}

export const isStorefront = (layer: string): boolean => layer.startsWith('shopBase');
