/** 차 안쪽의 모양. 운전자의 눈이 (0, 0, 0)이고 x는 앞, y는 왼쪽, z는 위이다. */
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { MeshBuilder, rgb } from '../map/mesh';
import type { Pt } from '../map/types';
import { bar, curve, net, oval, pad, place, rim, roundRect, stitches, vec, type Look, type Vec } from './model';

const degrees = Math.PI / 180;

/** 뒷바퀴 축 바닥에서 잰 눈의 자리 */
export const EYE = { x: 1.25, y: 0.37, z: 1.2 };
/** 앞을 볼 때 시선. 운전석이 왼쪽이라 살짝 오른쪽 아래를 본다. */
export const GAZE = { yaw: -3 * degrees, pitch: -4.5 * degrees };

export type MirrorName = 'room' | 'left' | 'right';

/** 거울 유리의 가운데 자리와 크기, 모서리의 둥글기 */
export const MIRRORS: Record<MirrorName, { at: Vec; w: number; h: number; round: number }> = {
  room: { at: [0.62, -0.33, 0.178], w: 0.296, h: 0.076, round: 0.022 },
  left: { at: [0.86, 0.612, -0.15], w: 0.185, h: 0.118, round: 0.034 },
  right: { at: [1.12, -0.93, -0.19], w: 0.255, h: 0.16, round: 0.045 },
};
export const CLUSTER = { at: [0.618, 0, -0.262] as Vec, w: 0.322, h: 0.107 };
/** 가운데 화면. 네비게이션 글자를 알아볼 수 있게 큼직하다. */
export const SCREEN = { at: [0.6, -0.412, -0.276] as Vec, w: 0.276, h: 0.153 };

const TOP: Look = { color: rgb('#41454b'), finish: 'soft' };
const LOWER: Look = { color: rgb('#a19c93'), finish: 'soft' };
const DARK: Look = { color: rgb('#26292e'), finish: 'soft' };
const HOLE: Look = { color: rgb('#0b0c0e'), finish: 'cloth' };
const METAL: Look = { color: rgb('#d2d5d9'), finish: 'metal' };
const GLOSS: Look = { color: rgb('#0d0f12'), finish: 'gloss' };
const LINER: Look = { color: rgb('#c0bcb3'), finish: 'cloth' };
const SEAT: Look = { color: rgb('#8f8a81'), finish: 'cloth' };
const BOLSTER: Look = { color: rgb('#3a3d42'), finish: 'leather' };
const THREAD: Look = { color: rgb('#a7abb0'), finish: 'cloth' };
const RUBBER: Look = { color: rgb('#1b1d20'), finish: 'soft' };

/** 문 안쪽 면의 자리와 차의 한가운데 */
const [LEFT, RIGHT] = [0.5, -1.24];
const MIDDLE = (LEFT + RIGHT) / 2;
/** 차 안의 한가운데. 벽과 지붕은 이쪽을 본다. */
const HEART = new Vector3(-0.2, MIDDLE, -0.15);

/** 화면에서 반듯한 네모로 보이게 시선과 마주 보는 쪽 */
export const FACE: Vec = [-Math.cos(GAZE.yaw) * Math.cos(GAZE.pitch), -Math.sin(GAZE.yaw) * Math.cos(GAZE.pitch), -Math.sin(GAZE.pitch)];
/** 가운데 화면은 운전자 쪽으로 조금 돌아 있다. */
export const TOWARD: Vec = [-0.955, 0.24, 0.17];

/** 대시보드는 양쪽 문으로 갈수록 운전자 쪽으로 휘어 온다. */
const bend = (y: number): number => -0.05 * Math.abs((y - MIDDLE) / 0.87) ** 3;
const across = (from: number, to: number, steps: number): number[] => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);

/** 옆모습(앞에서 뒤, 위에서 아래 순서의 x, z)을 차의 폭만큼 늘인 면 */
function shelf(mesh: MeshBuilder, line: readonly Pt[], look: Look, from = RIGHT - 0.03, to = LEFT + 0.03, steps = 44): void {
  net(mesh, across(from, to, steps).map((y) => line.map(([x, z]) => new Vector3(x + bend(y), y, z - 0.012 * ((y - MIDDLE) / 0.87) ** 2))), look);
}

