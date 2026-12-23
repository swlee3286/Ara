/** 지도에서 화면에 그릴 모양을 만든다. 그림판이 없는 곳(자동 시험)에서도 돌아간다. */
import { planSignals, type Signal } from '../traffic/signals';
import { buildBuildings, sitesOf } from './buildings';
import { Cells, meshCells } from './cells';
import { buildKerbs, buildStains } from './details';
import { buildGround, buildShadows, type Ground } from './ground';
import { LAYERS, layerIndex } from './layers';
import { blend, rgb, type MeshBuilder } from './mesh';
import { buildLot, buildMart } from './parking';
import { noPlants, placePlants, type Plants } from './plants';
import { buildPosts } from './poles';
import { placeSignals, type Head, type WalkHead } from './posts';
import { RoadIndex } from './roads';
import { placeRoadSigns } from './roadsigns';
import { Arcade } from './shops';
import { buildSigns } from './signs';
import { FreeSpots } from './spots';
import { streamBeds } from './streams';
import { buildStructures, CEILING, type Portal } from './structures';
import { buildTerrain, type Terrain } from './terrain';
import type { MapData } from './types';
import { Walls } from './walls';
import { buildWorks } from './works';
import { roughWidth, type Writing } from './writing';

export interface Shapes {
  roads: RoadIndex;
  terrain: Terrain;
  walls: Walls;
  /** 바퀴만 걸리는 낮은 턱 */
  stops: Walls;
  ground: Ground;
  /** 건물이 땅에 드리운 그늘. 그림자 지도가 닿지 않는 먼 곳에 쓴다. */
  shadows: Cells<MeshBuilder>;
  openings: MeshBuilder;
  cells: Cells<MeshBuilder>;
  /** 멀리서는 보이지 않는 것 */
  small: Cells<MeshBuilder>;
  /** 가게 간판 */
  boards: Cells<MeshBuilder>;
  hills: Cells<MeshBuilder>;
  stains: Cells<MeshBuilder>;
  plants: Cells<Plants>;
  writings: Writing[];
  signals: Signal[];
  /** 불을 켤 신호등의 자리 */
  heads: Head[];
  walkHeads: WalkHead[];
}

export function buildShapes(map: MapData): Shapes {
  const roads = new RoadIndex(map);
  const terrain = buildTerrain(map, roads);
  const walls = new Walls();
  const [cells, small, boards] = [meshCells(), meshCells(), meshCells()];
  const beds = streamBeds(map, roads);
  const { openings, portals } = buildStructures(map, roads, cells, walls, beds);
  const sites = sitesOf(map);
  const arcade = new Arcade();
  const writings = [
    ...buildBuildings(map, sites, roads, cells, arcade, walls),
    ...buildSigns(map, sites, roads, cells, arcade, walls),
    ...buildWorks(map, roads, cells, walls),
  ];
  // 지도에 이름이 있는 가게가 자리를 잡은 뒤에 남은 칸을 채운다.
  writings.push(...arcade.open(cells, boards), ...buildMart(map, cells, boards));
  for (const { board, p, right, size, width, text } of writings) {
    if (!board) continue;
    const half = Math.min(width, roughWidth(text, size)) / 2 + size * 0.25;
    const [nx, ny] = [Math.sin(right), -Math.cos(right)];
    cells
      .at(p[0], p[1])
      .box([p[0] - nx * 0.09, p[1] - ny * 0.09, p[2] - size * 0.68], right, half, 0.06, size * 1.36, { color: board, bottom: true });
  }
  const spots = new FreeSpots(map, roads);
  for (const { p } of writings) if (p[2] < 4) spots.take([p[0], p[1]]);
  const signals = planSignals(map);
  const lights = placeSignals(map, signals, spots);
  writings.push(...buildPosts(lights, placeRoadSigns(map, lights.masts, spots), boards, walls));
  const plants = new Cells<Plants>(noPlants);
  placePlants(map, roads, terrain, plants, walls, spots);
  const stops = new Walls();
  writings.push(...buildLot(small, plants, walls, stops));
  buildKerbs(map, roads, small);
  const ground = buildGround(map, beds);
  writings.push(...ground.writings);
  return {
    roads,
    terrain,
    walls,
    stops,
    ground,
    shadows: buildShadows(map),
    openings,
    cells,
    small,
    boards,
    hills: hillMesh(terrain, portals),
    stains: buildStains(map, roads, plants),
    plants,
    writings,
    signals,
    heads: lights.masts.flatMap((m) => m.heads),
    walkHeads: lights.walkHeads,
  };
}

