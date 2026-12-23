/** 신호등과 표지판의 모양: 기둥과 팔, 불이 꺼진 신호등, 표지판, 이름판, 갈 방향을 알려 주는 큰 판 */
import type { Cells } from './cells';
import { LAYERS, layerIndex } from './layers';
import { rgb, shade, type MeshBuilder, type Rgb } from './mesh';
import type { Head, LampKind, Mast, Post, WalkHead } from './posts';
import { LIGHT } from './posts';
import { GUIDE, SIGNS, type Guide, type Plate, type RoadSigns, type Sign, type SignShape } from './roadsigns';
import type { Pt3 } from './types';
import type { Walls } from './walls';
import { roughWidth, type Writing } from './writing';

const STEEL = rgb('#b4babd');
const BODY = rgb('#26292c');
const HOOD = rgb('#1d1f22');
const BACK = rgb('#8d9396');
const WHITE = rgb('#f4f6f6');
const STREET = rgb('#1a4c9f');
const JUNCTION = rgb('#0f6b48');
/** 꺼져 있는 등의 색 */
const DARK: Record<LampKind | 'stop' | 'go', Rgb> = {
  red: rgb('#431414'),
  yellow: rgb('#4a3510'),
  arrow: rgb('#12352a'),
  green: rgb('#12352a'),
  stop: rgb('#2c1517'),
  go: rgb('#13241f'),
};

/**
 * 차량 신호등 등 하나의 간격과 반지름, 상자 높이, 보행 신호등 등 하나의 간격과 반쪽 크기(m).
 * 화면은 사람 눈보다 흐릿하므로 실제(지름 0.3m)보다 조금 크게 만든다.
 */
export const LENS = { step: LIGHT.step, radius: 0.185, tall: LIGHT.tall, walkStep: 0.31, walkHalf: 0.13 };
/** 이름판의 글자 높이와 판 높이 */
const PLATE = { street: { size: 0.21, h: 0.3, color: STREET }, junction: { size: 0.36, h: 0.56, color: JUNCTION } };

type Place = (right: number, up: number, out: number) => Pt3;

/** 판 위의 자리. right는 보는 사람의 오른쪽, up은 위, out은 보는 사람 쪽 */
export const onFace = ([x, y, z]: readonly number[], facing: number): Place => {
  const [c, s] = [Math.cos(facing), Math.sin(facing)];
  return (right, up, out) => [x - s * right + c * out, y + c * right + s * out, z + up];
};

/** 등의 가운데 자리. i번째는 운전자가 볼 때 왼쪽부터 센다. */
export const lensAt = ({ lamps, size }: Head, i: number): [right: number, up: number] => [(i - (lamps.length - 1) / 2) * LENS.step * size, 0];

/** 한쪽을 보는 볼록한 판 */
function panel(mesh: MeshBuilder, points: readonly Pt3[], facing: number, color: Rgb, uv?: readonly (readonly [number, number])[], layer = 0): void {
  const n = [Math.cos(facing), Math.sin(facing), 0];
  const all = points.map((p, i) => mesh.vertex(p, n, uv?.[i][0] ?? 0, uv?.[i][1] ?? 0, color, layer));
  for (let i = 2; i < all.length; i++) mesh.triangle(all[0], all[i - 1], all[i]);
}

const ring = (n: number, radius: number, start = 0): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((i + start) / n) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });

const OUTLINES: Record<SignShape['shape'], [number, number][]> = {
  round: ring(22, 0.5),
  octagon: ring(8, 0.5 / Math.cos(Math.PI / 8), 0.5),
  house: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.1], [0, 0.5], [-0.5, 0.1]],
  rect: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
};

function drawSign(mesh: MeshBuilder, { face, p, facing }: Sign): void {
  const { shape, w, h, cell } = SIGNS[face];
  const at = onFace(p, facing);
  const outline = OUTLINES[shape];
  const uv = outline.map(([u, v]): [number, number] => [(cell[0] + (u + 0.5) * cell[2]) / LAYERS.signs[0], (cell[1] + (v + 0.5) * cell[3]) / LAYERS.signs[1]]);
  panel(mesh, outline.map(([u, v]) => at(u * w, v * h, 0)), facing, WHITE, uv, layerIndex('signs'));
  panel(mesh, outline.map(([u, v]) => at(-u * w, v * h, -0.015)), facing + Math.PI, BACK);
}