/** 밝은 앞면의 옆모습 */
const PANEL: Pt[] = curve([[0.643, -0.311], [0.652, -0.322], [0.654, -0.36], [0.648, -0.42], [0.628, -0.48], [0.59, -0.53], [0.56, -0.6], [0.6, -0.78], [0.7, -0.98]], 4);

/** 밝은 앞면에 붙인 자리. lift만큼 튀어나온다. */
function onPanel(y: number, z: number, lift = 0): Matrix4 {
  const sink = 0.012 * ((y - MIDDLE) / 0.87) ** 2;
  const spot = (at: number): number => {
    const k = Math.max(1, PANEL.findIndex((p) => p[1] <= at + sink));
    const [a, b] = [PANEL[k - 1], PANEL[k]];
    return a[0] + ((b[0] - a[0]) * (at + sink - a[1])) / (b[1] - a[1]);
  };
  const e = 0.01;
  const normal = new Vector3(-1, (bend(y + e) - bend(y - e)) / (2 * e), (spot(z + e) - spot(z - e)) / (2 * e)).normalize();
  return place(new Vector3(spot(z) + bend(y), y, z).addScaledVector(normal, lift), normal);
}

/** 바람 나오는 곳: 반짝이는 테와 안쪽의 날개 */
function vent(mesh: MeshBuilder, at: Matrix4, w: number, h: number): void {
  const edge = roundRect(w, h, h * 0.3);
  const lift = (m: number) => at.clone().multiply(new Matrix4().makeTranslation(0, 0, m));
  rim(mesh, at, [[edge(-0.003), -0.001], [edge(-0.002), 0.0025], [edge(0.0005), 0.003], [edge(0.0015), 0]], METAL);
  rim(mesh, at, [[edge(0.0015), 0], [edge(0.003), -0.022]], DARK);
  pad(mesh, lift(-0.022), edge, HOLE, { depth: 0.001, bevel: 0.0005 });
  const slats = Math.max(3, Math.round(h / 0.012));
  for (let i = 1; i < slats; i++) {
    const tilt = new Matrix4().makeTranslation(0, -h / 2 + (i * h) / slats, -0.006).multiply(new Matrix4().makeRotationX(-0.5));
    pad(mesh, at.clone().multiply(tilt), roundRect(w - 0.006, 0.0032, 0.0012, 2), DARK, { depth: 0.012, bevel: 0.001 });
  }
  pad(mesh, lift(0.0015), roundRect(0.009, h * 0.42, 0.003, 3), GLOSS, { depth: 0.008, bevel: 0.002 });
}

function dashboard(mesh: MeshBuilder): void {
  shelf(mesh, curve<Pt>([[1.17, -0.385], [1.03, -0.314], [0.89, -0.268], [0.77, -0.244], [0.698, -0.242], [0.654, -0.254], [0.637, -0.275], [0.643, -0.306]], 4), TOP);
  // 장식 띠와 그 아래 밝은 면
  const strip = across(RIGHT - 0.03, LEFT + 0.03, 40).map((y): Vec => [0.6415 + bend(y), y, -0.3065 - 0.012 * ((y - MIDDLE) / 0.87) ** 2]);
  bar(mesh, strip, 0.004, 0.0055, METAL, { sides: 10, n: 2.6 });
  shelf(mesh, PANEL, LOWER);
  // 앞유리에 김이 서리지 않게 하는 긴 바람구멍과 바느질 자국
  for (const [y0, y1] of [[0.3, -0.22], [-0.52, -1.04]]) {
    bar(mesh, across(y0, y1, 8).map((y): Vec => [1.0 + bend(y), y, -0.3035 - 0.012 * ((y - MIDDLE) / 0.87) ** 2]), 0.02, 0.0035, HOLE, { sides: 8, n: 4 });
  }
  const seam = across(-0.22, RIGHT + 0.02, 90).map((y) => new Vector3(0.6655 + bend(y), y, -0.2468 - 0.012 * ((y - MIDDLE) / 0.87) ** 2));
  stitches(mesh, seam, () => new Vector3(-0.45, 0, 0.9), THREAD);

  // 조수석 앞 수납함
  const lid = onPanel(-0.86, -0.425, 0.012);
  pad(mesh, lid, roundRect(0.4, 0.12, 0.018), LOWER, { depth: 0.03, bevel: 0.007, dome: 0.003 });
  pad(mesh, lid.clone().multiply(new Matrix4().makeTranslation(0, 0.036, 0.004)), roundRect(0.075, 0.013, 0.006), METAL, { depth: 0.006, bevel: 0.002 });

  for (const y of [0.4, -1.14]) vent(mesh, onPanel(y, -0.362, 0.007), 0.108, 0.052);
  for (const y of [-0.32, -0.462]) vent(mesh, onPanel(y, -0.412, 0.004), 0.098, 0.038);
  // 비상등 단추
  const hazard = onPanel(-0.391, -0.412, 0.005);
  pad(mesh, hazard, roundRect(0.03, 0.03, 0.006), GLOSS, { depth: 0.008, bevel: 0.002 });
  const red: Look = { color: rgb('#e0312a'), finish: 'cloth' };
  const tip = [0, 1, 2].map((k): Pt => [Math.cos(k * 120 * degrees + Math.PI / 2) * 0.0098, Math.sin(k * 120 * degrees + Math.PI / 2) * 0.0098 - 0.0018]);
  bar(mesh, tip.map(([x, y]) => new Vector3(x, y, 0.0006).applyMatrix4(hazard).toArray() as Vec), 0.0009, 0.0009, red, { sides: 4, closed: true });
  // 앞유리 아래 검은 덮개
  shelf(mesh, [[1.32, -0.408], [1.24, -0.392], [1.165, -0.384]], RUBBER, RIGHT - 0.04, LEFT + 0.04, 12);
}

