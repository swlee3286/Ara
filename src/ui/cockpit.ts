/**
 * 운전석 안쪽. 운전자의 눈이 (0, 0, 0)이고 x는 앞, y는 왼쪽, z는 위이다.
 * 바깥 풍경을 다 그린 다음 그 위에 따로 그린다.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Scene,
  Shape,
  ShapeGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three';
import type { Side } from '../car/car';
import { MeshBuilder, rgb, shade, type Rgb } from '../map/mesh';
import { sunDirection } from '../map/light';
import { Cluster, type Dials } from './cluster';

const degrees = Math.PI / 180;

/** 뒷바퀴 축 바닥에서 잰 눈의 자리 */
export const EYE = { x: 1.25, y: 0.37, z: 1.2 };
/** 앞을 볼 때 시선. 운전석이 왼쪽이라 살짝 오른쪽 아래를 본다. */
export const GAZE = { yaw: -3 * degrees, pitch: -4.5 * degrees };
/** 앞바퀴가 꺾이는 각도보다 핸들이 몇 배 더 돌아가는지 */
const RATIO = 14;

export type MirrorName = 'room' | Side;

const PAD = rgb('#454a51');
const PANEL = rgb('#6a6761');
const DARK = rgb('#2c3035');
const TRIM = rgb('#9aa1a8');
const SEAT = rgb('#5b5751');
const LINER = rgb('#a9a69f');
const PAINT = rgb('#c3ced8');

type Vec = [number, number, number];

/** 거울 가운데 자리와 크기 */
const MIRRORS: Record<MirrorName, { at: Vec; w: number; h: number; round: number; rim: number; shell: string }> = {
  room: { at: [0.62, -0.33, 0.178], w: 0.3, h: 0.077, round: 0.02, rim: 0.007, shell: '#2b2e33' },
  left: { at: [0.86, 0.612, -0.15], w: 0.185, h: 0.118, round: 0.028, rim: 0.012, shell: '#aebac5' },
  right: { at: [1.12, -0.93, -0.19], w: 0.255, h: 0.16, round: 0.036, rim: 0.016, shell: '#aebac5' },
};

export class Cockpit {
  readonly scene = new Scene();
  private readonly wheel = new Group();
  private readonly cluster = new Cluster();
  private readonly sun = new DirectionalLight('#fff1d8', 1.5);

  constructor(mirrors: Record<MirrorName, Texture>) {
    const { scene } = this;
    const painted = new MeshLambertMaterial({ vertexColors: true });
    scene.add(new Mesh(interior(), painted), new Mesh(hood(), painted));

    for (const [name, { at, w, h, round, rim, shell }] of Object.entries(MIRRORS) as [MirrorName, (typeof MIRRORS)[MirrorName]][]) {
      // 거울은 좌우가 뒤집혀 보인다.
      scene.add(
        facing(new Mesh(pane(w, h, round, true), new MeshBasicMaterial({ map: mirrors[name], color: '#e9eef3' })), at),
        facing(new Mesh(block(w + rim * 2, h + rim * 2, round + rim, name === 'room' ? 0.016 : 0.06), new MeshLambertMaterial({ color: shell })), at, 0.002),
      );
    }

    // 계기판과 가운데 화면
    const dark = new MeshLambertMaterial({ color: '#33383e' });
    const place: [Vec, Vec] = [[0.612, 0, -0.26], [0.605, -0.375, -0.315]];
    scene.add(
      facing(new Mesh(pane(0.318, 0.106, 0.012), new MeshBasicMaterial({ map: this.cluster.texture })), place[0]),
      facing(new Mesh(frame(0.352, 0.136, 0.026, 0.314, 0.102, 0.012, 0.05), dark), place[0], -0.046),
      facing(new Mesh(pane(0.2, 0.108, 0.01), new MeshBasicMaterial({ color: '#141a21' })), place[1]),
      facing(new Mesh(frame(0.216, 0.124, 0.016, 0.196, 0.104, 0.01, 0.02), dark), place[1], -0.004),
    );

    this.buildWheel();
    scene.add(this.sun, this.sun.target, new HemisphereLight('#e8eff6', '#8d867b', 2.1));
  }