/** 산 조각이 터널 입구 앞을 가리거나 입구 바로 뒤에서 터널 안으로 처지는지. 그런 조각을 뺀 자리는 입구 벽과 지붕이 덮는다. */
function blocks(terrain: Terrain, portal: Portal, x: number, y: number): boolean {
  const from = (px: number, py: number) => {
    const [dx, dy, c, s] = [px - portal.x, py - portal.y, Math.cos(portal.heading), Math.sin(portal.heading)];
    return [dx * c + dy * s, Math.abs(dy * c - dx * s)];
  };
  const [out, side] = from(x, y);
  if (out < -30 || out > 18 || side > portal.edge + 8) return false;
  if (out > -9 && side < portal.edge + 5) return true;
  for (let i = -4; i <= 4; i++) {
    for (let j = -4; j <= 4; j++) {
      const [px, py] = [x + (i / 8) * terrain.step, y + (j / 8) * terrain.step];
      const [far, off] = from(px, py);
      if (far < 0 && off < portal.edge && terrain.at(px, py) < CEILING + 0.6) return true;
    }
  }
  return false;
}

/** 산 겉면. 평지와 만나는 가장자리는 땅속으로 살짝 묻는다. */
function hillMesh(terrain: Terrain, portals: Portal[]): Cells<MeshBuilder> {
  const cells = meshCells();
  const { cols, rows, step, x0, y0, heights } = terrain;
  const layer = layerIndex('canopy');
  const [low, high] = [rgb('#86a35f'), rgb('#6f9558')];
  const known = new Map<MeshBuilder, Map<number, number>>();
  const h = (i: number, j: number) => heights[Math.min(rows - 1, Math.max(0, j)) * cols + Math.min(cols - 1, Math.max(0, i))];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      if (corners.every(([a, b]) => h(a, b) <= 0)) continue;
      const [x, y] = [x0 + (i + 0.5) * step, y0 + (j + 0.5) * step];
      if (portals.some((p) => blocks(terrain, p, x, y))) continue;
      const mesh = cells.at(x, y);
      let seen = known.get(mesh);
      if (!seen) known.set(mesh, (seen = new Map()));
      const [a, b, c, d] = corners.map(([u, v]) => {
        const key = v * cols + u;
        let index = seen.get(key);
        if (index === undefined) {
          const z = h(u, v);
          const [gx, gy] = [(h(u + 1, v) - h(u - 1, v)) / (2 * step), (h(u, v + 1) - h(u, v - 1)) / (2 * step)];
          const n = Math.hypot(gx, gy, 1);
          const [px, py] = [x0 + u * step, y0 + v * step];
          index = mesh.vertex([px, py, z > 0 ? z : -0.2], [-gx / n, -gy / n, 1 / n], px / LAYERS.canopy[0], py / LAYERS.canopy[1], blend(low, high, Math.min(1, z / 40)), layer);
          seen.set(key, index);
        }
        return index;
      });
      // 짧은 대각선으로 나눠야 능선이 매끈하다.
      if (Math.abs(h(i, j) - h(i + 1, j + 1)) <= Math.abs(h(i + 1, j) - h(i, j + 1))) {
        mesh.triangle(a, b, c);
        mesh.triangle(a, c, d);
      } else {
        mesh.triangle(a, b, d);
        mesh.triangle(b, c, d);
      }
    }
  }
  return cells;
}
