/** 차의 바깥쪽 모양: 앞유리 너머의 보닛, 사이드미러 껍데기, 거울에 비치는 차 옆면과 뒷자리 */
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { BODY } from '../car/car';
import { MeshBuilder, rgb } from '../map/mesh';
import type { Pt } from '../map/types';
import { bar, curve, net, oval, pad, place, rim, roundRect, type Look, type Vec } from './model';
import { EYE, FACE, MIRRORS } from './shell';

const PAINT: Look = { color: rgb('#79838e'), finish: 'paint' };
const GLASS: Look = { color: rgb('#14181c'), finish: 'gloss' };
const BLACK: Look = { color: rgb('#15171a'), finish: 'soft' };
const HANDLE: Look = { color: rgb('#c9cfd5'), finish: 'metal' };
const LINER: Look = { color: rgb('#5c5952'), finish: 'cloth' };
const SEAT: Look = { color: rgb('#3a3d42'), finish: 'cloth' };

const steps = (from: number, to: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 보닛 겉면의 한 점. u는 뒤(0)에서 앞(1), v는 가운데(0)에서 양옆(±1) */
function onHood(u: number, v: number): Vector3 {
  const side = Math.abs(v);
  const crown = 0.011 * (1 - smooth(0.5, 0.66, side)) * smooth(0, 0.25, u);
  const fall = 0.02 * u + 0.115 * u ** 3 + 0.075 * side ** 3 + 0.32 * Math.max(0, side - 0.93) ** 1.6;
  return new Vector3(1.16 + u * (1.34 - 0.12 * side ** 3), -0.37 + v * (0.86 - 0.06 * u * u), -0.386 + crown - fall);
}

function hood(mesh: MeshBuilder): void {
  const sheet = (from: number, to: number, n: number) => net(mesh, steps(0, 1.06, 26).map((u) => steps(from, to, n).map((v) => onHood(u, v))), PAINT, { to: new Vector3(1.6, -0.37, 3) });
  sheet(-0.895, 0.895, 40);
  // 보닛과 앞바퀴 덮개 사이의 틈
  for (const way of [1, -1]) {
    sheet(0.905 * way, 1.2 * way, 8);
    bar(mesh, steps(0, 1, 16).map((u) => onHood(u, 0.9 * way).add(new Vector3(0, 0, -0.0035)).toArray() as Vec), 0.006, 0.003, BLACK, { sides: 6 });
    // 물 뿌리는 구멍
    pad(mesh, place(onHood(0.12, 0.34 * way).add(new Vector3(0, 0, 0.008)), [-0.2, 0, 1], [1, 0, 0]), oval(0.026, 0.034, 2.4, 16), BLACK, { depth: 0.012, bevel: 0.004 });
  }
}

/** 앞유리 아래에 누워 있는 와이퍼 */
function wipers(mesh: MeshBuilder): void {
  for (const [from, to] of [[0.36, -0.24], [-0.3, -0.92]]) {
    const at = (t: number, up: number): Vec => [1.178 - 0.05 * t, from + (to - from) * t, -0.337 + 0.026 * t + up];
    bar(mesh, steps(0, 1, 8).map((t) => at(t, 0)), 0.006, 0.0045, BLACK, { sides: 6 });
    bar(mesh, steps(0.1, 0.96, 6).map((t) => at(t, 0.008)), (t) => 0.007 - 0.003 * t, 0.004, BLACK, { sides: 6 });
  }
}

/** 사이드미러 껍데기와 문에 붙은 다리. 유리는 얇은 검은 테 안쪽에 조금 들어가 있고, 등은 차와 같은 색으로 둥글게 좁아진다. */
function doorMirror(mesh: MeshBuilder, name: 'left' | 'right'): void {
  const { at, w, h, round } = MIRRORS[name];
  const face = place(at, FACE);
  const edge = roundRect(w, h, round, 8);
  rim(mesh, face, [[edge(-0.0074), -0.014], [edge(-0.0074), 0.004], [edge(-0.0066), 0.0084], [edge(-0.0045), 0.0104], [edge(-0.0024), 0.0098], [edge(-0.0012), 0.007], [edge(-0.0002), 0]], BLACK);
  const back = ([inset, z]: readonly [number, number]): [Pt[], number] => [edge(inset).map(([x, y]): Pt => [x, y + z * 0.12]), z];
  rim(mesh, face, [...[[0.05, -0.108], [0.034, -0.1], [0.016, -0.082], [0.004, -0.056], [-0.0045, -0.03], [-0.0078, -0.0145]].map((p) => back(p as [number, number]))], PAINT);
  pad(mesh, face.clone().multiply(new Matrix4().makeTranslation(0, -0.013, -0.1078)).multiply(new Matrix4().makeRotationY(Math.PI)), (inset) => edge(0.05 + inset), PAINT, { depth: 0.001, bevel: 0.0005 });
  const foot: Vec[] = name === 'left' ? [[0.905, 0.578, -0.2], [0.9, 0.55, -0.248], [0.915, 0.512, -0.318]] : [[1.17, -0.985, -0.262], [1.13, -1.085, -0.318], [1.07, -1.225, -0.372]];
  bar(mesh, curve(foot, 6), (t) => 0.036 - 0.008 * Math.sin(t * Math.PI), 0.0145, BLACK, { sides: 14, n: 2.8 });
}

/** 운전석에서 내다보이는 차의 바깥쪽 */
export function buildBody(): BufferGeometry {
  const mesh = new MeshBuilder();
  hood(mesh);
  wipers(mesh);
  doorMirror(mesh, 'left');
  doorMirror(mesh, 'right');
  return mesh.build();
}

/** 뒷바퀴 축 바닥을 기준으로 만든 모양을 운전자 눈을 기준으로 옮긴다. */
const fromEye = (shape: BufferGeometry): BufferGeometry => shape.translate(-EYE.x, -EYE.y, -EYE.z);

/** 사이드미러에 비치는 차 옆면 */
export function buildFlanks(): BufferGeometry {
  const mesh = new MeshBuilder();
  const { back, side } = BODY;
  const profile = curve<Pt>([[side - 0.07, 0.2], [side - 0.03, 0.32], [side - 0.008, 0.5], [side - 0.004, 0.68], [side - 0.012, 0.77], [side, 0.81], [side - 0.02, 0.87], [side - 0.055, 0.94]], 4);
  const waist = (x: number) => -0.07 * smooth(-0.1, -back, x) - 0.02 * smooth(1.2, 2.2, x);
  for (const way of [1, -1]) {
    const out = new Vector3(0.5, 9 * way, 1.2);
    const skin = (from: number, to: number, line: readonly Pt[], look: Look) =>
      net(mesh, steps(from, to, 22).map((x) => line.map(([y, z]) => new Vector3(x, (y + waist(x)) * way, z))), look, { to: out });
    skin(2.15, -back, profile, PAINT);
    skin(2.0, -0.75, [[side - 0.058, 0.94], [side - 0.07, 0.955]], BLACK);
    skin(2.0, -0.62, curve<Pt>([[side - 0.075, 0.95], [side - 0.15, 1.15], [side - 0.26, 1.35]], 4), GLASS);
    skin(2.0, -0.9, curve<Pt>([[side - 0.255, 1.345], [side - 0.29, 1.4], [side - 0.4, 1.45]], 3), PAINT);
    const upright = (x: number, lean: number, wide: number, look: Look) =>
      bar(mesh, steps(0, 1, 5).map((t): Vec => [x - lean * t, (side - 0.071 - 0.185 * t - 0.02 * Math.sin(t * Math.PI)) * way, 0.95 + 0.4 * t]), wide, 0.006, look, { up: [0, way, 0.3], sides: 8, n: 4 });
    upright(0.78, 0.06, 0.05, BLACK);
    upright(-0.62, 0.22, 0.09, PAINT);
    // 문틈과 손잡이
    for (const x of [1.98, 0.76, -0.36]) bar(mesh, profile.map(([y, z]): Vec => [x, (y + waist(x) + 0.0005) * way, z]), 0.0035, 0.002, BLACK, { up: [0, way, 0], sides: 5 });
    for (const x of [0.92, -0.2]) bar(mesh, curve<Vec>([[x + 0.09, (side - 0.004) * way, 0.795], [x + 0.06, (side + 0.022) * way, 0.8], [x - 0.06, (side + 0.022) * way, 0.8], [x - 0.09, (side - 0.004) * way, 0.795]], 5), 0.009, 0.014, HANDLE, { sides: 10 });
    // 뒷바퀴와 바퀴 덮개의 테
    const wheel = place([0, (side - 0.055) * way, 0.325], [0, way, 0]);
    pad(mesh, wheel, oval(0.65, 0.65, 2, 40), BLACK, { depth: 0.2, bevel: 0.03 });
    pad(mesh, wheel.clone().multiply(new Matrix4().makeTranslation(0, 0, 0.004)), oval(0.43, 0.43, 2, 36), HANDLE, { depth: 0.01, bevel: 0.006, dome: -0.03 });
    bar(mesh, steps(-0.1, Math.PI + 0.1, 22).map((a): Vec => [Math.cos(a) * 0.36, (side - 0.012) * way, 0.33 + Math.sin(a) * 0.36]), 0.02, 0.014, BLACK, { up: [0, way, 0], sides: 8 });
  }
  return fromEye(mesh.build());
}

/** 룸미러에 비치는 뒷유리 테두리와 뒷자리 머리 받침 */
export function buildRear(): BufferGeometry {
  const mesh = new MeshBuilder();
  const at = place([-0.72, 0, 1.225], [1, 0, 0.35]);
  const hole = roundRect(1.6, 0.43, 0.1, 8);
  rim(mesh, at, [[roundRect(3.4, 2.4, 0.1, 8)(0), 0.1], [hole(-0.05), 0.02], [hole(-0.004), 0]], LINER);
  rim(mesh, at, [[hole(-0.004), 0], [hole(0.022), -0.012]], BLACK);
  for (const y of [-0.4, 0.4]) {
    pad(mesh, place([-0.36, y, 0.99], [1, 0, 0.2]), oval(0.3, 0.2, 3.4, 30), SEAT, { depth: 0.1, bevel: 0.04, dome: 0.01 });
    pad(mesh, place([-0.3, y, 0.58], [1, 0, 0.2]), roundRect(0.72, 0.7, 0.1), SEAT, { depth: 0.12, bevel: 0.05 });
  }
  return fromEye(mesh.build());
}
