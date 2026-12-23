/** 대시보드: 가죽을 씌운 윗면과 아랫면, 나무 띠, 바람구멍, 길게 이어진 화면, 핸들 축과 그 옆의 막대 */
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { MeshBuilder } from '../map/mesh';
import type { Pt } from '../map/types';
import type { Marks } from './labels';
import { bar, block, curve, oval, pad, place, plate, rim, roundRect, net, stitches, type Look, type Vec } from './model';
import { HALF, LEFT, LOOKS, MIDDLE, onSlab, RIGHT, SLAB } from './shell';

const { top, tan, dark, rubber, hole, wood, metal, gloss, thread } = LOOKS;

/** 가운데(0)에서 문(±1)까지 */
const aside = (y: number): number => (y - MIDDLE) / HALF;
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const range = (from: number, to: number, steps: number): number[] => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
const move = (at: Matrix4, x: number, y: number, z = 0): Matrix4 => at.clone().multiply(new Matrix4().makeTranslation(x, y, z));

/** 옆모습의 점(x, z)이 차의 폭 방향으로 y인 곳에서 놓이는 자리. 문 쪽으로 갈수록 운전자에게 다가오고, 앞유리에 닿는 뒤쪽은 유리를 따라 더 휜다. */
function onDash([x, z]: Pt, y: number): Vector3 {
  const u = Math.abs(aside(y));
  return new Vector3(x - 0.05 * u ** 3 - 0.055 * smooth(0.8, 1.22, x) * u ** 2.2, y, z - 0.012 * u * u);
}

/** 옆모습을 차의 폭만큼 늘인 면 */
function sweep(mesh: MeshBuilder, line: readonly Pt[], look: Look, from = RIGHT - 0.02, to = LEFT + 0.02, steps = 36): void {
  net(mesh, range(from, to, steps).map((y) => line.map((p) => onDash(p, y))), look);
}

/** 옆모습: 앞유리 밑에서 운전자 쪽으로 넘어오는 윗면, 그 아래의 나무 띠, 무릎 쪽으로 내려가는 아랫면 */
const UPPER: Pt[] = curve<Pt>([[1.236, -0.404], [1.15, -0.357], [1.02, -0.304], [0.9, -0.272], [0.8, -0.2575], [0.738, -0.2545], [0.713, -0.2572], [0.7005, -0.267], [0.6975, -0.281], [0.6985, -0.2965]], 3);
const STRIP: Pt[] = curve<Pt>([[0.697, -0.3035], [0.6915, -0.309], [0.69, -0.32], [0.6915, -0.331], [0.6965, -0.336]], 3);
const LOWER: Pt[] = curve<Pt>([[0.696, -0.342], [0.679, -0.3435], [0.6685, -0.3485], [0.6635, -0.358], [0.662, -0.376], [0.661, -0.41], [0.654, -0.455], [0.636, -0.505], [0.606, -0.555], [0.585, -0.62], [0.6, -0.76], [0.7, -0.98]], 2);

/** 옆모습 line을 늘인 면에서 높이가 z인 곳의 자리와 면이 보는 쪽. 높이는 차 한가운데에서 잰다. */
function spotOn(line: readonly Pt[], y: number, z: number): { p: Vector3; face: Vector3 } {
  const at = (y: number, z: number): Vector3 => {
    const k = Math.min(line.length - 1, Math.max(1, line.findIndex((p) => p[1] <= z)));
    const [a, b] = [line[k - 1], line[k]];
    return onDash([a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]), z], y);
  };
  const e = 0.004;
  const face = at(y + e, z).sub(at(y - e, z)).cross(at(y, z - e).sub(at(y, z + e))).normalize();
  return { p: at(y, z), face };
}
function mount(line: readonly Pt[], y: number, z: number, lift = 0): Matrix4 {
  const { p, face } = spotOn(line, y, z);
  return place(p.addScaledVector(face, lift), face);
}

