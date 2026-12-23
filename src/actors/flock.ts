/** 같은 모양을 여러 자리에 그리는 것. 움직이는 것이라 화면을 그릴 때마다 자리를 다시 담는다. */
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type BufferGeometry, type Material } from 'three';

export class Flock {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  private readonly lists: InstancedBufferAttribute[];

  /** traits는 하나마다 담을 값의 이름. 모두 숫자 넷씩이다. room은 가장 많을 때의 수이거나, 자리를 함께 쓸 다른 것 */
  constructor(shape: BufferGeometry, material: Material, traits: readonly string[], room: number | Flock, order = 0) {
    const geometry = new InstancedBufferGeometry();
    for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(shape.getIndex());
    geometry.boundingSphere = shape.boundingSphere;
    this.lists = room instanceof Flock ? room.lists : traits.map(() => new InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(DynamicDrawUsage));
    traits.forEach((name, i) => geometry.setAttribute(name, this.lists[i]));
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.count = 0;
  }

  get count(): number {
    return this.mesh.geometry.instanceCount;
  }

  set count(n: number) {
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }

  /** 하나를 더한다. 값은 이름의 순서대로 넷씩 */
  put(...values: readonly (readonly [number, number, number, number])[]): void {
    const i = this.mesh.geometry.instanceCount++;
    values.forEach((v, k) => this.lists[k].setXYZW(i, ...v));
  }

  /** 새로 담은 자리를 그래픽 장치에 보낸다. */
  done(): void {
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const list of this.lists) {
      list.clearUpdateRanges();
      list.addUpdateRange(0, this.count * 4);
      list.needsUpdate = true;
    }
  }
}
