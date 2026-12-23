/** 지하차도, 터널, 다리, 개울 둑처럼 평평하지 않은 것 */
import type { Cells } from './cells';
import { along, dist, distToSegment, slice } from './geom';
import { LAYERS, type Layer } from './layers';
import { paintLines, sidewalkOf, widthOf, type PaintLine } from './marks';
import { MeshBuilder, rgb, shade, type Rgb } from './mesh';
import { ASPHALT, paint } from './roadmarks';
import { isSunk, type Piece, type RoadIndex } from './roads';
import type { StreamBed } from './streams';
import { finer, isFlat, runs, shifted, sideways, strip } from './strips';
import { COVER } from './terrain';
import type { MapData, Pt, Pt3, Road, Span } from './types';
import type { Walls } from './walls';

const CONCRETE = rgb('#b4b2ab');
const DARK = rgb('#77787a');
const STONE = rgb('#b9b1a2');
const RAIL = rgb('#d3d6d8');
const GRASS = rgb('#8fae6b');
const LAMP = rgb('#fff3cf');

/** 노면 끝에서 옆벽까지 */
const SHOULDER = 0.7;
/** 지하차도 옆벽이 땅 위로 올라온 높이 */
const PARAPET = 0.9;
/** 지하차도와 터널 안의 천장 높이 */
export const CEILING = 4.9;
/** 터널 입구 벽이 옆으로 뻗은 길이 */
const WING = 11;

/** 땅 위 터널의 입구. heading은 터널 바깥쪽을 가리킨다. */
export interface Portal {
  x: number;
  y: number;
  heading: number;
  /** 길 가운데에서 입구 안쪽 벽까지 */
  edge: number;
}

export interface Structures {
  /** 땅에 뚫린 곳. 이 안에서는 땅이 아래를 가리지 않는다. */
  openings: MeshBuilder;
  portals: Portal[];
}

export function buildStructures(map: MapData, roads: RoadIndex, cells: Cells<MeshBuilder>, walls: Walls, beds: StreamBed[]): Structures {
  const openings = new MeshBuilder();
  const portals: Portal[] = [];
  const lines = paintLines(map);
  for (const road of map.roads) {
    const uneven = runs(road.pts, (a, b) => !isFlat(a, b));
    for (const [from, to] of uneven) {
      const pts = slice(road.pts, from, to);
      const low = Math.min(...pts.map((p) => p[2])) < -0.02;
      surface(map, road, lines, cells, from, to);
      if (low) underpass(map, road, cells, walls, openings, from, to);
      else embankment(map, road, cells, walls, from, to);
    }
    for (const span of road.spans) {
      const flat = Math.abs(along(road.pts, (span.from + span.to) / 2).p[2]) < 0.02;
      if (!flat) continue;
      if (span.structure === 'tunnel') portals.push(...tunnel(map, roads, road, span, cells, walls));
      if (span.structure === 'bridge') bridgeRails(map, roads, road, span, cells, walls);
    }
  }
  for (const bed of beds) stream(bed, cells, walls, openings);
  shores(map, roads, walls);
  barricades(map, cells, walls);
  return { openings, portals };
}

/** 바깥에서 볼 때 a가 왼쪽, b가 오른쪽인 세운 벽 */
function wall(
  mesh: MeshBuilder,
  a: readonly number[],
  b: readonly number[],
  low: [number, number],
  high: [number, number],
  color: Rgb,
  layer: Layer = 'concrete',
  start = 0,
): void {
  const [w, h] = LAYERS[layer];
  const length = dist(a, b);
  if (length < 0.01) return;
  mesh.quad(
    [
      [a[0], a[1], low[0]],
      [b[0], b[1], low[1]],
      [b[0], b[1], high[1]],
      [a[0], a[1], high[0]],
    ],
    { color, layer, uv: [start / w, low[0] / h, (start + length) / w, high[0] / h] },
  );
}

/** 선을 따라 세운 벽. inside가 1이면 선의 왼쪽에서, -1이면 오른쪽에서 보이는 면이다. */
function wallAlong(
  cells: Cells<MeshBuilder>,
  pts: readonly Pt3[],
  low: (p: Pt3) => number,
  high: (p: Pt3) => number,
  face: 1 | -1,
  color: Rgb,
  layer: Layer = 'concrete',
): void {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = face === 1 ? [pts[i], pts[i - 1]] : [pts[i - 1], pts[i]];
    const d = dist(a, b);
    wall(cells.at(a[0], a[1]), a, b, [low(a), low(b)], [high(a), high(b)], color, layer, face === 1 ? -s - d : s);
    s += d;
  }
}

