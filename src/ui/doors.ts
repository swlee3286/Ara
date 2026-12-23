/** 문과 기둥, 지붕, 룸미러와 옆자리. 앞자리에서 둘러볼 때 보이는 것 */
import { Matrix4, Vector3 } from 'three';
import type { MeshBuilder } from '../map/mesh';
import type { Pt } from '../map/types';
import type { Marks } from './labels';
import { bar, curve, net, oval, pad, place, plate, rim, roundRect, stitches, vec, type Look, type Vec } from './model';
import { FACE, HALF, HEART, LEFT, LOOKS, MIDDLE, MIRRORS, RIGHT } from './shell';

const { top, tan, holes, dark, rubber, hole, wood, metal, steel, gloss, liner, carpet, thread } = LOOKS;

type Way = 1 | -1;
const range = (from: number, to: number, steps: number): number[] => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const move = (at: Matrix4, x: number, y: number, z = 0): Matrix4 => at.clone().multiply(new Matrix4().makeTranslation(x, y, z));
const wall = (way: Way): number => (way === 1 ? LEFT : RIGHT);

/** 창문턱의 선: 앞뒤 자리 x에서 벽보다 바깥으로 나간 정도와 높이. 팔걸이가 솟는 곳은 촘촘하고 곧은 곳은 성기다. */
const SILL = ((line: Vec[]) =>
  [1.12, 1.03, 0.94, 0.85, 0.75, 0.64, 0.52, 0.47, 0.42, 0.37, 0.32, 0.15, -0.1, -0.32, -0.37, -0.42, -0.47, -0.6, -0.9, -1.25].map((x): Vec => {
    const k = Math.max(1, line.findIndex((p) => p[0] <= x));
    const [a, b] = [line[k - 1], line[k]];
    const t = (x - a[0]) / (b[0] - a[0]);
    return [x, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }))(curve<Vec>([[1.12, 0.012, -0.341], [0.8, 0.012, -0.3075], [0.3, 0.006, -0.284], [-0.4, 0, -0.271], [-1.25, 0, -0.262]], 9));

/** 문의 옆모습을 창문턱을 따라 늘인 면. 점은 안으로 들어온 정도와 턱에서 잰 높이이고, x에 따라 바꿀 수 있다. */
function skin(mesh: MeshBuilder, way: Way, line: readonly Pt[] | ((x: number) => Pt[]), look: Look): void {
  const rows = SILL.map(([x, out, z]) => (typeof line === 'function' ? line(x) : line).map(([inset, up]) => new Vector3(x, wall(way) + (out - inset) * way, z + up)));
  net(mesh, rows, look, { to: HEART });
}
/** 문 안쪽에서 x만큼 앞, 턱에서 up만큼 위(아래는 -)이고 inset만큼 안으로 들어온 자리 */
function onDoor(way: Way, x: number, up: number, inset: number): Vector3 {
  const k = Math.max(1, SILL.findIndex((p) => p[0] <= x));
  const [a, b] = [SILL[k - 1], SILL[k]];
  const t = (x - a[0]) / (b[0] - a[0]);
  return new Vector3(x, wall(way) + (a[1] + (b[1] - a[1]) * t - inset) * way, a[2] + (b[2] - a[2]) * t + up);
}

/** 팔걸이가 나온 정도. 앞뒤 끝에서 문에 스며든다. */
const rest = (x: number): number => smooth(0.5, 0.34, x) * smooth(-0.48, -0.34, x);

function door(mesh: MeshBuilder, marks: Marks, way: Way): void {
  // 창유리를 닦는 고무, 가죽을 씌운 턱, 나무 띠와 금속 선
  skin(mesh, way, [[-0.03, 0.006], [-0.024, 0.0125], [-0.0155, 0.0135], [-0.0135, 0.0105]], rubber);
  skin(mesh, way, curve<Pt>([[-0.0135, 0.0105], [-0.0055, 0.0172], [0.009, 0.018], [0.0235, 0.0125], [0.0325, 0.002], [0.035, -0.0115]], 3), top);
  skin(mesh, way, [[0.035, -0.0115], [0.026, -0.0125], [0.026, -0.0155], [0.033, -0.0165]], hole);
  skin(mesh, way, curve<Pt>([[0.033, -0.0165], [0.037, -0.022], [0.0378, -0.031], [0.0365, -0.04], [0.0325, -0.0455]], 3), wood);
  bar(mesh, SILL.map(([x, out, z]): Vec => [x, wall(way) + (out - 0.0355) * way, z - 0.0482]), 0.002, 0.0017, metal, { sides: 8 });
  skin(mesh, way, [[0.0325, -0.0505], [0.026, -0.0515], [0.026, -0.0545], [0.034, -0.0555]], hole);
  const line = SILL.map(([x]) => onDoor(way, x, 0.0088, 0.0292));
  stitches(mesh, line.slice(3, -1), () => new Vector3(0, -0.6 * way, 0.8), thread, { long: 0.0052, wide: 0.0011, gap: 0.0082 });

  // 가죽을 씌운 문의 가운데, 앞으로 나온 팔걸이, 단단한 아래쪽
  skin(mesh, way, curve<Pt>([[0.034, -0.0555], [0.045, -0.0585], [0.0515, -0.068], [0.0545, -0.09], [0.0555, -0.125], [0.0545, -0.168]], 3), tan);
  skin(mesh, way, (x) => {
    const out = rest(x);
    return curve<Pt>([[0.0545, -0.168], [0.052 + 0.012 * out, -0.1765 - 0.004 * (1 - out)], [0.0525 + 0.043 * out, -0.18 - 0.012 * (1 - out)], [0.053 + 0.062 * out, -0.1865 - 0.016 * (1 - out)], [0.0535 + 0.067 * out, -0.2 - 0.016 * (1 - out)], [0.053 + 0.058 * out, -0.224], [0.0515 + 0.026 * out, -0.262], [0.049 + 0.004 * out, -0.306]], 3);
  }, tan);
  const edge = range(0.47, -0.45, 24).map((x) => onDoor(way, x, -0.1855 - 0.015 * (1 - rest(x)), 0.0548 + 0.0585 * rest(x)));
  stitches(mesh, edge, () => new Vector3(0, -0.5 * way, 0.86), thread, { long: 0.0052, wide: 0.0011, gap: 0.0082 });
  skin(mesh, way, [[0.049, -0.306], [0.041, -0.3075], [0.041, -0.311], [0.0475, -0.312]], hole);
  skin(mesh, way, curve<Pt>([[0.0475, -0.312], [0.05, -0.325], [0.0475, -0.42], [0.041, -0.55], [0.03, -0.76]], 3), { ...top, finish: 'soft' });

  // 팔걸이 위의 창문 단추. 운전석 문에는 네 개와 잠금 단추, 옆자리 문에는 하나가 있다.
  const height = (inset: number) => -0.1765 - 0.17 * (inset - 0.064);
  const lay = (x: number, inset: number) => (a: number, b: number, lift: number) => onDoor(way, x + b, height(inset + a * way) + lift, inset + a * way);
  const [long, middle] = way === 1 ? [0.19, 0.2] : [0.1, 0.24];
  plate(mesh, 0.05, long, 0.008, lay(middle, 0.081), gloss, { bevel: 0.0012, thick: 0.006 });
  const button = (x: number, inset: number, w: number, h: number, name: 'window' | 'lock' | 'mirror') => {
    plate(mesh, w, h, 0.0032, (a, b, lift) => lay(x, inset)(a, b, lift + 0.0034), dark, { bevel: 0.001, thick: 0.004, cols: 4, dome: -0.0007 });
    marks.push({ name, at: place(onDoor(way, x, height(inset) + 0.0038, inset), [0, -0.17 * way, 1], [1, 0, 0]), size: 0.012 });
  };
  if (way === 1) for (const x of [0.225, 0.183]) for (const inset of [0.0695, 0.0925]) button(x, inset, 0.018, 0.027, 'window');
  else button(0.24, 0.081, 0.019, 0.03, 'window');
  if (way === 1) for (const inset of [0.0695, 0.0925]) button(0.137, inset, 0.018, 0.02, 'lock');
  if (way === 1) button(0.264, 0.081, 0.024, 0.02, 'mirror');

  // 문을 여는 손잡이와 그 둘레의 오목한 자리
  const cup = (a: number, b: number, lift: number) => onDoor(way, 0.545 - a * way, -0.113 + b, 0.0548 + lift);
  plate(mesh, 0.138, 0.05, 0.02, cup, dark, { bevel: 0.0012, thick: 0.002 });
  plate(mesh, 0.126, 0.039, 0.0165, (a, b, lift) => cup(a, b, lift + 0.0006), hole, { bevel: 0.0008, thick: 0.001 });
  bar(mesh, curve<Vec>([[0.6, 0.056, -0.112], [0.585, 0.0645, -0.1115], [0.54, 0.067, -0.112], [0.498, 0.0655, -0.1135], [0.485, 0.058, -0.114]], 5).map(([x, inset, up]) => onDoor(way, x, up, inset).toArray() as Vec), 0.0045, 0.0085, metal, { sides: 14, n: 3 });
  // 소리 나오는 곳
  const speaker = place(onDoor(way, 0.66, -0.455, 0.05), [0, -way, 0.08]);
  pad(mesh, speaker, oval(0.165, 0.165, 2, 36), { ...holes, color: steel.color }, { depth: 0.006, bevel: 0.002, dome: 0.003 });
  rim(mesh, speaker, [[oval(0.178, 0.178, 2, 36)(0), -0.002], [oval(0.176, 0.176, 2, 36)(0), 0.0022], [oval(0.168, 0.168, 2, 36)(0), 0.0026], [oval(0.165, 0.165, 2, 36)(0), 0]], metal);

  // 사이드미러 안쪽의 세모난 판과 높은 소리가 나오는 곳
  const sail = ([[[1.1, -0.02], [1.1, -0.014]], [[0.975, -0.012], [0.93, 0.12]], [[0.853, -0.01], [0.852, 0.09], [0.76, 0.262]]] as Pt[][]).map((edge) => curve(edge, 12 / (edge.length - 1)).map(([x, up], k) => onDoor(way, x, up, -0.002 - 0.0008 * k)));
  net(mesh, sail, dark, { to: HEART });
  pad(mesh, place(onDoor(way, 0.922, 0.034, 0.004), [0, -way, 0.1]), roundRect(0.056, 0.042, 0.015), { ...holes, color: steel.color }, { depth: 0.006, bevel: 0.0016, dome: 0.0016 });
}

/** 길을 따라 뻗은 납작한 띠. 앞면은 살짝 볼록하고 양 가장자리는 둥글게 말려 들어간다. */
function strap(mesh: MeshBuilder, path: readonly Vec[], toward: Vector3, half: number | ((t: number) => number), look: Look, crown = 0.005): void {
  const roll = 0.009;
  const last = path.length - 1;
  const rows = path.map((point, i) => {
    const p = vec(point);
    const way = vec(path[Math.min(last, i + 1)]).sub(vec(path[Math.max(0, i - 1)])).normalize();
    const up = toward.clone().sub(p);
    up.addScaledVector(way, -up.dot(way)).normalize();
    const side = up.clone().cross(way);
    const h = typeof half === 'number' ? half : half(i / last);
    const line: Pt[] = [[-h, -0.028], ...range(0, 1, 4).map((t): Pt => [-h + roll * (1 - Math.cos((t * Math.PI) / 2)), -roll * (1 - Math.sin((t * Math.PI) / 2))])];
    const flat = range(-1, 1, 8).slice(1, -1).map((t): Pt => [t * (h - roll), crown * (1 - t * t)]);
    return [...line, ...flat, ...line.map(([u, v]): Pt => [-u, v]).reverse()].map(([u, v]) => p.clone().addScaledVector(side, u).addScaledVector(up, v));
  });
  net(mesh, rows, look);
}

const EYE_POINT = new Vector3(0, 0, 0);
/** 앞유리 옆 기둥의 선과 반쪽 폭. 오른쪽은 차의 가운데를 두고 뒤집은 것이다. 사이드미러를 가리지 않을 만큼만 굵다. */
const PILLAR: Vec[] = [[1.14, LEFT - 0.004, -0.4], [0.756, LEFT - 0.0215, -0.043], [0.334, LEFT - 0.08, 0.303]];
const THICK = 0.031;
/** 옆 창 위를 지나는 지붕 가장자리 */
const RAIL: Vec[] = [[0.37, LEFT - 0.066, 0.272], [-0.1, LEFT - 0.056, 0.3], [-0.7, LEFT - 0.062, 0.296], [-1.5, LEFT - 0.1, 0.25]];
const mirror = (points: readonly Vec[], way: Way): Vec[] => points.map(([x, y, z]) => [x, way === 1 ? y : 2 * MIDDLE - y, z]);

/** 앞기둥과 나란한 선. m만큼 옆 창 쪽(+)이나 앞유리 쪽(-)으로 벌어지고, 눈에서 back만큼 더 멀다. */
function beside(way: Way, m: number, back: number): Vec[] {
  const path = curve(mirror(PILLAR, way), 10);
  const eyes = vec(path[10]).negate().normalize();
  const across = eyes.clone().cross(vec(path[20]).sub(vec(path[0]))).normalize().multiplyScalar(way);
  return path.map((p) => vec(p).addScaledVector(across, m).addScaledVector(eyes, -back).toArray() as unknown as Vec);
}

function pillars(mesh: MeshBuilder, marks: Marks): void {
  for (const way of [1, -1] as const) {
    const path = beside(way, 0, 0);
    strap(mesh, path, EYE_POINT, THICK, liner, 0.006);
    // 앞유리와 만나는 틈을 막은 고무
    bar(mesh, beside(way, -THICK - 0.002, 0.012), 0.0065, 0.004, rubber, { up: vec(path[10]).negate().toArray() as unknown as Vec, sides: 8, n: 4 });
    // 에어백이 들어 있다는 표
    const spot = vec(path[7]);
    const run = vec(path[8]).sub(vec(path[6])).normalize();
    const face = spot.clone().negate();
    face.addScaledVector(run, -face.dot(run)).normalize();
    marks.push({ name: 'airbag', at: place(spot.addScaledVector(face, 0.0068), face, run.multiplyScalar(way).cross(face).toArray() as unknown as Vec), size: 0.0105 });
  }
}

/** 창틀의 단면: 창 안쪽으로 나온 정도와 차 밖으로 나간 정도. 처음은 기둥 뒤에 숨고, 고무가 볼록하게 솟은 다음 납작한 문틀이 유리까지 이어진다. */
const SEAL: Pt[] = curve<Pt>([[-0.034, 0.016], [-0.009, 0.004], [-0.0065, -0.0025], [-0.001, -0.0055], [0.0045, -0.0025], [0.0062, 0.004]], 3);
const EDGING: Pt[] = [[0.0062, 0.004], [0.0066, 0.0085], [0.0118, 0.0098], [0.013, 0.0115], [0.0134, 0.02]];

/** 옆 창을 두른 고무와 문틀. 세모난 판 뒤에서 앞기둥과 지붕을 따라 돌아 가운데 기둥으로 내려온다. */
function frame(mesh: MeshBuilder, way: Way): void {
  const y = wall(way);
  const front = beside(way, THICK + 0.004, 0.012);
  const line = curve<Vec>([
    ...[-0.02, 0.075].map((up) => onDoor(way, 0.857, up, 0).toArray() as Vec),
    ...[9, 11, 13, 15].map((i) => front[i]),
    ...([[0.4, 0.043, 0.216], [0.25, 0.034, 0.241], [-0.1, 0.028, 0.256], [-0.34, 0.028, 0.252], [-0.402, 0.027, 0.212], [-0.39, 0.012, 0], [-0.364, -0.002, -0.275]] as Vec[]).map(([x, inset, z]): Vec => [x, y - inset * way, z]),
  ], 5);
  const rows = (shape: readonly Pt[]) =>
    line.map(([x, b, z], i) => {
      const [before, after] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      const run = Math.hypot(after[0] - before[0], after[2] - before[2]);
      // 길의 오른편이 창 안쪽이다.
      const [inX, inZ] = [(before[2] - after[2]) / run, (after[0] - before[0]) / run];
      return shape.map(([into, out]) => new Vector3(x + inX * into, b + out * way, z + inZ * into));
    });
  net(mesh, rows(SEAL), rubber, { to: HEART });
  net(mesh, rows(EDGING), dark, { to: HEART });
}

/** 앞문과 뒷문 사이의 기둥과 안전벨트, 뒤쪽 기둥 */
function posts(mesh: MeshBuilder, way: Way): void {
  const y = wall(way);
  strap(mesh, curve<Vec>([[-0.43, y + 0.004 * way, -0.3], [-0.46, y - 0.012 * way, 0], [-0.5, y - 0.056 * way, 0.3]], 7), HEART, 0.062, liner);
  strap(mesh, curve<Vec>([[-1.36, y + 0.005 * way, -0.3], [-1.24, y - 0.06 * way, 0.28]], 6), HEART, 0.14, liner);
  // 벨트가 걸린 고리와 높이를 맞추는 덮개
  const hang = place([-0.475, y - 0.052 * way, 0.115], [0.15, -way, 0]);
  pad(mesh, hang, roundRect(0.042, 0.13, 0.014), dark, { depth: 0.02, bevel: 0.005, dome: 0.002 });
  const belt = curve<Vec>([[-0.465, y - 0.072 * way, 0.095], [-0.42, y - 0.09 * way, -0.2], [-0.39, y - 0.085 * way, -0.75]], 6);
  bar(mesh, belt, 0.0235, 0.0012, rubber, { up: [0, way, 0.1], sides: 8, n: 5 });
}

function roof(mesh: MeshBuilder, marks: Marks): void {
  for (const way of [1, -1] as const) strap(mesh, curve(mirror(RAIL, way), 7), new Vector3(-0.2, MIDDLE, -0.1), 0.044, liner);
  const ceiling = range(RIGHT + 0.045, LEFT - 0.045, 14).map((y) => range(0.37, -1.62, 12).map((x) => new Vector3(x, y, 0.345 - 0.036 * ((y - MIDDLE) / HALF) ** 2 - 0.03 * ((x + 0.5) / 0.95) ** 2)));
  net(mesh, ceiling, liner, { to: HEART });
  strap(mesh, range(RIGHT + 0.05, LEFT - 0.05, 12).map((y): Vec => [0.352, y, 0.306 - 0.022 * ((y - MIDDLE) / HALF) ** 2]), new Vector3(-0.3, MIDDLE, -0.1), 0.03, liner);
  // 햇빛 가리개와 거울 덮개, 옆자리 위의 손잡이
  for (const y of [0.02, -0.76]) {
    const visor = place([0.232, y, 0.292], [-0.24, 0, -1], [1, 0, 0]);
    pad(mesh, visor, roundRect(0.37, 0.165, 0.022), liner, { depth: 0.016, bevel: 0.006 });
    pad(mesh, move(visor, 0, -0.012, 0.0012), roundRect(0.16, 0.085, 0.007), { ...liner, finish: 'soft' }, { depth: 0.002, bevel: 0.001 });
    marks.push({ name: 'warning', at: move(visor, -0.125, 0.045, 0.0006), size: 0.03 });
  }
  bar(mesh, curve<Vec>([[0.13, RIGHT + 0.05, 0.262], [0.115, RIGHT + 0.086, 0.232], [0.0, RIGHT + 0.093, 0.226], [-0.115, RIGHT + 0.086, 0.232], [-0.13, RIGHT + 0.05, 0.262]], 7), 0.009, 0.0065, { ...liner, finish: 'soft' }, { sides: 12, n: 2.6 });
}

/** 바닥, 앞뒤 벽과 가운데 받침대 */
function floor(mesh: MeshBuilder): void {
  const flat = (rows: Vec[][], look = carpet) => net(mesh, rows.map((row) => row.map(vec)), look, { to: HEART });
  flat([[[1.2, LEFT, -1], [1.2, RIGHT, -1]], [[-1.65, LEFT, -1], [-1.65, RIGHT, -1]]]);
  flat([[[1.2, LEFT, -1], [1.2, LEFT, -0.4]], [[1.2, RIGHT, -1], [1.2, RIGHT, -0.4]]], rubber);
  flat([[[-1.62, LEFT, -1], [-1.62, RIGHT, -1]], [[-1.62, LEFT, -0.1], [-1.62, RIGHT, -0.1]]], rubber);
  pad(mesh, place([0.1, MIDDLE, -0.545], [0, 0, 1], [1, 0, 0]), roundRect(0.21, 1.1, 0.03), dark, { depth: 0.4, bevel: 0.012 });
  pad(mesh, place([0.17, MIDDLE, -0.5425], [0, 0, 1], [1, 0, 0]), roundRect(0.17, 0.42, 0.02), gloss, { depth: 0.006, bevel: 0.002 });
  pad(mesh, place([-0.27, MIDDLE, -0.47], [0, 0, 1], [1, 0, 0]), roundRect(0.2, 0.32, 0.035), top, { depth: 0.1, bevel: 0.018, dome: 0.004 });
}

/** 누비질한 의자의 겉. 가운데는 가로로 골이 지고 양옆은 몸을 감싸게 솟아 있다. a는 왼쪽(-1)에서 오른쪽(1), b는 아래(-1)에서 위(1) */
function cushion(mesh: MeshBuilder, at: Matrix4, w: number, h: number, { ribs, wing, taper = 0 }: { ribs: number; wing: number; taper?: number }): void {
  const inner = 0.62;
  const point = (a: number, b: number): Vector3 => {
    const side = Math.abs(a);
    const wide = (w / 2) * (1 - taper * (b * 0.5 + 0.5)) * (1 - 0.1 * Math.max(0, Math.abs(b) - 0.8) ** 1.4 * 6);
    const round = 0.045 * (1 - Math.sqrt(Math.max(0, 1 - Math.max(0, (Math.abs(b) - 0.86) / 0.14) ** 2)));
    const lifted = wing * smooth(inner, 0.86, side) - 0.09 * smooth(0.86, 1.02, side) ** 1.6;
    const rib = side < inner ? 0.0065 * Math.sqrt(Math.abs(Math.sin(((b + 1) / 2) * ribs * Math.PI))) : 0.004;
    return new Vector3(a * wide, (b * h) / 2, 0.012 * (1 - a * a) + lifted + rib - round).applyMatrix4(at);
  };
  const sheet = (from: number, to: number, n: number, look: Look, m: number) => net(mesh, range(from, to, n).map((a) => range(-1, 1, m).map((b) => point(a, b))), look);
  sheet(-inner, inner, 12, holes, ribs * 8);
  for (const way of [1, -1]) {
    const [a, b] = way === 1 ? [inner + 0.012, 1.02] : [-1.02, -inner - 0.012];
    sheet(a, b, 14, tan, 26);
    const line = range(-0.97, 0.97, 40).map((b) => point((inner + 0.006) * way, b));
    bar(mesh, line.map((p) => p.toArray() as Vec), 0.0022, 0.0022, dark, { sides: 6 });
    const forward = new Vector3(0, 0, 1).transformDirection(at);
    stitches(mesh, range(-0.95, 0.95, 40).map((b) => point((inner + 0.05) * way, b).addScaledVector(forward, 0.0004)), () => forward.clone(), thread, { long: 0.006, wide: 0.0013, gap: 0.0095 });
  }
}

/** 옆자리: 방석, 등받이, 머리 받침 */
function seat(mesh: MeshBuilder): void {
  const y = MIDDLE * 2;
  cushion(mesh, place([0.02, y, -0.6], [-0.14, 0, 1], [1, 0, 0]), 0.52, 0.52, { ribs: 7, wing: 0.035 });
  const back = place([-0.29, y, -0.25], [1, 0, 0.27]);
  cushion(mesh, back, 0.51, 0.62, { ribs: 9, wing: 0.05, taper: 0.18 });
  pad(mesh, move(back, 0, 0, -0.03), oval(0.47, 0.64, 4.5, 40, -0.16), dark, { depth: 0.09, bevel: 0.03 });
  pad(mesh, move(back, 0, 0.408, 0.012), oval(0.262, 0.175, 3.4, 36), tan, { depth: 0.085, bevel: 0.034, dome: 0.012 });
  for (const way of [1, -1]) {
    const post = [move(back, 0.055 * way, 0.29, -0.03), move(back, 0.055 * way, 0.35, -0.03)].map((m) => new Vector3().setFromMatrixPosition(m).toArray() as Vec);
    bar(mesh, post, 0.006, 0.006, metal, { up: [0, 1, 0], sides: 8 });
  }
}
const bench = (mesh: MeshBuilder): void => cushion(mesh, place([-1.33, MIDDLE, -0.32], [1, 0, 0.25]), 1.42, 0.62, { ribs: 8, wing: 0.02 });

/** 룸미러의 껍데기와, 앞유리에 붙은 카메라 덮개 */
function roomMirror(mesh: MeshBuilder): void {
  const { at, w, h, round } = MIRRORS.room;
  const back = place(at, FACE).multiply(new Matrix4().makeTranslation(0, 0, -0.0009));
  pad(mesh, back, roundRect(w + 0.0075, h + 0.0075, round + 0.0035, 8), gloss, { depth: 0.019, bevel: 0.0045 });
  bar(mesh, curve<Vec>([[at[0] + 0.02, at[1], at[2] + 0.004], [at[0] + 0.03, at[1] - 0.002, at[2] + 0.045], [at[0] - 0.012, at[1] - 0.004, at[2] + 0.106]], 6), 0.0095, 0.008, dark, { up: [0, 1, 0], sides: 12 });
  // 앞을 보는 카메라와 비 감지기가 든 덮개. 앞유리를 따라 누워 있다.
  const cover = place([0.436, at[1] - 0.004, 0.2255], [-0.62, 0, -0.785]);
  pad(mesh, cover, oval(0.074, 0.112, 5, 36, -0.3), dark, { depth: 0.03, bevel: 0.0075, dome: 0.003 });
  pad(mesh, move(cover, 0, -0.012, 0.0027), roundRect(0.034, 0.017, 0.005), gloss, { depth: 0.003, bevel: 0.001 });
}

export function front(mesh: MeshBuilder, marks: Marks): void {
  pillars(mesh, marks);
  roomMirror(mesh);
}
export function sideOf(mesh: MeshBuilder, marks: Marks, way: Way): void {
  door(mesh, marks, way);
  frame(mesh, way);
}
/** 앞을 볼 때는 보이지 않는 것을 조각조각 나눈 것. 고개를 돌려 눈에 들어오는 조각만 그린다. */
export const behind: ((mesh: MeshBuilder, marks: Marks) => void)[] = [(mesh) => posts(mesh, 1), (mesh) => posts(mesh, -1), roof, floor, seat, bench];
