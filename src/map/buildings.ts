/** 건물 세우기: 지도의 모양을 층수만큼 올리고 종류에 맞는 벽과 지붕을 붙인다. */
import type { Cells } from './cells';
import { centroid, dist, distToSegment, insidePolygon, signedArea } from './geom';
import { Grid } from './grid';
import { LAYERS, type Layer } from './layers';
import { blend, rgb, shade, type MeshBuilder, type Rgb } from './mesh';
import { random } from './random';
import type { RoadIndex } from './roads';
import { frontOf, unitsOf, type Arcade } from './shops';
import type { Area, Building, MapData, Pt } from './types';
import type { Walls } from './walls';
import { DOWN_STEP, type Writing } from './writing';

const FLOOR = 3;
const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];
const colors = (list: string[]): Rgb[] => list.map(rgb);

const NEW_WALLS = colors(['#ffffff', '#f3ede2', '#e9ecee', '#f0e7da', '#e4e5e6', '#f7f4ee']);
const NEW_ACCENTS = colors(['#6b6f75', '#8a6f58', '#4f5b66', '#7d7468', '#5c6b62', '#a08565']);
const OLD_WALLS = colors(['#fdf6e8', '#f3f5ef', '#faeee2', '#eef3f6', '#f8f1ec', '#f4f1e4']);
const OLD_ACCENTS = colors(['#5d8fb8', '#c27d55', '#5f9a7a', '#b98d3e', '#8b7fb0', '#c0695f']);
const SHOP_WALLS = colors(['#ffffff', '#f6efe4', '#ece9e6', '#f4e6d6', '#e3e8ea']);
/** 벽돌과 돌은 무늬에 제 색이 있어 살짝만 다르게 물들인다. */
const BRICKS = colors(['#ffffff', '#f3e2d6', '#fff0dc', '#e6d6cc']);
const VILLAS = colors(['#ffffff', '#f7ecd9', '#ecdcc6', '#e6e2da', '#dfe4e2']);
const METALS = colors(['#eef1f2', '#dfe6ea', '#ece6d6', '#cfdbe2', '#e4e6e3']);
const SHEETS = colors(['#4d80ad', '#8b9398', '#5f8e74', '#a2604e', '#6d7a86', '#3f6f9a']);
const PLAIN_WALLS = colors(['#ffffff', '#f3ece0', '#e9e7e2', '#e6ded1']);
const ROOF_GRAY = rgb('#b3b3ae');
const ROOF_GREEN = rgb('#6f9a7c');

interface Look {
  /** 1층 벽. 없으면 위층과 같다. */
  base: Layer;
  baseHeight: number;
  front: Layer;
  back: Layer;
  /** 창이 없는 옆벽 */
  side: Layer | null;
  wall: Rgb;
  accent: Rgb;
  roof: Rgb;
  /** 비스듬한 지붕의 높이. 0이면 평평하다. */
  gable: number;
  /** 옥상 구조물 크기 */
  hut: number;
}

export interface Site {
  building: Building;
  /** 반시계 방향으로 돌린 바깥 고리 */
  ring: Pt[];
  complex: Area | null;
}

/** 단지 이름에서 동네 이름과 '아파트'를 빼고 벽에 쓸 짧은 이름을 만든다. */
export function brandOf(name: string): string {
  let short = name.replace(/\s*아파트$/, '').trim();
  for (let before = ''; before !== short; ) {
    before = short;
    short = short.replace(/^(인천원당|인천검단|검단신도시|신검단중앙역|검단호수공원역|아라역|김포풍무|\S+마을\s*(\d+단지)?|인천|김포|풍무|당하|불로|검단)\s*(?!아파트)(?=\S{2})/, '');
  }
  return short;
}

const isRecent = ({ year, name }: Building, complex: Area | null): boolean =>
  year ? year >= 2010 : /검단|아라역/.test(`${complex?.name ?? ''} ${name}`);