/** 네모난 앞판에 뚫린 바람구멍. 안쪽은 어둡고, 가로 날개 뒤로 세로 날개가 비친다. */
function vent(mesh: MeshBuilder, at: Matrix4, [w, h]: Pt, [slotW, slotH]: Pt, look: Look, deep = 0.03): void {
  const [tile, slot] = [roundRect(w, h, 0.0025), roundRect(slotW, slotH, slotH * 0.4)];
  rim(mesh, at, [[tile(0), -deep], [tile(0), -0.0009]], dark);
  rim(mesh, at, [[tile(0), -0.0009], [tile(0.0009), 0], [slot(-0.0022), 0]], look);
  rim(mesh, at, [[slot(-0.0022), -0.0002], [slot(-0.0019), 0.0011], [slot(-0.0009), 0.0015], [slot(0), 0.0008], [slot(0.0002), -0.0016]], metal);
  rim(mesh, at, [[slot(0.0002), -0.0016], [slot(0.0012), -deep]], dark);
  pad(mesh, move(at, 0, 0, -deep), slot, hole, { depth: 0.001, bevel: 0.0005 });
  const upright = Math.round(slotW / 0.0125);
  for (let i = 1; i < upright; i++) block(mesh, move(at, (i / upright - 0.5) * slotW, 0, -deep * 0.56), 0.0013, slotH - 0.0012, deep * 0.36, dark);
  const flat = Math.max(1, Math.round(slotH / 0.0095) - 1);
  for (let i = 1; i <= flat; i++) {
    const slat = move(at, 0, (i / (flat + 1) - 0.5) * slotH, -0.0024).multiply(new Matrix4().makeRotationX(-0.28));
    block(mesh, slat, slotW - 0.0016, 0.0022, 0.012, dark);
  }
  // 바람의 방향을 바꾸는 손잡이
  pad(mesh, move(at, 0, 0, -0.0005), roundRect(0.0105, slotH * 0.42, 0.0018, 3), dark, { depth: 0.006, bevel: 0.0008 });
  pad(mesh, move(at, 0, slotH * 0.14, -0.0002), roundRect(0.0085, 0.0016, 0.0006, 2), metal, { depth: 0.001, bevel: 0.0003 });
}

/** 꿰맨 자리. 살짝 파인 금과 그 옆을 따라가는 실 */
function seam(mesh: MeshBuilder, path: readonly Vector3[], face: (i: number) => Vector3, beside: number): void {
  bar(mesh, path.map((p) => p.toArray() as Vec), 0.0008, 0.0006, hole, { sides: 5 });
  const shifted = path.map((p, i) => {
    const way = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize();
    return p.clone().addScaledVector(face(i).normalize().cross(way), beside).addScaledVector(face(i), 0.0003);
  });
  stitches(mesh, shifted, face, thread, { long: 0.0052, wide: 0.0011, gap: 0.0082 });
}

/** 가죽 띠와 나무 띠, 그 사이의 틈 */
function layers(mesh: MeshBuilder): void {
  sweep(mesh, UPPER, top);
  sweep(mesh, [[0.6985, -0.2965], [0.712, -0.298], [0.712, -0.3025], [0.697, -0.3035]], hole, RIGHT - 0.02, LEFT + 0.02, 24);
  sweep(mesh, [[0.6965, -0.336], [0.712, -0.337], [0.712, -0.3415], [0.696, -0.342]], hole, RIGHT - 0.02, LEFT + 0.02, 24);
  sweep(mesh, LOWER, tan);
  // 나무 띠는 양 끝의 바람구멍에서 끊긴다.
  const [near, far] = [[0.405, 0.235], [-0.975, -1.145]];
  for (const [from, to] of [[RIGHT - 0.02, far[1]], [far[0], near[1]], [near[0], LEFT + 0.02]]) sweep(mesh, STRIP, wood, from, to, Math.max(6, Math.round((to - from) / 0.04)));
  for (const [a, b] of [near, far]) vent(mesh, mount(STRIP, (a + b) / 2, -0.3197, 0.0012), [a - b - 0.002, 0.0305], [a - b - 0.016, 0.0215], gloss);
  // 나무 띠 아래의 가는 금속 선
  bar(mesh, range(RIGHT - 0.02, LEFT + 0.02, 44).map((y) => onDash([0.6925, -0.3385], y).toArray() as Vec), 0.0016, 0.002, metal, { sides: 8 });

  const across = range(RIGHT + 0.01, LEFT - 0.01, 60);
  seam(mesh, across.map((y) => onDash([0.757, -0.2543], y)), () => new Vector3(0, 0, 1), -0.0055);
  seam(mesh, across.map((y) => onDash([0.6655, -0.3528], y).add(new Vector3(-0.0004, 0, 0.0003))), () => new Vector3(-0.8, 0, 0.5), 0.0055);
  // 앞유리에 김이 서리지 않게 하는 긴 바람구멍과 햇빛을 재는 둥근 센서
  for (const [y0, y1] of [[0.3, -0.24], [-0.5, -1.04]]) bar(mesh, range(y0, y1, 8).map((y) => onDash([1.085, -0.3238], y).toArray() as Vec), 0.017, 0.0032, hole, { sides: 8, n: 4 });
  pad(mesh, place(onDash([1.09, -0.319], MIDDLE), [-0.4, 0, 1], [1, 0, 0]), oval(0.024, 0.024, 2, 18), rubber, { depth: 0.012, bevel: 0.006, dome: 0.003 });
  // 앞유리 아래 검은 덮개
  sweep(mesh, [[1.36, -0.43], [1.3, -0.42], [1.236, -0.403]], rubber, RIGHT - 0.02, LEFT + 0.02, 12);
}