/** 높이가 바뀌는 노면과 그 위의 선 */
function surface(map: MapData, road: Road, lines: PaintLine[], cells: Cells<MeshBuilder>, from: number, to: number): void {
  const half = widthOf(road, map.laneWidth) / 2 + SHOULDER;
  const covers = road.spans.filter((s) => s.structure === 'tunnel');
  const cuts = [from, ...covers.flatMap((c) => [c.from, c.to]).filter((s) => s > from && s < to), to];
  for (let i = 1; i < cuts.length; i++) {
    const middle = (cuts[i - 1] + cuts[i]) / 2;
    const dark = covers.some((c) => middle > c.from && middle < c.to);
    const { p } = along(road.pts, middle);
    strip(cells.at(p[0], p[1]), slice(road.pts, cuts[i - 1], cuts[i]), -half, half, {
      color: shade(ASPHALT, dark ? 0.5 : 0.95),
      layer: 'asphalt',
    });
  }
  for (const line of lines) {
    if (line.road !== road.id) continue;
    // 지하차도끼리 이어지는 곳에서는 선도 끊기지 않게 끝까지 그린다.
    const joined = (id: number) => map.junctions[id].kind === 'joint' || map.junctions[id].kind === 'edge';
    const a = from === 0 && joined(road.from) ? 0 : Math.max(from, line.from);
    const b = to >= road.length - 0.1 && joined(road.to) ? road.length : Math.min(to, line.to);
    if (b - a < 0.2) continue;
    const part = slice(road.pts, a, b);
    paint(cells.at(part[0][0], part[0][1]), part, line, 0.02);
  }
}

/** 땅을 파고 내려가는 지하차도 */
function underpass(
  map: MapData,
  road: Road,
  cells: Cells<MeshBuilder>,
  walls: Walls,
  openings: MeshBuilder,
  from: number,
  to: number,
): void {
  const edge = widthOf(road, map.laneWidth) / 2 + SHOULDER;
  const covers = road.spans.filter((s) => s.structure === 'tunnel').map((s): [number, number] => [Math.max(from, s.from), Math.min(to, s.to)]);
  const cuts = [from, ...covers.flat(), to].sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1], cuts[i]];
    if (b - a < 0.05) continue;
    const covered = covers.some(([c, d]) => (a + b) / 2 > c && (a + b) / 2 < d);
    const pts = slice(road.pts, a, b);
    const normals = sideways(pts);
    const roof = (p: Pt3) => Math.min(-0.35, p[2] + CEILING);
    for (const side of [-1, 1] as const) {
      const line = shifted(pts, normals, side * edge);
      const face = side === 1 ? 1 : -1;
      const color = covered ? shade(CONCRETE, 0.6) : CONCRETE;
      wallAlong(cells, line, (p) => p[2], covered ? roof : () => PARAPET, face, color);
      for (let k = 1; k < line.length; k++) walls.add(line[k - 1], line[k], -8, covered ? -0.3 : PARAPET);
      if (covered) continue;
      // 땅 위로 올라온 벽의 윗면과 바깥 면
      const outer = shifted(pts, normals, side * (edge + 0.35));
      const top = (row: Pt3[]) => row.map((p): Pt3 => [p[0], p[1], PARAPET]);
      for (let k = 1; k < line.length; k++) {
        const mesh = cells.at(line[k][0], line[k][1]);
        const [l, o] = [top(line), top(outer)];
        const quad = side === 1 ? [o[k - 1], o[k], l[k], l[k - 1]] : [l[k - 1], l[k], o[k], o[k - 1]];
        mesh.quad([quad[0], quad[1], quad[2], quad[3]], { color: shade(CONCRETE, 1.1) });
      }
      wallAlong(cells, outer, () => 0, () => PARAPET, side === 1 ? -1 : 1, CONCRETE);
    }
    if (covered) {
      const mesh = cells.at(pts[0][0], pts[0][1]);
      const [l, r] = [shifted(pts, normals, -edge), shifted(pts, normals, edge)];
      for (let k = 1; k < pts.length; k++) {
        const at = (p: Pt3): Pt3 => [p[0], p[1], roof([p[0], p[1], pts[k][2]])];
        mesh.quad([at(l[k - 1]), at(l[k]), at(r[k]), at(r[k - 1])], { color: shade(DARK, 0.7) });
      }
      lamps(cells, pts, normals, edge * 0.55, roof);
    } else strip(openings, pts.map(([x, y]): Pt3 => [x, y, 0]), -edge, edge);
  }
  // 덮인 부분이 시작되는 곳의 앞벽
  for (const [a, b] of covers) {
    for (const [s, out] of [[a, -1], [b, 1]] as const) {
      if ((out === -1 && s <= from + 0.1) || (out === 1 && s >= to - 0.1)) continue;
      portalFace(cells, walls, road, s, out, edge);
    }
  }
}