/** 등 위를 덮는 둥근 챙. 안쪽과 바깥쪽이 모두 보인다. */
function visor(mesh: MeshBuilder, at: Place, right: number, up: number, radius: number, long: number): void {
  const steps = 7;
  const arc = Array.from({ length: steps + 1 }, (_, i) => (-0.13 + (1.26 * i) / steps) * Math.PI);
  for (let i = 0; i < steps; i++) {
    const [a, b] = [arc[i], arc[i + 1]];
    // 아래로 갈수록 짧아진다.
    const reach = (t: number) => long * (0.45 + 0.55 * Math.max(0, Math.sin(t)));
    const spot = (t: number, out: number) => at(right + Math.cos(t) * radius, up + Math.sin(t) * radius, out);
    const [p, q, r, s] = [spot(a, 0), spot(b, 0), spot(b, reach(b)), spot(a, reach(a))];
    mesh.quad([p, q, r, s], { color: HOOD });
    mesh.quad([q, p, s, r], { color: shade(HOOD, 1.4) });
  }
}

function drawHead(mesh: MeshBuilder, head: Head): void {
  const { lamps, p, facing, size } = head;
  const at = onFace(p, facing);
  const half = (lamps.length * LENS.step * size) / 2 + 0.05;
  const [tall, radius] = [LENS.tall * size, LENS.radius * size];
  const [x, y, z] = at(0, -tall / 2, -0.1);
  mesh.box([x, y, z], facing + Math.PI / 2, half, 0.1, tall, { color: BODY, bottom: true });
  for (const k of [-0.55, 0.55]) {
    const [bx, by, bz] = at(k * half, tall / 2, -0.1);
    mesh.box([bx, by, bz], facing + Math.PI / 2, 0.03, 0.03, LIGHT.arm - p[2] - tall / 2, { color: STEEL });
  }
  lamps.forEach((kind, i) => {
    const [right, up] = lensAt(head, i);
    panel(mesh, ring(16, radius).map(([u, v]) => at(right + u, up + v, 0.004)), facing, DARK[kind]);
    visor(mesh, at, right, up, radius + 0.02, 0.24 * size);
  });
}

function drawWalkHead(mesh: MeshBuilder, { p, facing }: WalkHead): void {
  const at = onFace(p, facing);
  const [x, y, z] = at(0, -LENS.walkStep * 1.5 - 0.02, -0.08);
  mesh.box([x, y, z], facing + Math.PI / 2, LENS.walkHalf + 0.05, 0.08, LENS.walkStep * 3 + 0.04, { color: BODY, bottom: true });
  // 위에서부터 멈춤, 건넘, 남은 시간
  for (const [kind, up] of [['stop', LENS.walkStep], ['go', 0], ['go', -LENS.walkStep]] as const) {
    const k = LENS.walkHalf;
    panel(mesh, [at(-k, up - k, 0.004), at(k, up - k, 0.004), at(k, up + k, 0.004), at(-k, up + k, 0.004)], facing, DARK[kind]);
    // 네모난 챙
    const lid = [at(-k - 0.02, up + k + 0.012, 0), at(k + 0.02, up + k + 0.012, 0), at(k + 0.02, up + k + 0.002, 0.13), at(-k - 0.02, up + k + 0.002, 0.13)] as const;
    mesh.quad([lid[0], lid[3], lid[2], lid[1]], { color: HOOD });
    mesh.quad([lid[0], lid[1], lid[2], lid[3]], { color: HOOD });
  }
}

function drawPost(mesh: MeshBuilder, { p: [x, y], height, radius, arm }: Post, beam: number): void {
  const stout = arm !== null;
  mesh.tube([[x, y, 0], [x, y, height]], [radius, radius * (stout ? 0.72 : 1)], stout ? 10 : 7, STEEL);
  if (!arm) return;
  mesh.box([x, y, 0], 0, 0.24, 0.24, 0.05, { color: shade(STEEL, 0.8) });
  mesh.tube([[x, y, beam], [arm[0], arm[1], beam]], [0.075, 0.048], 8, STEEL);
}

function drawPlate(mesh: MeshBuilder, { kind, text, p, facing }: Plate, out: Writing[]): void {
  const { size, h, color } = PLATE[kind];
  const half = roughWidth(text, size) / 2 + size * 0.55;
  const both = kind === 'street';
  // 길 이름판은 기둥이 글자를 가리지 않게 기둥 옆에 깃발처럼 단다.
  const middle = both ? onFace(p, facing)(half + 0.05, 0, 0) : p;
  const at = onFace(middle, facing);
  const [x, y, z] = at(0, -h / 2, 0);
  mesh.box([x, y, z], facing + Math.PI / 2, half, 0.02, h, { color: both ? color : BACK, bottom: true });
  if (!both) panel(mesh, [at(-half, -h / 2, 0.024), at(half, -h / 2, 0.024), at(half, h / 2, 0.024), at(-half, h / 2, 0.024)], facing, color);
  for (const way of both ? [facing, facing + Math.PI] : [facing]) {
    const on = onFace(middle, way);
    const line = 0.018;
    // 가장자리의 흰 테
    for (const [u, v, w, t] of [[0, h / 2 - 0.035, half - 0.03, line / 2], [0, -h / 2 + 0.035, half - 0.03, line / 2], [-half + 0.03, 0, line / 2, h / 2 - 0.035], [half - 0.03, 0, line / 2, h / 2 - 0.035]]) {
      panel(mesh, [on(u - w, v - t, 0.028), on(u + w, v - t, 0.028), on(u + w, v + t, 0.028), on(u - w, v + t, 0.028)], way, WHITE);
    }
    out.push({ text, p: on(0, 0, 0.034), right: way + Math.PI / 2, size, width: half * 2 - size * 0.6, color: WHITE });
  }
}