  private buildWheel(): void {
    const tilt = 0.38;
    const holder = new Group();
    holder.matrixAutoUpdate = false;
    holder.matrix
      .makeBasis(new Vector3(0, -1, 0), new Vector3(Math.sin(tilt), 0, Math.cos(tilt)), new Vector3(-Math.cos(tilt), 0, Math.sin(tilt)))
      .setPosition(0.5, 0, -0.338);
    const leather = new MeshLambertMaterial({ color: '#363a40' });
    const metal = new MeshLambertMaterial({ color: '#9aa1a8' });
    this.wheel.add(new Mesh(new TorusGeometry(0.185, 0.0145, 12, 64), leather));
    const hub = new Mesh(new CylinderGeometry(0.06, 0.068, 0.045, 32), leather);
    hub.rotation.x = Math.PI / 2;
    const ring = new Mesh(new TorusGeometry(0.052, 0.0016, 6, 40), metal);
    ring.position.z = 0.0225;
    this.wheel.add(hub, ring);
    const spoke = (x: number, y: number, w: number, h: number, turn = 0) => {
      const bar = new Mesh(new BoxGeometry(w, h, 0.02), leather);
      bar.position.set(x, y, -0.004);
      bar.rotation.z = turn;
      const line = new Mesh(new BoxGeometry(w * 0.82, h * 0.26, 0.004), metal);
      line.position.set(x, y, 0.008);
      line.rotation.z = turn;
      this.wheel.add(bar, line);
    };
    spoke(-0.118, 0, 0.13, 0.04);
    spoke(0.118, 0, 0.13, 0.04);
    spoke(0, -0.118, 0.13, 0.034, Math.PI / 2);
    // 핸들이 얼마나 돌아갔는지 알아보기 쉽게 맨 위에 표시를 둔다.
    const mark = new Mesh(new TorusGeometry(0.185, 0.0152, 12, 6, 0.11), new MeshLambertMaterial({ color: '#e8ebee' }));
    mark.rotation.z = Math.PI / 2 - 0.055;
    this.wheel.add(mark);
    holder.add(this.wheel);
    this.scene.add(holder);
  }

  update(steer: number, heading: number, dials: Dials): void {
    this.wheel.rotation.z = steer * RATIO;
    this.cluster.show(dials);
    // 차가 돌면 햇빛이 드는 쪽도 바뀐다.
    this.sun.position.copy(sunDirection()).applyAxisAngle(new Vector3(0, 0, 1), -heading);
  }
}

/** 화면에서 반듯한 네모로 보이게 시선과 마주 놓는다. behind만큼 뒤로 물린다. */
function facing(mesh: Mesh, at: Vec, behind = 0): Mesh {
  const { yaw, pitch } = GAZE;
  const ahead = new Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch));
  const right = ahead.clone().cross(new Vector3(0, 0, 1)).normalize();
  const up = right.clone().cross(ahead);
  mesh.matrixAutoUpdate = false;
  mesh.matrix = new Matrix4().makeBasis(right, up, ahead.clone().negate()).setPosition(new Vector3(...at).addScaledVector(ahead, behind));
  return mesh;
}

/** 모서리가 둥근 네모 */
function rounded(w: number, h: number, r: number): Shape {
  const [x, y] = [w / 2 - r, h / 2 - r];
  return new Shape()
    .absarc(x, y, r, 0, Math.PI / 2, false)
    .absarc(-x, y, r, Math.PI / 2, Math.PI, false)
    .absarc(-x, -y, r, Math.PI, Math.PI * 1.5, false)
    .absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2, false) as Shape;
}

/** 그림을 붙일 둥근 네모 판 */
function pane(w: number, h: number, r: number, flipped = false): BufferGeometry {
  const shape = new ShapeGeometry(rounded(w, h, r), 8);
  const [p, uv] = [shape.getAttribute('position'), shape.getAttribute('uv')];
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + (flipped ? -1 : 1) * (p.getX(i) / w), 0.5 + p.getY(i) / h);
  return shape;
}

