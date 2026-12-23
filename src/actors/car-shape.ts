/** 다른 차의 모양: 경차, 승용차, SUV, 승합차, 1톤 트럭, 버스. 뒷바퀴 축 바닥이 원점이고 x는 앞, y는 왼쪽, z는 위 */
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { MeshBuilder, rgb, WHITE, type Rgb } from '../map/mesh';
import { MAKES, type Make } from '../traffic/makes';
import { bar, curve, oval, pad, place, roundRect, type Look, type Vec } from '../ui/model';
import type { Grade } from './flock';
import { line, on, shell, type Patch, type Ring } from './shell';

/**
 * 겉면의 종류. 셰이더(car-skin.ts)가 이 번호를 보고 칠한다.
 * paint: 차마다 다른 색, head: 전조등, tail: 후미등, turn: 방향지시등, plate: 번호판, sign: 택시등과 버스 행선판, brake: 뒷유리 위 제동등
 */
export const COAT = { paint: 0, glass: 1, plastic: 2, chrome: 3, tyre: 4, rim: 5, head: 6, tail: 7, turn: 8, plate: 9, sign: 10, brake: 11, grille: 12, solid: 13 } as const;

const look = (finish: number, color: Rgb = WHITE): Look => ({ finish, color });
const PAINT = look(COAT.paint);
const GLASS = look(COAT.glass, rgb('#1c2226'));
const PLASTIC = look(COAT.plastic, rgb('#24272a'));
/** 공기가 드는 검은 살. 위의 것은 둘레에 은빛 테가 있다. */
const GRILLE = look(COAT.grille, rgb('#d5d9dc'));
const INTAKE = look(COAT.grille, rgb('#1b1d20'));
const CHROME = look(COAT.chrome, rgb('#d5d9dc'));
const HEAD = look(COAT.head);
const TAIL = look(COAT.tail);
const TURN = look(COAT.turn);
const BRAKE = look(COAT.brake);
const PLATE = look(COAT.plate);
const SIGN = look(COAT.sign);
const TYRE = look(COAT.tyre, rgb('#26272a'));
const RIM = look(COAT.rim, rgb('#b9bec4'));
const STEEL = look(COAT.solid, rgb('#5b6066'));

export type Shape = Exclude<Make, 'taxi'>;
/** 택시는 승용차에 지붕등만 얹은 것이다. */
export const shapeOf = (make: Make): Shape => (make === 'taxi' ? 'sedan' : make);

/** 무늬 자리(uv)의 y에 이 값을 더해 둔 것은 딸린 것이 있는 차에만 그린다: 택시의 지붕등, 트럭에 실은 짐 */
export const EXTRA = 9;

/** 문과 문 사이의 틈이 있는 자리의 x 셋과, 바퀴 덮개에 검은 테를 두르는지(2면 두름, 0이면 틈도 없음) */
export const DOORS: Record<Shape, readonly [number, number, number, number]> = {
  mini: [1.79, 0.79, -0.04, 1],
  sedan: [2.04, 0.88, 0.06, 1],
  suv: [1.97, 0.9, 0.06, 2],
  van: [2.46, 1.24, 0.3, 1],
  truck: [3.3, 2.2, 2.2, 1],
  bus: [0, 0, 0, 0],
};