function lookOf({ building, ring, complex }: Site, r: () => number): Look {
  const { kind, levels } = building;
  const flat = { side: null, gable: 0, hut: 0, baseHeight: FLOOR, accent: rgb('#c9c6bf') };
  const pass = pick([ROOF_GRAY, ROOF_GREEN, ROOF_GREEN], r());
  switch (kind) {
    case 'apartment': {
      // 같은 단지는 같은 색으로 칠한다.
      const tone = complex ? random(complex.pts.length * 131 + Math.round(complex.pts[0][0]))() : r();
      const recent = isRecent(building, complex);
      return {
        ...flat,
        base: recent ? 'newBase' : 'oldBase',
        front: recent ? 'newFront' : 'oldFront',
        back: recent ? 'newBack' : 'oldBack',
        side: 'blank',
        wall: pick(recent ? NEW_WALLS : OLD_WALLS, tone),
        accent: pick(recent ? NEW_ACCENTS : OLD_ACCENTS, (tone * 7.3) % 1),
        roof: ROOF_GRAY,
        hut: levels >= 8 ? 1 : 0,
      };
    }
    case 'shop': {
      const tall = levels >= 8 && r() < 0.5;
      return {
        ...flat,
        base: 'shopBack',
        front: tall ? 'glass' : pick(['shopFront1', 'shopFront2', 'shopFront3'] as const, r()),
        back: tall ? 'glass' : 'shopBack',
        wall: pick(SHOP_WALLS, r()),
        roof: pass,
        hut: levels >= 3 ? 0.7 : 0,
      };
    }
    case 'house': {
      const villa = levels >= 3;
      const front = pick(villa ? (['villa', 'villa', 'brick', 'granite', 'granite'] as const) : (['brick', 'brick', 'villa'] as const), r());
      return {
        ...flat,
        base: villa ? 'villaBase' : front,
        front,
        back: front,
        wall: pick(front === 'villa' ? VILLAS : BRICKS, r()),
        roof: pass,
        gable: !villa && ring.length === 4 && r() < 0.5 ? 1.8 : 0,
      };
    }
    case 'factory':
      return {
        ...flat,
        base: 'metalBase',
        baseHeight: 6,
        front: 'metal',
        back: 'metal',
        wall: pick(METALS, r()),
        roof: pick(SHEETS, r()),
        gable: ring.length === 4 ? 2.4 : 0,
      };
    case 'school':
      return { ...flat, base: 'school', front: 'school', back: 'school', wall: rgb('#ffffff'), accent: rgb('#c98f5a'), roof: ROOF_GREEN };
    case 'public':
      return { ...flat, base: 'public', front: 'public', back: 'public', wall: rgb('#fbfaf6'), accent: rgb('#7d8790'), roof: ROOF_GRAY, hut: 0.7 };
    case 'frame':
      return { ...flat, base: 'raw', front: 'raw', back: 'raw', wall: rgb('#f1efe9'), roof: rgb('#a9a69e') };
    default:
      return { ...flat, base: 'other', front: 'other', back: 'other', wall: pick(PLAIN_WALLS, r()), roof: pass };
  }
}

/** 벽 하나 */
function face(mesh: MeshBuilder, a: Pt, b: Pt, z0: number, z1: number, layer: Layer, bottom: Rgb, top: Rgb, foot = z0): void {
  const [w, h] = LAYERS[layer];
  const length = dist(a, b);
  // 창문이 반쪽으로 잘리지 않게 무늬 수를 정수로 맞춘다.
  const across = layer === 'blank' || layer === 'concrete' ? length / w : layer.startsWith('shopFront') ? unitsOf(length) / 3 : Math.max(1, Math.round(length / w));
  mesh.quad(
    [
      [a[0], a[1], z0],
      [b[0], b[1], z0],
      [b[0], b[1], z1],
      [a[0], a[1], z1],
    ],
    { color: bottom, top, layer, uv: [0, (z0 - foot) / h, across, (z1 - foot) / h] },
  );
}

/** 아파트 단지마다 들어 있는 건물을 찾아 둔다. */
export function sitesOf(map: MapData): Site[] {
  const complexes = map.areas.filter((a) => a.kind === 'apartment');
  return map.buildings.map((building) => {
    const ring = signedArea(building.pts) > 0 ? building.pts : building.pts.slice().reverse();
    const c = centroid(ring);
    const inside = building.kind === 'apartment' ? complexes.filter((a) => insidePolygon(c, a.pts)) : [];
    const complex = inside.sort((a, b) => Math.abs(signedArea(a.pts)) - Math.abs(signedArea(b.pts)))[0] ?? null;
    return { building, ring, complex };
  });
}

