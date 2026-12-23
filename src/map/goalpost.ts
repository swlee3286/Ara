/** 목적지나 시험 코스의 도착 지점에 세우는 표지. 정할 때마다 새로 만들고, 차가 부딪히지는 않는다. */
import { Mesh, type Material } from 'three';
import type { Cells } from './cells';
import { along } from './geom';
import type { Letters } from './letters';
import { MeshBuilder, rgb } from './mesh';
import type { Plant, Plants } from './plants';
import { onFace } from './poles';
import { beside, type Side } from './posts';
import type { MapData, Pt } from './types';
import type { Walls } from './walls';
import type { Writing } from './writing';

/** 도착하는 자리: 도로, 도로 시작점에서 잰 거리, 달려오는 방향 */
export interface End {
  road: number;
  s: number;
  dir: 1 | -1;
}

/** 표지에 쓰는 글자. 글자 그림을 만들 때 미리 넣어 둔다. */
export const GOAL_WORD = { text: '도착', face: 'heavy' } as const;

const RED = rgb('#d8232a');
const WHITE = rgb('#f6f7f7');
const BLACK = rgb('#17191c');
const STEEL = rgb('#b4babd');
/** 판의 반쪽 폭과 아래, 위 높이. 길가 나무의 잎보다 낮게 단다. */
const BOARD = { half: 0.85, low: 0.9, high: 2.1 };
/** 연석에서 기둥까지 */
const OUT = 1.05;
/** 바둑무늬 한 칸의 크기와 줄 수 */
const CHECK = { size: 0.17, rows: 2 };
/** 표지를 세워 볼 자리. 도착 지점에서 앞뒤로 이만큼(m)이고, 먼저 적은 곳이 더 좋다. */
const TRIES = [1, 2, 0, 3, -1, 4, -2, 5, -3, 6, -4, 7, -5];
/** 달려오는 운전자가 표지를 보는 거리들과, 연석에서 눈까지의 거리, 눈높이(m) */
const LOOK = { from: [8, 10, 12, 14, 17, 20, 24, 30], in: 1.95, eye: 1.25 };
/** 가로수의 잎 덩이. 가운데의 높이와 가로, 세로 반지름(m)이고 나무의 크기에 따라 늘어난다. */
const LEAVES = { z: 4.35, wide: 2.4, tall: 2.7 };

/** 눈에서 판의 윗부분(q)을 볼 때 나뭇잎이 가리는지 */
function leafy(eye: Pt, q: Pt, { x, y, size }: Plant): boolean {
  // 잎 덩이가 반지름 1인 공이 되게 줄여서, 공의 가운데가 눈길에서 얼마나 떨어져 있는지 본다.
  const shrink = (p: Pt, z: number) => [(p[0] - x) / LEAVES.wide, (p[1] - y) / LEAVES.wide, (z - LEAVES.z * size) / LEAVES.tall].map((v) => v / size);
  const [a, b] = [shrink(eye, LOOK.eye), shrink(q, BOARD.high)];
  const d = b.map((v, i) => v - a[i]);
  const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const t = Math.min(1, Math.max(0, -dot(a, d) / dot(d, d)));
  return Math.hypot(...a.map((v, i) => v + d[i] * t)) < 1;
}