const steps = (from: number, to: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 앞뒤 모서리로 갈수록 촘촘한 눈금 */
const FINE = [0, 0.12, 0.24, 0.36, 0.47, 0.57, 0.66, 0.74, 0.81, 0.87, 0.92, 0.955, 0.98, 1];
const ROUGH = [0, 0.4, 0.75, 0.93, 1];
const around = (fine: boolean, middle: number): number[] => {
  const ends = fine ? FINE : ROUGH;
  return [...ends, ...steps(1, 2, middle).slice(1), ...ends.map((f) => 3 - f).reverse().slice(1)];
};
/** 멀리서 볼 모양의 눈금. 덧칠하는 구역의 끝도 가장 가까운 눈금에 맞춰 면이 늘지 않게 한다. */
const FAR = [0, 0.55, 0.95, 1.05, 1.95, 2.1, 2.5, 3];
const snapped = (patches: readonly Patch[]): Patch[] => {
  const near = (v: number) => FAR.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  return patches
    .filter(({ side }) => !side)
    .map((patch): Patch => ({ ...patch, t: [near(patch.t[0]), near(patch.t[1])], h: [Math.round(patch.h[0] - 0.01), Math.round(patch.h[1])] }))
    .filter(({ t, h }) => t[0] < t[1] && h[0] < h[1]);
};

interface Design {
  /** 바닥 쪽부터 어깨선까지, 어깨선에서 유리 아래까지의 둘레 */
  body: Ring[];
  /** 유리의 아래와 위 */
  glass: [Ring, Ring];
  /** 지붕의 높이 */
  roof: (x: number, y: number) => number;
  /** 유리창이 바깥으로 볼록한 정도 */
  swell: number;
  /** 창문: t의 범위와 겉면 */
  windows: [number, number, Look][];
  /** 옆 유리가 있는 높이. 유리 아래에서 위까지를 0~1로 본다. */
  sash?: readonly [number, number];
  /** 덧칠하는 구역. 높이는 body의 차례로 재고, 마지막 둘레보다 1 높은 곳이 유리의 아래, 2 높은 곳이 유리의 위이다. */
  patches: Patch[];
  /** 보닛과 트렁크의 둥근 정도 */
  dome: number;
}

/** 승용차처럼 보닛, 유리, 지붕으로 된 차체 */
function coach(mesh: MeshBuilder, { body, glass, roof, swell, windows, sash = [0.03, 0.965], patches, dome }: Design, grade: Grade): void {
  const [fine, far] = [grade === 'fine', grade === 'far'];
  const last = body.length - 1;
  const ts = far ? FAR : around(fine, fine ? 14 : 3);
  const whole: Patch = { t: [0, 3], h: [0, last + 2], look: PAINT };
  const list = [
    whole,
    ...windows.map(([from, to, what]): Patch => ({ t: [from, to], h: (from < 0.9 || from > 1.99 ? [0, sash[1] < 0.9 ? sash[1] : 1] : sash).map((h) => last + 1 + h) as [number, number], look: what })),
    ...patches,
  ];
  const all = far ? snapped(list) : list;
  /** 높이가 low와 high 사이인 겉면을 만든다. */
  const layer = (at: (t: number, h: number) => Vector3, low: number, high: number, n: number) =>
    shell(mesh, (t, h) => at(t, h - low), ts, steps(low, high, n), all.filter(({ h }) => h[0] < high && h[1] > low));
  // 아래쪽 몸통: 둘레와 둘레 사이를 부드럽게 잇는다.
  layer((t, h) => {
    const i = Math.min(last - 1, Math.floor(h));
    const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map((k) => on(body[Math.min(last, Math.max(0, k))], t));
    const u = h - i;
    const spline = (k: 'x' | 'y' | 'z') => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3);
    return new Vector3(spline('x'), spline('y'), spline('z'));
  }, 0, last, fine ? last * 3 : last);
  // 보닛과 어깨, 트렁크
  layer((t, s) => {
    const [p, q] = [on(body[last], t), on(glass[0], t)];
    return p.clone().lerp(q, s).setZ(mix(p.z, q.z, 1 - (1 - s) ** dome));
  }, last, last + 1, fine ? 8 : far ? 1 : 2);
  // 유리
  layer((t, s) => {
    const v = on(glass[0], t).lerp(on(glass[1], t), s);
    const bulge = swell * Math.sin(s * Math.PI);
    const out = new Vector3(t < 1 ? 1 - t * t : t > 2 ? -(1 - (3 - t) ** 2) : 0, t < 1 ? t * t : t > 2 ? (3 - t) ** 2 : 1, 0).normalize();
    return v.addScaledVector(out, bulge).setZ(v.z + (t < 1 || t > 2 ? bulge * 0.8 : 0));
  }, last + 1, last + 2, fine ? 6 : 1);
  // 지붕: 유리 위 끝에서 가운데로 모인다.
  const [front, rear] = [on(glass[1], 0).x, on(glass[1], 3).x];
  const cap = (t: number, k: number): Vector3 => {
    const edge = on(glass[1], t);
    const middle = Math.min(front - 0.3, Math.max(rear + 0.3, edge.x));
    const [x, y] = [mix(edge.x, middle, k), edge.y * (1 - k)];
    return new Vector3(x, y, roof(x, y));
  };
  shell(mesh, cap, ts, fine ? [0, 0.02, 0.05, 0.1, 0.2, 0.36, 0.6, 0.85, 1] : far ? [0, 1] : [0, 0.12, 0.5, 1], [whole]);
}

/** 바퀴 하나. 바깥쪽 면이 y = side에 온다. 무늬 자리의 x에는 바퀴를 돌릴 세로축의 y를 적어 둔다. */
function wheel(mesh: MeshBuilder, x: number, side: number, r: number, wide: number, grade: Grade): void {
  const [fine, far] = [grade === 'fine', grade === 'far'];
  const way = Math.sign(side);
  const sides = fine ? 28 : far ? 8 : 12;
  const pivot = side - (way * wide) / 2;
  const [tyre, rim] = [TYRE, RIM].map((l) => l.finish as number);
  /** 바깥으로 dy만큼 나온 자리의 고리 */
  const ring = (radius: number, dy: number, n: readonly [out: number, axial: number], what: Look, layer: number) =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      return mesh.vertex([x + c * radius, side + way * dy, r + s * radius], [c * n[0], way * n[1], s * n[0]], pivot, 0, what.color, layer);
    });
  const join = (a: number[], b: number[]) =>
    a.forEach((p, i) => {
      const j = (i + 1) % sides;
      if (way > 0) {
        mesh.triangle(p, b[i], b[j]);
        mesh.triangle(p, b[j], a[j]);
      } else {
        mesh.triangle(p, b[j], b[i]);
        mesh.triangle(p, a[j], b[j]);
      }
    });
  const inner = r * 0.69;
  const rows = fine
    ? [ring(r, -wide + 0.01, [1, 0], TYRE, tyre), ring(r, -0.025, [0.96, 0.28], TYRE, tyre), ring(r * 0.955, -0.004, [0.6, 0.8], TYRE, tyre), ring(r * 0.86, 0, [0, 1], TYRE, tyre), ring(inner, -0.008, [-0.4, 0.92], TYRE, tyre)]
    : [ring(r, -wide + 0.01, [1, 0], TYRE, tyre), ring(r, -0.01, [0.7, 0.7], TYRE, tyre), ring(inner, -0.004, [0, 1], TYRE, tyre)];
  if (far) rows.shift();
  rows.slice(1).forEach((row, i) => join(rows[i], row));
  // 휠은 가운데로 갈수록 조금 들어간다.
  const disc = [ring(inner, -0.01, [0.2, 0.98], RIM, rim), ring(inner * 0.55, -0.03, [0.15, 0.98], RIM, rim), ring(inner * 0.02, -0.022, [0, 1], RIM, rim)];
  if (far) disc.splice(1, 1);
  disc.slice(1).forEach((row, i) => join(disc[i], row));
  // 바퀴 안쪽 면
  if (fine) {
    const back = [ring(r, -wide + 0.01, [0, -1], TYRE, tyre), ring(0.02, -wide + 0.01, [0, -1], TYRE, tyre)];
    join(back[1], back[0]);
  }
}

