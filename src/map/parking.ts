/** 마트 주차장 그리기: 아스팔트와 흰 선, 고임목, 화단과 나무, 등, 드나드는 곳의 표지 */
import type { Cells } from './cells';
import { centroid, dist, distToPolygon, signedArea } from './geom';
import { LAYERS, ROOMS } from './layers';
import { BAYS, BLOCK, blockOf, GARDENS, GATE, LAMPS, PAVED, PLAZA, spotIn, STOPS, TREES, WALK, type Bay } from './lot';
import { rgb, shade, type MeshBuilder } from './mesh';
import type { Plants } from './plants';
import { random } from './random';
import { disc, strip } from './strips';
import type { Building, MapData, Pt, Pt3 } from './types';
import type { Walls } from './walls';
import type { Writing } from './writing';

const TAR = rgb('#74777c');
const WHITE = rgb('#f2f3f1');
const YELLOW = rgb('#f0b62c');
const BLUE = rgb('#2563a8');
const LAWN = rgb('#8fb06c');
const PAVING = rgb('#b0a89b');
const STONE = rgb('#cfcdc6');
const RUBBER = rgb('#2b2d30');
const STEEL = rgb('#b4babd');
const BOARD = rgb('#c93a2b');
/** 칸을 나누는 선의 폭 */
export const LINE = 0.12;
const KERB = { high: 0.14, wide: 0.2 };

const flat = (pts: readonly Pt[]): Pt3[] => pts.map(([x, y]) => [x, y, 0]);
const line = (mesh: MeshBuilder, pts: readonly Pt[], width: number, color = WHITE) => strip(mesh, flat(pts), -width / 2, width / 2, { color });

/** 칸 둘레의 선. 드나드는 쪽은 비운다. */
function outline(mesh: MeshBuilder, bay: Bay): void {
  const [f, s] = [bay.long / 2, bay.wide / 2];
  const at = (out: number, left: number) => spotIn(bay, out, left);
  const e = LINE / 2;
  if (bay.kind === 'parallel') {
    for (const out of [-f, f]) line(mesh, [at(out, -s), at(out, s + e)], LINE);
    line(mesh, [at(-f - e, s), at(f + e, s)], LINE);
    return;
  }
  for (const left of [-s, s]) line(mesh, [at(-f - e, left), at(f, left)], LINE);
  line(mesh, [at(-f, -s), at(-f, s)], LINE);
}

/** 장애인 전용 칸의 휠체어 그림 */
function wheelchair(mesh: MeshBuilder, bay: Bay): void {
  const k = 1.25;
  // 들어오는 운전자가 볼 때 바로 서 있게 한다.
  const at = (x: number, y: number): Pt => spotIn(bay, 0.3 - y * k, x * k);
  const wheel = Array.from({ length: 15 }, (_, i): Pt => {
    const a = (0.62 + (i / 14) * 1.3) * Math.PI;
    return at(Math.cos(a) * 0.44, -0.18 + Math.sin(a) * 0.44);
  });
  disc(mesh, at(-0.02, 0.86), 0.13 * k, { color: WHITE }, 14);
  for (const pts of [[at(0, 0.66), at(0.04, 0.1), at(0.42, 0.1), at(0.6, -0.42), at(0.76, -0.38)], [at(0.02, 0.4), at(0.34, 0.4)], wheel]) line(mesh, pts, 0.1 * k);
}

