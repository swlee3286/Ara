/** 같은 모양을 여러 자리에 그리는 것. 움직이는 것이라 화면을 그릴 때마다 자리를 다시 담는다. */
import { DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, type BufferGeometry, type Material } from 'three';

/** 모양의 단계: 가까이에서 볼 고운 것, 보통 것, 멀리서 볼 단순한 것 */
export const GRADES = ['fine', 'rough', 'far'] as const;
export type Grade = (typeof GRADES)[number];

export class Flock {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  /** 하나마다의 값을 차례로 늘어놓은 것 */
  private readonly list: InstancedInterleavedBuffer;

  /** traits는 하나마다 담을 값의 이름. 모두 숫자 넷씩이다. room은 가장 많을 때의 수 */
  constructor(shape: BufferGeometry, material: Material, traits: readonly string[], room: number, order = 0) {
    const geometry = new InstancedBufferGeometry();
    for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(shape.getIndex());
    geometry.boundingSphere = shape.boundingSphere;
    const size = traits.length * 4;
    this.list = new InstancedInterleavedBuffer(new Float32Array(room * size), size);
    this.list.setUsage(DynamicDrawUsage);
    traits.forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.list, 4, i * 4)));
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
  put(...parts: readonly (readonly number[])[]): void {
    let i = this.mesh.geometry.instanceCount++ * this.list.stride;
    for (const part of parts) for (const v of part) this.list.array[i++] = v;
  }

  /** 새로 담은 자리를 그래픽 장치에 보낸다. */
  done(): void {
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.list.clearUpdateRanges();
    this.list.addUpdateRange(0, this.count * this.list.stride);
    this.list.needsUpdate = true;
  }
}