/** 계기판을 덮은 둥근 지붕과 그 안쪽 */
function binnacle(mesh: MeshBuilder): void {
  const n = 28;
  const arch = (half: number, top: number, base: number, x: (up: number) => number) =>
    Array.from({ length: n + 1 }, (_, k) => {
      const a = (k / n) * Math.PI;
      const pow = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / 3.4);
      const up = pow(Math.sin(a));
      return new Vector3(x(up), pow(Math.cos(a)) * half, base + (top - base) * up);
    });
  const hood = [0, 0.18, 0.36, 0.54, 0.7, 0.84, 0.94, 1].map((t) => {
    const ease = t * t * (3 - 2 * t);
    return arch(0.176 + 0.033 * ease, -0.262 + 0.083 * ease ** 0.8, -0.335, (up) => 0.89 - 0.3 * t + 0.03 * (1 - up) * t);
  });
  net(mesh, hood, TOP);
  // 앞 가장자리는 둥글게 말려 안으로 들어간다.
  const lip = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const a = t * Math.PI;
    const inset = 0.0055 * (1 - Math.cos(a));
    return arch(0.209 - inset, -0.179 - inset, -0.335, (up) => 0.59 + 0.03 * (1 - up) - 0.0055 * Math.sin(a));
  });
  net(mesh, lip, TOP);
  net(mesh, [0, 0.5, 1].map((t) => arch(0.198 - 0.008 * t, -0.19 - 0.004 * t, -0.335, (up) => 0.59 + 0.03 * (1 - up) + (0.05 - 0.03 * (1 - up)) * t)), DARK);
  stitches(mesh, arch(0.2085, -0.1782, -0.335, (up) => 0.603 + 0.03 * (1 - up)).slice(3, -3), (k) => { const a = ((k + 3) / n) * Math.PI; return new Vector3(0, Math.cos(a), Math.sin(a) + 0.3); }, THREAD);
  // 계기판 둘레의 검은 테와 핸들 축
  const dial = place(CLUSTER.at, FACE);
  const [hole, frame] = [roundRect(CLUSTER.w - 0.004, CLUSTER.h - 0.004, 0.012), roundRect(CLUSTER.w + 0.05, CLUSTER.h + 0.028, 0.03)];
  rim(mesh, dial, [[frame(0), -0.004], [hole(-0.006), 0.004], [hole(-0.002), 0.005], [hole(0), 0.001]], GLOSS);
  pad(mesh, place([0.6, 0, -0.372], [-1, 0, 0.32]), oval(0.19, 0.12, 3), DARK, { depth: 0.12, bevel: 0.02, dome: 0.01 });
}

