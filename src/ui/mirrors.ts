/** 룸미러와 사이드미러에 비치는 풍경, 후방 카메라가 보는 풍경. 한 번에 하나씩 돌아가며 새로 그린다. */
import { Mesh, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderTarget, type Camera, type Material, type Texture, type WebGLRenderer } from 'three';
import { simplify, type Light } from '../map/light';
import type { Detail, World } from '../map/world';
import { Guides } from './backup';
import { SMOOTH } from './board';
import { buildFlanks, buildRear } from './body';
import { carSkin, type Ride } from './finish';
import { EYE, MIRRORS, SCREEN, type MirrorName } from './shell';

interface Mirror {
  camera: PerspectiveCamera;
  target: WebGLRenderTarget;
  /** 뒷바퀴 축 바닥에서 잰 거울 자리 */
  at: Vector3;
  /** 차 앞쪽을 기준으로 거울이 보여 주는 방향 */
  way: Quaternion;
  /** 거울에 함께 비치는 내 차나 카메라 그림에 겹치는 안내선 */
  body: Mesh;
  /** 거울 그림의 가로와 세로 점 수 */
  size: [w: number, h: number];
}

/** 셈을 덜어 낸 그림에서는 거울 그림을 이만큼 줄이고, 화면 몇 장에 한 번만 새로 그린다. */
const PLAIN = { scale: 0.72, every: 2 };

/** 카메라는 -z를 바라본다. 차의 앞(+x)을 보고 위(+z)가 위쪽이 되게 하는 회전 */
export const FORWARD = new Quaternion(0.5, -0.5, -0.5, 0.5);
const Z = new Vector3(0, 0, 1);
const Y = new Vector3(0, 1, 0);

/** 왼쪽으로 yaw, 위로 pitch만큼 돌린 방향(라디안) */
export const aim = (yaw: number, pitch: number): Quaternion =>
  new Quaternion().setFromAxisAngle(Z, yaw).multiply(new Quaternion().setFromAxisAngle(Y, -pitch)).multiply(FORWARD);

/** 보는 쪽에서 이보다 옆으로 벗어난 거울은 화면에 보이지 않는다(라디안). */
const ASIDE = 0.95;

/** 깊이 가운데 내 차가 쓰는 몫 */
const FRONT = 0.02;

/**
 * 내 차를 먼저 그리고 그 뒤로 풍경을 그린다. 차에 가려 보이지 않는 풍경은 칠하지 않아도 되어 빠르다.
 * 차와 풍경은 카메라가 달라 깊이를 견줄 수 없으므로, 차가 늘 앞에 오게 깊이의 앞쪽을 차에만 준다.
 */
export function inFront(renderer: WebGLRenderer, car: Scene, inner: Camera, world: Scene, outer: Camera): void {
  const gl = renderer.getContext();
  gl.depthRange(0, FRONT);
  renderer.render(car, inner);
  gl.depthRange(FRONT, 1);
  renderer.render(world, outer);
  gl.depthRange(0, 1);
}

/** 앞유리처럼 풍경 위에 덧그리는 것. 차 안의 것에 가린 곳은 그리지 않는다. */
export function onTop(renderer: WebGLRenderer, scene: Scene, inner: Camera): void {
  const gl = renderer.getContext();
  gl.depthRange(0, FRONT);
  renderer.render(scene, inner);
  gl.depthRange(0, 1);
}

const degrees = Math.PI / 180;
/** 가운데 화면이 보이는 쪽(라디안) */
const SCREEN_WAY = Math.atan2(SCREEN.at.elements[13], SCREEN.at.elements[12]);

export class Mirrors {
  private readonly list: [MirrorName, Mirror][];
  /** 뒷범퍼 위에서 아래를 내려다보는 카메라 */
  private readonly rear: Mirror;
  private readonly guides = new Guides();
  private readonly scene = new Scene();
  private next = 0;
  private turn = 0;
  private plain = false;
  private frame = 0;