/** 가게가 들어설 벽은 arcade에 맡긴다. 1층 유리창과 간판은 거기에서 단다. */
export function buildBuildings(map: MapData, sites: Site[], roads: RoadIndex, cells: Cells<MeshBuilder>, arcade: Arcade, walls: Walls): Writing[] {
  const writings: Writing[] = [];
  const lanes = new Grid<[Pt, Pt]>(32);
  for (const { kind, pts } of map.lines) {
    if (kind !== 'path') continue;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      lanes.add([a, b], Math.min(a[0], b[0]) - 9, Math.min(a[1], b[1]) - 9, Math.max(a[0], b[0]) + 9, Math.max(a[1], b[1]) + 9);
    }
  }
  /** 차도나 보행자길이 바로 앞에 있는지 */
  const busy = (x: number, y: number): boolean => {
    let hit = roads.clearance(x, y, 14) < 14;
    if (!hit) lanes.each(x, y, x, y, ([a, b]) => void (hit ||= distToSegment([x, y], a, b) < 9));
    return hit;
  };
  const homes = sites.filter((s) => s.building.kind === 'apartment').map((s) => ({ p: centroid(s.ring), recent: isRecent(s.building, s.complex) }));
  sites.forEach((site, i) => {
    const { building, ring } = site;
    const r = random(i * 7919 + 17);
    const look = lookOf(site, r);
    const { height, levels } = building;
    const c = centroid(ring);
    const mesh = cells.at(c[0], c[1]);
    const holes = (building.holes ?? []).map((h) => (signedArea(h) > 0 ? h.slice().reverse() : h));
    const longest = Math.max(...ring.map((a, k) => dist(a, ring[(k + 1) % ring.length])));
    const base = Math.min(look.baseHeight, height);
    const soft = shade(look.wall, 0.74);
    const shops = building.kind === 'shop' || (building.kind === 'house' && levels >= 3 && r() < 0.14);
    const hall =
      shops &&
      arcade.add(building, {
        seed: i * 613 + 29,
        middle: c,
        levels: building.kind === 'shop' ? levels : 1,
        wall: look.wall,
        glass: look.front === 'glass',
        tidy: building.kind === 'shop' && homes.reduce((a, b) => (dist(b.p, c) < dist(a.p, c) ? b : a)).recent,
      });
    const parapet = look.gable || building.kind === 'frame' ? 0 : building.kind === 'house' || building.kind === 'other' ? 0.5 : 1;

    for (const [part, loop] of [ring, ...holes].entries()) {
      loop.forEach((a, k) => {
        const b = loop[(k + 1) % loop.length];
        const length = dist(a, b);
        if (length < 0.05) return;
        if (part === 0) walls.add(a, b, 0, height);
        const n: Pt = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
        const end = look.side !== null && length <= 17 && length < longest * 0.72;
        let upper: Layer = look.front;
        if (end || (look.side && length < 5)) upper = look.side!;
        else if (building.kind === 'apartment') upper = n[1] < 0.25 ? look.front : look.back;
        const open = hall && part === 0 && length >= 5 && busy((a[0] + b[0]) / 2 + n[0] * 9, (a[1] + b[1]) / 2 + n[1] * 9);
        if (building.kind === 'shop') upper = open ? look.front : look.back;
        if (length < LAYERS[upper][0] * 0.4 && !open) upper = 'blank';
        if (open) hall.fronts.push(frontOf(a, b, n));
        else face(mesh, a, b, 0, base, upper === 'blank' ? 'blank' : look.base, soft, look.wall);
        if (height > base + 0.1) face(mesh, a, b, base, height, upper, look.wall, look.wall, base);
        if (parapet) face(mesh, a, b, height, height + parapet, 'concrete', look.accent, look.accent);
        if (end && building.kind === 'apartment' && length > 6) sideWall(writings, site, a, b, n, look);
      });
    }

    if (look.gable && ring.length === 4) gableRoof(mesh, ring, height, look);
    else {
      mesh.polygon(ring, holes, height, { color: look.roof, layer: 'roof', tile: LAYERS.roof[0] });
      if (look.hut) huts(mesh, ring, height, look, levels);
    }
  });
  return writings;
}