/** 가운데 떠 있는 화면의 껍데기 */
function tablet(mesh: MeshBuilder): void {
  const at = place(SCREEN.at, TOWARD);
  pad(mesh, at, roundRect(SCREEN.w, SCREEN.h, 0.012), GLOSS, { depth: 0.014, bevel: 0.0022 });
  pad(mesh, at.clone().multiply(new Matrix4().makeTranslation(0, 0, -0.008)), roundRect(SCREEN.w + 0.003, SCREEN.h + 0.003, 0.0135), METAL, { depth: 0.006, bevel: 0.001 });
  pad(mesh, at.clone().multiply(new Matrix4().makeTranslation(0, -0.04, -0.013)), roundRect(0.09, 0.05, 0.015), DARK, { depth: 0.06, bevel: 0.004 });
}

/** 핸들 뒤의 조작 막대. 왼쪽은 방향지시등이라 따로 움직인다. */
export function stalk(side: 1 | -1): BufferGeometry {
  const mesh = new MeshBuilder();
  const path = curve<Vec>([[0.578, 0.055 * side, -0.345], [0.556, 0.12 * side, -0.333], [0.543, 0.178 * side, -0.323], [0.538, 0.222 * side, -0.318]], 5);
  bar(mesh, path, (t) => 0.0068 + 0.0045 * Math.min(1, Math.max(0, t * 3 - 1.3)), (t) => 0.0058 + 0.0022 * Math.min(1, Math.max(0, t * 3 - 1.3)), DARK, { sides: 14, n: 2.6 });
  bar(mesh, path.slice(9, 11), 0.0118, 0.0084, METAL, { sides: 14, n: 2.6 });
  return mesh.build();
}

/** 앞유리 양쪽 기둥 */
function pillars(mesh: MeshBuilder): void {
  for (const [y, way] of [[LEFT, 1], [RIGHT, -1]] as const) {
    const line: Vec[] = [[1.19, y + 0.015 * way, -0.43], [0.735, y - 0.013 * way, 0.04], [0.28, y - 0.06 * way, 0.45]];
    const path = curve(line, 9);
    // 넓은 쪽이 운전자를 보게 한다.
    const eyes = vec(line[1]).negate().normalize();
    const up = eyes.toArray() as unknown as Vec;
    const aside = eyes.clone().cross(vec(line[2]).sub(vec(line[0]))).normalize();
    bar(mesh, path, (t) => 0.044 - 0.004 * t, 0.017, LINER, { up, sides: 28, n: 4.5 });
    // 앞유리 가장자리의 검은 띠와 옆 창의 고무. 옆 창의 고무는 거울이 붙은 자리 위에서 기둥 뒤로 사라진다.
    const seal = (m: number, wide: (t: number) => number) =>
      bar(mesh, path.map((p, i) => vec(p).addScaledVector(aside, m * wide(i / (path.length - 1))).addScaledVector(eyes, -0.012).toArray() as unknown as Vec), (t) => 0.017 * wide(t), 0.006, RUBBER, { up, sides: 10, n: 4 });
    seal(-0.046 * way, () => 1);
    seal(0.046 * way, (t) => Math.min(1, Math.max(0.05, (t - 0.46) * 6)));
  }
}

