/**
 * 평평한 땅에 그리는 것: 풀밭과 공원, 보도, 노면, 중앙선과 차선, 그림자.
 *
 * 모두 높이가 0인 한 평면이라 깊이로는 앞뒤를 가릴 수 없다. 아래에 깔릴 것부터 차례로 담는다.
 */
import { meshCells, type Cells } from './cells';
import { along, grow, slice } from './geom';
import { SUN } from './light';
import { sidewalkOf, widthOf } from './marks';
import { MeshBuilder, rgb, type Rgb } from './mesh';
import { ASPHALT, paintGaps, paintMarks, paintRed } from './roadmarks';
import type { StreamBed } from './streams';
import { disc, isFlat, outline, runs, strip, type StripStyle } from './strips';
import { LAYERS, type Layer } from './layers';
import type { AreaKind, BuildingKind, MapData, Pt, Pt3, Road } from './types';
import type { Writing } from './writing';

const KERB = rgb('#c5c4bd');
const SIDEWALK = rgb('#b9ae9f');
const LAND = rgb('#a6ae86');
const SERVICE = rgb('#8b8d8f');
/** 집 앞의 시멘트 마당 */
const YARD = rgb('#a5a49e');

const AREAS: Record<AreaKind, { color: Rgb; layer: Layer }> = {
  apartment: { color: rgb('#a5b48b'), layer: 'grass' },
  site: { color: rgb('#c0a883'), layer: 'soil' },
  bare: { color: rgb('#b9a681'), layer: 'soil' },
  paved: { color: YARD, layer: 'asphalt' },
  wood: { color: rgb('#7f9a66'), layer: 'grass' },
  grass: { color: rgb('#9ab775'), layer: 'grass' },
  park: { color: rgb('#90b26d'), layer: 'grass' },
  school: { color: rgb('#c3b795'), layer: 'soil' },
  parking: { color: rgb('#85888c'), layer: 'asphalt' },
  pitch: { color: rgb('#86b578'), layer: 'grass' },
  water: { color: rgb('#6a9bb5'), layer: 'water' },
};

/** 건물 둘레의 포장된 터. 아파트와 학교는 단지나 학교 터를 따로 그린다. */
const LOTS: Partial<Record<BuildingKind, { wide: number; color: Rgb; layer: Layer }>> = {
  shop: { wide: 7, color: rgb('#b0a89b'), layer: 'paving' },
  public: { wide: 7, color: rgb('#b0a89b'), layer: 'paving' },
  house: { wide: 5, color: YARD, layer: 'asphalt' },
  other: { wide: 5, color: YARD, layer: 'asphalt' },
  factory: { wide: 8, color: rgb('#9b9b97'), layer: 'asphalt' },
};

/** 지도 밖까지 이어지는 땅의 크기 */
const FAR = 9000;
/** 지도 밖으로 이어 그리는 도로의 길이 */
export const OUTSIDE = 260;

export interface Ground {
  mesh: MeshBuilder;
  /** 아래에서부터 쌓인 켜. 삼각형 번호가 어디까지인지와 얼마나 멀리까지 그릴지(m) */
  layers: { end: number; range: number }[];
  /** 노면에 쓴 글자 */
  writings: Writing[];
}

