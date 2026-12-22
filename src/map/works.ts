/** 공사장: 둘레를 막은 울타리, 짓는 건물을 두른 거푸집, 타워크레인 */
import type { Cells } from './cells';
import { centroid, dist, distToSegment, grow, mix, signedArea } from './geom';
import { Grid } from './grid';
import { LAYERS } from './layers';
import { rgb, shade, type MeshBuilder, type Rgb } from './mesh';
import { random, seedOf } from './random';
import type { RoadIndex } from './roads';
import type { MapData, Pt, Pt3 } from './types';
import type { Walls } from './walls';
import type { Writing } from './writing';

/** 울타리 판과 아래쪽 띠, 글자의 색 */
const FENCES: [panel: Rgb, band: Rgb, ink: Rgb][] = [
  ['#eceeec', '#2f6fae', '#24476f'],
  ['#e9eadf', '#4b8a5c', '#2f5d43'],
  ['#dfe3e6', '#8b9298', '#3b4248'],
  ['#efece2', '#c9772c', '#7a3f14'],
].map(([a, b, c]) => [rgb(a), rgb(b), rgb(c)]);
const FORMS = ['#4a78a8', '#a9713f', '#7f8a93', '#5c8268'].map(rgb);
const NET = ['#e0893a', '#4f9a6b', '#4b86b8'].map(rgb);
const CRANES = ['#e7b22a', '#e4e2da', '#d9642f'].map(rgb);
const LOWER = 0.9;

type Edge = [a: Pt, b: Pt];

/** 양쪽에서 보이는 얇은 판 */
function panel(mesh: MeshBuilder, a: Pt, b: Pt, low: number, high: number, color: Rgb): void {
  const [w, h] = LAYERS.sheet;
  const uv = [0, 0, dist(a, b) / w, (high - low) / h];
  for (const [p, q] of [[a, b], [b, a]]) {
    mesh.quad([[p[0], p[1], low], [q[0], q[1], low], [q[0], q[1], high], [p[0], p[1], high]], { color: shade(color, 0.86), top: color, layer: 'sheet', uv });
  }
}

/** 공사장 둘레의 울타리. 도로와 드나드는 길이 지나는 곳은 비운다. */
function fences(map: MapData, roads: RoadIndex, cells: Cells<MeshBuilder>, walls: Walls): Writing[] {
  const out: Writing[] = [];
  const lanes = new Grid<{ edge: Edge; half: number }>(32);
  for (const { kind, pts, width } of map.lines) {
    if (kind === 'path') continue;
    const half = (width ?? { service: 4.4, construction: 9, stream: 8 }[kind]) / 2 + 0.8;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      lanes.add({ edge: [a, b], half }, Math.min(a[0], b[0]) - half, Math.min(a[1], b[1]) - half, Math.max(a[0], b[0]) + half, Math.max(a[1], b[1]) + half);
    }
  }
  const open = (p: Pt): boolean => {
    if (roads.clearance(p[0], p[1], 2.4) < 2.4 || Math.abs(p[0]) > map.bounds[2] - 1 || Math.abs(p[1]) > map.bounds[3] - 1) return true;
    let hit = false;
    lanes.each(p[0], p[1], p[0], p[1], ({ edge, half }) => {
      if (distToSegment(p, ...edge) < half) hit = true;
    });
    return hit;
  };
  for (const { kind, name = '', pts } of map.areas) {
    if (kind !== 'site') continue;
    const [color, band, ink] = FENCES[Math.floor(random(seedOf(name || String(pts[0])))() * FENCES.length)];
    const high = map.buildings.some((b) => b.kind === 'frame' && dist(centroid(b.pts), centroid(pts)) < 260) ? 4.4 : 3;
    // 이웃한 공사장의 울타리와 겹치지 않게 조금 안쪽에 세운다.
    const ring = grow(signedArea(pts) > 0 ? pts : pts.slice().reverse(), -0.6);
    const words = [name.replace(/\s*(AB?\d+BL|아파트)\s*/g, ' ').trim(), '안전제일', '공사 중'].filter(Boolean);
    let turn = 0;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const length = dist(a, b);
      if (length < 1) return;
      const n: Pt = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
      const at = (s: number): Pt => mix(a, b, s / length);
      const build = (from: number, to: number) => {
        if (to - from < 3) return;
        const [p, q] = [at(from), at(to)];
        const mesh = cells.at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
        panel(mesh, p, q, 0, LOWER, band);
        panel(mesh, p, q, LOWER, high, color);
        walls.add(p, q, 0, high);
        if (to - from < 16) return;
        const m = at((from + to) / 2);
        out.push({
          text: words[turn++ % words.length],
          p: [m[0] + n[0] * 0.05, m[1] + n[1] * 0.05, (LOWER + high) / 2],
          right: Math.atan2(b[1] - a[1], b[0] - a[0]),
          size: high > 4 ? 1.5 : 1,
          width: to - from - 3,
          color: ink,
        });
      };
      let from = NaN;
      for (let s = 0; ; s = Math.min(length, s + 2)) {
        const blocked = open(at(s));
        if (!blocked && Number.isNaN(from)) from = s;
        if (!Number.isNaN(from) && (blocked || s === length || s - from >= 40)) {
          build(from, blocked ? s - 2 : s);
          from = blocked ? NaN : s;
        }
        if (s === length) break;
      }
    });
  }
  return out;
}