/** 문과 그 뒤의 기둥. way는 왼쪽(1)인지 오른쪽(-1)인지 */
function door(mesh: MeshBuilder, way: 1 | -1): void {
  const y = way === 1 ? LEFT : RIGHT;
  const at = (x: number, inset: number, z: number): Vector3 => new Vector3(x, y - inset * way, z);
  // 문 위쪽의 부드러운 턱
  const sill = curve<Vec>([[1.14, y + 0.018 * way, -0.35], [0.8, y + 0.012 * way, -0.31], [0.3, y + 0.004 * way, -0.284], [-0.4, y, -0.27], [-1.2, y, -0.262]], 6);
  bar(mesh, sill, 0.038, 0.024, TOP, { sides: 16, n: 2.7 });
  bar(mesh, sill.map(([a, b, c]): Vec => [a, b + 0.022 * way, c + 0.023]), 0.006, 0.006, RUBBER, { sides: 6 });
  stitches(mesh, sill.slice(4, 20).map(([a, b, c]) => new Vector3(a, b - 0.0333 * way, c + 0.0137)), () => new Vector3(0, -0.7 * way, 0.7), THREAD);
  // 문 안쪽. 가운데가 살짝 나와 있다.
  const wall = curve<Pt>([[0.026, 0], [0.032, -0.05], [0.04, -0.12], [0.043, -0.21], [0.036, -0.3], [0.03, -0.45], [0.02, -0.72]], 3);
  net(mesh, sill.map(([x, , z]) => wall.map(([inset, down]) => at(x, inset, z - 0.01 + down))), LOWER, { to: HEART });
  // 팔걸이와 창문 단추, 손잡이, 소리 나오는 곳
  const rest = place([0.06, y - 0.062 * way, -0.47], [0, 0, 1], [1, 0, 0]);
  const on = (dx: number, dy: number, dz: number) => rest.clone().multiply(new Matrix4().makeTranslation(dx, dy, dz));
  pad(mesh, rest, roundRect(0.075, 0.5, 0.03), BOLSTER, { depth: 0.07, bevel: 0.014, dome: 0.004 });
  pad(mesh, on(0, 0.15, 0.004), roundRect(0.05, 0.15, 0.012), GLOSS, { depth: 0.006, bevel: 0.002 });
  for (const [dx, dy] of [[-0.011, 0.185], [0.011, 0.185], [-0.011, 0.14], [0.011, 0.14]]) pad(mesh, on(dx, dy, 0.008), roundRect(0.014, 0.026, 0.004), DARK, { depth: 0.006, bevel: 0.002, dome: 0.001 });
  bar(mesh, curve<Vec>([[0.52, y - 0.04 * way, -0.375], [0.47, y - 0.058 * way, -0.377], [0.4, y - 0.058 * way, -0.382], [0.35, y - 0.04 * way, -0.386]], 5), 0.007, 0.009, METAL, { sides: 10 });
  pad(mesh, place([0.62, y - 0.036 * way, -0.58], [0, -way, 0.1]), oval(0.15, 0.15, 2), DARK, { depth: 0.01, bevel: 0.004, dome: 0.004 });
  // 사이드미러가 붙은 앞쪽 세모 자리
  net(mesh, [[[1.14, -0.36], [0.98, -0.2]], [[0.86, -0.32], [0.845, -0.09]]].map((row) => row.map(([x, z]) => at(x, 0.004, z))), GLOSS, { to: HEART });
  // 앞문과 뒷문 사이 기둥, 뒤쪽 기둥
  const post = (a: Vec, b: Vec, wide: number) => bar(mesh, curve<Vec>([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.01 * way, (a[2] + b[2]) / 2], b], 5), wide, 0.03, LINER, { up: [0, way, 0.2], sides: 14, n: 3 });
  post([-0.45, y + 0.005 * way, -0.3], [-0.55, y - 0.075 * way, 0.45], 0.06);
  post([-1.42, y + 0.005 * way, -0.3], [-1.12, y - 0.1 * way, 0.45], 0.13);
  // 안전벨트
  bar(mesh, curve<Vec>([[-0.5, y - 0.11 * way, 0.3], [-0.43, y - 0.1 * way, -0.2], [-0.4, y - 0.08 * way, -0.8]], 5), 0.024, 0.0015, RUBBER, { up: [0, way, 0.1], sides: 8, n: 5 });
}

/** 지붕, 햇빛 가리개, 바닥과 앞뒤 벽 */
function roof(mesh: MeshBuilder): void {
  const lid = across(RIGHT + 0.03, LEFT - 0.03, 12).map((y) => across(0.36, -1.62, 12).map((x) => new Vector3(x, y, 0.478 - 0.03 * ((y - MIDDLE) / 0.87) ** 2 - 0.03 * ((x + 0.5) / 1.1) ** 2)));
  net(mesh, lid, LINER, { to: HEART });
  for (const [y, way] of [[LEFT, 1], [RIGHT, -1]] as const) {
    bar(mesh, curve<Vec>([[0.3, y - 0.06 * way, 0.45], [-0.4, y - 0.075 * way, 0.468], [-1.5, y - 0.1 * way, 0.43]], 5), 0.05, 0.03, LINER, { sides: 12, n: 2.6 });
  }
  bar(mesh, across(RIGHT + 0.03, LEFT - 0.03, 10).map((y): Vec => [0.325, y, 0.45 - 0.02 * ((y - MIDDLE) / 0.87) ** 2]), 0.045, 0.02, LINER, { sides: 12, n: 2.6 });
  for (const y of [0.02, -0.76]) pad(mesh, place([0.2, y, 0.415], [-0.2, 0, -1], [1, 0, 0]), roundRect(0.36, 0.15, 0.02), LINER, { depth: 0.014, bevel: 0.006 });
  const flat = (rows: Vec[][]) => net(mesh, rows.map((row) => row.map(vec)), RUBBER, { to: HEART });
  flat([[[1.2, LEFT, -1], [1.2, RIGHT, -1]], [[-1.65, LEFT, -1], [-1.65, RIGHT, -1]]]);
  flat([[[1.2, LEFT, -1], [1.2, LEFT, -0.39]], [[1.2, RIGHT, -1], [1.2, RIGHT, -0.39]]]);
  flat([[[-1.62, LEFT, -1], [-1.62, RIGHT, -1]], [[-1.62, LEFT, -0.1], [-1.62, RIGHT, -0.1]]]);
  // 가운데 받침대
  pad(mesh, place([0.1, MIDDLE, -0.56], [0, 0, 1], [1, 0, 0]), roundRect(0.2, 1.1, 0.04), DARK, { depth: 0.4, bevel: 0.02 });
}