/** 땅에 그리는 것. 도로의 노면보다 먼저 깔아 드나드는 길의 끝이 도로 밑으로 들어가게 한다. 겹치는 것은 settle로 켜를 나눈다. */
export function paintLot(mesh: MeshBuilder, settle: () => void): void {
  for (const pts of PAVED) mesh.polygon(pts, [], 0, { color: TAR, layer: 'asphalt', tile: LAYERS.asphalt[0] });
  for (const pts of GARDENS) mesh.polygon(pts, [], 0, { color: LAWN, layer: 'grass', tile: LAYERS.grass[0] });
  mesh.polygon(PLAZA, [], 0, { color: PAVING, layer: 'paving', tile: LAYERS.paving[0] });
  settle();
  const blue = BAYS.filter((bay) => bay.blue);
  for (const bay of blue) {
    const [f, s] = [bay.long / 2, bay.wide / 2];
    mesh.polygon([spotIn(bay, -f, -s), spotIn(bay, f, -s), spotIn(bay, f, s), spotIn(bay, -f, s)], [], 0, { color: BLUE });
  }
  settle();
  for (const bay of BAYS) outline(mesh, bay);
  for (const bay of blue) wheelchair(mesh, bay);
  for (const [a, b] of WALK) line(mesh, [a, b], 0.45);
  const [[x, y]] = GATE;
  for (const d of [0.09, -0.09]) line(mesh, [[x - 7, y + d], [x + 0.9, y + d]], 0.09, YELLOW);
  settle();
}

/** 노면에 세운 것과 표지에 쓸 글자. 바퀴가 걸리는 턱은 stops에 담는다. */
export function buildLot(small: Cells<MeshBuilder>, plants: Cells<Plants>, walls: Walls, stops: Walls): Writing[] {
  const r = random(4517);
  for (const { a, b } of STOPS) stops.add(a, b, 0, 1);
  for (const bay of BAYS) {
    if (bay.kind !== 'reverse') continue;
    const { a, b } = blockOf(bay);
    const mesh = small.at(...bay.p);
    const [bx, by] = [Math.cos(bay.heading) * (BLOCK.deep / 2), Math.sin(bay.heading) * (BLOCK.deep / 2)];
    // 바퀴마다 하나씩. 검은 고무에 노란 띠를 둘렀다.
    const [part, count] = [0.11, 5];
    for (const [from, way] of [[a, 1], [b, -1]] as const) {
      for (let i = 0; i < count; i++) {
        const t = (way * (i + 0.5) * part) / BLOCK.long;
        mesh.box([from[0] + (b[0] - a[0]) * t - bx, from[1] + (b[1] - a[1]) * t - by, 0], bay.heading, BLOCK.deep / 2, part / 2, BLOCK.high, { color: i % 2 ? YELLOW : RUBBER });
      }
    }
  }
  for (const ring of GARDENS) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
      // 턱의 바깥 면이 화단의 둘레에 오게 한다.
      const [nx, ny] = [-Math.sin(heading) * (KERB.wide / 2), Math.cos(heading) * (KERB.wide / 2)];
      const count = Math.ceil(dist(a, b) / 24);
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const [x, y] = [a[0] + (b[0] - a[0]) * t + nx, a[1] + (b[1] - a[1]) * t + ny];
        small.at(x, y).box([x, y, 0], heading, dist(a, b) / count / 2, KERB.wide / 2, KERB.high, { color: STONE, layer: 'concrete' });
      }
    });
  }
  for (const [x, y] of TREES) {
    plants.at(x, y).street.push({ x, y, z: 0, size: 0.72 + r() * 0.2, turn: r() * Math.PI * 2, tone: r() });
    walls.pole([x, y], 0.16);
  }
  for (const { p: [x, y], turn } of LAMPS) {
    plants.at(x, y).lamp.push({ x, y, z: 0, size: 1, turn, tone: r() });
    walls.pole([x, y], 0.12);
  }
  return sign(small, walls);
}

/** 드나드는 곳 옆에 세운 표지. 도로를 따라 오는 양쪽에서 보인다. */
function sign(small: Cells<MeshBuilder>, walls: Walls): Writing[] {
  const [[gx, gy]] = GATE;
  const [x, y] = [gx - 0.8, gy + 4.3];
  const mesh = small.at(x, y);
  mesh.tube([[x, y, 0], [x, y, 3.4]], [0.055], 8, STEEL);
  mesh.box([x, y, 2.2], 0, 0.5, 0.035, 1.2, { color: BLUE, bottom: true });
  walls.pole([x, y], 0.07);
  const write = (text: string, z: number, size: number, heading: number, x: number, y: number, more: Partial<Writing> = {}): Writing => ({ text, p: [x, y, z], right: heading - Math.PI / 2, size, width: 0.92, color: WHITE, ...more });
  return [
    // 북쪽으로 가는 차와 남쪽으로 가는 차가 읽는 면
    ...[[Math.PI / 2, -0.045], [-Math.PI / 2, 0.045]].flatMap(([heading, out]) => [write('P', 2.92, 0.66, heading, x, y + out, { face: 'heavy' }), write('주차장', 2.4, 0.24, heading, x, y + out)]),
    ...([['입구', Math.PI, 1.6], ['출구', 0, -1.6]] as const).map(([text, heading, side]) => write(text, 0, 0.95, heading, gx - 2.6, gy + side, { flat: true, width: 2.4 })),
  ];
}