/** 표지를 세울 자리. 달려오는 운전자가 볼 때 나무와 기둥에 가장 덜 가리는 곳을 고른다. */
export function standOf(map: MapData, walls: Walls, plants: Cells<Plants>, { road: id, s, dir }: End): Side {
  const road = map.roads[id];
  const [cx, cy, z] = along(road.pts, s).p;
  const eyes = LOOK.from.map((far) => beside(road, dir, s - dir * far, -LOOK.in, map.laneWidth).p);
  const trees = [...plants.map.values()].flatMap(({ value }) => value.street.filter(({ x, y }) => Math.hypot(x - cx, y - cy) < 40));
  const blocked = ({ p, way }: Side): number => {
    // 다른 것과 겹치는 자리는 갈 곳이 없을 때만 쓴다.
    let count = walls.hit({ x: p[0], y: p[1], z, heading: way, front: 0.3, back: 0.3, side: BOARD.half }) ? 1000 : 0;
    for (const eye of eyes) {
      for (const u of [-0.8, -0.4, 0, 0.4, 0.8]) {
        const q: Pt = [p[0] + Math.sin(way) * BOARD.half * u, p[1] - Math.cos(way) * BOARD.half * u];
        const half = Math.hypot(q[0] - eye[0], q[1] - eye[1]) / 2 - 0.1;
        const post = walls.hit({ x: (eye[0] + q[0]) / 2, y: (eye[1] + q[1]) / 2, z: z + 1, heading: Math.atan2(q[1] - eye[1], q[0] - eye[0]), front: half, back: half, side: 0.02 });
        if (post || trees.some((tree) => leafy(eye, q, tree))) count++;
      }
    }
    return count;
  };
  return TRIES.map((by) => beside(road, dir, s + dir * by, OUT, map.laneWidth))
    .map((side) => ({ side, count: blocked(side) }))
    .reduce((best, one) => (one.count < best.count ? one : best)).side;
}

function draw(map: MapData, walls: Walls, plants: Cells<Plants>, end: End): { mesh: MeshBuilder; words: Writing } {
  const [, , z] = along(map.roads[end.road].pts, end.s).p;
  const { p, way } = standOf(map, walls, plants, end);
  const facing = way + Math.PI;
  const at = onFace([p[0], p[1], z], facing);
  const mesh = new MeshBuilder();
  mesh.tube([at(0, 0, -0.05), at(0, BOARD.high + 0.12, -0.05)], [0.04], 8, STEEL);
  const { half, low, high } = BOARD;
  const [x, y, bottom] = at(0, low, -0.01);
  mesh.box([x, y, bottom], facing + Math.PI / 2, half, 0.02, high - low, { color: WHITE, bottom: true });
  /** 판 앞에 붙인 네모 */
  const patch = (u0: number, v0: number, u1: number, v1: number, out: number, color = WHITE) => mesh.quad([at(u0, v0, out), at(u1, v0, out), at(u1, v1, out), at(u0, v1, out)], { color });
  const top = low + 0.05 + CHECK.size * CHECK.rows;
  patch(-half + 0.05, top + 0.05, half - 0.05, high - 0.05, 0.014, RED);
  for (let i = 0; i < 10; i++) for (let j = 0; j < CHECK.rows; j++) if ((i + j) % 2) patch(-half + i * CHECK.size, low + 0.05 + j * CHECK.size, -half + (i + 1) * CHECK.size, low + 0.05 + (j + 1) * CHECK.size, 0.014, BLACK);
  return { mesh, words: { ...GOAL_WORD, p: at(0, (top + high) / 2, 0.02), right: facing + Math.PI / 2, size: 0.6, width: half * 2 - 0.2, color: WHITE } };
}

export class Goalpost {
  readonly board: Mesh;
  readonly words: Mesh;
  /** 그림자를 드리우는 것 */
  readonly caster: Mesh;
  private shown = '';

  constructor(
    private readonly map: MapData,
    private readonly walls: Walls,
    private readonly plants: Cells<Plants>,
    private readonly letters: Letters,
    skins: Record<'board' | 'words' | 'caster', Material>,
  ) {
    const mesh = (skin: Material) => Object.assign(new Mesh(undefined, skin), { visible: false, matrixAutoUpdate: false });
    [this.board, this.words, this.caster] = [mesh(skins.board), mesh(skins.words), mesh(skins.caster)];
  }

  /** 표지를 세운다. null이면 치운다. 바뀐 것이 있으면 true */
  show(end: End | null): boolean {
    const key = end ? `${end.road}:${end.dir}:${end.s.toFixed(1)}` : '';
    if (key === this.shown) return false;
    this.shown = key;
    const { board, words, caster } = this;
    for (const mesh of [board, words, caster]) mesh.visible = end !== null;
    if (!end) return true;
    board.geometry.dispose();
    words.geometry.dispose();
    const made = draw(this.map, this.walls, this.plants, end);
    board.geometry = caster.geometry = made.mesh.build();
    words.geometry = this.letters.build([made.words]);
    return true;
  }
}
