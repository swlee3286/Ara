/**
 * 걷는 사람의 모양. 키 1.7m인 어른이 팔다리를 곧게 편 모습이고, 발밑이 원점, x가 앞, y가 왼쪽이다.
 *
 * 무늬 자리(uv)에는 움직이는 몸의 부분과 관절 아래쪽에 딸린 정도를 적는다. 셰이더(person-skin.ts)가 이것을 보고 팔다리를 돌린다.
 * 치마와 머리 모양, 가방은 모두 한 모양에 함께 담아 두고 사람마다 쓸 것만 그린다.
 */
import { Vector3, type BufferGeometry } from 'three';
import { MeshBuilder, rgb, WHITE, type Rgb } from '../map/mesh';
import { net, type Look } from '../ui/model';
import type { Grade } from './flock';

/** 모형의 키(m) */
export const TALL = 1.7;
/** 관절의 높이와, 몸 가운데에서 옆으로 나간 거리(m) */
export const JOINT = { ankle: 0.085, knee: 0.47, hip: 0.88, waist: 0.98, elbow: 1.12, shoulder: 1.385, neck: 1.475, legSide: 0.086, armSide: 0.166 } as const;

/** 움직이는 부분. cloth는 두 다리를 따라 흔들리는 치마 */
export const PART = { body: 0, head: 1, leftLeg: 2, rightLeg: 3, leftArm: 4, rightArm: 5, cloth: 6 } as const;
type Part = keyof typeof PART;

/** 칠의 종류. sleeve와 shin은 옷이 짧으면 살색이 된다. */
export const DYE = { skin: 0, hair: 1, top: 2, bottom: 3, shoes: 4, bag: 5, face: 6, sleeve: 7, shin: 8, own: 9 } as const;
/** 사람마다 있거나 없는 것. 번호는 셰이더에 넘기는 자릿수이다. */
export const WEAR = { always: 0, shortHair: 1, longHair: 2, bun: 3, cap: 4, skirt: 5, backpack: 6, shoulderBag: 7, handBag: 8, phone: 9 } as const;
type Wear = keyof typeof WEAR;
/** 칠의 번호에 이 값의 배수를 더해 있고 없음의 번호를 함께 적는다. */
export const DYES = 16;

const dyed = (dye: keyof typeof DYE, wear: Wear = 'always', color: Rgb = WHITE): Look => ({ color, finish: DYE[dye] + WEAR[wear] * DYES });

/** 몸을 자른 한 단면: 높이, 반쪽 폭, 반쪽 두께, 앞뒤와 옆으로 치우친 거리 */
type Slice = readonly [z: number, wide: number, deep: number, x?: number, y?: number];

/** 단면을 위에서 아래로 이은 몸의 한 부분. 관절의 정도는 높이로 정한다. ends면 위아래를 막는다. */
function limb(mesh: MeshBuilder, slices: readonly Slice[], sides: number, look: Look, part: Part, bend: (z: number) => number = () => 0, { n = 2.2, ends = true }: { n?: number; ends?: boolean } = {}): void {
  const pow = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / n);
  const ring = ([z, wide, deep, x = 0, y = 0]: Slice, scale = 1) =>
    Array.from({ length: sides }, (_, k) => {
      const a = ((k + 0.5) / sides) * Math.PI * 2;
      return new Vector3(x + pow(Math.cos(a)) * deep * scale, y + pow(Math.sin(a)) * wide * scale, z);
    });
  const rows = slices.map((slice) => ring(slice));
  if (ends) {
    rows.unshift(ring(slices[0], 0.02));
    rows.push(ring(slices[slices.length - 1], 0.02));
  }
  net(mesh, rows, look, { ring: true, uv: (i) => [PART[part], bend(rows[i][0].z)] });
}

const ease = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 무릎과 발목 아래로 갈수록 커지는 정도: 무릎 위 0, 정강이 1, 발 2 */
const legBend = (z: number): number => 1 - ease(JOINT.knee - 0.07, JOINT.knee + 0.07, z) + (z < JOINT.ankle + 0.02 ? 1 : 0);
const armBend = (z: number): number => 1 - ease(JOINT.elbow - 0.05, JOINT.elbow + 0.05, z);