/** 네 바퀴와, 바퀴 덮개 안쪽의 어두운 곳 */
function axles(mesh: MeshBuilder, make: Make, grade: Grade, inset = 0.025): void {
  const { base, side, wheel: r } = MAKES[make];
  for (const x of [0, base]) {
    for (const way of [1, -1]) wheel(mesh, x, way * (side - inset), r, Math.min(0.24, r * 0.66), grade);
    // 비스듬히 보아도 바퀴 구멍으로 건너편이 비치지 않게 구멍보다 넓게 막는다. 앞뒤 끝 쪽은 몸체 밖으로 나오지 않을 만큼만 넓힌다.
    const [out, into] = make === 'bus' ? [0.7, 0.7] : make === 'truck' ? [0.09, 0.09] : [0.09, 0.34];
    dark(mesh, x ? [x - r - into, x + r + out] : [-r - out, r + into], side - 0.27, [r * 0.5, r * 2 + 0.12]);
  }
}

/** 빈틈으로 들여다보이는 안쪽을 어둡게 막는 상자 */
const dark = (mesh: MeshBuilder, [x0, x1]: readonly number[], side: number, [z0, z1]: readonly number[]): void =>
  block(mesh, [x0, x1], [-side, side], [z0, z1], look(COAT.solid, rgb('#0b0c0d')));