function drawGuide(mesh: MeshBuilder, { p, facing, names }: Guide, out: Writing[]): void {
  const { w, h } = GUIDE;
  const at = onFace(p, facing);
  const [x, y, z] = at(0, -h / 2, -0.05);
  mesh.box([x, y, z], facing + Math.PI / 2, w / 2, 0.04, h, { color: BACK, bottom: true });
  panel(mesh, [at(-w / 2, -h / 2, 0), at(w / 2, -h / 2, 0), at(w / 2, h / 2, 0), at(-w / 2, h / 2, 0)], facing, STREET);
  const fill = (points: [number, number][]) => panel(mesh, points.map(([u, v]) => at(u, v, 0.012)), facing, WHITE);
  const bar = (u0: number, v0: number, u1: number, v1: number) => fill([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  const edge = 0.07;
  bar(-w / 2 + edge, h / 2 - edge - 0.035, w / 2 - edge, h / 2 - edge);
  bar(-w / 2 + edge, -h / 2 + edge, w / 2 - edge, -h / 2 + edge + 0.035);
  bar(-w / 2 + edge, -h / 2 + edge, -w / 2 + edge + 0.035, h / 2 - edge);
  bar(w / 2 - edge - 0.035, -h / 2 + edge, w / 2 - edge, h / 2 - edge);
  const thick = 0.075;
  const low = -0.42;
  const top = names.straight ? 0.2 : low + thick;
  bar(-thick, -h / 2 + 0.16, thick, top);
  if (names.straight) fill([[-0.21, top], [0.21, top], [0, top + 0.33]]);
  for (const [name, k] of [[names.left, -1], [names.right, 1]] as const) {
    if (!name) continue;
    const [from, to] = [thick * k, 0.72 * k];
    bar(Math.min(from, to), low - thick, Math.max(from, to), low + thick);
    fill(k === 1 ? [[to, low - 0.21], [to + 0.33, low], [to, low + 0.21]] : [[to, low + 0.21], [to - 0.33, low], [to, low - 0.21]]);
  }
  const write = (text: string | undefined, u: number, v: number, width: number) =>
    text && out.push({ text, p: at(u, v, 0.03), right: facing + Math.PI / 2, size: 0.38, width, color: WHITE });
  write(names.straight, 0, 0.8, w - 0.6);
  write(names.left, -1.24, 0.02, 1.7);
  write(names.right, 1.24, 0.02, 1.7);
}

/** 멀리서도 보여야 하는 것은 cells에, 가까이에서만 보이는 것은 small에 담는다. 돌려주는 것은 판에 쓸 글자 */
export function buildPosts(
  { masts, walkHeads, posts }: { masts: readonly Mast[]; walkHeads: readonly WalkHead[]; posts: readonly Post[] },
  signs: RoadSigns,
  cells: Cells<MeshBuilder>,
  walls: Walls,
): Writing[] {
  const writings: Writing[] = [];
  for (const mast of masts) {
    const mesh = cells.at(mast.p[0], mast.p[1]);
    drawPost(mesh, mast, LIGHT.arm);
    for (const head of mast.heads) drawHead(mesh, head);
  }
  for (const head of walkHeads) drawWalkHead(cells.at(head.p[0], head.p[1]), head);
  for (const post of [...posts, ...signs.posts]) drawPost(cells.at(post.p[0], post.p[1]), post, GUIDE.z);
  for (const sign of signs.signs) drawSign(cells.at(sign.p[0], sign.p[1]), sign);
  for (const plate of signs.plates) drawPlate(cells.at(plate.p[0], plate.p[1]), plate, writings);
  for (const guide of signs.guides) drawGuide(cells.at(guide.p[0], guide.p[1]), guide, writings);
  for (const { p, radius, height } of [...masts, ...posts, ...signs.posts]) walls.pole(p, radius, Math.min(3, height));
  return writings;
}