export function buildGround(map: MapData, beds: StreamBed[]): Ground {
  const mesh = new MeshBuilder();
  const layers: Ground['layers'] = [];
  const settle = (range: number) => layers.push({ end: mesh.triangles, range });
  const area = (pts: readonly Pt[], holes: readonly (readonly Pt[])[], color: Rgb, layer: Layer) =>
    mesh.polygon(pts, holes, 0, { color, layer, tile: LAYERS[layer][0] });
  area([[-FAR, -FAR], [FAR, -FAR], [FAR, FAR], [-FAR, FAR]], [], LAND, 'grass');
  for (const { kind, pts, holes } of map.areas) area(pts, holes ?? [], AREAS[kind].color, AREAS[kind].layer);
  settle(Infinity);
  for (const { kind, pts } of map.buildings) {
    const lot = LOTS[kind];
    if (lot) area(grow(pts, lot.wide), [], lot.color, lot.layer);
  }
  settle(1100);

  const flat = (pts: readonly Pt[]): Pt3[] => pts.map((p) => [p[0], p[1], 0]);
  const line = (pts: Pt3[], width: number, style: StripStyle) => {
    strip(mesh, pts, -width / 2, width / 2, style);
    for (const p of pts) disc(mesh, p, width / 2, style, 8);
  };
  for (const { kind, pts } of map.lines) {
    if (kind === 'stream') line(flat(pts), 5, { color: AREAS.water.color, layer: 'water' });
  }
  for (const { edge } of beds) area(edge, [], AREAS.park.color, 'grass');
  for (const { kind, pts } of map.lines) {
    if (kind === 'construction') line(flat(pts), 9, { color: AREAS.site.color, layer: 'soil' });
  }
  for (const { kind, pts, width = 2.6 } of map.lines) {
    if (kind === 'path') line(flat(pts), width, { color: SIDEWALK, layer: 'paving' });
  }
  for (const { kind, pts, width = 4.4 } of map.lines) {
    if (kind === 'service') line(flat(pts), width, { color: SERVICE, layer: 'asphalt' });
  }
  settle(900);

  // 도로는 보도, 연석, 노면 순서로 전체를 깔아야 이웃한 도로의 보도가 노면을 덮지 않는다.
  const roads = map.roads.map((road) => {
    const level = runs(road.pts, isFlat);
    const parts = level
      .map(([from, to]): [number, number] => [Math.max(from, road.trim[0] - 0.3), Math.min(to, road.length - road.trim[1] + 0.3)])
      .filter(([from, to]) => to > from)
      .map(([from, to]) => slice(road.pts, from, to));
    // 지도 끝에서 뚝 끊겨 보이지 않게 가림대 뒤로 조금 더 이어 그린다.
    for (const [end, id] of [road.from, road.to].entries()) {
      const { p, heading } = along(road.pts, end ? road.length : 0);
      if (map.junctions[id].kind !== 'edge' || Math.abs(p[2]) > 0.02) continue;
      const way = end ? 1 : -1;
      const q: Pt3 = [p[0] + Math.cos(heading) * OUTSIDE * way, p[1] + Math.sin(heading) * OUTSIDE * way, 0];
      parts.push(end ? [p, q] : [q, p]);
    }
    const ends = [road.from, road.to].map((id, end) => {
      const p = road.pts[end === 0 ? 0 : road.pts.length - 1];
      return map.junctions[id].kind === 'end' && Math.abs(p[2]) < 0.02 ? p : null;
    });
    return { road, parts, ends: ends.filter((p) => p !== null), half: widthOf(road, map.laneWidth) / 2 };
  });
  const crossings = map.junctions.filter((j) => j.polygon.length > 2 && Math.abs(j.p[2]) < 0.05);
  const sidewalkAt = new Map<number, number>();
  for (const { road } of roads) {
    for (const id of [road.from, road.to]) {
      const w = sidewalkOf(road);
      sidewalkAt.set(id, road.link ? (sidewalkAt.get(id) ?? w) : Math.max(sidewalkAt.get(id) ?? 0, w));
    }
  }
  const casing = (extra: (road: Road) => number, around: (id: number) => number, style: StripStyle) => {
    for (const { road, parts, ends, half } of roads) {
      // 왕복 분리 도로의 안쪽은 보도 대신 중앙분리대가 놓인다.
      const w = extra(road);
      const inner = road.dual ? Math.min(w, 0.4) : w;
      for (const pts of parts) strip(mesh, pts, -half - inner, half + w, style);
      for (const p of ends) disc(mesh, p, half + w, style);
    }
    for (const j of crossings) outline(mesh, j.polygon, around(j.id), style);
  };
  casing(sidewalkOf, (id) => sidewalkAt.get(id) ?? 2, { color: SIDEWALK, layer: 'paving' });
  for (const { road, parts, half } of roads) {
    const gap = road.dual - half * 2;
    if (gap > 0.8) for (const pts of parts) strip(mesh, pts, -half - gap / 2 - 0.5, -half, { color: AREAS.park.color, layer: 'grass' });
  }
  settle(900);
  casing(() => 0.28, () => 0.28, { color: KERB });
  settle(320);
  const surface: StripStyle = { color: ASPHALT, layer: 'asphalt' };
  for (const { polygon } of crossings) {
    mesh.polygon(polygon, [], 0, { color: ASPHALT, layer: 'asphalt', tile: LAYERS.asphalt[0] });
  }
  for (const { parts, ends, half } of roads) {
    for (const pts of parts) strip(mesh, pts, -half, half, surface);
    for (const p of ends) disc(mesh, p, half, surface);
  }
  paintGaps(mesh, map);
  settle(1500);
  paintRed(mesh, map);
  settle(700);
  const writings = paintMarks(mesh, map);
  settle(460);
  return { mesh, layers, writings };
}

/** 건물 그림자. 겹치는 곳이 두 번 어두워지지 않게 그리는 쪽에서 한 번만 칠한다. */
export function buildShadows(map: MapData): Cells<MeshBuilder> {
  const cells = meshCells();
  for (const { pts, height } of map.buildings) {
    const mesh = cells.at(pts[0][0], pts[0][1]);
    const h = Math.min(height, 90);
    const moved = pts.map((p): Pt => [p[0] + SUN[0] * h, p[1] + SUN[1] * h]);
    pts.forEach((a, i) => {
      const j = (i + 1) % pts.length;
      const quad: Pt3[] = [a, pts[j], moved[j], moved[i]].map((p) => [p[0], p[1], 0]);
      mesh.quad([quad[0], quad[1], quad[2], quad[3]]);
    });
    mesh.polygon(moved, [], 0);
  }
  // 터널 안쪽 노면도 어둡게 한다.
  for (const road of map.roads) {
    const half = widthOf(road, map.laneWidth) / 2 + 1;
    for (const span of road.spans) {
      const { p } = along(road.pts, (span.from + span.to) / 2);
      if (span.structure !== 'tunnel' || Math.abs(p[2]) > 0.02) continue;
      strip(cells.at(p[0], p[1]), slice(road.pts, span.from, span.to), -half, half);
    }
  }
  return cells;
}