/** 네모난 덩어리. 뒤, 앞, 오른쪽, 왼쪽, 아래, 위의 끝을 준다. */
function block(mesh: MeshBuilder, [x0, x1]: readonly number[], [y0, y1]: readonly number[], [z0, z1]: readonly number[], what: Look, v = 0): void {
  const layer = what.finish as number;
  const face = (n: Vec, corners: Vec[]) => {
    const [a, b, c, d] = corners.map((p) => mesh.vertex(p, n, 0, v, what.color, layer));
    mesh.triangle(a, b, c);
    mesh.triangle(a, c, d);
  };
  face([1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]);
  face([-1, 0, 0], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]);
  face([0, 1, 0], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]);
  face([0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
  face([0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
  face([0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
}

/** 무늬가 있는 네모 한 장: 번호판과 행선판. 앞에서 볼 때 왼쪽 아래가 (0, 0) */
function sheet(mesh: MeshBuilder, at: Matrix4, w: number, h: number, what: Look, uv: readonly [number, number, number, number] = [0, 0, 1, 1]): void {
  const n = new Vector3(0, 0, 1).transformDirection(at).toArray();
  const [u0, v0, u1, v1] = uv;
  const [a, b, c, d] = ([[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]] as const).map(([x, y, u, v]) =>
    mesh.vertex(new Vector3((x * w) / 2, (y * h) / 2, 0).applyMatrix4(at).toArray(), n, u, v, what.color, what.finish as number),
  );
  mesh.triangle(a, b, c);
  mesh.triangle(a, c, d);
}

const PLATE_SIZE = [0.52, 0.11] as const;
/** 앞뒤 번호판 */
function plates(mesh: MeshBuilder, grade: Grade, front: readonly [x: number, z: number], rear: readonly [x: number, z: number], lean = 0.12): void {
  for (const [[x, z], way] of [[front, 1], [rear, -1]] as const) {
    const at = place([x, 0, z], [way, 0, lean]);
    sheet(mesh, at, ...PLATE_SIZE, PLATE);
    if (grade !== 'far') pad(mesh, at.clone().multiply(new Matrix4().makeTranslation(0, 0, -0.004)), roundRect(PLATE_SIZE[0] + 0.03, PLATE_SIZE[1] + 0.03, 0.012, 1), PLASTIC, { depth: 0.05, bevel: 0.003 });
  }
}

/** 앞뒤 가운데의 은빛 표시. 어느 회사의 것도 아닌 둥근 모양이다. */
function badges(mesh: MeshBuilder, ...spots: readonly (readonly [x: number, z: number, way: 1 | -1])[]): void {
  for (const [x, z, way] of spots) pad(mesh, place([x, 0, z], [way, 0, 0.15]), oval(0.13, 0.065, 2, 14), CHROME, { depth: 0.02, bevel: 0.008 });
}

/** 사이드미러 */
function wings(mesh: MeshBuilder, x: number, y: number, z: number, size: number, fine: boolean): void {
  for (const way of [1, -1]) {
    if (!fine) {
      block(mesh, [x - 0.05, x + 0.05], way > 0 ? [y, y + size] : [-y - size, -y], [z - size * 0.3, z + size * 0.3], PAINT);
      continue;
    }
    const at = place([x - 0.055, way * (y + size * 0.55), z], [-1, 0, 0]);
    pad(mesh, at, oval(size, size * 0.62, 3, 18), PLASTIC, { depth: 0.02, bevel: 0.008 });
    pad(mesh, at.clone().multiply(new Matrix4().makeRotationY(Math.PI)), oval(size * 1.02, size * 0.66, 2.8, 18), PAINT, { depth: 0.012, bevel: 0.05, dome: 0.045 });
    bar(mesh, [[x, way * (y - 0.03), z - size * 0.42], [x - 0.01, way * (y + size * 0.4), z - size * 0.28]], 0.035, 0.014, PLASTIC, { sides: 8 });
    // 거울 앞면의 방향지시등
    bar(mesh, steps(0.25, 0.98, 4).map((k): Vec => [x + 0.02 - 0.055 * k * k, way * (y + size * (0.08 + k * 0.98)), z - 0.01]), 0.006, 0.01, TURN, { sides: 6 });
  }
}

/** 문손잡이. 겉면에서 조금 튀어나온다. */
function handles(mesh: MeshBuilder, xs: readonly number[], side: (x: number) => number, z: number, what: Look): void {
  for (const x of xs) {
    for (const way of [1, -1]) {
      const y = side(x);
      bar(mesh, curve<Vec>([[x + 0.1, way * (y - 0.01), z], [x + 0.07, way * (y + 0.022), z + 0.004], [x - 0.07, way * (y + 0.022), z + 0.004], [x - 0.1, way * (y - 0.01), z]], 3), 0.008, 0.014, what, { sides: 8 });
    }
  }
}

/** 앞유리 아래의 와이퍼 */
function wipers(mesh: MeshBuilder, glass: readonly [Ring, Ring]): void {
  const at = (t: number, s: number, way: number): Vec => {
    const [p, q] = glass.map((ring) => on(ring, t));
    p.lerp(q, s);
    return [p.x + 0.012, p.y * way, p.z + 0.016];
  };
  for (const [from, to] of [[0.62, -0.12], [0.02, -0.72]]) {
    bar(mesh, steps(0, 1, 6).map((k) => at(Math.abs(mix(from, to, k)), 0.03 + 0.06 * k, Math.sign(mix(from, to, k)) || 1)), 0.008, 0.006, PLASTIC, { sides: 5 });
  }
}

/** 둘레의 앞뒤 끝과 폭을 한꺼번에 적는다. */
const ring = (nose: number, fore: number, aft: number, tail: number, wide: number, z: Ring['z'], more: Partial<Ring> = {}): Ring => ({ nose, fore, aft, tail, wide, pinch: 0.035, z, ...more });

/** 차 바닥. 맨 아래 둘레를 막는다. */
function underside(mesh: MeshBuilder, edge: Ring): void {
  const { finish, color } = look(COAT.solid, rgb('#0b0c0d'));
  const put = (p: Vector3, way: number) => mesh.vertex([p.x, p.y * way, p.z + 0.01], [0, 0, -1], 0, 0, color, finish as number);
  const rows = FAR.map((t) => [put(on(edge, t), 1), put(on(edge, t), -1)]);
  for (let i = 1; i < rows.length; i++) {
    const [[a, b], [c, d]] = [rows[i - 1], rows[i]];
    mesh.triangle(a, b, d);
    mesh.triangle(a, d, c);
  }
}

/** 가운데가 높고 양옆으로 갈수록 낮아지는 지붕 */
const vault =
  (middle: (x: number) => number, crown: number, wide: number) =>
  (x: number, y = 0): number =>
    middle(x) - crown * Math.abs(y / wide) ** 3.2;

function sedan(mesh: MeshBuilder, grade: Grade): void {
  const fine = grade === 'fine';
  const body = [
    ring(3.6, 3.12, -0.6, -0.99, 0.855, 0.2),
    ring(3.69, 3.17, -0.64, -1.07, 0.9, 0.3),
    ring(3.72, 3.18, -0.66, -1.1, 0.915, 0.47),
    ring(3.7, 3.16, -0.66, -1.095, 0.92, line([-1.1, 0.77], [0, 0.7], [2.5, 0.67], [3.2, 0.64], [3.7, 0.615])),
    ring(3.6, 3.1, -0.66, -1.085, 0.9, line([-1.1, 0.93], [0, 0.86], [2.3, 0.82], [3.2, 0.74], [3.65, 0.7])),
    ring(3.46, 3.0, -0.62, -1.05, 0.862, line([-1.05, 1.012], [-0.4, 0.99], [1, 0.945], [2.2, 0.925], [3, 0.82], [3.46, 0.755])),
  ];
  const roof = vault(line([-0.05, 1.355], [0.45, 1.445], [0.85, 1.46], [1.2, 1.44], [1.5, 1.38]), 0.075, 0.605);
  const bend = [2.3, 2.5] as const;
  const glass: [Ring, Ring] = [
    ring(2.44, 1.96, -0.36, -0.66, 0.8, line([-0.66, 1.05], [0, 0.995], [1.9, 0.955], [2.44, 0.985]), { bend }),
    ring(1.46, 1.14, 0.06, -0.02, 0.605, roof, { bend, pinch: 0.02 }),
  ];
  coach(mesh, {
    body,
    glass,
    roof,
    swell: 0.022,
    dome: 1.7,
    windows: [[0, 0.93, GLASS], [1.045, 1.45, GLASS], [1.45, 1.49, PLASTIC], [1.49, 1.86, GLASS], [2.08, 3, GLASS]],
    patches: [
      { t: [0, 3], h: [0, 0.4], look: PLASTIC },
      { t: [0, 0.55], h: [0.75, 1.7], look: INTAKE },
      { t: [2.12, 3], h: [0, 1.25], look: PLASTIC },
      { t: [2.06, 3], h: [2.42, 2.47], look: PLASTIC },
      { t: [0, 0.5], h: [2.55, 3.95], look: GRILLE },
      { t: [0.52, 1.06], h: [3.05, 4.1], look: HEAD },
      { t: [1.955, 2.5], h: [3.5, 4.35], look: TAIL },
      { t: [2.5, 3], h: [3.95, 4.2], look: TAIL },
    ],
  }, grade);
  underside(mesh, body[0]);
  axles(mesh, 'sedan', grade);
  plates(mesh, grade, [3.735, 0.44], [-1.108, 0.66]);
  wings(mesh, 1.98, 0.83, 1.03, 0.2, fine);
  taxiLamp(mesh, [0.86, roof(0.86)], grade);
  if (!fine) return;
  handles(mesh, [1.0, 0.16], () => 0.905, 0.835, PAINT);
  badges(mesh, [3.7, 0.69, 1], [-1.1, 0.94, -1]);
  wipers(mesh, glass);
  sheet(mesh, place([-0.03, 0, 1.345], [-0.6, 0, 0.8]), 0.34, 0.03, BRAKE);
  fin(mesh, 0.12, roof(0.12));
}

function mini(mesh: MeshBuilder, grade: Grade): void {
  const fine = grade === 'fine';
  const body = [
    ring(2.92, 2.55, -0.2, -0.5, 0.745, 0.18),
    ring(2.99, 2.6, -0.24, -0.555, 0.785, 0.28),
    ring(3.02, 2.6, -0.25, -0.58, 0.796, 0.47),
    ring(3.01, 2.59, -0.25, -0.58, 0.8, line([-0.58, 0.77], [1, 0.7], [2.5, 0.67], [3, 0.65])),
    ring(2.94, 2.54, -0.25, -0.566, 0.785, line([-0.58, 0.95], [1, 0.87], [2.4, 0.8], [2.95, 0.76])),
    ring(2.82, 2.44, -0.23, -0.54, 0.755, line([-0.55, 1.03], [0.5, 0.98], [1.8, 0.935], [2.4, 0.87], [2.82, 0.815])),
  ];
  const roof = vault(line([-0.36, 1.415], [0.15, 1.475], [0.65, 1.5], [1.05, 1.48], [1.42, 1.41]), 0.07, 0.565);
  const bend = [2.3, 3] as const;
  const glass: [Ring, Ring] = [
    ring(2.16, 1.74, -0.17, -0.49, 0.705, line([-0.5, 1.06], [0, 1.015], [1.7, 0.965], [2.16, 0.995]), { bend }),
    ring(1.38, 1.1, -0.08, -0.33, 0.565, roof, { bend, pinch: 0.02 }),
  ];
  coach(mesh, {
    body,
    glass,
    roof,
    swell: 0.02,
    dome: 1.7,
    windows: [[0, 0.93, GLASS], [1.05, 1.47, GLASS], [1.47, 1.515, PLASTIC], [1.515, 1.87, GLASS], [2.12, 3, GLASS]],
    patches: [
      { t: [0, 3], h: [0, 0.4], look: PLASTIC },
      { t: [0, 0.6], h: [0.8, 2.1], look: INTAKE },
      { t: [2.1, 3], h: [0, 1.2], look: PLASTIC },
      { t: [2.06, 3], h: [2.5, 2.55], look: PLASTIC },
      { t: [0, 0.42], h: [3.1, 3.7], look: GRILLE },
      { t: [0.5, 1.09], h: [2.9, 4.15], look: HEAD },
      { t: [1.94, 2.22], h: [3.1, 4.85], look: TAIL },
    ],
  }, grade);
  underside(mesh, body[0]);
  axles(mesh, 'mini', grade);
  plates(mesh, grade, [3.032, 0.42], [-0.592, 0.62]);
  wings(mesh, 1.76, 0.73, 1.04, 0.18, fine);
  if (!fine) return;
  handles(mesh, [0.92, 0.1], () => 0.787, 0.85, PAINT);
  badges(mesh, [3.0, 0.72, 1], [-0.578, 0.9, -1]);
  wipers(mesh, glass);
  sheet(mesh, place([-0.36, 0, 1.4], [-0.9, 0, 0.5]), 0.3, 0.03, BRAKE);
  fin(mesh, -0.1, roof(-0.1));
}

function suv(mesh: MeshBuilder, grade: Grade): void {
  const fine = grade === 'fine';
  const body = [
    ring(3.5, 3.0, -0.52, -0.9, 0.87, 0.25),
    ring(3.59, 3.06, -0.58, -0.97, 0.92, 0.37),
    ring(3.62, 3.07, -0.6, -1.0, 0.93, 0.58),
    ring(3.61, 3.07, -0.6, -1.0, 0.93, line([-1, 0.87], [1, 0.82], [3, 0.79], [3.6, 0.77])),
    ring(3.56, 3.02, -0.6, -0.985, 0.915, line([-1, 1.06], [1, 1.0], [2.6, 0.95], [3.1, 0.92], [3.56, 0.9])),
    ring(3.42, 2.9, -0.57, -0.95, 0.878, line([-0.95, 1.145], [0, 1.09], [1.9, 1.055], [2.7, 1.0], [3.42, 0.955])),
  ];
  const roof = vault(line([-0.75, 1.585], [-0.1, 1.65], [0.6, 1.68], [1.05, 1.66], [1.45, 1.585]), 0.075, 0.645);
  const bend = [2.4, 3.2] as const;
  const glass: [Ring, Ring] = [
    ring(2.32, 1.9, -0.48, -0.86, 0.815, line([-0.9, 1.18], [0, 1.125], [1.9, 1.075], [2.32, 1.1]), { bend }),
    ring(1.42, 1.13, -0.4, -0.7, 0.645, roof, { bend, pinch: 0.02 }),
  ];
  coach(mesh, {
    body,
    glass,
    roof,
    swell: 0.022,
    dome: 1.8,
    windows: [[0, 0.93, GLASS], [1.045, 1.4, GLASS], [1.4, 1.435, PLASTIC], [1.435, 1.7, GLASS], [1.7, 1.73, PLASTIC], [1.73, 1.92, GLASS], [2.1, 3, GLASS]],
    patches: [
      { t: [0, 3], h: [0, 1.05], look: PLASTIC },
      { t: [0, 0.62], h: [0.9, 1.75], look: INTAKE },
      { t: [2.1, 3], h: [0, 1.5], look: PLASTIC },
      { t: [2.06, 3], h: [2.45, 2.5], look: PLASTIC },
      { t: [0, 0.62], h: [2.35, 4.0], look: GRILLE },
      { t: [0.64, 1.05], h: [2.95, 4.05], look: HEAD },
      { t: [1.95, 2.34], h: [3.05, 4.7], look: TAIL },
      { t: [2.34, 3], h: [4.05, 4.28], look: TAIL },
    ],
  }, grade);
  underside(mesh, body[0]);
  axles(mesh, 'suv', grade);
  plates(mesh, grade, [3.636, 0.5], [-1.012, 0.74]);
  wings(mesh, 1.93, 0.84, 1.16, 0.22, fine);
  if (!fine) return;
  handles(mesh, [1.02, 0.18], () => 0.925, 0.95, PAINT);
  badges(mesh, [3.62, 0.83, 1], [-1.0, 0.98, -1]);
  wipers(mesh, glass);
  sheet(mesh, place([-0.735, 0, 1.57], [-0.9, 0, 0.5]), 0.36, 0.03, BRAKE);
  fin(mesh, -0.35, roof(-0.35));
  // 지붕에 앞뒤로 놓인 막대
  for (const way of [1, -1]) bar(mesh, curve<Vec>([[1.02, way * 0.57, 1.6], [0.86, way * 0.58, 1.68], [0.3, way * 0.59, 1.7], [-0.32, way * 0.58, 1.66], [-0.5, way * 0.57, 1.58]], 4), 0.014, 0.012, CHROME, { sides: 8 });
}

function van(mesh: MeshBuilder, grade: Grade): void {
  const fine = grade === 'fine';
  const body = [
    ring(3.88, 3.38, -0.7, -1.0, 0.92, 0.2),
    ring(3.98, 3.44, -0.75, -1.07, 0.965, 0.33),
    ring(4.02, 3.45, -0.77, -1.1, 0.978, 0.54),
    ring(4.01, 3.44, -0.77, -1.1, 0.98, line([-1.1, 0.84], [1, 0.8], [3.4, 0.755], [4, 0.735])),
    ring(3.95, 3.38, -0.77, -1.088, 0.965, line([-1.1, 1.03], [1, 0.97], [2.9, 0.925], [3.5, 0.885], [3.95, 0.855])),
    ring(3.8, 3.26, -0.74, -1.055, 0.926, line([-1.1, 1.12], [0, 1.08], [2.2, 1.035], [3.1, 0.965], [3.8, 0.905])),
  ];
  const roof = vault(line([-0.95, 1.7], [-0.3, 1.775], [0.7, 1.8], [1.4, 1.775], [1.9, 1.69]), 0.08, 0.72);
  const bend = [2.4, 4] as const;
  const glass: [Ring, Ring] = [
    ring(2.9, 2.38, -0.66, -0.99, 0.868, line([-1, 1.155], [0, 1.105], [2.3, 1.055], [2.9, 1.08]), { bend }),
    ring(1.88, 1.52, -0.6, -0.9, 0.72, roof, { bend, pinch: 0.02 }),
  ];
  coach(mesh, {
    body,
    glass,
    roof,
    swell: 0.022,
    dome: 1.8,
    windows: [[0, 0.93, GLASS], [1.045, 1.36, GLASS], [1.36, 1.39, PLASTIC], [1.39, 1.665, GLASS], [1.665, 1.69, PLASTIC], [1.69, 1.93, GLASS], [2.08, 3, GLASS]],
    patches: [
      { t: [0, 3], h: [0, 0.45], look: PLASTIC },
      { t: [0, 0.62], h: [0.8, 1.6], look: INTAKE },
      { t: [2.1, 3], h: [0, 1.2], look: PLASTIC },
      { t: [2.06, 3], h: [2.35, 2.4], look: PLASTIC },
      { t: [0, 0.6], h: [2.5, 4.05], look: GRILLE },
      { t: [0.62, 1.05], h: [3.05, 4.1], look: HEAD },
      { t: [1.955, 2.3], h: [3.5, 4.5], look: TAIL },
      { t: [2.3, 3], h: [4.0, 4.25], look: TAIL },
    ],
  }, grade);
  underside(mesh, body[0]);
  axles(mesh, 'van', grade);
  plates(mesh, grade, [4.036, 0.46], [-1.112, 0.68]);
  wings(mesh, 2.42, 0.89, 1.15, 0.22, fine);
  if (!fine) return;
  handles(mesh, [1.36, 1.12], () => 0.975, 0.93, PAINT);
  badges(mesh, [4.02, 0.8, 1], [-1.1, 0.95, -1]);
  wipers(mesh, glass);
  sheet(mesh, place([-0.93, 0, 1.68], [-0.9, 0, 0.5]), 0.36, 0.03, BRAKE);
  fin(mesh, -0.5, roof(-0.5));
}

/** 1톤 트럭: 앞은 사람이 타는 칸, 뒤는 짐칸 */
function truck(mesh: MeshBuilder, grade: Grade): void {
  const fine = grade === 'fine';
  const bend = [5, 12] as const;
  const body = [
    ring(3.7, 3.42, 2.13, 2.05, 0.78, 0.34, { bend }),
    ring(3.77, 3.46, 2.12, 2.04, 0.825, 0.45, { bend }),
    ring(3.78, 3.46, 2.12, 2.04, 0.84, 0.66, { bend }),
    ring(3.77, 3.46, 2.12, 2.04, 0.845, 0.88, { bend }),
    ring(3.73, 3.42, 2.12, 2.04, 0.835, 1.03, { bend }),
    ring(3.66, 3.36, 2.12, 2.05, 0.81, 1.11, { bend }),
  ];
  const roof = vault(line([2.1, 1.89], [2.45, 1.955], [2.8, 1.97], [3.15, 1.89]), 0.06, 0.68);
  const glass: [Ring, Ring] = [
    ring(3.59, 3.28, 2.14, 2.07, 0.788, 1.15, { bend }),
    ring(3.13, 2.92, 2.24, 2.15, 0.68, roof, { bend, pinch: 0.02 }),
  ];
  coach(mesh, {
    body,
    glass,
    roof,
    swell: 0.018,
    dome: 1.6,
    windows: [[0, 0.93, GLASS], [1.08, 1.84, GLASS], [2.2, 3, GLASS]],
    patches: [
      { t: [0, 3], h: [0, 1.0], look: PLASTIC },
      { t: [0, 0.6], h: [2.1, 2.75], look: GRILLE },
      { t: [0.64, 1.02], h: [1.9, 3.0], look: HEAD },
      { t: [0, 0.62], h: [3.05, 4.3], look: GLASS },
    ],
  }, grade);
  underside(mesh, body[0]);
  axles(mesh, 'truck', grade, 0.05);
  const { back, side } = MAKES.truck;
  const [x0, x1] = [-back, 1.96];
  dark(mesh, [x0 + 0.1, 3.3], 0.4, [0.36, 0.76]);
  block(mesh, [x0 + 0.02, x1], [-side + 0.02, side - 0.02], [0.75, 0.81], PAINT);
  const gate = [0.77, 1.12];
  for (const way of [1, -1]) block(mesh, [x0, x1], way > 0 ? [side - 0.035, side] : [-side, 0.035 - side], gate, PAINT);
  block(mesh, [x0, x0 + 0.035], [-side, side], gate, PAINT);
  block(mesh, [x1 - 0.03, x1], [-side + 0.04, side - 0.04], [0.81, 1.5], STEEL);
  block(mesh, [x0 + 0.02, x0 + 0.07], [-0.72, 0.72], [0.36, 0.45], STEEL);
  for (const way of [1, -1]) {
    block(mesh, [x0 + 0.02, x0 + 0.06], way > 0 ? [0.5, 0.82] : [-0.82, -0.5], [0.56, 0.7], PLASTIC);
    sheet(mesh, place([x0 + 0.016, way * 0.66, 0.63], [-1, 0, 0]), 0.29, 0.11, TAIL, way > 0 ? [0, 0, 1, 1] : [1, 0, 0, 1]);
  }
  plates(mesh, grade, [3.79, 0.53], [x0 - 0.004, 0.62], 0);
  wings(mesh, 3.36, 0.8, 1.38, 0.2, fine);
  load(mesh, [x0 + 0.12, x1 - 0.1], side - 0.1);
  if (!fine) return;
  handles(mesh, [2.32], () => 0.84, 0.98, PLASTIC);
  wipers(mesh, glass);
  // 짐칸 옆면의 기둥과 고리, 앞쪽의 가로대
  for (const way of [1, -1]) for (const x of steps(x0 + 0.05, x1 - 0.08, 4)) block(mesh, [x - 0.025, x + 0.025], way > 0 ? [side, side + 0.012] : [-side - 0.012, -side], [0.76, 1.12], STEEL);
  for (const z of [1.5, 1.72]) bar(mesh, [[x1 - 0.02, -0.74, z], [x1 - 0.02, 0.74, z]], 0.018, 0.018, STEEL, { sides: 6 });
  for (const y of [-0.74, -0.25, 0.25, 0.74]) bar(mesh, [[x1 - 0.02, y, 1.1], [x1 - 0.02, y, 1.72]], 0.016, 0.016, STEEL, { sides: 6 });
}

/** 짐칸에 실은 상자들. 실은 차에만 그린다. */
function load(mesh: MeshBuilder, [x0, x1]: readonly number[], side: number): void {
  const colors = ['#b08a58', '#a77f4e', '#c29b66', '#8f9aa3', '#b89160'].map((hex) => look(COAT.solid, rgb(hex)));
  const long = (x1 - x0) / 4;
  steps(0, 3, 3).forEach((i) => {
    for (const [k, y] of [-side / 2, side / 2].entries()) {
      const [x, tall] = [x0 + (i + 0.5) * long, 0.34 + ((i * 7 + k * 5) % 4) * 0.11];
      block(mesh, [x - long * 0.46, x + long * 0.46], [y - side * 0.46, y + side * 0.46], [0.81, 0.81 + tall], colors[(i * 2 + k) % colors.length], EXTRA);
    }
  });
}

/** 시내버스. 문은 오른쪽 앞과 가운데에 있다. */
function bus(mesh: MeshBuilder, grade: Grade): void {
  const fine = grade === 'fine';
  const bend = [6, 8] as const;
  const more = { bend, pinch: 0.01 };
  const low = line([7.5, 1.2], [7.95, 1.0]);
  const body = [
    ring(7.95, 7.7, -2.58, -2.77, 1.18, 0.3, more),
    ring(8.04, 7.75, -2.62, -2.84, 1.235, 0.42, more),
    ring(8.05, 7.76, -2.62, -2.85, 1.24, 0.8, more),
    ring(8.03, 7.75, -2.62, -2.84, 1.235, low, more),
  ];
  const roof = vault(line([-2.8, 2.86], [-2.3, 2.93], [2, 2.95], [7.3, 2.93], [7.95, 2.84]), 0.07, 1.19);
  const glass: [Ring, Ring] = [
    ring(8.02, 7.74, -2.61, -2.83, 1.222, (x) => low(x) + 0.03, more),
    ring(7.9, 7.68, -2.58, -2.78, 1.19, roof, more),
  ];
  /** 옆면의 x가 있는 t */
  const at = (x: number) => 1 + (7.75 - x) / (7.75 + 2.62);
  const door = (from: number, to: number): Patch[] => [
    { t: [at(from), at(to)], h: [0.7, 4.76], look: PLASTIC, side: -1 },
    { t: [at(from - 0.07), at((from + to) / 2 + 0.025)], h: [0.85, 4.72], look: GLASS, side: -1 },
    { t: [at((from + to) / 2 - 0.025), at(to + 0.07)], h: [0.85, 4.72], look: GLASS, side: -1 },
  ];
  const posts = [6.4, 4.95, 3.55, 2.15, 0.75, -0.65, -2.0];
  coach(mesh, {
    body,
    glass,
    roof,
    swell: 0.01,
    dome: 1,
    sash: [0.02, 0.76],
    windows: [[0, 0.94, GLASS], [1.02, 1.985, GLASS], ...posts.map((x): [number, number, Look] => [at(x + 0.035), at(x - 0.035), PLASTIC]), [2.12, 3, GLASS]],
    patches: [
      { t: [0, 3], h: [0, 0.6], look: PLASTIC },
      { t: [0, 0.94], h: [2.45, 4.02], look: GLASS },
      { t: [0, 0.58], h: [1.1, 2.2], look: INTAKE },
      { t: [0.62, 0.97], h: [1.2, 2.1], look: HEAD },
      { t: [2.25, 3], h: [0.8, 2.1], look: INTAKE },
      { t: [2.02, 2.2], h: [1.5, 2.6], look: TAIL },
      ...door(7.5, 6.5),
      ...door(3.45, 2.25),
    ],
  }, grade);
  underside(mesh, body[0]);
  axles(mesh, 'bus', grade, 0.045);
  plates(mesh, grade, [8.062, 0.5], [-2.862, 0.92], 0);
  // 앞유리 위의 행선판과 지붕의 냉방기
  sheet(mesh, place([7.975, 0, 2.63], [1, 0, 0.05]), 1.5, 0.27, SIGN);
  const cooler = look(COAT.solid, rgb('#e6e8e8'));
  if (grade === 'far') block(mesh, [-0.1, 2.9], [-0.85, 0.85], [2.9, 3.2], cooler);
  else pad(mesh, place([1.4, 0, 3.2], [0, 0, 1], [1, 0, 0]), roundRect(1.7, 3, 0.2, fine ? 5 : 2), cooler, { depth: 0.3, bevel: 0.09 });
  for (const way of [1, -1]) {
    block(mesh, [8.12, 8.2], way > 0 ? [1.2, 1.42] : [-1.42, -1.2], [1.75, 2.15], PLASTIC);
    if (grade !== 'far') bar(mesh, [[7.85, way * 1.12, 2.7], [8.12, way * 1.25, 2.6], [8.16, way * 1.31, 2.1]], 0.02, 0.02, PLASTIC, { sides: 6 });
  }
  if (!fine) return;
  wipers(mesh, glass);
  sheet(mesh, place([-2.86, 0, 2.7], [-1, 0, 0]), 0.5, 0.05, BRAKE);
}

/** 지붕 뒤쪽의 안테나 */
const fin = (mesh: MeshBuilder, x: number, z: number): void => bar(mesh, [[x + 0.1, 0, z - 0.01], [x + 0.02, 0, z + 0.03], [x - 0.04, 0, z + 0.055]], (t) => 0.02 - 0.012 * t, (t) => 0.012 + 0.012 * t, PAINT, { sides: 6 });

/** 택시의 지붕등과 앞뒤의 글자 */
function taxiLamp(mesh: MeshBuilder, [x, z]: readonly [number, number], grade: Grade): void {
  if (grade === 'far') {
    block(mesh, [x - 0.1, x + 0.1], [-0.22, 0.22], [z, z + 0.115], SIGN, EXTRA);
    return;
  }
  const part = new MeshBuilder();
  pad(part, place([x, 0, z + 0.115], [0, 0, 1], [1, 0, 0]), roundRect(0.44, 0.2, 0.06, grade === 'fine' ? 4 : 2), SIGN, { depth: 0.12, bevel: 0.03 });
  merge(mesh, part, EXTRA);
  for (const way of [1, -1]) sheet(mesh, place([x + way * 0.102, 0, z + 0.05], [way, 0, 0]), 0.32, 0.068, SIGN, [0, EXTRA, 1, EXTRA + 1]);
}

/** 작은 모양을, 무늬 자리의 y를 정해 옮겨 담는다. */
function merge(mesh: MeshBuilder, part: MeshBuilder, v: number): void {
  const shape = part.build();
  const [p, n, uv, color] = ['position', 'normal', 'uv', 'color'].map((name) => shape.getAttribute(name));
  const at = Array.from({ length: p.count }, (_, i) =>
    mesh.vertex([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], uv.getX(i), v, [color.getX(i) ** 2, color.getY(i) ** 2, color.getZ(i) ** 2], Math.round(color.getW(i) * 255)),
  );
  const index = shape.getIndex()!;
  for (let i = 0; i < index.count; i += 3) mesh.triangle(at[index.getX(i)], at[index.getX(i + 1)], at[index.getX(i + 2)]);
}

const BUILDERS: Record<Shape, (mesh: MeshBuilder, grade: Grade) => void> = { mini, sedan, suv, van, truck, bus };

/** 차 한 대의 모양 */
export function carShape(shape: Shape, grade: Grade): BufferGeometry {
  const mesh = new MeshBuilder();
  BUILDERS[shape](mesh, grade);
  return mesh.build();
}