function seats(mesh: MeshBuilder): void {
  // 옆자리: 방석, 등받이와 옆 날개, 머리 받침
  const y = MIDDLE * 2;
  pad(mesh, place([0.03, y, -0.62], [-0.12, 0, 1], [1, 0, 0]), oval(0.5, 0.52, 4, 36), SEAT, { depth: 0.14, bevel: 0.05, dome: 0.02 });
  const back = place([-0.3, y, -0.24], [1, 0, 0.27]);
  const lean = (x: number, up: number, out: number) => back.clone().multiply(new Matrix4().makeTranslation(x, up, out));
  pad(mesh, back, oval(0.46, 0.66, 4.5, 40, -0.16), SEAT, { depth: 0.12, bevel: 0.05, dome: 0.012 });
  for (const way of [1, -1]) pad(mesh, lean(0.2 * way, -0.04, 0.03), oval(0.095, 0.5, 3, 28), BOLSTER, { depth: 0.1, bevel: 0.035 });
  pad(mesh, lean(0, 0.415, 0.015), oval(0.27, 0.19, 3.6, 32), BOLSTER, { depth: 0.09, bevel: 0.04, dome: 0.01 });
  for (const way of [1, -1]) {
    const post = [lean(0.055 * way, 0.29, -0.03), lean(0.055 * way, 0.36, -0.03)].map((m) => new Vector3().setFromMatrixPosition(m).toArray() as Vec);
    bar(mesh, post, 0.006, 0.006, METAL, { up: [0, 1, 0], sides: 8 });
  }
  pad(mesh, place([-1.35, MIDDLE, -0.3], [1, 0, 0.25]), roundRect(1.4, 0.66, 0.1), SEAT, { depth: 0.12, bevel: 0.05, dome: 0.01 });
}

/** 룸미러의 껍데기와 앞유리에 붙은 받침 */
function roomMirror(mesh: MeshBuilder): void {
  const { at, w, h, round } = MIRRORS.room;
  const back = place(at, FACE).multiply(new Matrix4().makeTranslation(0, 0, -0.0012));
  pad(mesh, back, roundRect(w + 0.009, h + 0.009, round + 0.004, 8), GLOSS, { depth: 0.024, bevel: 0.006 });
  bar(mesh, curve<Vec>([[0.648, -0.332, 0.2], [0.655, -0.335, 0.25], [0.63, -0.338, 0.31], [0.6, -0.34, 0.37]], 5), 0.011, 0.009, DARK, { up: [0, 1, 0], sides: 12 });
  pad(mesh, place([0.62, -0.34, 0.315], [-0.75, 0, -0.66]), oval(0.1, 0.13, 3.4, 28, -0.3), DARK, { depth: 0.04, bevel: 0.012, dome: 0.006 });
}

/** 움직이지 않는 차 안쪽. 앞을 볼 때 보이는 것, 왼쪽 문, 오른쪽 문, 나머지로 나눈다. */
export function buildCabin(): BufferGeometry[] {
  const mesh = new MeshBuilder();
  const ends: number[] = [];
  const parts = [
    () => [dashboard, binnacle, tablet, roomMirror, pillars].forEach((make) => make(mesh)),
    () => door(mesh, 1),
    () => door(mesh, -1),
    () => [roof, seats].forEach((make) => make(mesh)),
  ];
  for (const make of parts) {
    make();
    ends.push(mesh.triangles);
  }
  return mesh.split(ends);
}
