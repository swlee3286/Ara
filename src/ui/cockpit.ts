/**
 * 운전석 화면. 움직이지 않는 차 안쪽과 바깥쪽, 돌아가는 핸들, 방향지시등 막대, 거울 유리와 계기판을 모은다.
 * 자리는 모두 운전자의 눈을 기준으로 한다(x는 앞, y는 왼쪽, z는 위).
 */
import { Matrix4, Mesh, Scene, ShapeGeometry, Shape, Vector2, Vector3, type BufferGeometry, type Quaternion, type Texture } from 'three';
import { simplify, type Light } from '../map/light';
import type { MapData } from '../map/types';
import type { Detail } from '../map/world';
import { buildBody } from './body';
import { buildCabin, CLUSTER, FACE, MIRRORS, SCREEN, stalk, TOWARD, type MirrorName } from './cabin';
import { Cluster, type Dials } from './cluster';
import { carSkin, flatSkin, pictureSkin, type CabinLight } from './finish';
import { oval, place, roundRect, type Outline } from './model';
import { Navi } from './navi';
import { buildWheel } from './wheel';

/** 앞바퀴가 꺾이는 각도보다 핸들이 몇 배 더 돌아가는지 */
const RATIO = 14;
/** 핸들의 가운데와 뒤로 누운 각도 */
const HUB = new Vector3(0.5, 0, -0.338);
const TILT = 0.38;
/** 방향지시등을 켰을 때 막대가 움직이는 각도 */
const FLICK = 0.13;
/** 그리는 차례. 가까운 것부터 그려서 뒤에 가려질 곳을 칠하지 않는다. */
const ORDER = { wheel: 0, screens: 1, inside: 2, outside: 3 };

/** 둘레를 채운 판에 그림을 붙인다. 거울은 좌우를 뒤집는다. */
function sheet(outline: Outline, w: number, h: number, flipped = false): BufferGeometry {
  const shape = new ShapeGeometry(new Shape(outline(0).map(([x, y]) => new Vector2(x, y))));
  const [p, uv] = [shape.getAttribute('position'), shape.getAttribute('uv')];
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + ((flipped ? -1 : 1) * p.getX(i)) / w, 0.5 + p.getY(i) / h);
  return shape;
}

export class Cockpit {
  readonly scene = new Scene();
  private readonly cluster = new Cluster();
  readonly navi: Navi;
  private readonly wheel: Mesh;
  private readonly shade: Mesh;
  private readonly lever: Mesh;
  private readonly lamps: Record<'left' | 'right', Mesh>;
  private tilt = 0;

  constructor(
    private readonly cabin: CabinLight,
    light: Light,
    mirrors: Record<MirrorName, Texture>,
    map: MapData,
  ) {
    const { ride } = cabin;
    this.navi = new Navi(map);
    const inside = buildCabin();
    for (const part of inside) cabin.block(part);
    const skin = carSkin(light, ride, { open: cabin.bake(inside[0]), indoors: true });
    for (const part of inside) this.add(new Mesh(part, skin), ORDER.inside);
    this.add(new Mesh(buildBody(), carSkin(light, ride, { open: 1, indoors: false })), ORDER.outside);

    const touch = carSkin(light, ride, { open: 0.9, indoors: true });
    const wheel = buildWheel();
    this.shade = cabin.block(wheel);
    this.wheel = this.add(new Mesh(wheel, touch), ORDER.wheel);
    this.wheel.matrixAutoUpdate = false;
    this.lever = this.add(new Mesh(stalk(1), touch), ORDER.wheel);
    this.add(new Mesh(stalk(-1), touch), ORDER.wheel);

    for (const [name, { at, w, h, round }] of Object.entries(MIRRORS) as [MirrorName, (typeof MIRRORS)[MirrorName]][]) {
      this.add(new Mesh(sheet(roundRect(w, h, round, 8), w, h, true), pictureSkin(mirrors[name], [0.9, 0.92, 0.94])), ORDER.screens, place(at, FACE));
    }
    this.add(new Mesh(sheet(roundRect(CLUSTER.w, CLUSTER.h, 0.012), CLUSTER.w, CLUSTER.h), pictureSkin(this.cluster.texture)), ORDER.screens, place(CLUSTER.at, FACE));

    const [w, h] = [SCREEN.w - 0.012, SCREEN.h - 0.012];
    const lift = new Matrix4().makeTranslation(0, 0, 0.0004);
    this.add(new Mesh(sheet(roundRect(w, h, 0.007), w, h), pictureSkin(this.navi.texture)), ORDER.screens, place(SCREEN.at, TOWARD).multiply(lift));

    // 사이드미러에 달린 방향지시등
    const lamp = (name: 'left' | 'right') => {
      const { at, w, h } = MIRRORS[name];
      const way = name === 'left' ? -1 : 1;
      const spot = place(at, FACE).multiply(new Matrix4().makeTranslation((w / 2 + 0.0055) * way, 0, 0.0072));
      return this.add(new Mesh(sheet(oval(w * 0.05, h * 0.5, 3), 1, 1), flatSkin('#ffa21f')), ORDER.screens, spot);
    };
    this.lamps = { left: lamp('left'), right: lamp('right') };
  }

  private add(mesh: Mesh, order: number, at?: Matrix4): Mesh {
    mesh.renderOrder = order;
    if (at) {
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(at);
    }
    this.scene.add(mesh);
    return mesh;
  }

  /** 얼마나 자세히 그릴지 바꾼다. */
  tune({ plain }: Detail): void {
    simplify(this.scene, plain);
    this.cabin.dark = plain;
    this.navi.rate = plain ? 6 : 15;
  }

  /** eye는 눈의 자리, body는 차체의 자세. dt는 지난 시간(초) */
  update(eye: Vector3, body: Quaternion, heading: number, steer: number, dials: Dials, dt: number): void {
    const turn = steer * RATIO;
    this.wheel.matrix
      .makeBasis(new Vector3(0, -1, 0), new Vector3(Math.sin(TILT), 0, Math.cos(TILT)), new Vector3(-Math.cos(TILT), 0, Math.sin(TILT)))
      .setPosition(HUB)
      .multiply(new Matrix4().makeRotationZ(turn));
    this.shade.matrix.copy(this.wheel.matrix);
    this.cabin.update(eye, body, heading, turn);

    const to = dials.signal === 'left' ? -FLICK : dials.signal === 'right' ? FLICK : 0;
    this.tilt += (to - this.tilt) * (1 - Math.exp(-dt * 22));
    this.lever.rotation.x = this.tilt;
    this.lever.position.set(0, 0, 0.345 * (Math.cos(this.tilt) - 1)).add(new Vector3(0, -Math.sin(this.tilt) * 0.345, 0));
    this.lamps.left.visible = dials.lit === 'left';
    this.lamps.right.visible = dials.lit === 'right';
    this.cluster.show(dials);
  }
}