/** 지하차도 입구 위쪽 벽 */
function portalFace(cells: Cells<MeshBuilder>, walls: Walls, road: Road, s: number, out: 1 | -1, edge: number): void {
  const { p, heading } = along(road.pts, s);
  const n: Pt = [Math.sin(heading), -Math.cos(heading)];
  const roof = Math.min(-0.35, p[2] + CEILING);
  const [l, r] = [-1, 1].map((k): Pt => [p[0] + n[0] * edge * k, p[1] + n[1] * edge * k]);
  const [a, b] = out === -1 ? [l, r] : [r, l];
  const mesh = cells.at(p[0], p[1]);
  wall(mesh, a, b, [roof, roof], [PARAPET, PARAPET], CONCRETE);
  const back: Pt = [-Math.cos(heading) * out * 0.35, -Math.sin(heading) * out * 0.35];
  const [a2, b2]: Pt[] = [[a[0] + back[0], a[1] + back[1]], [b[0] + back[0], b[1] + back[1]]];
  mesh.quad([[...a, PARAPET], [...b, PARAPET], [...b2, PARAPET], [...a2, PARAPET]], { color: shade(CONCRETE, 1.1) });
  wall(mesh, b2, a2, [0, 0], [PARAPET, PARAPET], CONCRETE);
  walls.add(a, b, -0.3, PARAPET);
}

/** 천장에 줄지어 달린 등 */
function lamps(cells: Cells<MeshBuilder>, pts: Pt3[], normals: Pt[], side: number, roof: (p: Pt3) => number): void {
  for (const k of [-1, 1]) {
    const line = shifted(pts, normals, side * k);
    let total = 0;
    for (let i = 1; i < line.length; i++) total += dist(line[i - 1], line[i]);
    for (let s = 3; s < total - 2; s += 8) {
      const { p, heading } = along(line, s);
      const z = roof(p) - 0.12;
      const [fx, fy] = [Math.cos(heading) * 1.1, Math.sin(heading) * 1.1];
      const [rx, ry] = [Math.sin(heading) * 0.14, -Math.cos(heading) * 0.14];
      const corner = (f: number, r: number): Pt3 => [p[0] + fx * f + rx * r, p[1] + fy * f + ry * r, z];
      cells.at(p[0], p[1]).quad([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], { color: shade(LAMP, 2.4) });
    }
  }
}

/** 땅보다 높은 길: 흙 비탈, 난간, 다리 부분의 상판과 기둥 */
function embankment(map: MapData, road: Road, cells: Cells<MeshBuilder>, walls: Walls, from: number, to: number): void {
  const edge = widthOf(road, map.laneWidth) / 2 + SHOULDER;
  const bridges = road.spans.filter((s) => s.structure === 'bridge');
  const pts = slice(road.pts, from, to);
  const normals = sideways(pts);
  let s = from;
  for (let i = 1; i < pts.length; i++) {
    const middle = s + dist(pts[i - 1], pts[i]) / 2;
    s = middle * 2 - s;
    const bridge = bridges.some((b) => middle > b.from && middle < b.to);
    const pair = [pts[i - 1], pts[i]];
    const nn = [normals[i - 1], normals[i]];
    const mesh = cells.at(pair[1][0], pair[1][1]);
    for (const side of [-1, 1] as const) {
      const [a, b] = shifted(pair, nn, side * edge);
      const [c, d] = pair.map((p, k): Pt3 => {
        const w = side * (edge + p[2] * 1.5);
        return [p[0] + nn[k][0] * w, p[1] + nn[k][1] * w, -0.05];
      });
      if (bridge) {
        const under = (p: Pt3) => p[2] - 1;
        wallAlong(cells, [a, b], under, (p) => p[2], side === 1 ? -1 : 1, shade(CONCRETE, 0.95));
      } else {
        const quad = side === 1 ? [c, d, b, a] : [a, b, d, c];
        mesh.quad([quad[0], quad[1], quad[2], quad[3]], { color: GRASS, layer: 'grass', uv: [0, 0, 0.5, 0.4] });
      }
      if (Math.max(a[2], b[2]) > 0.3) {
        rail(cells, [a, b]);
        walls.add(a, b, -1, Math.max(a[2], b[2]) + 1);
      }
    }
    if (!bridge) continue;
    const [l, r] = [-1, 1].map((k) => shifted(pair, nn, k * edge, -1));
    mesh.quad([l[0], l[1], r[1], r[0]], { color: shade(CONCRETE, 0.6) });
  }
  for (const bridge of bridges) {
    for (let at = Math.max(from, bridge.from) + 6; at < Math.min(to, bridge.to); at += 22) {
      const { p, heading } = along(road.pts, at);
      if (p[2] < 2) continue;
      for (const k of [-0.55, 0.55]) {
        const x = p[0] + Math.sin(heading) * edge * k;
        const y = p[1] - Math.cos(heading) * edge * k;
        cells.at(x, y).box([x, y, 0], heading, 0.6, 0.6, p[2] - 1, { color: CONCRETE, layer: 'concrete' });
        walls.pole([x, y], 0.8, p[2] - 1);
      }
    }
  }
}

