/**
 * 그림을 그리는 판.
 * 캔버스의 가장자리를 다듬을지는 켤 때 한 번만 정할 수 있다. 달리다가 바꾸면 따로 둔 판에 그린 다음 캔버스에 옮겨 붙인다.
 */
import { Camera, Mesh, PlaneGeometry, Scene, Vector2, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { pictureSkin } from './finish';

/** 가장자리를 다듬느라 겹쳐 그리는 수 */
export const SMOOTH = 4;

export class Board {
  private spare: { target: WebGLRenderTarget; scene: Scene } | null = null;
  private readonly size = new Vector2();
  private readonly camera = new Camera();

  /** smooth는 캔버스의 가장자리를 다듬게 켰는지 */
  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly smooth: boolean,
  ) {}

  /** 가장자리를 다듬거나(smooth) 다듬지 않고 paint가 그리는 것을 캔버스에 놓는다. */
  draw(smooth: boolean, paint: () => void): void {
    const { renderer, size } = this;
    if (smooth === this.smooth) {
      this.spare?.target.dispose();
      this.spare = null;
      paint();
      return;
    }
    const { target, scene } = (this.spare ??= this.make(smooth ? SMOOTH : 0));
    renderer.getDrawingBufferSize(size);
    target.setSize(size.x, size.y);
    renderer.setRenderTarget(target);
    paint();
    renderer.setRenderTarget(null);
    renderer.render(scene, this.camera);
  }

  private make(samples: number): { target: WebGLRenderTarget; scene: Scene } {
    const target = new WebGLRenderTarget(1, 1, { stencilBuffer: true, samples, resolveDepthBuffer: false });
    const sheet = new Mesh(new PlaneGeometry(2, 2), Object.assign(pictureSkin(target.texture), { depthTest: false, depthWrite: false }));
    sheet.frustumCulled = false;
    const scene = new Scene();
    scene.add(sheet);
    return { target, scene };
  }
}