/** 아파트 옆벽의 동 번호와 단지 이름 */
function sideWall(out: Writing[], { building, complex }: Site, a: Pt, b: Pt, n: Pt, look: Look): void {
  const width = dist(a, b);
  const right = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const at = (z: number): [number, number, number] => [(a[0] + b[0]) / 2 + n[0] * 0.06, (a[1] + b[1]) / 2 + n[1] * 0.06, z];
  const ink = blend(look.accent, [0, 0, 0], 0.35);
  const number = building.name.match(/^[\dA-Z가-힣]{1,5}(?=동$)|^\d{3,4}$/)?.[0];
  const top = building.height;
  if (number) out.push({ text: number, p: at(top - 4), right, size: 3.4, width: width - 2, color: ink, far: true });
  const brand = complex?.name ? brandOf(complex.name) : '';
  if (!brand || top <= 15) return;
  // 높은 새 아파트는 이름을 세로로 크게, 나머지는 번호 아래에 가로로 쓴다.
  const upright = brand.replace(/\s+/g, '');
  const size = Math.min(2.7, width * 0.3);
  const tall = upright.length * size * DOWN_STEP;
  const start = number ? 7 : 3;
  if (isRecent(building, complex) && top - start - tall > 12) {
    out.push({ text: upright, p: at(top - start - tall / 2), right, size, width, color: ink, far: true, down: true });
  } else {
    const h = number ? 1.9 : 2.4;
    out.push({ text: brand, p: at(top - (number ? 7.8 : 3.4)), right, size: h, width: width - 1.4, color: ink, far: true });
  }
}

/** 긴 쪽을 따라 용마루가 있는 지붕 */
function gableRoof(mesh: MeshBuilder, ring: Pt[], height: number, { gable, roof, wall }: Look): void {
  const first = dist(ring[0], ring[1]) >= dist(ring[1], ring[2]) ? 0 : 1;
  const [a, b, c, d] = [0, 1, 2, 3].map((k) => ring[(first + k) % 4]);
  const rise = Math.min(gable, dist(b, c) * 0.2);
  const middle = (p: Pt, q: Pt): [number, number, number] => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, height + rise];
  const up = (p: Pt): [number, number, number] => [p[0], p[1], height];
  const [r1, r2] = [middle(d, a), middle(b, c)];
  const length = dist(a, b) / LAYERS.sheet[0];
  const style = { color: roof, layer: 'sheet' as const, uv: [0, 0, length, dist(b, c) / 2 / LAYERS.sheet[1]] };
  mesh.quad([up(a), up(b), r2, r1], style);
  mesh.quad([up(c), up(d), r1, r2], style);
  // 양 끝의 세모난 벽
  mesh.quad([up(b), up(c), r2, r2], { color: wall });
  mesh.quad([up(d), up(a), r1, r1], { color: wall });
}

/** 옥상의 승강기 기계실이나 물탱크실 */
function huts(mesh: MeshBuilder, ring: Pt[], height: number, look: Look, levels: number): void {
  let long: [Pt, Pt] = [ring[0], ring[1]];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (dist(a, b) > dist(...long)) long = [a, b];
  });
  const heading = Math.atan2(long[1][1] - long[0][1], long[1][0] - long[0][0]);
  const [ux, uy] = [Math.cos(heading), Math.sin(heading)];
  const c = centroid(ring);
  const across = Math.abs(signedArea(ring)) / Math.max(1, dist(...long));
  const count = levels >= 8 ? Math.max(1, Math.round(dist(...long) / 30)) : 1;
  const half = Math.min(3.2, across * 0.24) * look.hut;
  const tall = (levels >= 8 ? 4.4 : 2.8) * look.hut;
  for (let i = 0; i < count; i++) {
    const t = ((i + 0.5) / count - 0.5) * dist(...long);
    const p: Pt = [c[0] + ux * t, c[1] + uy * t];
    if (![[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([f, s]) => insidePolygon([p[0] + ux * f * half * 1.3 - uy * s * half, p[1] + uy * f * half * 1.3 + ux * s * half], ring))) continue;
    mesh.box([p[0], p[1], height], heading, half * 1.3, half, tall, { color: look.wall, top: look.accent, layer: 'concrete' });
  }
}
