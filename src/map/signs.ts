/** 간판과 이름표: 가게, 관공서, 학교, 지하철 출입구, 버스정류장, 아파트 단지 이름 */
import { brandOf, type Site } from './buildings';
import type { Cells } from './cells';
import { along, centroid, dist, distToPolygon, intersect, nearest } from './geom';
import { Grid } from './grid';
import { rgb, shade, type MeshBuilder, type Rgb } from './mesh';
import { random, seedOf } from './random';
import type { RoadIndex } from './roads';
import type { Arcade } from './shops';
import type { MapData, Place, PlaceKind, Pt, Pt3, Road } from './types';
import type { Walls } from './walls';
import { roughWidth, type Writing } from './writing';

const WHITE = rgb('#fbfbf8');
const INK = rgb('#22272d');
const STEEL = rgb('#8d949a');
const GLASS = rgb('#a9c0cc');
const SUBWAY = rgb('#2b6cb8');
const BUS = rgb('#2f7d4f');
const STONE = rgb('#8f8a80');

/** 버스정류장이 다른 길에 걸칠 때 옮겨 볼 거리(m) */
const SHIFTS = [0, 3, -3, 6, -6, 10, -10, 15, -15, 20, -20, 28, -28, 36, -36];

const boards = (list: [string, string][]): [Rgb, Rgb][] => list.map(([a, b]) => [rgb(a), rgb(b)]);
const BOARDS: Record<PlaceKind, [board: Rgb, ink: Rgb][]> = {
  food: boards([['#c8322b', '#ffffff'], ['#2f5d43', '#ffffff'], ['#f0b32a', '#2a2a2a'], ['#3b3b3f', '#ffffff'], ['#ffffff', '#b5332c']]),
  store: boards([['#1f5fae', '#ffffff'], ['#6a3f8f', '#ffffff'], ['#ffffff', '#1c4f9c'], ['#d9482f', '#ffffff']]),
  medical: boards([['#ffffff', '#17744a'], ['#ffffff', '#1c4f9c'], ['#17744a', '#ffffff']]),
  office: boards([['#ffffff', '#24476f'], ['#24476f', '#ffffff']]),
  fuel: boards([['#1c4f9c', '#ffffff']]),
  public: boards([['#ffffff', '#1d3d66']]),
  subway: boards([['#2b6cb8', '#ffffff']]),
};

/** 땅 위에 세운 판. 앞뒤 양쪽에 같은 글자를 쓴다. */
function standing(
  cells: Cells<MeshBuilder>,
  out: Writing[],
  text: string,
  p: Pt,
  right: number,
  { low, high, size, board, ink, post = true }: { low: number; high: number; size: number; board: Rgb; ink: Rgb; post?: boolean },
): void {
  const half = Math.min(9, roughWidth(text, size) + size) / 2;
  const mesh = cells.at(p[0], p[1]);
  mesh.box([p[0], p[1], low], right, half, 0.09, high - low, { color: board, bottom: true });
  if (post) {
    for (const k of [-0.7, 0.7]) {
      mesh.box([p[0] + Math.cos(right) * half * k, p[1] + Math.sin(right) * half * k, 0], right, 0.07, 0.07, low, { color: STEEL });
    }
  }
  const z = (low + high) / 2;
  for (const face of [right, right + Math.PI]) {
    const n: Pt = [Math.sin(face), -Math.cos(face)];
    out.push({ text, p: [p[0] + n[0] * 0.12, p[1] + n[1] * 0.12, z], right: face, size, width: half * 2 - size * 0.5, color: ink });
  }
}

/** 건물 벽마다 이미 간판이 붙은 자리 */
class Facades {
  private readonly used = new Map<Site, { wall: number; from: number; to: number; z: number }[]>();

  constructor(
    private readonly roads: RoadIndex,
    private readonly out: Writing[],
  ) {}