function torso(mesh: MeshBuilder, sides: number, fine: boolean): void {
  // 허리 아래는 바지, 위는 윗옷. 윗옷이 조금 덮는다. 바지의 아래 끝은 허벅지 안에 숨는다.
  limb(mesh, [[1.0, 0.135, 0.1], [0.92, 0.152, 0.112], [0.85, 0.15, 0.1, -0.008], [0.8, 0.09, 0.055, -0.01]], sides, dyed('bottom'), 'body');
  const shirt: Slice[] = [
    [1.466, 0.052, 0.054, -0.014],
    [1.453, 0.082, 0.068, -0.014],
    [1.435, 0.122, 0.08, -0.012],
    [1.395, 0.152, 0.098, -0.008],
    [1.3, 0.16, 0.122, 0.003],
    [1.18, 0.146, 0.113, 0.006],
    [1.07, 0.139, 0.107, 0.006],
    [0.96, 0.155, 0.12, 0.002],
    [0.895, 0.161, 0.125, 0],
  ];
  limb(mesh, fine ? shirt : shirt.filter((_, i) => i % 2 === 0 || i === 3), sides, dyed('top'), 'body', undefined, { n: 2.4 });
  limb(mesh, [[1.535, 0.05, 0.052, 0.004], [1.44, 0.054, 0.056, -0.012]], Math.max(6, sides - 4), dyed('skin'), 'body', undefined, { ends: false });
}

/** 얼굴과 머리의 단면. 턱은 앞으로 조금 나온다. */
const HEAD: readonly Slice[] = [
  [1.705, 0.03, 0.035, -0.006],
  [1.695, 0.052, 0.062, -0.005],
  [1.672, 0.069, 0.084, -0.003],
  [1.635, 0.077, 0.097, 0],
  [1.595, 0.077, 0.099, 0.001],
  [1.56, 0.072, 0.095, 0.004],
  [1.53, 0.063, 0.085, 0.01],
  [1.505, 0.049, 0.067, 0.019],
  [1.49, 0.03, 0.042, 0.03],
];