/** 계기판과 가운데 화면을 덮은 긴 유리와 가장자리의 금속 테 */
function slab(mesh: MeshBuilder): void {
  const { from, to, tall } = SLAB;
  const [w, middle, round] = [to - from, (from + to) / 2, 0.012];
  plate(mesh, w, tall, round, (a, b, lift) => onSlab(middle + a, b, lift), gloss, { thick: 0.0045, bevel: 0.0012, cols: 40, rows: 1 });
  const edge = roundRect(w - 0.0008, tall - 0.0008, round, 6)(0);
  const ring = edge.flatMap((p, i): Pt[] => {
    const q = edge[(i + 1) % edge.length];
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.02));
    return range(0, 1, n).slice(0, -1).map((t): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  });
  bar(mesh, ring.map(([a, b]) => onSlab(middle + a, b, -0.0046).toArray() as Vec), 0.0026, 0.0013, metal, { up: [1, 0, 0], sides: 8, closed: true });
  // 유리 뒤의 두툼한 몸통. 안으로 들어가 있어 화면이 떠 보인다.
  plate(mesh, w - 0.012, tall - 0.012, round, (a, b, lift) => onSlab(middle + a, b, lift - 0.0062), dark, { thick: 0.02, bevel: 0.004, cols: 24, rows: 1 });
}

/** 핸들 축을 감싼 덮개 */
function column(mesh: MeshBuilder): void {
  pad(mesh, place([0.602, 0, -0.392], [-1, 0, 0.3]), oval(0.168, 0.124, 3.2, 40), dark, { depth: 0.12, bevel: 0.016, dome: 0.006 });
}

/** 긴 화면 아래의 바람구멍 둘과 비상등, 그 아래 온도를 맞추는 판 */
function stack(mesh: MeshBuilder, marks: Marks): void {
  const at = place([0.631, -0.4076, -0.403], [-0.975, 0.11, 0.19]);
  for (const way of [1, -1]) vent(mesh, move(at, 0.0885 * way, 0), [0.133, 0.047], [0.116, 0.025], gloss, 0.017);
  pad(mesh, move(at, 0, 0, -0.0015), roundRect(0.043, 0.047, 0.0025), dark, { depth: 0.03, bevel: 0.0006 });
  pad(mesh, at, roundRect(0.043, 0.047, 0.0025), gloss, { depth: 0.0015, bevel: 0.0008 });
  pad(mesh, move(at, 0, 0, 0.0012), roundRect(0.034, 0.03, 0.005), dark, { depth: 0.002, bevel: 0.0009, dome: 0.0006 });
  marks.push({ name: 'hazard', at: move(at, 0, 0, 0.0022), size: 0.022 });

  const lower = place([0.621, -0.4076, -0.463], [-0.945, 0.11, 0.31]);
  pad(mesh, lower, roundRect(0.31, 0.058, 0.007), gloss, { depth: 0.04, bevel: 0.0016 });
  marks.push({ name: 'climate', at: move(lower, 0, 0, 0.0004), size: 0.05 });
  for (const way of [1, -1]) {
    const knob = move(lower, 0.128 * way, 0, 0.017);
    pad(mesh, knob, oval(0.038, 0.038, 2, 32), metal, { depth: 0.018, bevel: 0.0022 });
    pad(mesh, move(knob, 0, 0, 0.0002), oval(0.0305, 0.0305, 2, 32), gloss, { depth: 0.001, bevel: 0.0006 });
    marks.push({ name: 'warm', at: move(knob, 0, 0, 0.0008), size: 0.017 });
  }
}