  /** p에 가장 가까우면서 길을 바라보는 벽에 간판을 단다. */
  hang(site: Site, p: Pt, text: string, size: number, board: Rgb | undefined, ink: Rgb, start = 4.1): boolean {
    const { ring, building } = site;
    const need = roughWidth(text, size) + size * 0.8;
    const walls = ring
      .map((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const length = dist(a, b);
        const n: Pt = length ? [(b[1] - a[1]) / length, -(b[0] - a[0]) / length] : [0, 0];
        const m: Pt = [(a[0] + b[0]) / 2 + n[0] * 6, (a[1] + b[1]) / 2 + n[1] * 6];
        const road = this.roads.clearance(m[0], m[1], 45);
        return { a, b, length, n, i, score: road + nearest([a, b], p).d * 0.6 + (length < need ? 25 : 0) };
      })
      .filter((w) => w.length > 3)
      .sort((x, y) => x.score - y.score);
    const used = this.used.get(site) ?? [];
    this.used.set(site, used);
    const top = Math.max(building.height - size * 0.6, 3.4);
    for (const { a, b, length, n, i } of walls.slice(0, 2)) {
      const width = Math.min(need, length - 0.6);
      const wish = Math.min(length - width / 2 - 0.3, Math.max(width / 2 + 0.3, nearest([a, b], p).s));
      for (let z = Math.min(start, top); z <= top + 0.01; z += 1.5) {
        for (const shift of [0, width + 0.4, -width - 0.4, (width + 0.4) * 2, -(width + 0.4) * 2]) {
          const s = wish + shift;
          if (s < width / 2 + 0.2 || s > length - width / 2 - 0.2) continue;
          const [from, to] = [s - width / 2, s + width / 2];
          if (used.some((u) => u.wall === i && Math.abs(u.z - z) < size + 0.3 && u.from < to && from < u.to)) continue;
          used.push({ wall: i, from, to, z });
          const t = s / length;
          this.out.push({
            text,
            p: [a[0] + (b[0] - a[0]) * t + n[0] * 0.14, a[1] + (b[1] - a[1]) * t + n[1] * 0.14, z],
            right: Math.atan2(b[1] - a[1], b[0] - a[0]),
            size,
            width: width - size * 0.4,
            color: ink,
            board,
          });
          return true;
        }
      }
    }
    return false;
  }
}

const plain = (name: string): string => name.replace(/\s+/g, '');

