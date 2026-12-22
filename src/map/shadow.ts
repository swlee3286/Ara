/** 해 그림자. 해가 있는 쪽에서 깊이만 그려 둔 지도이고, 셰이더가 이것을 보고 그늘인지 안다. */
import {
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  OrthographicCamera,
  RedFormat,
  Scene,
  UnsignedShortType,
  WebGLRenderTarget,
  type IUniform,
  type Object3D,
  type Vector3,
  type WebGLRenderer,
} from 'three';

const HALF = new Matrix4().makeTranslation(0.5, 0.5, 0.5).multiply(new Matrix4().makeScale(0.5, 0.5, 0.5));

export class SunShadow {
  /** 그림자를 드리우는 것들 */
  readonly scene = new Scene();
  /** 셰이더에 넘길 지도, 자리를 지도 위의 자리로 바꾸는 행렬 */
  readonly map: IUniform<DepthTexture | null> = { value: null };
  readonly from: IUniform<Matrix4> = { value: new Matrix4() };
  private target: WebGLRenderTarget | null = null;
  private readonly camera: OrthographicCamera;

  /** reach는 가운데에서 그림자를 만드는 끝까지, high는 해 쪽으로 살피는 거리(m) */
  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly reach: number,
    private readonly high: number,
    density: number,
  ) {
    this.camera = new OrthographicCamera(-reach, reach, reach, -reach, high * 0.1, high * 1.9);
    this.scene.matrixWorldAutoUpdate = false;
    this.density = density;
  }

  /** 지도 한 변의 칸 수 */
  get density(): number {
    return this.target?.width ?? 0;
  }

  set density(size: number) {
    if (size === this.density) return;
    this.dispose();
    const map = new DepthTexture(size, size, UnsignedShortType);
    map.compareFunction = LessEqualCompare;
    map.minFilter = map.magFilter = LinearFilter;
    this.target = new WebGLRenderTarget(size, size, { format: RedFormat, depthTexture: map, stencilBuffer: false });
    // 처음 그리기 전에도 재질들이 이 지도를 가리킬 수 있게 자리를 잡아 둔다.
    this.renderer.initRenderTarget(this.target);
    this.map.value = map;
  }

  add(...objects: Object3D[]): void {
    for (const object of objects) {
      object.updateMatrixWorld(true);
      this.scene.add(object);
    }
  }

  /** at 둘레의 그림자를 새로 만든다. way는 해가 있는 쪽. 가장자리가 떨리지 않게 지도의 칸에 맞춰 옮긴다. */
  draw(way: Vector3, at: Vector3): void {
    const { renderer, reach, high, camera, density } = this;
    const right = camera.up.set(0, 1, 0).cross(way).normalize().clone();
    const over = way.clone().cross(right);
    const middle = at.clone();
    const step = (reach * 2 * 4) / density;
    for (const axis of [right, over]) {
      const d = at.dot(axis);
      middle.addScaledVector(axis, Math.round(d / step) * step - d);
    }
    camera.up.copy(over);
    camera.position.copy(middle).addScaledVector(way, high);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    this.from.value.copy(HALF).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.target?.depthTexture?.dispose();
    this.target?.dispose();
  }
}
