/** 해 그림자. 해가 있는 쪽에서 깊이만 그려 둔 지도이고, 셰이더가 이것을 보고 그늘인지 안다. */
import { DepthTexture, LessEqualCompare, LinearFilter, Matrix4, OrthographicCamera, RedFormat, Scene, UnsignedShortType, Vector3, WebGLRenderTarget, type Object3D, type WebGLRenderer } from 'three';

/** 그림자를 만드는 넓이(가운데에서 끝까지, m) */
export const REACH = 105;
/** 이만큼 옮겨 가면 새로 만든다. */
const STEP = 12;
const HIGH = 330;

export class SunShadow {
  /** 그림자를 드리우는 것들. 움직이지 않는 것만 담는다. */
  readonly scene = new Scene();
  readonly from = new Matrix4();
  readonly spot = new Vector3(Infinity, Infinity, 0);
  readonly map: DepthTexture;
  private readonly target: WebGLRenderTarget;
  private readonly camera = new OrthographicCamera(-REACH, REACH, REACH, -REACH, 40, HIGH * 2 - 40);

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly way: Vector3,
    private readonly density: number,
  ) {
    this.map = new DepthTexture(density, density, UnsignedShortType);
    this.map.compareFunction = LessEqualCompare;
    this.map.minFilter = this.map.magFilter = LinearFilter;
    this.target = new WebGLRenderTarget(density, density, { format: RedFormat, depthTexture: this.map, stencilBuffer: false });
    // 처음 그리기 전에도 재질들이 이 지도를 가리킬 수 있게 자리를 잡아 둔다.
    renderer.initRenderTarget(this.target);
    this.scene.matrixWorldAutoUpdate = false;
    this.spot.z = 1 / density;
  }

  add(...objects: Object3D[]): void {
    for (const object of objects) {
      object.updateMatrixWorld(true);
      this.scene.add(object);
    }
  }

  /** (x, y)로 옮길 때가 되었는지 */
  isStale(x: number, y: number): boolean {
    return !(Math.hypot(x - this.spot.x, y - this.spot.y) < STEP);
  }

  /** (x, y) 둘레의 그림자를 새로 만든다. 가장자리가 떨리지 않게 지도의 칸에 맞춰 옮긴다. */
  draw(x: number, y: number): void {
    const { renderer, way, camera, target, density } = this;
    const right = new Vector3(0, 1, 0).cross(way).normalize();
    const over = way.clone().cross(right);
    const at = new Vector3(x, y, 0);
    const step = (REACH * 2 * 4) / density;
    const slip = (axis: Vector3) => Math.round(at.dot(axis) / step) * step - at.dot(axis);
    at.addScaledVector(right, slip(right)).addScaledVector(over, slip(over));
    camera.up.copy(over);
    camera.position.copy(at).addScaledVector(way, HIGH);
    camera.lookAt(at);
    camera.updateMatrixWorld();
    this.from
      .makeTranslation(0.5, 0.5, 0.5 - 0.0002)
      .multiply(new Matrix4().makeScale(0.5, 0.5, 0.5))
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    this.spot.set(x, y, this.spot.z);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.target.dispose();
    this.map.dispose();
  }
}
