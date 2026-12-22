/** 고운 화면의 나무. 잎 한 줌을 그린 조각을 여러 장 겹쳐 나무 모양을 만든다. */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshLambertMaterial,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { PlantKind } from '../plants';
import { random } from '../random';
import { finish, type Light } from './light';
import { LEAF_LIGHT } from './skin';

const SIZE = 1024;
const HALF = SIZE / 2;

/** 그림 한 장을 넷으로 나눠 쓴다: 넓은 잎 두 가지, 솔잎, 나무껍질 */
type Part = 0 | 1 | 2 | 3;
const [LEAF_A, LEAF_B, NEEDLE, BARK]: Part[] = [0, 1, 2, 3];

/** 색 그림과 모양 그림을 따로 그려야 잎 가장자리에 검은 테가 생기지 않는다. */
function paintLeaves(shape: boolean): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = shape ? '#000000' : '#5d7a36';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const ink = (color: string) => (shape ? '#ffffff' : color);

  const cluster = (ox: number, oy: number, seed: number, count: number, long: number, wide: number, hue: number) => {
    const r = random(seed);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, HALF, HALF);
    ctx.clip();
    ctx.translate(ox + HALF / 2, oy + HALF / 2);
    ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + r() * 0.5;
      ctx.strokeStyle = ink('#5b4a35');
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(Math.cos(a) * 90, Math.sin(a) * 90, Math.cos(a + 0.3) * 190, Math.sin(a + 0.3) * 190);
      ctx.stroke();
    }
    for (let i = 0; i < count; i++) {
      const far = Math.sqrt(r()) * (HALF / 2 - long * 0.62);
      const a = r() * Math.PI * 2;
      const size = 0.7 + r() * 0.5;
      ctx.save();
      ctx.translate(Math.cos(a) * far, Math.sin(a) * far);
      ctx.rotate(a + (r() - 0.5) * 2.2);
      ctx.scale(size, size * (0.65 + r() * 0.35));
      const light = 25 + r() * 17;
      ctx.fillStyle = ink(`hsl(${hue + (r() - 0.5) * 16} ${38 + r() * 14}% ${light}%)`);
      ctx.beginPath();
      ctx.moveTo(-long / 2, 0);
      ctx.bezierCurveTo(-long * 0.22, -wide, long * 0.24, -wide * 0.8, long / 2, 0);
      ctx.bezierCurveTo(long * 0.24, wide * 0.8, -long * 0.22, wide, -long / 2, 0);
      ctx.fill();
      if (!shape) {
        ctx.strokeStyle = `hsl(${hue - 6} 36% ${light + 12}%)`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-long * 0.45, 0);
        ctx.lineTo(long * 0.42, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  };
  cluster(0, 0, 3, 230, 58, 17, 88);
  cluster(HALF, 0, 8, 250, 50, 16, 82);

  // 솔잎 뭉치
  const r = random(5);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, HALF, HALF, HALF);
  ctx.clip();
  for (let i = 0; i < 70; i++) {
    const [x, y] = [30 + r() * (HALF - 60), HALF + 40 + r() * (HALF - 80)];
    if (Math.hypot(x - HALF / 2, y - HALF * 1.5) > HALF * 0.43) continue;
    for (let k = 0; k < 26; k++) {
      const a = r() * Math.PI * 2;
      const long = 24 + r() * 30;
      ctx.strokeStyle = ink(`hsl(${118 + r() * 26} ${22 + r() * 14}% ${17 + r() * 17}%)`);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * long, y + Math.sin(a) * long);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 나무껍질
  ctx.fillStyle = ink('#6d5d4c');
  ctx.fillRect(HALF, HALF, HALF, HALF);
  if (!shape) {
    for (let i = 0; i < 900; i++) {
      const [x, y] = [HALF + r() * HALF, HALF + r() * HALF];
      ctx.fillStyle = r() < 0.5 ? `rgba(42,34,27,${0.15 + r() * 0.4})` : `rgba(150,134,114,${0.1 + r() * 0.3})`;
      ctx.fillRect(x, y, 3 + r() * 6, 14 + r() * 60);
    }
  }
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

export function leafSkin(light: Light, anisotropy: number): MeshLambertMaterial {
  const [color, shape] = [paintLeaves(false), paintLeaves(true)];
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [from, to] = [(y * SIZE + x) * 4, ((SIZE - 1 - y) * SIZE + x) * 4];
      data[to] = color[from];
      data[to + 1] = color[from + 1];
      data[to + 2] = color[from + 2];
      data[to + 3] = shape[from];
    }
  }
  const map = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  map.colorSpace = SRGBColorSpace;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = Math.min(4, anisotropy);
  map.needsUpdate = true;
  const material = new MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.42, alphaToCoverage: true, side: DoubleSide, fog: false });
  material.onBeforeCompile = (shader) => {
    finish(shader, light);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>', LEAF_LIGHT)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // 멀리서 잎이 듬성듬성해 보이지 않게 한다.
        vec2 fine = vMapUv * ${SIZE}.0;
        vec2 dx = dFdx(fine);
        vec2 dy = dFdy(fine);
        diffuseColor.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))) * 0.3;`,
      )
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  return material;
}

class Tree {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];
  private readonly next: () => number;

  constructor(seed: number) {
    this.next = random(seed);
  }

  private range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  /** 그림의 네 칸 가운데 하나에서 (u, v) 자리 */
  private spot(part: Part, u: number, v: number): [number, number] {
    const m = 0.004;
    return [(part % 2) * 0.5 + m + u * (0.5 - m * 2), (part < 2 ? 0.5 : 0) + m + v * (0.5 - m * 2)];
  }

  private vertex(p: Vector3, n: Vector3, uv: [number, number], light: number): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(...uv);
    this.color.push(light, light, light);
    return this.position.length / 3 - 1;
  }

  /** 두 점을 잇는 줄기 */
  limb(a: Vector3, b: Vector3, r0: number, r1: number, sides = 7): void {
    const way = b.clone().sub(a).normalize();
    const side = new Vector3(0, 0, 1).cross(way);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const out = way.clone().cross(side);
    const long = a.distanceTo(b);
    const ring = (p: Vector3, r: number, v: number) =>
      Array.from({ length: sides + 1 }, (_, i) => {
        const t = (i / sides) * Math.PI * 2;
        const n = side.clone().multiplyScalar(Math.cos(t)).addScaledVector(out, Math.sin(t));
        return this.vertex(p.clone().addScaledVector(n, r), n, this.spot(BARK, i / sides, v), 0.9);
      });
    const [low, high] = [ring(a, r0, 0), ring(b, r1, Math.min(1, long / 2.4))];
    for (let i = 0; i < sides; i++) this.index.push(low[i], low[i + 1], high[i + 1], low[i], high[i + 1], high[i]);
  }

  /** 잎 조각 한 장. core는 나무갓의 가운데로, 그쪽에서 멀수록 밝다. */
  private leaf(p: Vector3, facing: Vector3, size: number, part: Part, core: Vector3, reach: Vector3): void {
    const u = new Vector3(this.next() - 0.5, this.next() - 0.5, this.next() - 0.5).cross(facing).normalize();
    const v = facing.clone().cross(u).normalize();
    const flip = this.next() < 0.5 ? 1 : 0;
    const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => {
      const q = p.clone().addScaledVector(u, (i * size) / 2).addScaledVector(v, (j * size) / 2);
      const from = q.clone().sub(core).divide(reach);
      const deep = Math.min(1, from.length());
      const n = from.clone().normalize();
      n.z += 0.25;
      n.normalize();
      const light = (0.42 + 0.58 * deep ** 1.6) * (0.78 + 0.22 * Math.min(1, Math.max(0, from.z * 0.5 + 0.5)));
      return this.vertex(q, n, this.spot(part, flip ? (1 - i) / 2 : (i + 1) / 2, (j + 1) / 2), light);
    });
    this.index.push(corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]);
  }

  /** 둥근 잎 덩이. 겉에는 바깥을 보는 조각을, 속에는 제멋대로인 조각을 넣는다. */
  crown(core: Vector3, reach: Vector3, lumps: number, each: number, size: number, parts: readonly Part[]): void {
    for (let i = 0; i < lumps; i++) {
      // 고르게 흩은 방향(황금각)
      const z = 1 - (2 * (i + 0.5)) / lumps;
      const a = i * 2.39996 + this.range(-0.25, 0.25);
      const flat = Math.sqrt(1 - z * z);
      const out = new Vector3(Math.cos(a) * flat, Math.sin(a) * flat, z);
      const middle = core.clone().add(out.clone().multiply(reach).multiplyScalar(this.range(0.5, 0.66)));
      const lump = reach.clone().multiplyScalar(this.range(0.4, 0.52));
      for (let k = 0; k < each; k++) {
        const way = new Vector3(this.range(-1, 1), this.range(-1, 1), this.range(-1, 1)).normalize().addScaledVector(out, 0.7).normalize();
        const p = middle.clone().add(way.clone().multiply(lump));
        const facing = way.add(new Vector3(this.range(-0.7, 0.7), this.range(-0.7, 0.7), this.range(-0.4, 0.8))).normalize();
        this.leaf(p, facing, size * this.range(0.82, 1.18), parts[Math.floor(this.next() * parts.length)], core, reach);
      }
    }
  }

  /** 층층이 처진 바늘잎 가지 */
  spire(low: number, high: number, wide: number, tiers: number, each: number, size: number): void {
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const z = low + (high - low) * t;
      const r = wide * (1 - t) ** 0.85 + 0.12;
      const n = Math.max(3, Math.round(each * (1 - t * 0.6)));
      for (let k = 0; k < n; k++) {
        const a = ((k + this.next() * 0.5) / n) * Math.PI * 2 + i;
        const out = new Vector3(Math.cos(a), Math.sin(a), 0);
        const p = out.clone().multiplyScalar(r * 0.62).setZ(z);
        const facing = new Vector3(out.x * 0.55, out.y * 0.55, 0.85).normalize();
        this.leaf(p, facing, size * (1.05 - t * 0.55), NEEDLE, new Vector3(0, 0, z - 0.5), new Vector3(r, r, 1.1));
      }
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const at = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** near는 가까이에서 볼 촘촘한 모양, 아니면 멀리서 볼 성긴 모양 */
export function treeShape(kind: Exclude<PlantKind, 'lamp'>, near: boolean): BufferGeometry {
  const tree = new Tree(kind.length * 97 + 5);
  const boughs = (z0: number, z1: number, wide: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4;
      tree.limb(at(0, 0, z0), at(Math.cos(a) * wide, Math.sin(a) * wide, z1), 0.075, 0.03, 5);
    }
  };
  switch (kind) {
    case 'street':
      tree.limb(at(0, 0, 0), at(0.03, 0.02, 2.5), 0.15, 0.1, near ? 8 : 4);
      if (near) boughs(2.2, 4.4, 1.05, 5);
      tree.crown(at(0, 0, 4.35), at(1.95, 1.95, 2.15), near ? 13 : 5, near ? 8 : 4, near ? 1.35 : 2.1, [LEAF_A, LEAF_B]);
      break;
    case 'broad':
      tree.limb(at(0, 0, 0), at(-0.05, 0.03, 2.4), 0.18, 0.12, near ? 8 : 4);
      if (near) boughs(2, 4.8, 1.3, 5);
      tree.crown(at(0, 0, 4.6), at(2.35, 2.35, 2.6), near ? 14 : 5, near ? 8 : 4, near ? 1.55 : 2.5, [LEAF_A, LEAF_B, LEAF_B]);
      break;
    case 'pine':
      tree.limb(at(0, 0, 0), at(0, 0, 6.6), 0.17, 0.05, near ? 7 : 4);
      tree.spire(1.7, 7.4, 1.95, near ? 11 : 5, near ? 9 : 5, near ? 1.7 : 2.6);
      break;
    case 'bush':
      tree.crown(at(0, 0, 0.5), at(0.85, 0.85, 0.62), near ? 7 : 3, near ? 5 : 3, near ? 0.62 : 1.1, [LEAF_B]);
      break;
  }
  return tree.build();
}