/** 짓는 건물의 맨 위 두 층을 두른 거푸집과 그 위의 안전망 */
function formwork(mesh: MeshBuilder, pts: readonly Pt[], height: number, r: () => number): void {
  const ring = signedArea(pts) > 0 ? pts : pts.slice().reverse();
  const steel = FORMS[Math.floor(r() * FORMS.length)];
  const net = NET[Math.floor(r() * NET.length)];
  for (const [out, low, high, color] of [[0.8, -6.1, -3.2, steel], [0.8, -3, -0.1, steel], [0.95, 0, 1.5, net]] as const) {
    const loop = grow(ring, out);
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length];
      if (dist(a, b) < 0.3) return;
      panel(mesh, a, b, height + low, height + high, color);
      // 아래에서 올려다보이는 발판
      const [p, q] = [ring[i % ring.length], ring[(i + 1) % ring.length]];
      const z = height + low;
      if (loop.length === ring.length) mesh.quad([[a[0], a[1], z], [p[0], p[1], z], [q[0], q[1], z], [b[0], b[1], z]], { color: shade(steel, 0.35) });
    });
  }
}

/** 세모나 네모 단면의 철골. corners는 가운데에서 모서리까지의 [옆, 위] 거리 */
function truss(mesh: MeshBuilder, from: Pt3, to: Pt3, side: Pt3, up: Pt3, corners: readonly Pt[], step: number, thick: number, color: Rgb): void {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const count = Math.max(1, Math.round(length / step));
  const at = (t: number, [u, v]: Pt): Pt3 => [0, 1, 2].map((k) => from[k] + (to[k] - from[k]) * t + side[k] * u + up[k] * v) as Pt3;
  for (const c of corners) mesh.tube([at(0, c), at(1, c)], [thick], 4, color);
  for (let i = 0; i < count; i++) {
    corners.forEach((c, k) => {
      const d = corners[(k + 1) % corners.length];
      const [p, q] = (i + k) % 2 ? [d, c] : [c, d];
      mesh.tube([at(i / count, p), at((i + 1) / count, q)], [thick * 0.6], 3, color);
    });
  }
}

/** 타워크레인. 가까이보다 멀리서 하늘에 걸린 모습이 눈에 띈다. */
function crane(mesh: MeshBuilder, [x, y]: Pt, high: number, heading: number, color: Rgb): void {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const at = (f: number, z: number): Pt3 => [x + c * f, y + s * f, z];
  const side: Pt3 = [-s, c, 0];
  const ahead: Pt3 = [c, s, 0];
  const square: Pt[] = [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]];
  mesh.box([x, y, 0], heading, 2.6, 2.6, 0.9, { color: rgb('#a9a69e') });
  truss(mesh, at(0, 0.9), at(0, high), side, ahead, square, 3.6, 0.13, color);
  const up: Pt3 = [0, 0, 1];
  const triangle: Pt[] = [[-0.8, 0], [0.8, 0], [0, 1.4]];
  truss(mesh, at(1, high + 1), at(50, high + 1), side, up, triangle, 3.2, 0.1, color);
  truss(mesh, at(-1, high + 1), at(-14, high + 1), side, up, [[-0.8, 0], [0.8, 0]], 2.6, 0.12, color);
  // 꼭대기와 양쪽을 당기는 줄, 균형추, 운전실
  mesh.tube([at(0, high), at(0, high + 8)], [0.5, 0.16], 4, color);
  const wire = shade(color, 0.45);
  for (const f of [-13, 18, 38]) mesh.tube([at(0, high + 7.8), at(f, high + (f > 0 ? 2.4 : 1.2))], [0.06], 3, wire);
  mesh.box(at(-12.4, high - 1.2), heading, 1.5, 0.75, 2.6, { color: rgb('#8f8d88'), bottom: true });
  mesh.box([x + c * 1.1 - s * -1.5, y + s * 1.1 + c * -1.5, high - 1.4], heading, 0.95, 0.7, 2, { color: rgb('#e9ebec'), top: color, bottom: true });
  const hook = 20 + ((high * 7) % 20);
  mesh.tube([at(hook, high + 1), at(hook, high * 0.62)], [0.05], 3, wire);
  mesh.box(at(hook, high * 0.62 - 0.8), heading, 0.35, 0.35, 0.9, { color, bottom: true });
}

export function buildWorks(map: MapData, roads: RoadIndex, cells: Cells<MeshBuilder>, walls: Walls): Writing[] {
  const frames = map.buildings.filter((b) => b.kind === 'frame');
  frames.forEach(({ pts, height }, i) => {
    const r = random(i * 131 + 5);
    const c = centroid(pts);
    formwork(cells.at(c[0], c[1]), pts, height, r);
    if (i % 2) return;
    // 건물에서 가장 튀어나온 모서리 바깥에 세운다.
    const corner = pts.reduce((a, b) => (dist(b, c) > dist(a, c) ? b : a));
    const p = mix(c, corner, 1 + 5 / dist(c, corner));
    if (roads.clearance(p[0], p[1], 5) < 5) return;
    crane(cells.at(p[0], p[1]), p, Math.max(64, height + 22) + r() * 12, r() * Math.PI * 2, CRANES[Math.floor(r() * CRANES.length)]);
    walls.pole(p, 2.6);
  });
  return fences(map, roads, cells, walls);
}
