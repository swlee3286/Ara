/** 간판 글자. 쓰이는 글자를 한 장에 모아 그려 두고 글자마다 작은 네모로 붙인다. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicMaterial,
  SRGBColorSpace,
} from 'three';
import { DOWN_STEP, type Writing } from './writing';

const FONT = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'NanumGothic', sans-serif";
const PX = 56;
const CELL_W = 64;
const CELL_H = 72;
const COLUMNS = 32;
/** 빈칸의 폭(글자 높이의 배) */
const SPACE = 0.32;

/** 글자 하나가 그려진 자리와 폭 */
interface Spot {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  advance: number;
}

export class Letters {
  readonly material: MeshBasicMaterial;
  private readonly spots = new Map<string, Spot>();

  constructor(texts: Iterable<string>, anisotropy: number) {
    const letters = [...new Set([...texts].join(''))].filter((c) => c.trim());
    const canvas = document.createElement('canvas');
    canvas.width = COLUMNS * CELL_W;
    canvas.height = Math.max(1, Math.ceil(letters.length / COLUMNS)) * CELL_H;
    const ctx = canvas.getContext('2d')!;
    ctx.font = `700 ${PX}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    letters.forEach((letter, i) => {
      const x = (i % COLUMNS) * CELL_W;
      const y = Math.floor(i / COLUMNS) * CELL_H;
      ctx.fillText(letter, x + CELL_W / 2, y + CELL_H / 2, CELL_W - 4);
      this.spots.set(letter, {
        u0: x / canvas.width,
        u1: (x + CELL_W) / canvas.width,
        v0: 1 - (y + CELL_H) / canvas.height,
        v1: 1 - y / canvas.height,
        advance: Math.min(CELL_W - 4, ctx.measureText(letter).width) / PX,
      });
    });
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.anisotropy = anisotropy;
    this.material = new MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false });
    // 크게 볼 때는 가장자리를 또렷하게, 작게 볼 때는 부드럽게 한다.
    this.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `float ink = texture2D(map, vMapUv).a;
        vec2 grain = fwidth(vMapUv * vec2(${canvas.width}.0, ${canvas.height}.0));
        float sharp = clamp((ink - 0.5) / max(fwidth(ink), 0.004) + 0.5, 0.0, 1.0);
        diffuseColor.a *= mix(sharp, ink, clamp(max(grain.x, grain.y) * 1.4 - 0.4, 0.0, 1.0));
        if (diffuseColor.a < 0.02) discard;`,
      );
    };
  }

  build(writings: readonly Writing[]): BufferGeometry {
    const position: number[] = [];
    const uv: number[] = [];
    const color: number[] = [];
    const index: number[] = [];
    /** 가운데가 벽 위의 (x, z)이고 반쪽 크기가 (w, h)인 글자 하나 */
    const letter = ({ p, right, color: ink }: Writing, spot: Spot, x: number, z: number, w: number, h: number) => {
      const [rx, ry] = [Math.cos(right), Math.sin(right)];
      const base = position.length / 3;
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        position.push(p[0] + rx * (x + w * i), p[1] + ry * (x + w * i), p[2] + z + h * j);
        color.push(ink[0], ink[1], ink[2]);
      }
      uv.push(spot.u0, spot.v0, spot.u1, spot.v0, spot.u1, spot.v1, spot.u0, spot.v1);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    for (const writing of writings) {
      const { text, size, width } = writing;
      const spots = [...text].map((c) => this.spots.get(c) ?? null);
      const [cw, ch] = [(CELL_W / PX) * 0.5, (CELL_H / PX) * 0.5];
      if (writing.down) {
        const step = size * DOWN_STEP;
        spots.forEach((spot, i) => spot && letter(writing, spot, 0, ((spots.length - 1) / 2 - i) * step, cw * size, ch * size));
        continue;
      }
      const total = spots.reduce((sum, s) => sum + (s?.advance ?? SPACE), 0) * size;
      // 자리가 좁으면 폭을 먼저 줄이고, 높이는 조금 덜 줄인다.
      const k = Math.min(1, width / total);
      const tall = Math.min(1, k * 1.25);
      let at = (-total * k) / 2;
      for (const spot of spots) {
        const step = (spot?.advance ?? SPACE) * size * k;
        if (spot) letter(writing, spot, at + step / 2, 0, cw * size * k, ch * size * tall);
        at += step;
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