export function buildSigns(map: MapData, sites: Site[], roads: RoadIndex, cells: Cells<MeshBuilder>, arcade: Arcade, walls: Walls): Writing[] {
  const out: Writing[] = [];
  const near = new Grid<Site>(40);
  for (const site of sites) {
    const xs = site.ring.map((p) => p[0]);
    const ys = site.ring.map((p) => p[1]);
    near.add(site, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  }
  const buildingAt = (p: Pt, reach: number): Site | null => {
    let best: Site | null = null;
    let far = reach;
    near.each(p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach, (site) => {
      const d = distToPolygon(p, site.ring);
      if (d >= far) return;
      far = d;
      best = site;
    });
    return best;
  };
  const facades = new Facades(roads, out);

  for (const site of sites) {
    const { name, kind } = site.building;
    if (!name || kind === 'apartment' || kind === 'frame' || kind === 'shop' || /^\d+동?$/.test(name)) continue;
    const c = centroid(site.ring);
    const short = name.replace(/\s*\(.*\)\s*$/, '');
    if (kind === 'school' || kind === 'public') facades.hang(site, c, short, 1.15, kind === 'public' ? WHITE : undefined, rgb('#1d3d66'), Math.max(4.1, site.building.height - 1.2));
    else facades.hang(site, c, short, 0.95, WHITE, INK);
  }

  const free = (p: Pt, reach: number): boolean => roads.clearance(p[0], p[1], reach) >= reach && !buildingAt(p, reach * 0.7);
  /** 길가에서 가장 가까운 빈자리를 찾는다. */
  const spotNear = (p: Pt, reach: number): Pt => {
    for (let r = 0; r <= 16; r += 1.5) {
      for (let k = 0; k < 12; k++) {
        const q: Pt = [p[0] + r * Math.cos((k * Math.PI) / 6), p[1] + r * Math.sin((k * Math.PI) / 6)];
        if (free(q, reach)) return q;
      }
    }
    return p;
  };
  /** 가장 가까운 도로와 나란한 방향 */
  const alongRoad = (p: Pt): number => {
    let best = 0;
    let d = Infinity;
    for (const piece of roads.near(p[0], p[1], 60)) {
      const n = nearest([piece.a, piece.b], p).d - piece.half;
      if (n >= d) continue;
      d = n;
      best = Math.atan2(piece.b[1] - piece.a[1], piece.b[0] - piece.a[0]);
    }
    return best;
  };

  for (const place of map.places) {
    if (place.kind === 'subway') subwayEntrance(place, cells, walls, out, spotNear, alongRoad);
    else placeSign(place);
  }

  function placeSign(place: Place): void {
    const { kind, name, p } = place;
    const site = buildingAt(p, 28);
    if (site && plain(site.building.name).includes(plain(name))) return;
    if (site && arcade.host(site.building, place)) return;
    const list = BOARDS[kind];
    const [board, ink] = list[Math.floor(random(seedOf(name))() * list.length)];
    if (site && facades.hang(site, p, name, 0.8, board, ink)) return;
    const q = spotNear(p, 1.4);
    standing(cells, out, name, q, alongRoad(q) + Math.PI / 2, { low: 2.4, high: 3.5, size: 0.7, board, ink });
  }

  for (const { name, p } of map.busStops) busStop(name, p);

  /** 버스정류장. 지도의 점은 노면 위에 찍힌 것도 있어 가장 가까운 길의 보도로 옮긴다. */
  function busStop(name: string, p: Pt): void {
    let found: { d: number; road: Road; half: number; s: number; side: number } | null = null;
    for (const { a, b, half, length, road, s } of roads.near(p[0], p[1], 40)) {
      if (length < 0.1 || road.link) continue;
      const n = nearest([a, b], p);
      if (found && n.d - half >= found.d) continue;
      // 왕복 분리 도로는 늘 오른쪽에 보도가 있다.
      found = { d: n.d - half, road, half, s: s + n.s, side: road.dual ? 1 : n.side };
    }
    if (!found) return;
    const { road, half, s, side } = found;
    // 교차로나 옆 골목에 걸치면 길을 따라 비켜 세운다.
    let [q, heading]: [Pt, number] = [p, 0];
    for (const k of SHIFTS) {
      const { p: middle, heading: way } = along(road.pts, Math.min(road.length, Math.max(0, s + k)));
      const spot: Pt = [middle[0] + Math.sin(way) * (half + 2.1) * side, middle[1] - Math.cos(way) * (half + 2.1) * side];
      if (k === 0) [q, heading] = [spot, side === 1 ? way : way + Math.PI];
      if (![-2.5, 0, 3.3].every((f) => roads.clearance(spot[0] + Math.cos(way) * f * side, spot[1] + Math.sin(way) * f * side, 3) > 1.5)) continue;
      [q, heading] = [spot, side === 1 ? way : way + Math.PI];
      break;
    }
    const mesh = cells.at(q[0], q[1]);
    const at = (f: number, r: number): Pt => [q[0] + Math.cos(heading) * f + Math.sin(heading) * r, q[1] + Math.sin(heading) * f - Math.cos(heading) * r];
    if (!buildingAt(at(0, 0.9), 0.6)) {
      // 유리 뒷벽과 지붕이 있는 정류장. 차도 쪽(왼쪽)은 비워 둔다.
      mesh.box([...at(0, 0.85), 0.35], heading, 2, 0.04, 1.75, { color: GLASS });
      mesh.box([...at(0, 0.35), 2.35], heading, 2.2, 0.75, 0.12, { color: STEEL, top: shade(STEEL, 1.2), bottom: true });
      for (const f of [-1.95, 1.95]) mesh.box([...at(f, 0.85), 0], heading, 0.06, 0.06, 2.35, { color: STEEL });
      mesh.box([...at(0, 0.55), 0.42], heading, 1.2, 0.2, 0.06, { color: rgb('#9a7a55') });
      walls.add(at(-2, 0.85), at(2, 0.85), 0, 2.4);
    }
    const pole = at(3.1, -0.9);
    mesh.box([...pole, 0], heading, 0.045, 0.045, 2.35, { color: STEEL });
    walls.pole(pole, 0.12);
    const text = name || '버스정류장';
    const wide = Math.max(1.1, Math.min(2.2, roughWidth(text, 0.34) + 0.3));
    mesh.box([pole[0], pole[1], 2.35], heading + Math.PI / 2, wide / 2, 0.03, 0.5, { color: BUS, bottom: true });
    for (const face of [heading - Math.PI / 2, heading + Math.PI / 2]) {
      const n: Pt = [Math.sin(face), -Math.cos(face)];
      out.push({ text, p: [pole[0] + n[0] * 0.05, pole[1] + n[1] * 0.05, 2.6], right: face, size: 0.34, width: wide - 0.16, color: WHITE });
    }
  }

  const service = map.lines.filter((l) => l.kind === 'service');
  for (const { kind, name, pts } of map.areas) {
    if (!name || (kind !== 'apartment' && kind !== 'school' && kind !== 'park')) continue;
    const gate = gateOf(pts, service.map((l) => l.pts), roads);
    if (!gate) continue;
    const spot = spotNear(gate, 2.6);
    if (distToPolygon(spot, pts) > 14 || !free(spot, 1.2)) continue;
    const text = kind === 'apartment' ? brandOf(name) : name;
    const right = alongRoad(spot);
    standing(cells, out, text, spot, right, { low: 0, high: 1.7, size: 0.72, board: kind === 'apartment' ? STONE : rgb('#4d6a52'), ink: WHITE, post: false });
    const half = Math.min(9, roughWidth(text, 0.72) + 0.72) / 2;
    walls.add([spot[0] - Math.cos(right) * half, spot[1] - Math.sin(right) * half], [spot[0] + Math.cos(right) * half, spot[1] + Math.sin(right) * half], 0, 1.7);
  }
  return out;
}

/** 단지나 학교의 정문. 단지 안 길이 큰길로 나오는 곳을 고르고, 없으면 큰길에 가장 가까운 경계를 고른다. */
function gateOf(area: readonly Pt[], service: readonly Pt[][], roads: RoadIndex): Pt | null {
  let best: Pt | null = null;
  let score = Infinity;
  const consider = (p: Pt, bonus: number) => {
    for (const { a, b, half, road } of roads.near(p[0], p[1], 40)) {
      const d = nearest([a, b], p).d - half;
      const value = Math.max(0, d) - half * 2.5 + (road.link ? 20 : 0) - bonus;
      if (value < score) {
        score = value;
        best = p;
      }
    }
  };
  area.forEach((a, i) => {
    const b = area[(i + 1) % area.length];
    consider([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 0);
    for (const line of service) {
      for (let k = 1; k < line.length; k++) {
        const hit = intersect(a, b, line[k - 1], line[k]);
        if (!hit) continue;
        // 길 한가운데가 아니라 그 옆에 세운다.
        const length = dist(a, b) || 1;
        const t = hit.t + (hit.t > 0.5 ? -6 : 6) / length;
        consider([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], 12);
      }
    }
  });
  return best;
}

/** 지하철 출입구 지붕과 이름 */
function subwayEntrance(
  { name, p }: Place,
  cells: Cells<MeshBuilder>,
  walls: Walls,
  out: Writing[],
  spotNear: (p: Pt, reach: number) => Pt,
  alongRoad: (p: Pt) => number,
): void {
  const q = spotNear(p, 3);
  const heading = alongRoad(q);
  const mesh = cells.at(q[0], q[1]);
  const at = (f: number, r: number, z: number): Pt3 => [q[0] + Math.cos(heading) * f + Math.sin(heading) * r, q[1] + Math.sin(heading) * f - Math.cos(heading) * r, z];
  for (const r of [-1.9, 1.9]) {
    mesh.box(at(0, r, 0), heading, 4, 0.1, 1.1, { color: rgb('#b9b7b0') });
    mesh.box(at(0, r, 1.1), heading, 4, 0.05, 1.6, { color: GLASS });
  }
  mesh.box(at(-3.95, 0, 0), heading, 0.05, 1.9, 2.7, { color: GLASS });
  mesh.box(at(0.4, 0, 2.7), heading, 4.6, 2.2, 0.28, { color: STEEL, top: shade(STEEL, 1.25), bottom: true });
  // 계단이 내려가는 어두운 바닥
  mesh.quad([at(-3.8, 1.8, 0.03), at(4, 1.8, 0.03), at(4, -1.8, 0.03), at(-3.8, -1.8, 0.03)], { color: rgb('#3a3c40') });
  mesh.box(at(0.4, 2.24, 2.98), heading, 4.2, 0.06, 0.95, { color: SUBWAY });
  mesh.box(at(0.4, -2.24, 2.98), heading, 4.2, 0.06, 0.95, { color: SUBWAY });
  for (const [side, right] of [[2.34, heading], [-2.34, heading + Math.PI]] as const) {
    out.push({ text: name, p: at(0.4, side, 3.45), right, size: 0.72, width: 8, color: WHITE });
  }
  const corners = [at(-4, 1.95, 0), at(4, 1.95, 0), at(4, -1.95, 0), at(-4, -1.95, 0)];
  corners.forEach((a, i) => walls.add(a, corners[(i + 1) % 4], 0, 2.7));
}