  constructor(light: Light, ride: Ride) {
    const make = (body: Mesh, w: number, h: number, wide: number, at: [number, number, number], yaw: number, pitch: number): Mirror => {
      const target = new WebGLRenderTarget(w, h, { stencilBuffer: true, samples: SMOOTH });
      const tall = 2 * Math.atan(Math.tan((wide * degrees) / 2) / (w / h));
      const camera = new PerspectiveCamera(tall / degrees, w / h, 0.4, 12000);
      return { camera, target, at: new Vector3(...at), way: aim(yaw * degrees, pitch * degrees), body, size: [w, h] };
    };
    const part = (skin: Material, shape: ReturnType<typeof buildRear>): Mesh => {
      const mesh = new Mesh(shape, skin);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    };
    const inside = part(carSkin(light, ride, { open: 0.5, indoors: true, sunny: false }), buildRear());
    const outside = part(carSkin(light, ride, { open: 1, indoors: false }), buildFlanks());
    this.list = [
      ['room', make(inside, 512, 132, 42, [1.5, 0, 1.3], 180, -2)],
      ['left', make(outside, 288, 184, 36, [2.0, 1.02, 0.98], 180 - 14, -3)],
      ['right', make(outside, 288, 180, 36, [2.0, -1.02, 0.98], 180 + 14, -3)],
    ];
    this.scene.add(this.guides);
    this.rear = make(this.guides, 384, 205, 116, [-0.97, 0, 0.94], 180, -31);
  }

  get textures(): Record<MirrorName | 'rear', Texture> {
    return Object.fromEntries([...this.list, ['rear', this.rear] as const].map(([name, m]) => [name, m.target.texture])) as Record<MirrorName | 'rear', Texture>;
  }

  /** 얼마나 자세히 그릴지 바꾼다. */
  tune({ plain }: Detail): void {
    if (plain === this.plain) return;
    this.plain = plain;
    simplify(this.scene, plain);
    const scale = plain ? PLAIN.scale : 1;
    for (const { target, size: [w, h] } of [...this.list.map(([, mirror]) => mirror), this.rear]) {
      target.samples = plain ? 0 : SMOOTH;
      target.setSize(Math.round(w * scale), Math.round(h * scale));
      target.dispose();
    }
  }

  /**
   * car는 차의 자세, p는 뒷바퀴 축 바닥, look은 고개를 돌린 각도. all이면 모두, 아니면 보이는 것 가운데 다음 하나만 그린다.
   * back은 후진할 때 앞바퀴가 꺾인 각도이다. 그동안에는 후방 카메라와 거울을 번갈아 그린다. 후진하지 않으면 null
   */
  draw(renderer: WebGLRenderer, world: World, p: Vector3, car: Quaternion, look: number, back: number | null, all = false): void {
    const near = (way: number) => all || Math.abs(way - look) < ASIDE;
    const seen = this.list.filter(([name]) => near(Math.atan2(MIRRORS[name].at[1], MIRRORS[name].at[0]))).map(([, mirror]) => mirror);
    const rear = back !== null && near(SCREEN_WAY) ? [this.rear] : [];
    // 후진할 때는 '최하'에서도 쉬지 않고 그려야 카메라가 뚝뚝 끊기지 않는다.
    if (!(seen.length + rear.length) || (this.plain && !all && back === null && ++this.frame % PLAIN.every)) return;
    if (back !== null) this.guides.bend(back);
    const one = rear.length && (!seen.length || this.turn++ % 2 === 0) ? rear : [seen[this.next++ % seen.length]];
    world.mirrored = true;
    for (const { camera, target, at, way, body } of all ? [...seen, ...rear] : one) {
      camera.position.copy(at).applyQuaternion(car).add(p);
      camera.quaternion.copy(car).multiply(way);
      // 내 차는 운전자의 눈을 기준으로 한 자리에서 본다.
      const inner = camera.clone();
      inner.position.set(at.x - EYE.x, at.y - EYE.y, at.z - EYE.z);
      inner.quaternion.copy(way);
      for (const part of this.scene.children) part.visible = part === body;
      renderer.setRenderTarget(target);
      renderer.clear();
      inFront(renderer, this.scene, inner, world.scene, camera);
    }
    renderer.setRenderTarget(null);
    world.mirrored = false;
  }
}