/** 머리카락 한 겹. 이마(front), 귀 위(side), 뒤(back)에서 끝나는 높이가 다르고, 아래로 갈수록 flare만큼 벌어진다. */
function hair(mesh: MeshBuilder, sides: number, rows: number, wear: Wear, [front, side, back]: readonly [number, number, number], thick: number, dye: keyof typeof DYE = 'hair', flare = 0): void {
  const at = (z: number): Slice => {
    const i = Math.max(1, HEAD.findIndex(([h]) => h <= z));
    const [p, q] = z < 1.56 ? [HEAD[5], HEAD[5]] : [HEAD[i - 1], HEAD[i]];
    const t = p === q ? 0 : (z - p[0]) / (q[0] - p[0]);
    return [z, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, (p[3] ?? 0) * (1 - t) + (q[3] ?? 0) * t];
  };
  const top = 1.705 + thick;
  // 줄이 적으면 첫 줄을 위로 올려야 정수리가 뾰족해지지 않는다.
  const bow = rows < 3 ? 2.6 : 1.25;
  const grid = Array.from({ length: rows + 1 }, (_, i) =>
    Array.from({ length: sides }, (_, k) => {
      const a = ((k + 0.5) / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      // 앞은 이마에서, 귀를 지나면서 뒤로 갈수록 길어진다.
      const end = c > 0.25 ? front + (side - front) * ease(0.85, 0.3, c) : side + (back - side) * ease(0.25, -0.45, c);
      const t = i / rows;
      const z = i ? top - (top - end) * t ** bow : top;
      const [, wide, deep, x = 0] = at(Math.min(1.7, z));
      const grow = thick * Math.min(1, t * 3) + flare * ease(1.6, 1.4, z);
      const squeeze = i ? 1 : 0.05;
      return new Vector3(x + c * (deep + grow) * squeeze, s * (wide + grow) * squeeze, z);
    }),
  );
  net(mesh, grid, dyed(dye, wear), { ring: true, uv: () => [PART.head, 0] });
}

function head(mesh: MeshBuilder, sides: number, fine: boolean): void {
  limb(mesh, fine ? HEAD : HEAD.filter((_, i) => i % 2 === 1 || i === 8), sides, dyed('face'), 'head');
  const rows = fine ? 7 : 4;
  // 거친 모양은 머리가 모나서 머리카락을 조금 더 띄워야 살이 비치지 않는다.
  const more = fine ? 0 : 0.008;
  hair(mesh, sides, rows, 'shortHair', [1.662, 1.61, 1.535], 0.012 + more);
  hair(mesh, sides, rows + 1, 'longHair', [1.65, 1.5, 1.36], 0.015 + more, 'hair', 0.02);
  hair(mesh, sides, rows, 'bun', [1.665, 1.6, 1.54], 0.008 + more);
  limb(mesh, [[1.72, 0.02, 0.02, -0.1], [1.705, 0.045, 0.042, -0.1], [1.67, 0.05, 0.045, -0.105], [1.635, 0.03, 0.03, -0.1]], fine ? 10 : 5, dyed('hair', 'bun'), 'head');
  hair(mesh, sides, fine ? 5 : 3, 'cap', [1.655, 1.635, 1.62], 0.018 + more * 1.5, 'bag');
  // 모자의 챙
  limb(mesh, [[1.665, 0.066, 0.06, 0.115], [1.655, 0.07, 0.066, 0.118]], fine ? 12 : 6, dyed('bag', 'cap'), 'head');
  if (!fine) return;
  for (const way of [1, -1]) limb(mesh, [[1.618, 0.006, 0.012, -0.004, way * 0.079], [1.605, 0.01, 0.018, -0.006, way * 0.082], [1.575, 0.007, 0.012, -0.002, way * 0.077]], 6, dyed('skin'), 'head');
  limb(mesh, [[1.6, 0.007, 0.006, 0.098], [1.575, 0.011, 0.014, 0.103], [1.562, 0.014, 0.012, 0.101], [1.555, 0.008, 0.005, 0.096]], 6, dyed('skin'), 'head');
}

function legs(mesh: MeshBuilder, sides: number, fine: boolean): void {
  for (const [part, way] of [['leftLeg', 1], ['rightLeg', -1]] as const) {
    const y = way * JOINT.legSide;
    const thigh: Slice[] = [[0.95, 0.066, 0.092, 0, y * 0.9], [0.84, 0.084, 0.104, -0.002, y], [0.7, 0.078, 0.09, 0.004, y], [0.56, 0.066, 0.075, 0.006, y], [0.49, 0.06, 0.068, 0.006, y]];
    const shin: Slice[] = [[0.5, 0.06, 0.068, 0.006, y], [0.44, 0.058, 0.064, 0.002, y], [0.34, 0.058, 0.065, -0.008, y], [0.2, 0.05, 0.056, -0.008, y], [0.1, 0.048, 0.056, -0.006, y]];
    limb(mesh, fine ? thigh : [thigh[0], thigh[2], thigh[4]], sides, dyed('bottom'), part, legBend, { ends: false });
    limb(mesh, fine ? shin : [shin[0], shin[2], shin[4]], sides, dyed('shin'), part, legBend, { ends: false });
    const shoe: Slice[] = [[0.115, 0.04, 0.048, -0.008, y], [0.085, 0.043, 0.075, 0.018, y], [0.055, 0.047, 0.118, 0.052, y], [0.02, 0.049, 0.13, 0.058, y], [0, 0.046, 0.126, 0.056, y]];
    limb(mesh, fine ? shoe : [shoe[0], shoe[2], shoe[4]], fine ? 12 : 6, dyed('shoes'), part, () => 2, { n: 2.6 });
  }
}

function arms(mesh: MeshBuilder, sides: number, fine: boolean): void {
  for (const [part, way] of [['leftArm', 1], ['rightArm', -1]] as const) {
    const at = (out: number) => way * (JOINT.armSide + out);
    const upper: Slice[] = [[1.428, 0.034, 0.044, -0.01, at(-0.042)], [1.408, 0.052, 0.062, -0.007, at(-0.02)], [1.36, 0.054, 0.065, -0.002, at(-0.002)], [1.25, 0.046, 0.053, 0, at(0.014)], [1.14, 0.043, 0.047, 0, at(0.024)]];
    const lower: Slice[] = [[1.145, 0.041, 0.045, 0, at(0.024)], [1.07, 0.038, 0.043, 0.004, at(0.03)], [0.97, 0.032, 0.036, 0.006, at(0.037)], [0.88, 0.026, 0.029, 0.008, at(0.042)]];
    const hand: Slice[] = [[0.89, 0.02, 0.026, 0.008, at(0.042)], [0.845, 0.021, 0.037, 0.012, at(0.043)], [0.79, 0.019, 0.035, 0.016, at(0.04)], [0.735, 0.011, 0.021, 0.02, at(0.034)]];
    limb(mesh, fine ? upper : [upper[0], upper[2], upper[4]], sides, dyed('top'), part, armBend);
    limb(mesh, fine ? lower : [lower[0], lower[3]], sides, dyed('sleeve'), part, armBend, { ends: false });
    limb(mesh, fine ? hand : [hand[0], hand[1], hand[3]], fine ? 8 : 4, dyed('skin'), part, () => 1);
  }
}

/** 네모난 가방처럼 모서리가 둥근 덩어리 */
const lump = (mesh: MeshBuilder, [z0, z1]: readonly number[], wide: number, deep: number, x: number, y: number, look: Look, part: Part, bend = 0, sides = 12): void =>
  limb(mesh, [[z1, wide * 0.8, deep * 0.7, x, y], [z1 - (z1 - z0) * 0.12, wide, deep, x, y], [z0 + (z1 - z0) * 0.1, wide, deep, x, y], [z0, wide * 0.88, deep * 0.85, x, y]], sides, look, part, () => bend, { n: 5 });

function belongings(mesh: MeshBuilder, sides: number, fine: boolean): void {
  const s = fine ? 12 : 6;
  // 치마: 허리에서 무릎까지 벌어지고 두 다리를 따라 흔들린다.
  const skirt: Slice[] = [[1.0, 0.142, 0.103], [0.92, 0.17, 0.125], [0.8, 0.19, 0.145], [0.66, 0.205, 0.16], [0.52, 0.215, 0.17]];
  limb(mesh, fine ? skirt : [skirt[0], skirt[2], skirt[4]], sides, dyed('bottom', 'skirt'), 'cloth', (z) => ease(1.0, 0.5, z), { ends: false });
  lump(mesh, [1.0, 1.4], 0.135, 0.075, -0.175, 0, dyed('bag', 'backpack'), 'body', 0, s);
  lump(mesh, [1.02, 1.18], 0.105, 0.03, -0.255, 0, dyed('bag', 'backpack', [0.7, 0.7, 0.7]), 'body', 0, s);
  lump(mesh, [0.86, 1.08], 0.035, 0.12, 0, -0.225, dyed('bag', 'shoulderBag'), 'body', 0, s);
  lump(mesh, [0.4, 0.72], 0.05, 0.13, 0.02, JOINT.armSide + 0.045, dyed('bag', 'handBag'), 'leftArm', 1, s);
  lump(mesh, [0.765, 0.9], 0.036, 0.005, 0.052, -JOINT.armSide - 0.042, dyed('own', 'phone', rgb('#16181b')), 'rightArm', 1, 6);
  if (!fine) return;
  // 어깨끈
  for (const way of [1, -1]) {
    limb(mesh, [[1.462, 0.017, 0.022, 0.01, way * 0.088], [1.415, 0.018, 0.018, 0.078, way * 0.092], [1.36, 0.018, 0.014, 0.098, way * 0.096], [1.24, 0.018, 0.012, 0.112, way * 0.098], [1.1, 0.016, 0.03, 0.085, way * 0.125]], 6, dyed('bag', 'backpack', [0.6, 0.6, 0.6]), 'body');
  }
  limb(mesh, [[1.462, 0.012, 0.03, 0, 0.085], [1.38, 0.012, 0.014, 0.1, 0.04], [1.28, 0.012, 0.012, 0.122, -0.03], [1.16, 0.012, 0.014, 0.112, -0.105], [1.06, 0.012, 0.03, 0.07, -0.175]], 6, dyed('bag', 'shoulderBag', [0.6, 0.6, 0.6]), 'body');
}

/** 멀리서 볼 단순한 모양. 관절과 칠은 고운 모양과 같고 면이 훨씬 적다. */
function figure(mesh: MeshBuilder): void {
  const open = { ends: false };
  const plain = (slices: readonly Slice[], sides: number, look: Look, part: Part, bend?: (z: number) => number) => limb(mesh, slices, sides, look, part, bend, open);
  plain([[1.0, 0.135, 0.1], [0.82, 0.13, 0.085]], 5, dyed('bottom'), 'body');
  plain([[1.47, 0.04, 0.04, -0.012], [1.425, 0.135, 0.085, -0.01], [1.2, 0.148, 0.116, 0.005], [0.895, 0.161, 0.125]], 6, dyed('top'), 'body');
  plain([[1.66, 0.064, 0.082], [1.56, 0.074, 0.097, 0.004], [1.485, 0.038, 0.052, 0.02]], 6, dyed('face'), 'head');
  hair(mesh, 6, 2, 'always', [1.655, 1.6, 1.53], 0.022);
  hair(mesh, 6, 2, 'longHair', [1.65, 1.5, 1.36], 0.028, 'hair', 0.02);
  hair(mesh, 6, 2, 'cap', [1.65, 1.635, 1.62], 0.036, 'bag');
  plain([[1.666, 0.01, 0.01, 0.1], [1.655, 0.075, 0.075, 0.118]], 4, dyed('bag', 'cap'), 'head');
  for (const [leg, arm, way] of [['leftLeg', 'leftArm', 1], ['rightLeg', 'rightArm', -1]] as const) {
    const y = way * JOINT.legSide;
    plain([[0.95, 0.07, 0.092, 0, y * 0.9], [0.7, 0.078, 0.09, 0.004, y], [0.47, 0.059, 0.066, 0.004, y]], 4, dyed('bottom'), leg, legBend);
    plain([[0.49, 0.059, 0.066, 0.004, y], [0.1, 0.047, 0.055, -0.006, y]], 4, dyed('shin'), leg, legBend);
    plain([[0.115, 0.04, 0.05, -0.008, y], [0, 0.049, 0.13, 0.057, y]], 4, dyed('shoes'), leg, () => 2);
    const at = (out: number) => way * (JOINT.armSide + out);
    plain([[1.42, 0.034, 0.045, -0.009, at(-0.035)], [1.36, 0.052, 0.062, -0.002, at(-0.002)], [1.13, 0.043, 0.047, 0, at(0.024)]], 4, dyed('top'), arm, armBend);
    plain([[1.14, 0.041, 0.045, 0, at(0.024)], [0.86, 0.026, 0.03, 0.008, at(0.042)]], 4, dyed('sleeve'), arm, armBend);
    plain([[0.88, 0.021, 0.032, 0.008, at(0.042)], [0.735, 0.013, 0.026, 0.02, at(0.036)]], 4, dyed('skin'), arm, () => 1);
  }
  plain([[1.0, 0.142, 0.103], [0.52, 0.215, 0.17]], 6, dyed('bottom', 'skirt'), 'cloth', (z) => ease(1.0, 0.5, z));
  plain([[1.41, 0.06, 0.03, -0.175], [1.37, 0.135, 0.075, -0.175], [1.0, 0.12, 0.068, -0.175]], 4, dyed('bag', 'backpack'), 'body');
  plain([[1.08, 0.03, 0.1, 0, -0.225], [0.86, 0.034, 0.12, 0, -0.225]], 4, dyed('bag', 'shoulderBag'), 'body');
  plain([[0.72, 0.03, 0.09, 0.02, JOINT.armSide + 0.045], [0.4, 0.05, 0.13, 0.02, JOINT.armSide + 0.045]], 4, dyed('bag', 'handBag'), 'leftArm', () => 1);
}

export function personShape(grade: Grade): BufferGeometry {
  const mesh = new MeshBuilder();
  if (grade === 'far') {
    figure(mesh);
    return mesh.build();
  }
  const fine = grade === 'fine';
  const sides = fine ? 14 : 6;
  torso(mesh, sides, fine);
  head(mesh, sides, fine);
  legs(mesh, fine ? 10 : 5, fine);
  arms(mesh, fine ? 8 : 4, fine);
  belongings(mesh, sides, fine);
  return mesh.build();
}