/** 뒤로 두께가 있는 둥근 네모 덩어리 */
function block(w: number, h: number, r: number, depth: number): BufferGeometry {
  return new ExtrudeGeometry(rounded(w, h, r), { depth, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -depth);
}

/** 가운데가 뚫린 둥근 네모 테. 뒤로 depth만큼 깊다. */
function frame(w: number, h: number, r: number, holeW: number, holeH: number, holeR: number, depth: number): BufferGeometry {
  const shape = rounded(w, h, r);
  shape.holes.push(rounded(holeW, holeH, holeR));
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -depth);
}

/** 옆모습(x, z)을 y 방향으로 길게 늘인 부드러운 면. 점은 앞에서 뒤, 위에서 아래 순서 */
function loft(mesh: MeshBuilder, points: [number, number][], left: number, right: number, colors: Rgb[]): void {
  const facings = points.slice(1).map((b, i) => new Vector3(-(points[i][1] - b[1]), 0, points[i][0] - b[0]).normalize());
  const at = (i: number) => {
    const n = (facings[i - 1] ?? facings[i]).clone().add(facings[i] ?? facings[i - 1]).normalize();
    return n.toArray() as Vec;
  };
  for (let i = 1; i < points.length; i++) {
    const color = colors[Math.min(i - 1, colors.length - 1)];
    const [a, b] = [points[i - 1], points[i]];
    const [p, q, r, s] = [
      mesh.vertex([b[0], left, b[1]], at(i), 0, 0, color, 0),
      mesh.vertex([b[0], right, b[1]], at(i), 0, 0, color, 0),
      mesh.vertex([a[0], right, a[1]], at(i - 1), 0, 0, color, 0),
      mesh.vertex([a[0], left, a[1]], at(i - 1), 0, 0, color, 0),
    ];
    mesh.triangle(p, q, r);
    mesh.triangle(p, r, s);
  }
}

/** 두 점을 잇는 네모 막대 */
function beam(mesh: MeshBuilder, a: Vec, b: Vec, wide: number, deep: number, color: Rgb): void {
  const way = new Vector3(...b).sub(new Vector3(...a)).normalize();
  const side = new Vector3(0, 1, 0).addScaledVector(way, -way.y).normalize();
  const out = way.clone().cross(side);
  const at = (p: Vec, i: number, j: number) =>
    new Vector3(...p).addScaledVector(side, (i * wide) / 2).addScaledVector(out, (j * deep) / 2).toArray();
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  ring.forEach(([i, j], k) => {
    const [m, n] = ring[(k + 1) % 4];
    mesh.quad([at(a, i, j), at(a, m, n), at(b, m, n), at(b, i, j)], { color });
  });
}