/** 주차장 쪽으로 낸 마트의 앞면: 유리창과 긴 간판, 옥상의 큰 글자. 지도에서 주차장에 가장 가까운 가게의 이름을 쓴다. */
export function buildMart(map: MapData, solids: Cells<MeshBuilder>, boards: Cells<MeshBuilder>): Writing[] {
  const [[x0, y0], [x1, y1]] = PLAZA.slice(2, 4);
  const door: Pt = [(x0 + x1) / 2, (y0 + y1) / 2];
  const away = (pts: readonly Pt[]) => distToPolygon(door, pts);
  const mart = map.buildings.reduce<Building | null>((best, b) => (b.kind === 'shop' && away(b.pts) < (best ? away(best.pts) : 12) ? b : best), null);
  const shop = map.places.filter(({ kind, p }) => kind === 'store' && mart && distToPolygon(p, mart.pts) < 6)[0];
  if (!mart || !shop) return [];
  const ring = signedArea(mart.pts) > 0 ? mart.pts : [...mart.pts].reverse();
  const middle = centroid(ring);
  const wall = ring
    .map((a, i): [Pt, Pt] => [a, ring[(i + 1) % ring.length]])
    .reduce((best, edge) => (facing(edge, middle, door) > facing(best, middle, door) ? edge : best));
  const [a, b] = wall;
  const length = dist(a, b);
  const right = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const at = (s: number, out: number, z: number): Pt3 => [a[0] + ((b[0] - a[0]) * s) / length + Math.sin(right) * out, a[1] + ((b[1] - a[1]) * s) / length - Math.cos(right) * out, z];
  const [glass, board] = [solids.at(...middle), boards.at(...middle)];
  const units = Math.round(length / 4);
  const room = ROOMS.indexOf('mart');
  for (let i = 0; i < units; i++) {
    const [s0, s1] = [(length * i) / units, (length * (i + 1)) / units];
    glass.quad([at(s0, 0.05, 0), at(s1, 0.05, 0), at(s1, 0.05, 3), at(s0, 0.05, 3)], { layer: 'shopBase1', color: shade(rgb('#ffffff'), 0.86), top: rgb('#ffffff'), uv: [room / 3, 0, (room + 1) / 3, 1] });
  }
  board.box(at(length / 2, 0.2, 2.1), right, length / 2 - 0.1, 0.2, 1.25, { color: BOARD, top: STEEL, bottom: true });
  const name = shop.name.split(' ')[0];
  const write = (text: string, s: number, out: number, z: number, size: number, more: Partial<Writing> = {}): Writing => ({ text, p: at(s, out, z), right, size, width: length - 1, color: WHITE, face: 'heavy', ...more });
  return [write(name, length / 2, 0.43, 2.72, 0.84), ...[0.16, 0.84].map((t) => write('주차장', length * t, 0.43, 2.72, 0.42, { face: undefined })), write(name, length / 2, 0.04, mart.height + 0.48, 0.92, { color: BOARD, far: true })];
}

/** 벽이 door 쪽을 바라보는 정도 */
function facing([a, b]: [Pt, Pt], middle: Pt, door: Pt): number {
  const [x, y] = [(a[0] + b[0]) / 2 - middle[0], (a[1] + b[1]) / 2 - middle[1]];
  return (x * (door[0] - middle[0]) + y * (door[1] - middle[1])) / (Math.hypot(x, y) || 1);
}
