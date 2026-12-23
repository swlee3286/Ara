/** 목적지나 시험 코스의 도착 지점에 세우는 표지. 정할 때마다 새로 만들고, 차가 부딪히지는 않는다. */
import { Mesh, type Material } from 'three';
import { along } from './geom';
import type { Letters } from './letters';
import { MeshBuilder, rgb } from './mesh';
import { onFace } from './poles';
import { beside } from './posts';
import type { MapData } from './types';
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
const BOARD = { half: 0.85, low: 1.15, high: 2.35 };
/** 연석에서 기둥까지 */
const OUT = 1.05;
/** 바둑무늬 한 칸의 크기와 줄 수 */
const CHECK = { size: 0.17, rows: 2 };
/** 가로등이나 나무와 겹치면 앞뒤로 이만큼씩 옮겨 본다(m). */
const TRIES = [1, 2, 0, 3, -1, 4, -2, 5, -3];

function draw(map: MapData, walls: Walls, { road: id, s, dir }: End): { mesh: MeshBuilder; words: Writing } {
  const road = map.roads[id];
  const [, , z] = along(road.pts, s).p;
  const spots = TRIES.map((by) => beside(road, dir, s + dir * by, OUT, map.laneWidth));
  const free = spots.find(({ p: [x, y], way }) => !walls.hit({ x, y, z, heading: way, front: 0.3, back: 0.3, side: BOARD.half }));
  const { p, way } = free ?? spots[0];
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
    const made = draw(this.map, this.walls, end);
    board.geometry = caster.geometry = made.mesh.build();
    words.geometry = this.letters.build([made.words]);
    return true;
  }
}