/** 핸들 왼쪽 아래의 단추, 시동 단추, 옆자리 앞의 수납함과 에어백 글자 */
function details(mesh: MeshBuilder, marks: Marks): void {
  const on = (y: number, z: number) => (a: number, b: number, lift: number) => {
    const { p, face } = spotOn(LOWER, y - a, z + b);
    return p.addScaledVector(face, lift);
  };
  plate(mesh, 0.104, 0.03, 0.005, on(0.312, -0.3965), gloss, { bevel: 0.001 });
  (['trunk', 'skid', 'dim'] as const).forEach((name, i) => {
    const y = 0.312 + 0.0325 * (1 - i);
    plate(mesh, 0.03, 0.0235, 0.003, (a, b, lift) => on(y, -0.3965)(a, b, lift + 0.0018), dark, { thick: 0.002, bevel: 0.0008, cols: 4, dome: 0.0005 });
    marks.push({ name, at: mount(LOWER, y, -0.3965, 0.0026), size: 0.014 });
  });

  const start = mount(LOWER, -0.212, -0.397, 0.006);
  pad(mesh, start, oval(0.042, 0.042, 2, 32), metal, { depth: 0.012, bevel: 0.002 });
  pad(mesh, move(start, 0, 0, 0.0006), oval(0.035, 0.035, 2, 32), dark, { depth: 0.002, bevel: 0.001, dome: -0.0008 });
  marks.push({ name: 'start', at: move(start, 0, 0, 0.0009), size: 0.026 });

  plate(mesh, 0.43, 0.125, 0.012, (a, b, lift) => on(-0.86, -0.457)(a, b, lift + 0.0008), hole, { thick: 0.002, bevel: 0.0006, cols: 16 });
  plate(mesh, 0.424, 0.119, 0.01, (a, b, lift) => on(-0.86, -0.457)(a, b, lift + 0.0034), tan, { thick: 0.004, bevel: 0.0026, cols: 16, rows: 6 });
  plate(mesh, 0.07, 0.013, 0.005, (a, b, lift) => on(-0.86, -0.415)(a, b, lift + 0.006), metal, { bevel: 0.0014, cols: 4 });
  marks.push({ name: 'airbag', at: mount(UPPER, -1.02, -0.2835, 0.0005), size: 0.0125 });
}

/** 핸들 뒤의 조작 막대. 왼쪽은 방향지시등이라 따로 움직인다. */
export function stalk(side: 1 | -1): BufferGeometry {
  const mesh = new MeshBuilder();
  const path = curve<Vec>([[0.592, 0.055 * side, -0.35], [0.564, 0.12 * side, -0.335], [0.55, 0.178 * side, -0.3245], [0.545, 0.226 * side, -0.319]], 6);
  const swell = (t: number) => Math.min(1, Math.max(0, t * 3.2 - 1.2));
  bar(mesh, path, (t) => 0.0064 + 0.0046 * swell(t), (t) => 0.0052 + 0.0022 * swell(t), dark, { sides: 16, n: 2.6 });
  // 돌리는 고리와 그 양옆의 금속 테
  bar(mesh, path.slice(11, 14), 0.0118, 0.0083, rubber, { sides: 18, n: 2.6 });
  for (const i of [10, 14]) bar(mesh, [path[i], path[i + 1]].map((p, k): Vec => [p[0], path[i][1] + (0.0016 * k + 0.0002) * side, p[2]]), 0.0119, 0.0084, metal, { sides: 18, n: 2.6 });
  return mesh.build();
}

export function dashboard(mesh: MeshBuilder, marks: Marks): void {
  layers(mesh);
  slab(mesh);
  column(mesh);
  stack(mesh, marks);
  details(mesh, marks);
}
