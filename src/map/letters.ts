/** 간판 글자. 쓰이는 글자를 한 장에 모아 그려 두고 글자마다 작은 네모로 붙인다. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { once, pack } from './mesh';
import { DOWN_STEP, type Face, type Writing } from './writing';

const FONT = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'NanumGothic', sans-serif";
const PX = 56;
const CELL_W = 64;
const CELL_H = 72;
const COLUMNS = 32;
/** 빈칸의 폭(글자 높이의 배) */
const SPACE = 0.32;

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

/** 글자 하나가 그려진 자리와 폭 */
interface Spot {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  advance: number;
}

/** 글씨체마다: 글꼴과 획을 두껍게 하는 정도 */
const FACES: Record<Face | 'plain', { font: string; bold: number }> = {
  plain: { font: `700 ${PX}px ${FONT}`, bold: 0 },
  heavy: { font: `800 ${PX}px 'HY헤드라인M', ${FONT}`, bold: 5 },
  brush: { font: `700 ${PX}px '궁서', 'Gungsuh', '바탕', 'Batang', 'AppleMyungjo', 'NanumMyeongjo', 'Noto Serif KR', serif`, bold: 2.4 },
};

export class Letters {
  readonly texture: Texture;
  readonly size: { width: number; height: number };
  private readonly spots = new Map<string, Spot>();

  constructor(writings: Iterable<Pick<Writing, 'text' | 'face'>>, anisotropy: number) {
    const letters = new Set<string>();
    for (const { text, face = 'plain' } of writings) for (const c of text) if (c.trim()) letters.add(`${face} ${c}`);
    const canvas = document.createElement('canvas');
    canvas.width = COLUMNS * CELL_W;
    canvas.height = Math.max(1, Math.ceil(letters.size / COLUMNS)) * CELL_H;
    const ctx = canvas.getContext('2d')!;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ctx.strokeStyle = '#ffffff';
    ctx.lineJoin = 'round';
    [...letters].sort().forEach((key, i) => {
      const [face, letter] = key.split(' ') as [Face | 'plain', string];
      const { font, bold } = FACES[face];
      if (ctx.font !== font) ctx.font = font;
      const x = (i % COLUMNS) * CELL_W;
      const y = Math.floor(i / COLUMNS) * CELL_H;
      ctx.fillText(letter, x + CELL_W / 2, y + CELL_H / 2, CELL_W - 4 - bold);
      if (bold) {
        ctx.lineWidth = bold;
        ctx.strokeText(letter, x + CELL_W / 2, y + CELL_H / 2, CELL_W - 4 - bold);
      }
      this.spots.set(key, {
        u0: x / canvas.width,
        u1: (x + CELL_W) / canvas.width,
        v0: 1 - (y + CELL_H) / canvas.height,
        v1: 1 - y / canvas.height,
        advance: Math.min(CELL_W - 4, ctx.measureText(letter).width + bold) / PX,
      });
    });
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.anisotropy = anisotropy;
    this.texture = map;
    this.size = { width: canvas.width, height: canvas.height };
  }

  build(writings: readonly Writing[]): BufferGeometry {
    const lines = writings.map((w) => [...w.text].map((c) => this.spots.get(`${w.face ?? 'plain'} ${c}`) ?? null));
    const count = lines.reduce((sum, line) => sum + line.filter(Boolean).length, 0);
    const position = new Float32Array(count * 12);
    const normal = new Int8Array(count * 16);
    const uv = new Uint16Array(count * 8);
    const color = new Uint8Array(count * 16);
    const index = new (count * 4 > 65535 ? Uint32Array : Uint16Array)(count * 6);
    let n = 0;
    /** 가운데가 벽 위의 (x, z)이고 반쪽 크기가 (w, h)인 글자 하나 */
    const letter = ({ p, right, color: ink, flat }: Writing, spot: Spot, x: number, z: number, w: number, h: number) => {
      const [rx, ry] = [Math.cos(right), Math.sin(right)];
      // 글자의 위쪽. 노면 글자는 달리는 방향이 위쪽이다.
      const up = flat ? [-ry, rx, 0] : [0, 0, 1];
      const face = flat ? [0, 0, 127, 0] : [ry * 127, -rx * 127, 0, 0];
      const paint = pack(ink);
      CORNERS.forEach(([i, j], k) => {
        const v = n * 4 + k;
        const [side, rise] = [x + w * i, z + h * j];
        position.set([p[0] + rx * side + up[0] * rise, p[1] + ry * side + up[1] * rise, p[2] + up[2] * rise], v * 3);
        normal.set(face, v * 4);
        uv.set([(i < 0 ? spot.u0 : spot.u1) * 65535, (j < 0 ? spot.v0 : spot.v1) * 65535], v * 2);
        color.set(paint, v * 4);
      });
      index.set([0, 1, 2, 0, 2, 3].map((k) => n * 4 + k), n * 6);
      n++;
    };
    const [cw, ch] = [(CELL_W / PX) * 0.5, (CELL_H / PX) * 0.5];
    writings.forEach((writing, i) => {
      const { size, width } = writing;
      const spots = lines[i];
      if (writing.down) {
        const step = size * DOWN_STEP;
        spots.forEach((spot, k) => spot && letter(writing, spot, 0, ((spots.length - 1) / 2 - k) * step, cw * size, ch * size));
        return;
      }
      const total = spots.reduce((sum, s) => sum + (s?.advance ?? SPACE), 0) * size;
      // 자리가 좁으면 폭을 먼저 줄이고, 높이는 조금 덜 줄인다.
      const k = Math.min(1, width / total);
      const tall = writing.flat ? 1 : Math.min(1, k * 1.25);
      let at = (-total * k) / 2;
      for (const spot of spots) {
        const step = (spot?.advance ?? SPACE) * size * k;
        if (spot) letter(writing, spot, at + step / 2, 0, cw * size * k, ch * size * tall);
        at += step;
      }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', once(new BufferAttribute(position, 3)));
    geometry.setAttribute('normal', once(new BufferAttribute(normal, 4, true)));
    geometry.setAttribute('uv', once(new BufferAttribute(uv, 2, true)));
    geometry.setAttribute('color', once(new BufferAttribute(color, 4, true)));
    geometry.setIndex(once(new BufferAttribute(index, 1)));
    geometry.computeBoundingSphere();
    return geometry;
  }
}