/** 기둥과 가로대 두 줄로 된 난간 */
export function rail(cells: Cells<MeshBuilder>, pts: readonly Pt3[], height = 1.05): void {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const length = dist(a, b);
    if (length < 0.05) continue;
    const mesh = cells.at(a[0], a[1]);
    const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [nx, ny] = [Math.sin(heading) * 0.05, -Math.cos(heading) * 0.05];
    for (const [low, high] of [[height - 0.14, height], [height * 0.45, height * 0.45 + 0.1]]) {
      const at = (p: Pt3, k: number, z: number): Pt3 => [p[0] + nx * k, p[1] + ny * k, p[2] + z];
      mesh.quad([at(a, 1, low), at(b, 1, low), at(b, 1, high), at(a, 1, high)], { color: RAIL });
      mesh.quad([at(b, -1, low), at(a, -1, low), at(a, -1, high), at(b, -1, high)], { color: RAIL });
      mesh.quad([at(a, 1, high), at(b, 1, high), at(b, -1, high), at(a, -1, high)], { color: RAIL });
    }
    const posts = Math.max(1, Math.round(length / 2.5));
    for (let k = 0; k < posts; k++) {
      const t = k / posts;
      mesh.box([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], heading, 0.06, 0.06, height, { color: RAIL });
    }
  }
}