function interior(): BufferGeometry {
  const mesh = new MeshBuilder();
  const [left, right] = [0.56, -1.3];
  // 대시보드: 윗면, 앞면, 장식 띠, 아랫면
  loft(mesh, [[1.12, -0.36], [0.98, -0.29], [0.74, -0.244], [0.655, -0.25], [0.628, -0.275]], left, right, [DARK, PAD]);
  loft(mesh, [[0.628, -0.275], [0.638, -0.3]], left, right, [shade(PAD, 0.8)]);
  loft(mesh, [[0.632, -0.3], [0.634, -0.312]], left, right, [TRIM]);
  loft(mesh, [[0.638, -0.312], [0.632, -0.46], [0.6, -0.56], [0.45, -0.85]], left, right, [PANEL]);
  // 바람 나오는 곳
  for (const y of [0.42, -0.6, -1.13]) {
    mesh.box([0.638, y, -0.378], 0, 0.014, 0.07, 0.042, { color: shade(DARK, 0.75) });
    mesh.box([0.63, y, -0.36], 0, 0.014, 0.064, 0.003, { color: TRIM });
  }
  // 핸들 축
  beam(mesh, [0.52, 0, -0.35], [0.8, 0, -0.44], 0.09, 0.08, DARK);

  // 앞유리 양쪽 기둥
  const pillar = shade(LINER, 0.82);
  beam(mesh, [1.17, 0.5, -0.36], [0.28, 0.45, 0.5], 0.045, 0.05, pillar);
  beam(mesh, [1.1, -1.24, -0.38], [0.3, -1.18, 0.5], 0.05, 0.05, pillar);
  // 거울을 붙든 막대
  beam(mesh, [0.635, -0.33, 0.21], [0.78, -0.34, 0.42], 0.018, 0.018, DARK);
  beam(mesh, [0.9, 0.66, -0.2], [0.92, 0.56, -0.33], 0.05, 0.05, DARK);
  beam(mesh, [1.13, -1.0, -0.25], [1.08, -1.27, -0.37], 0.06, 0.05, DARK);

  // 양쪽 문과 옆 기둥
  for (const [y, way] of [[0.55, 1], [-1.29, -1]] as const) {
    const panel = (x0: number, x1: number, z0: number, z1: number, inset: number, color: Rgb) => {
      const at = (x: number, z: number): Vec => [x, y - inset * way, z];
      const [a, b, c, d] = [at(x0, z0), at(x1, z0), at(x1, z1), at(x0, z1)];
      mesh.quad(way === 1 ? [b, a, d, c] : [a, b, c, d], { color });
    };
    panel(-1.7, 1.15, -0.95, -0.34, 0, PANEL);
    panel(-1.7, 1.15, -0.4, -0.34, 0.002, PAD);
    mesh.box([0.1, y - 0.03 * way, -0.56], 0, 0.36, 0.035, 0.045, { color: PAD });
    mesh.box([-0.28, y, -0.345], 0, 1.42, 0.03, 0.02, { color: DARK });
    beam(mesh, [-0.42, y, -0.34], [-0.52, y - 0.1 * way, 0.5], 0.06, 0.13, pillar);
    beam(mesh, [-1.35, y, -0.34], [-1.0, y - 0.12 * way, 0.5], 0.06, 0.2, pillar);
    beam(mesh, [0.3, y - 0.09 * way, 0.42], [-1.2, y - 0.12 * way, 0.42], 0.09, 0.06, pillar);
  }
  // 천장
  mesh.quad([[0.33, 0.55, 0.42], [-1.6, 0.55, 0.42], [-1.6, -1.29, 0.42], [0.33, -1.29, 0.42]], { color: LINER });
  // 옆자리와 뒷자리
  mesh.box([-0.28, -0.74, -0.75], 0, 0.09, 0.24, 0.6, { color: SEAT });
  mesh.box([-0.31, -0.74, -0.14], 0, 0.05, 0.13, 0.17, { color: SEAT });
  mesh.box([-1.35, -0.37, -0.75], 0, 0.1, 0.62, 0.55, { color: SEAT });
  return mesh.build();
}

/** 앞유리 너머로 보이는 보닛 */
function hood(): BufferGeometry {
  const mesh = new MeshBuilder();
  const [nx, ny] = [10, 14];
  const at = (i: number, j: number): Vec => {
    const u = i / nx;
    const v = (j / ny) * 2 - 1;
    return [1 + u * 1.5, -0.37 + v * (0.86 - u * u * 0.08), -0.385 - 0.02 * u - 0.115 * u ** 3 - 0.07 * Math.abs(v) ** 3];
  };
  const index = Array.from({ length: nx + 1 }, (_, i) =>
    Array.from({ length: ny + 1 }, (_, j) => {
      const ahead = new Vector3(...at(i + 0.5, j)).sub(new Vector3(...at(i - 0.5, j)));
      const aside = new Vector3(...at(i, j + 0.5)).sub(new Vector3(...at(i, j - 0.5)));
      return mesh.vertex(at(i, j), ahead.cross(aside).normalize().toArray(), 0, 0, PAINT, 0);
    }),
  );
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      mesh.triangle(index[i][j], index[i + 1][j], index[i + 1][j + 1]);
      mesh.triangle(index[i][j], index[i + 1][j + 1], index[i][j + 1]);
    }
  }
  return mesh.build();
}
