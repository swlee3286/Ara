/** 삼각형을 모아 three.js 모양 하나로 만든다. */
import { Box3, BufferAttribute, BufferGeometry, Color, ShapeUtils, Sphere, Vector2, Vector3 } from 'three';
import type { Layer } from './layers';
import { layerIndex } from './layers';
import { signedArea } from './geom';
import type { Pt } from './types';

export type Rgb = readonly [r: number, g: number, b: number];
type Vec3 = readonly number[];

/** 화면에서 보는 색(#rrggbb)을 조명 계산에 쓰는 값으로 바꾼다. */
export function rgb(hex: string): Rgb {
  const { r, g, b } = new Color(hex);
  return [r, g, b];
}
export const shade = (color: Rgb, by: number): Rgb => [color[0] * by, color[1] * by, color[2] * by];
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const WHITE: Rgb = [1, 1, 1];

/** 다각형을 삼각형으로 나눈다. 돌려주는 번호는 바깥 고리와 구멍을 이어 붙인 순서이다. */
export function triangulate(outer: readonly Pt[], holes: readonly (readonly Pt[])[] = []): number[][] {
  const ring = (pts: readonly Pt[]) => pts.map((p) => new Vector2(p[0], p[1]));
  return ShapeUtils.triangulateShape(ring(outer), holes.map(ring));
}

export class MeshBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly layer: number[] = [];
  private readonly index: number[] = [];

  get triangles(): number {
    return this.index.length / 3;
  }

  vertex(p: Vec3, n: Vec3, u: number, v: number, color: Rgb, layer: number): number {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.color.push(color[0], color[1], color[2]);
    this.layer.push(layer);
    return this.layer.length - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** 네 점은 바깥에서 볼 때 반시계 방향. 무늬는 a→b가 가로, a→d가 세로이다. */
  quad(
    [a, b, c, d]: readonly [Vec3, Vec3, Vec3, Vec3],
    { color = WHITE, top = color, layer = 'plain', uv = [0, 0, 1, 1] }: { color?: Rgb; top?: Rgb; layer?: Layer; uv?: readonly number[] } = {},
  ): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(n[0], n[1], n[2]) || 1;
    n = n.map((k) => k / size);
    const l = layerIndex(layer);
    const [u0, v0, u1, v1] = uv;
    const i = this.vertex(a, n, u0, v0, color, l);
    this.vertex(b, n, u1, v0, color, l);
    this.vertex(c, n, u1, v1, top, l);
    this.vertex(d, n, u0, v1, top, l);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** 위(up=1)나 아래(-1)를 보는 평평한 면. 무늬는 지도 좌표를 tile로 나눠 붙인다. */
  polygon(
    outer: readonly Pt[],
    holes: readonly (readonly Pt[])[],
    z: number,
    { color = WHITE, layer = 'plain', tile = 1, up = 1 }: { color?: Rgb; layer?: Layer; tile?: number; up?: 1 | -1 } = {},
  ): void {
    const l = layerIndex(layer);
    const all = [...outer, ...holes.flat()];
    const base = this.layer.length;
    for (const p of all) this.vertex([p[0], p[1], z], [0, 0, up], p[0] / tile, p[1] / tile, color, l);
    for (const [a, b, c] of triangulate(outer, holes)) {
      const ccw = signedArea([all[a], all[b], all[c]]) > 0;
      if (ccw === up > 0) this.index.push(base + a, base + b, base + c);
      else this.index.push(base + a, base + c, base + b);
    }
  }

  /** 네모 상자. 가운데 바닥 점, 가로 방향, 반쪽 길이(가로, 세로), 높이 */
  box(
    [x, y, z]: Vec3,
    heading: number,
    along: number,
    across: number,
    height: number,
    style: { color?: Rgb; top?: Rgb; layer?: Layer; bottom?: boolean } = {},
  ): void {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const at = (f: number, r: number, h: number): Vec3 => [x + c * f + s * r, y + s * f - c * r, z + h];
    const ring = [at(along, across, 0), at(along, -across, 0), at(-along, -across, 0), at(-along, across, 0)];
    const lid = [at(along, across, height), at(along, -across, height), at(-along, -across, height), at(-along, across, height)];
    const side = { color: style.color, layer: style.layer };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad([ring[i], ring[j], lid[j], lid[i]], side);
    }
    this.quad([lid[0], lid[1], lid[2], lid[3]], { color: style.top ?? style.color, layer: style.layer });
    if (style.bottom) this.quad([ring[3], ring[2], ring[1], ring[0]], side);
  }

  /** 점들을 매끈하게 잇는 둥근 막대 */
  tube(path: readonly Vec3[], radii: readonly number[], sides: number, color: Rgb, layer: Layer = 'plain'): void {
    const l = layerIndex(layer);
    const at = path.map((p) => new Vector3(p[0], p[1], p[2]));
    let side = new Vector3();
    const rings = at.map((p, i) => {
      const way = at[Math.min(at.length - 1, i + 1)].clone().sub(at[Math.max(0, i - 1)]).normalize();
      // 앞 고리의 옆 방향을 이어받아야 막대가 꼬이지 않는다.
      side = i ? side.addScaledVector(way, -side.dot(way)) : Math.abs(way.z) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1).cross(way);
      side.addScaledVector(way, -side.dot(way)).normalize();
      const out = way.clone().cross(side);
      return Array.from({ length: sides + 1 }, (_, k) => {
        const a = (k / sides) * Math.PI * 2;
        const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(out, Math.sin(a));
        return this.vertex(p.clone().addScaledVector(n, radii[Math.min(i, radii.length - 1)]).toArray(), n.toArray(), k / sides, i, color, l);
      });
    });
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const [a, b, c, d] = [rings[i - 1][k], rings[i - 1][k + 1], rings[i][k + 1], rings[i][k]];
        this.index.push(a, b, c, a, c, d);
      }
    }
  }

  /** 꼭짓점은 함께 쓰면서 삼각형만 나눠 담은 여러 모양. ends는 조각마다 끝나는 삼각형 번호 */
  split(ends: readonly number[]): BufferGeometry[] {
    const all = this.build();
    const index = all.getIndex()!.array;
    return ends.map((end, i) => {
      const part = new BufferGeometry();
      for (const [name, attribute] of Object.entries(all.attributes)) part.setAttribute(name, attribute);
      const list = index.slice((ends[i - 1] ?? 0) * 3, end * 3);
      part.setIndex(new BufferAttribute(list, 1));
      const box = new Box3();
      const p = new Vector3();
      for (const k of list) box.expandByPoint(p.fromBufferAttribute(all.getAttribute('position'), k));
      part.boundingSphere = box.getBoundingSphere(new Sphere());
      return part;
    });
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    geometry.setAttribute('layer', new BufferAttribute(new Float32Array(this.layer), 1));
    const many = this.layer.length > 65535;
    geometry.setIndex(new BufferAttribute(many ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}