/** 땅 높이 그대로 지나는 다리의 양쪽 난간. 옆 길이 갈라지고 합쳐지는 곳에서는 끊어 둔다. */
function bridgeRails(map: MapData, roads: RoadIndex, road: Road, span: Span, cells: Cells<MeshBuilder>, walls: Walls): void {
  const pts = slice(road.pts, span.from, span.to);
  const normals = sideways(pts);
  const half = widthOf(road, map.laneWidth) / 2;
  const walk = sidewalkOf(road) + 0.2;
  const sides = road.dual ? [half + walk] : [-half - walk, half + walk];
  const other = (piece: Piece) => piece.road !== road && !isSunk(piece);
  for (const side of sides) {
    const line = finer(shifted(pts, normals, side), 2.5);
    for (const [from, to] of runs(line, (a, b) => roads.clearance((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 3, other) > 0.5)) {
      const part = slice(line, from, to);
      rail(cells, part);
      for (let i = 1; i < part.length; i++) walls.add(part[i - 1], part[i], 0, 1.05);
    }
  }
}

/** 산 밑을 지나는 터널. 안쪽 벽과 천장, 양쪽 입구를 만든다. */
function tunnel(map: MapData, roads: RoadIndex, road: Road, span: Span, cells: Cells<MeshBuilder>, walls: Walls): Portal[] {
  const edge = widthOf(road, map.laneWidth) / 2 + 1.2;
  const pts = slice(road.pts, span.from, span.to);
  const normals = sideways(pts);
  // 왕복 분리 도로의 반대편 터널이 바짝 붙어 있으면 그 사이 한가운데에 안쪽 벽을 세운다.
  let inner = edge;
  for (const p of road.dual ? finer(pts, 4) : []) {
    for (const piece of roads.near(p[0], p[1], edge * 2)) {
      if (piece.road !== road && piece.structure === 'tunnel') inner = Math.min(inner, distToSegment(p, piece.a, piece.b) / 2);
    }
  }
  const inside = shade(rgb('#c9c6bd'), 0.62);
  for (const side of [-1, 1] as const) {
    const line = shifted(pts, normals, side === 1 ? edge : -inner);
    wallAlong(cells, line, () => 0, () => CEILING + 0.4, side === 1 ? 1 : -1, inside);
    for (let i = 1; i < line.length; i++) walls.add(line[i - 1], line[i], 0, CEILING);
    if (side === -1 && inner < edge) continue;
    // 벽 앞의 점검 통로
    const kerb = side * (edge - 0.9);
    wallAlong(cells, shifted(pts, normals, kerb), () => 0, () => 0.22, side === 1 ? 1 : -1, shade(CONCRETE, 0.8));
    const { p } = along(pts, 1);
    strip(cells.at(p[0], p[1]), pts, Math.min(kerb, side * edge), Math.max(kerb, side * edge), { color: shade(CONCRETE, 0.55), lift: 0.22 });
  }
  const [l, r] = [shifted(pts, normals, -inner, CEILING + 0.4), shifted(pts, normals, edge, CEILING + 0.4)];
  for (let i = 1; i < pts.length; i++) {
    cells.at(pts[i][0], pts[i][1]).quad([l[i - 1], l[i], r[i], r[i - 1]], { color: shade(DARK, 0.75) });
  }
  lamps(cells, pts, normals, inner * 0.6, () => CEILING + 0.4);

  const portals: Portal[] = [];
  const atEdge = (s: number) => {
    const { p } = along(road.pts, s);
    return Math.abs(p[0]) > map.bounds[2] - 3 || Math.abs(p[1]) > map.bounds[3] - 3;
  };
  for (const [s, out] of [[span.from, -1], [span.to, 1]] as const) {
    if (atEdge(s)) continue;
    const { p, heading } = along(road.pts, s);
    const [fx, fy] = [Math.cos(heading) * out, Math.sin(heading) * out];
    // 입구를 마주 보고 섰을 때의 오른쪽
    const [rx, ry] = [-fy, fx];
    const spot = (side: number, back = 0): Pt => [p[0] + rx * side - fx * back, p[1] + ry * side - fy * back];
    const mesh = cells.at(p[0], p[1]);
    const top = COVER + 0.9;
    const mouth = CEILING + 0.4;
    // 왕복 분리 도로의 안쪽은 반대편 터널과 가까워 날개벽을 짧게 하고, 벽을 나눠 쓰면 만들지 않는다.
    const wing = !road.dual ? WING : inner < edge ? 0 : Math.max(1, Math.min(WING, road.dual / 2 - edge));
    // 두 터널이 벽을 나눠 쓰는 입구는 사이가 벌어지지 않게 한가운데까지 막는다.
    const others = [...roads.near(p[0], p[1], edge * 2)].filter((o) => o.road !== road && o.structure === 'tunnel');
    const middle = inner < edge ? Math.min(edge, ...others.map((o) => distToSegment(p, o.a, o.b) / 2)) : inner;
    const [el, er] = out === -1 ? [-middle, edge] : [-edge, middle];
    if (middle > inner) wall(mesh, spot(out === -1 ? el : inner), spot(out === -1 ? -inner : er), [0, 0], [mouth, mouth], STONE, 'stone');
    const [wl, wr] = out === -1 ? [el - wing, er + WING] : [el - WING, er + wing];
    const lid = (a: number, b: number, ha: number, hb: number) =>
      mesh.quad([[...spot(a), ha], [...spot(b), hb], [...spot(b, 1), hb], [...spot(a, 1), ha]], { color: shade(STONE, 1.15) });
    // 입구 바로 뒤의 지붕. 산비탈이 시작되기 전의 빈틈을 덮는다.
    const roofTop = COVER - 0.6;
    const roof = (a: number, b: number, ha: number, hb: number) =>
      mesh.quad([[...spot(a), ha], [...spot(b), hb], [...spot(b, 14), hb], [...spot(a, 14), ha]], { color: GRASS, layer: 'grass', uv: [0, 0, 1, 1] });
    wall(mesh, spot(el), spot(er), [mouth, mouth], [top, top], STONE, 'stone');
    lid(el, er, top, top);
    roof(el, er, roofTop, roofTop);
    // 산비탈처럼 바깥으로 갈수록 낮아지는 날개벽
    for (const [a, b, ha, hb] of [[wl, el, 0.45, 1], [er, wr, 1, 0.45]]) {
      if (a === b) continue;
      wall(mesh, spot(a), spot(b), [0, 0], [top * ha, top * hb], STONE, 'stone');
      lid(a, b, top * ha, top * hb);
      roof(a, b, roofTop * ha, roofTop * hb);
      walls.add(spot(a), spot(b), 0, top);
    }
    portals.push({ x: p[0], y: p[1], heading: Math.atan2(fy, fx), edge });
  }
  return portals;
}

/** 개울 둑과 물 */
function stream({ left, right, waterLeft, waterRight, depth, edge }: StreamBed, cells: Cells<MeshBuilder>, walls: Walls, openings: MeshBuilder): void {
  const z = (pts: readonly Pt[], h: number) => pts.map((p): Pt3 => [p[0], p[1], h]);
  const [l, r, wl, wr] = [z(left, 0), z(right, 0), z(waterLeft, -depth), z(waterRight, -depth)];
  const [low, high] = [rgb('#86a563'), rgb('#9dba78')];
  const grass = { layer: 'grass' as const, uv: [0, 0, 0.3, 0.3] };
  for (let i = 1; i < l.length; i++) {
    const mesh = cells.at(l[i][0], l[i][1]);
    mesh.quad([wl[i - 1], wl[i], l[i], l[i - 1]], { color: low, top: high, ...grass });
    mesh.quad([r[i - 1], r[i], wr[i], wr[i - 1]], { color: high, top: low, ...grass });
    mesh.polygon([waterRight[i - 1], waterRight[i], waterLeft[i], waterLeft[i - 1]], [], -depth, {
      color: rgb('#5f93ad'),
      layer: 'water',
      tile: LAYERS.water[0],
    });
    openings.quad([l[i - 1], r[i - 1], r[i], l[i]]);
  }
  const last = l.length - 1;
  for (const i of [0, last]) {
    // 길 아래로 물이 드나드는 벽. 개울 안쪽에서 보인다.
    const mesh = cells.at(l[i][0], l[i][1]);
    const face: [Pt3, Pt3, Pt3, Pt3] = i === 0 ? [wr[i], wl[i], l[i], r[i]] : [wl[i], wr[i], r[i], l[i]];
    mesh.quad(face, { color: STONE, layer: 'stone', uv: [0, 0, 3, 0.6] });
    rail(cells, [l[i], r[i]]);
    walls.add(l[i], r[i], -1, 1);
  }
  for (let i = 1; i < edge.length; i++) walls.add(edge[i - 1], edge[i], -1, 1);
}

/** 저수지와 연못에는 들어갈 수 없다. 길이 지나는 곳은 비워 둔다. */
function shores(map: MapData, roads: RoadIndex, walls: Walls): void {
  for (const { kind, pts } of map.areas) {
    if (kind !== 'water') continue;
    const edge = finer([...pts, pts[0]].map(([x, y]): Pt3 => [x, y, 0]), 5);
    for (let i = 1; i < edge.length; i++) {
      const [a, b] = [edge[i - 1], edge[i]];
      if (roads.clearance((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 4) > 3) walls.add(a, b, 0, 1);
    }
  }
}

/** 지도가 끝나는 도로의 양쪽 길가에 세우는 가림대. 다른 차는 그 사이로 드나들고 내 차만 멈춘다. */
function barricades(map: MapData, cells: Cells<MeshBuilder>, walls: Walls): void {
  const [red, white] = [rgb('#d9482f'), rgb('#f4f4f1')];
  for (const j of map.junctions) {
    if (j.kind !== 'edge') continue;
    const road = map.roads[Math.max(...j.arms.map((a) => Math.max(a.in, a.out)))];
    const start = road.from === j.id;
    const { p, heading } = along(road.pts, start ? 2 : road.length - 2);
    const half = widthOf(road, map.laneWidth) / 2 + 0.5;
    const at = (side: number): Pt => [p[0] + Math.sin(heading) * side, p[1] - Math.cos(heading) * side];
    for (const way of [1, -1]) {
      for (let i = 0; i < 3; i++) {
        const [x, y] = at(way * (half + 0.3 + i * 0.6));
        cells.at(x, y).box([x, y, p[2]], heading, 0.12, 0.31, 1, { color: i % 2 ? white : red });
      }
    }
    const out = half + 1.9;
    walls.end(at(-out), at(out), p[2]);
  }
}
