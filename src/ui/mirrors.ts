/** 룸미러와 사이드미러에 비치는 풍경. 한 번에 하나씩 돌아가며 새로 그린다. */
import { PerspectiveCamera, Quaternion, SRGBColorSpace, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import type { World } from '../map/world';
import { BodyScene, cabin, flanks } from './body';
import type { MirrorName } from './cockpit';

interface Mirror {
  camera: PerspectiveCamera;
  target: WebGLRenderTarget;
  /** 뒷바퀴 축 바닥에서 잰 거울 자리 */
  at: Vector3;
  /** 차 앞쪽을 기준으로 거울이 보여 주는 방향 */
  way: Quaternion;
  /** 거울에 함께 비치는 내 차 */
  body: BodyScene;
}

/** 카메라는 -z를 바라본다. 차의 앞(+x)을 보고 위(+z)가 위쪽이 되게 하는 회전 */
export const FORWARD = new Quaternion(0.5, -0.5, -0.5, 0.5);
const Z = new Vector3(0, 0, 1);
const Y = new Vector3(0, 1, 0);

/** 왼쪽으로 yaw, 위로 pitch만큼 돌린 방향(라디안) */
export const aim = (yaw: number, pitch: number): Quaternion =>
  new Quaternion().setFromAxisAngle(Z, yaw).multiply(new Quaternion().setFromAxisAngle(Y, -pitch)).multiply(FORWARD);

const degrees = Math.PI / 180;

export class Mirrors {
  private readonly list: [MirrorName, Mirror][];
  private next = 0;

  constructor() {
    const make = (body: BodyScene, w: number, h: number, wide: number, at: [number, number, number], yaw: number, pitch: number): Mirror => {
      const target = new WebGLRenderTarget(w, h, { stencilBuffer: true, samples: 4 });
      target.texture.colorSpace = SRGBColorSpace;
      const tall = 2 * Math.atan(Math.tan((wide * degrees) / 2) / (w / h));
      const camera = new PerspectiveCamera(tall / degrees, w / h, 0.4, 1500);
      return { camera, target, at: new Vector3(...at), way: aim(yaw * degrees, pitch * degrees), body };
    };
    const [inside, outside] = [new BodyScene(cabin()), new BodyScene(flanks())];
    this.list = [
      ['room', make(inside, 512, 132, 44, [1.5, 0, 1.3], 180, -2)],
      ['left', make(outside, 288, 184, 36, [2.0, 1.02, 0.98], 180 - 14, -3)],
      ['right', make(outside, 288, 180, 36, [2.0, -1.02, 0.98], 180 + 14, -3)],
    ];
  }

  get textures(): Record<MirrorName, Texture> {
    return Object.fromEntries(this.list.map(([name, m]) => [name, m.target.texture])) as Record<MirrorName, Texture>;
  }

  /** car는 차의 자세, p는 뒷바퀴 축 바닥 */
  draw(renderer: WebGLRenderer, world: World, p: Vector3, car: Quaternion, heading: number, all = false): void {
    world.mirrored = true;
    for (let i = 0; i < (all ? this.list.length : 1); i++) {
      const [, { camera, target, at, way, body }] = this.list[this.next];
      this.next = (this.next + 1) % this.list.length;
      camera.position.copy(at).applyQuaternion(car).add(p);
      camera.quaternion.copy(car).multiply(way);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(world.scene, camera);
      // 내 차는 차를 기준으로 한 자리에서 그 위에 덧그린다.
      camera.position.copy(at);
      camera.quaternion.copy(way);
      body.turn(heading);
      renderer.clearDepth();
      renderer.render(body.scene, camera);
    }
    renderer.setRenderTarget(null);
    world.mirrored = false;
  }
}
