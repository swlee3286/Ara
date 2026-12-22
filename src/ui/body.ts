/** 거울에 함께 비치는 내 차. 뒷바퀴 축 바닥이 (0, 0, 0)이고 x는 앞, y는 왼쪽, z는 위이다. */
import { DirectionalLight, HemisphereLight, Mesh, MeshLambertMaterial, Scene, Vector3, type BufferGeometry } from 'three';
import { BODY } from '../car/car';
import { MeshBuilder, rgb } from '../map/mesh';
import { sunDirection } from '../map/light';

const PAINT = rgb('#c3ced8');
const GLASS = rgb('#2c343c');
const DARK = rgb('#26292d');
const LINER = rgb('#6f6c66');

/** 사이드미러에 보이는 차 옆면 */
export function flanks(): BufferGeometry {
  const mesh = new MeshBuilder();
  const { back, side } = BODY;
  const front = 2.1;
  for (const way of [1, -1]) {
    const wall = (y0: number, z0: number, y1: number, z1: number, from: number, to: number, color = PAINT) => {
      const [a, b] = [[from, y0 * way, z0], [to, y0 * way, z0]];
      const [c, d] = [[to, y1 * way, z1], [from, y1 * way, z1]];
      mesh.quad(way === 1 ? [b, a, d, c] : [a, b, c, d], { color });
    };
    wall(side - 0.04, 0.24, side, 0.62, -back, front);
    wall(side, 0.62, side - 0.05, 0.93, -back, front);
    wall(side - 0.05, 0.93, side - 0.24, 1.36, -0.35, front, GLASS);
    wall(side - 0.24, 1.36, side - 0.34, 1.44, -0.35, front);
    // 손잡이와 뒷바퀴
    mesh.box([1.0, side * way, 0.8], 0, 0.1, 0.015, 0.025, { color: DARK });
    mesh.box([0, (side - 0.03) * way, 0], 0, 0.3, 0.04, 0.55, { color: DARK });
  }
  return mesh.build();
}

/** 룸미러에 보이는 뒷유리 테두리와 뒷자리 */
export function cabin(): BufferGeometry {
  const mesh = new MeshBuilder();
  const x = -0.7;
  const pane = (y0: number, y1: number, z0: number, z1: number, color = LINER) =>
    mesh.quad([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], { color });
  pane(-1.2, 1.2, 1.425, 1.8);
  pane(-1.2, 1.2, 0.4, 1.0, DARK);
  pane(-1.2, -0.72, 0.4, 1.8);
  pane(0.72, 1.2, 0.4, 1.8);
  for (const y of [-0.42, 0.42]) mesh.box([-0.3, y, 0.7], 0, 0.05, 0.14, 0.4, { color: DARK });
  return mesh.build();
}

/** 차 모양 하나를 햇빛과 함께 담은 장면 */
export class BodyScene {
  readonly scene = new Scene();
  private readonly sun = new DirectionalLight('#fff1d8', 1.8);

  constructor(shape: BufferGeometry) {
    this.scene.add(new Mesh(shape, new MeshLambertMaterial({ vertexColors: true })));
    this.scene.add(this.sun, this.sun.target, new HemisphereLight('#dfe9f2', '#6f6a60', 1.6));
  }

  /** 차가 바라보는 방향에 맞춰 햇빛을 돌린다. */
  turn(heading: number): void {
    this.sun.position.copy(sunDirection()).applyAxisAngle(new Vector3(0, 0, 1), -heading);
  }
}
