/** 나무와 가로등 하나의 모양. 같은 모양을 여러 곳에 찍어 그린다. */
import { BufferAttribute, BufferGeometry, IcosahedronGeometry } from 'three';
import { random } from './random';
import { blend, rgb, shade, type Rgb } from './mesh';
import type { PlantKind } from './plants';

class Shape {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];

  private triangle(a: number[], b: number[], c: number[], colors: Rgb[]): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...n) || 1;
    [a, b, c].forEach((p, i) => {
      this.position.push(...p);
      this.normal.push(n[0] / size, n[1] / size, n[2] / size);
      this.color.push(...colors[i]);
    });
  }

  /** 울퉁불퉁한 잎 덩어리. 아래쪽은 그늘져 어둡다. */
  blob(x: number, y: number, z: number, r: number, tall: number, detail: number, color: Rgb, seed: number): void {
    const ball = new IcosahedronGeometry(1, detail).getAttribute('position');
    const jitter = new Map<string, number>();
    const next = random(seed);
    const at = (i: number): number[] => {
      const p = [ball.getX(i), ball.getY(i), ball.getZ(i)];
      const key = p.map((v) => v.toFixed(2)).join();
      if (!jitter.has(key)) jitter.set(key, 0.86 + next() * 0.28);
      const k = jitter.get(key)!;
      return [x + p[0] * r * k, y + p[1] * r * k, z + p[2] * r * tall * k];
    };
    const tint = (p: number[]) => shade(color, 0.66 + 0.5 * Math.min(1, Math.max(0, (p[2] - z) / (r * tall * 2) + 0.5)));
    for (let i = 0; i < ball.count; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      this.triangle(a, b, c, [tint(a), tint(b), tint(c)]);
    }
  }

  /** 위로 갈수록 좁아지는 기둥이나 원뿔. 바닥 면은 만들지 않는다. */
  cone(z0: number, z1: number, r0: number, r1: number, sides: number, low: Rgb, high: Rgb, x = 0, y = 0): void {
    const ring = (r: number, z: number) =>
      Array.from({ length: sides }, (_, i) => [x + r * Math.cos((i / sides) * Math.PI * 2), y + r * Math.sin((i / sides) * Math.PI * 2), z]);
    const [a, b] = [ring(r0, z0), ring(r1, z1)];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.triangle(a[i], a[j], b[j], [low, low, high]);
      if (r1 > 0.001) this.triangle(a[i], b[j], b[i], [low, high, high]);
    }
  }

  /** 두 점을 잇는 네모 막대 */
  bar(a: number[], b: number[], w: number, color: Rgb): void {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const flat = Math.hypot(d[0], d[1]);
    const s = flat > 1e-6 ? [-d[1] / flat, d[0] / flat, 0] : [1, 0, 0];
    const len = Math.hypot(...d) || 1;
    const t = [(d[1] * s[2] - d[2] * s[1]) / len, (d[2] * s[0] - d[0] * s[2]) / len, (d[0] * s[1] - d[1] * s[0]) / len];
    const corner = (p: number[], i: number, j: number) => p.map((v, k) => v + (s[k] * i + t[k] * j) * w);
    const around = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    around.forEach(([i, j], n) => {
      const [k, l] = around[(n + 1) % 4];
      const q = [corner(a, i, j), corner(a, k, l), corner(b, k, l), corner(b, i, j)];
      this.triangle(q[0], q[1], q[2], [color, color, color]);
      this.triangle(q[0], q[2], q[3], [color, color, color]);
    });
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const BARK = rgb('#6d5844');
const LEAF = rgb('#7fa552');
const PINE = rgb('#4f7a4c');
const POLE = rgb('#9aa1a6');

export function plantShape(kind: PlantKind): BufferGeometry {
  const shape = new Shape();
  switch (kind) {
    case 'street':
      shape.cone(0, 2.5, 0.15, 0.1, 5, BARK, BARK);
      shape.blob(0, 0, 4.1, 1.75, 1.15, 1, LEAF, 11);
      break;
    case 'broad':
      shape.cone(0, 2.2, 0.18, 0.12, 4, BARK, BARK);
      shape.blob(0.3, 0.1, 4.1, 2.3, 1.05, 0, LEAF, 21);
      shape.blob(-0.5, -0.3, 5.6, 1.7, 1, 0, shade(LEAF, 1.08), 22);
      break;
    case 'pine':
      shape.cone(0, 1.6, 0.17, 0.14, 4, BARK, BARK);
      shape.cone(1.3, 4.4, 2, 0.5, 6, shade(PINE, 0.7), PINE);
      shape.cone(3.3, 6.2, 1.5, 0.3, 6, shade(PINE, 0.75), blend(PINE, LEAF, 0.25));
      shape.cone(5.2, 7.8, 0.95, 0, 6, shade(PINE, 0.8), blend(PINE, LEAF, 0.4));
      break;
    case 'bush':
      shape.blob(0, 0, 0.55, 0.85, 0.75, 0, shade(LEAF, 0.9), 31);
      break;
    case 'lamp':
      shape.cone(0, 8, 0.1, 0.06, 5, POLE, POLE);
      shape.bar([0, 0, 8], [2.1, 0, 8.45], 0.045, POLE);
      shape.bar([1.7, 0, 8.4], [2.6, 0, 8.5], 0.12, shade(POLE, 0.75));
      break;
  }
  return shape.build();
}
