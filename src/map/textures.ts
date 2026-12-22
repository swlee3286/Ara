/** 벽, 땅, 지붕 무늬를 그림판(canvas)에 그려 한 장으로 묶는다. 사진이나 실제 상표는 쓰지 않는다. */
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { LAYERS, LAYER_NAMES, type Layer } from './layers';
import { random, seedOf } from './random';

const SIZE = 512;

/** 미터 단위로 그리는 붓. 왼쪽 아래가 (0, 0)이고 위가 +이다. */
export class Brush {
  readonly next: () => number;

  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly w: number,
    readonly h: number,
    seed: number,
    size = SIZE,
  ) {
    this.next = random(seed);
    ctx.setTransform(size / w, 0, 0, -size / h, 0, size);
  }

  fill(color: string): void {
    this.rect(0, 0, this.w, this.h, color);
  }

  rect(x: number, y: number, w: number, h: number, color: string | CanvasGradient): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }

  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  /** 잔 알갱이. 가장자리를 넘는 알갱이는 반대쪽에도 그려 무늬가 끊기지 않게 한다. */
  grain(count: number, size: [number, number], colors: readonly string[]): void {
    const { ctx, w, h } = this;
    for (let i = 0; i < count; i++) {
      const [x, y, r] = [this.range(0, w), this.range(0, h), this.range(...size)];
      ctx.fillStyle = this.pick(colors);
      for (const dx of [-w, 0, w]) {
        for (const dy of [-h, 0, h]) {
          if (x + dx < -r || x + dx > w + r || y + dy < -r || y + dy > h + r) continue;
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  /** 창문 하나. 창마다 하늘이 비치는 정도와 커튼을 다르게 한다. */
  window(x: number, y: number, w: number, h: number, { panes = 2, frame = '#e9ebec', dark = 0 }: WindowStyle = {}): void {
    const { ctx } = this;
    this.rect(x - 0.06, y - 0.06, w + 0.12, h + 0.12, frame);
    const tone = this.range(0, 1);
    const glass = ctx.createLinearGradient(0, y + h, 0, y);
    const light = 42 + tone * 16 - dark;
    glass.addColorStop(0, `hsl(205 22% ${light + 13}%)`);
    glass.addColorStop(1, `hsl(208 20% ${light - 6}%)`);
    this.rect(x, y, w, h, glass);
    if (this.next() < 0.35) this.rect(x + w * this.range(0, 0.5), y, w * this.range(0.25, 0.5), h, 'rgba(236,232,222,0.5)');
    for (let i = 1; i < panes; i++) this.rect(x + (w * i) / panes - 0.03, y, 0.06, h, frame);
  }

  text(text: string, x: number, y: number, height: number, color: string, maxWidth: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    // 위가 +인 좌표라서 글자만 다시 뒤집는다.
    ctx.scale(1, -1);
    ctx.font = `700 ${height}px 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'NanumGothic', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0, maxWidth);
    ctx.restore();
  }
}

export interface WindowStyle {
  panes?: number;
  frame?: string;
  /** 유리를 얼마나 더 어둡게 할지 */
  dark?: number;
}

/** 업종 이름만 쓴다. 실제 가게 이름은 지도에 있는 것만 따로 간판으로 단다. */
export const TRADES = [
  '약국', '편의점', '카페', '부동산', '치킨', '분식', '세탁소', '헤어샵', '안경', '정육점', '떡집', '김밥',
  '과일', '꽃집', '문구', '호프', '횟집', '반찬', '국밥', '칼국수', '철물', '슈퍼', '마트', '네일',
];
export const UPPER = [
  '영어학원', '수학학원', '태권도', '피아노', '치과', '한의원', '내과', '스터디카페', '필라테스', '미술학원',
  'PC방', '당구장', '노래연습장', '헬스', '스크린골프', '공인중개사', '법무사', '세무회계', '독서실', '발레',
];
export const BOARD = [
  ['#1f5fae', '#ffffff'], ['#c8322b', '#ffffff'], ['#f2c230', '#2a2a2a'], ['#ffffff', '#1c4f9c'], ['#2c8a4b', '#ffffff'],
  ['#ffffff', '#c02a2a'], ['#3b3b3f', '#ffffff'], ['#f08a24', '#ffffff'], ['#ffffff', '#1f6b3a'], ['#6a3f8f', '#ffffff'],
] as const;

type Painter = (b: Brush) => void;

function apartment(b: Brush, { wall, slab, frame, accent, back }: { wall: string; slab: string; frame: string; accent: string; back: boolean }): void {
  b.fill(wall);
  for (const y of [0, 3]) {
    b.rect(0, y, 9, 0.22, slab);
    if (back) {
      b.window(0.9, y + 1.05, 1.5, 1.25, { frame });
      b.window(3.5, y + 1.05, 0.8, 1.1, { panes: 1, frame });
      b.window(5.3, y + 1.05, 0.8, 1.1, { panes: 1, frame });
      b.window(6.9, y + 1.05, 1.5, 1.25, { frame });
    } else {
      b.window(0.65, y + 0.45, 3.5, 2.15, { panes: 4, frame });
      // 거실 앞 유리 난간
      b.rect(0.6, y + 0.35, 3.6, 0.95, 'rgba(205,220,228,0.35)');
      b.window(4.75, y + 0.95, 1.75, 1.55, { frame });
      b.window(6.95, y + 0.95, 1.35, 1.55, { frame });
    }
  }
  b.rect(0, 0, 0.28, 6, accent);
  b.rect(8.72, 0, 0.28, 6, accent);
  if (back) b.rect(4.6, 0, 0.35, 6, accent);
}

/** 가게 유리문과 1층 간판 띠 */
function storefront(b: Brush): void {
  b.fill('#cfcac2');
  let x = 0;
  while (x < 11.9) {
    const width = Math.min(12 - x, b.pick([3, 4, 4, 5]));
    const w = 12 - x - width < 2 ? 12 - x : width;
    b.window(x + 0.18, 0.12, w - 0.36, 1.85, { panes: Math.round(w), frame: '#5d6166', dark: 12 });
    b.rect(x + w * 0.55, 0.1, 0.95, 1.8, 'rgba(225,232,236,0.42)');
    const [back, ink] = b.pick(BOARD);
    b.rect(x + 0.08, 2.08, w - 0.16, 0.84, back);
    b.text(b.pick(TRADES), x + w / 2, 2.5, 0.62, ink, w - 0.6);
    x += w;
  }
}

/** 위층에도 간판이 달린 상가 건물 */
function shopFront(b: Brush, wall: string, pier: string): void {
  b.fill(wall);
  for (const y of [0, 3]) {
    for (const x of [0.4, 4.4, 8.4]) {
      b.window(x, y + 1.15, 3.2, 1.55, { panes: 3, frame: '#8d949a' });
      if (b.next() < 0.62) {
        const [back, ink] = b.pick(BOARD);
        b.rect(x, y + 0.28, 3.2, 0.74, back);
        b.text(b.pick(UPPER), x + 1.6, y + 0.65, 0.54, ink, 2.9);
      }
    }
  }
  for (const x of [0, 4, 8]) b.rect(x, 0, 0.32, 6, pier);
}

function noise(b: Brush, base: string, dots: [number, [number, number], string[]][]): void {
  b.fill(base);
  for (const [count, size, colors] of dots) b.grain(count, size, colors);
}

export const PAINTERS: Record<Layer, Painter> = {
  plain: (b) => b.fill('#ffffff'),
  grass: (b) =>
    noise(b, '#ffffff', [
      [260, [0.5, 1.6], ['rgba(226,232,206,0.30)', 'rgba(196,212,176,0.28)', 'rgba(244,240,214,0.25)']],
      [3400, [0.02, 0.06], ['rgba(165,182,136,0.4)', 'rgba(255,255,235,0.45)', 'rgba(140,162,118,0.36)']],
    ]),
  soil: (b) =>
    noise(b, '#ffffff', [
      [200, [0.4, 1.8], ['rgba(222,208,188,0.35)', 'rgba(238,226,208,0.35)']],
      [1500, [0.02, 0.09], ['rgba(160,140,115,0.5)', 'rgba(255,250,240,0.6)']],
    ]),
  paving: (b) => {
    b.fill('#ffffff');
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 5; j++) {
        const x = i * 0.3;
        const y = j * 0.6 + (i % 2) * 0.3;
        const tone = Math.round(b.range(226, 252));
        for (const dy of [0, -3]) b.rect(x + 0.012, y + dy + 0.012, 0.276, 0.576, `rgb(${tone},${tone - 3},${tone - 8})`);
      }
    }
  },
  asphalt: (b) =>
    noise(b, '#f3f3f4', [
      [46, [0.5, 1.7], ['rgba(220,220,223,0.28)', 'rgba(255,255,255,0.28)']],
      [9000, [0.006, 0.017], ['rgba(188,188,192,0.55)', 'rgba(255,255,255,0.6)', 'rgba(160,160,165,0.45)']],
    ]),
  water: (b) =>
    noise(b, '#f2f6f8', [
      [130, [0.5, 2], ['rgba(210,226,236,0.35)', 'rgba(255,255,255,0.35)']],
      [200, [0.05, 0.16], ['rgba(255,255,255,0.7)']],
    ]),
  canopy: (b) => {
    b.fill('#a9b79c');
    b.grain(520, [0.7, 1.9], ['#8ea382', '#b9c7a6', '#9db18c', '#c7d2ae', '#879c7c']);
    b.grain(900, [0.2, 0.6], ['rgba(255,255,230,0.35)', 'rgba(70,95,65,0.35)']);
  },
  concrete: (b) => {
    noise(b, '#f3f2ef', [
      [70, [0.5, 1.6], ['rgba(226,225,220,0.22)', 'rgba(255,255,255,0.25)']],
      [500, [0.006, 0.014], ['rgba(190,190,186,0.5)']],
    ]);
    b.rect(0, 0, 6, 0.025, '#d6d4cf');
    b.rect(0, 3, 6, 0.025, '#d6d4cf');
    b.rect(0, 0, 0.025, 6, '#dad8d3');
  },
  blank: (b) => {
    // 창이 없는 아파트 옆벽. 층마다 옅은 줄만 있다.
    b.fill('#fbfaf7');
    for (const y of [0, 3]) b.rect(0, y, 6, 0.06, '#e6e2da');
  },
  stone: (b) => {
    b.fill('#cfccc5');
    for (let j = 0; j < 10; j++) {
      for (let i = -1; i < 5; i++) {
        const tone = Math.round(b.range(214, 250));
        b.rect(i + (j % 2) * 0.5 + 0.02, j * 0.5 + 0.02, 0.96, 0.46, `rgb(${tone},${tone - 3},${tone - 9})`);
      }
    }
  },
  newFront: (b) => apartment(b, { wall: '#fbfaf7', slab: '#d9d6cf', frame: '#6f767c', accent: '#c3bfb6', back: false }),
  newBack: (b) => apartment(b, { wall: '#fbfaf7', slab: '#ece9e3', frame: '#6f767c', accent: '#d3cfc6', back: true }),
  newBase: (b) => {
    b.fill('#a8a39a');
    for (let i = 0; i < 9; i += 1.5) for (const y of [0, 1, 2]) b.rect(i + 0.02, y + 0.02, 1.46, 0.96, b.pick(['#b3aea5', '#aaa59b', '#b9b4ab']));
    b.window(1.2, 0.8, 1.6, 1.5, { frame: '#5c6267' });
    b.rect(5.2, 0, 2, 2.6, '#4e555b');
    b.rect(5.35, 0, 1.7, 2.4, '#8fa2ae');
    b.rect(6.17, 0, 0.06, 2.4, '#4e555b');
  },
  oldFront: (b) => {
    b.fill('#faf8f3');
    for (const y of [0, 3]) {
      b.rect(0, y, 9, 0.95, '#efeae0');
      b.rect(0, y, 9, 0.12, '#d5cfc3');
      b.window(0.45, y + 1, 3.75, 1.65, { panes: 4, frame: '#f4f4f2' });
      b.window(4.8, y + 1, 3.75, 1.65, { panes: 4, frame: '#f4f4f2' });
    }
    for (const x of [0, 4.38, 8.75]) b.rect(x, 0, 0.25, 6, '#e6e0d4');
  },
  oldBack: (b) => {
    b.fill('#faf8f3');
    for (const y of [0, 3]) {
      b.rect(0, y, 9, 0.12, '#e2dccf');
      b.window(0.7, y + 1, 1.6, 1.3, { frame: '#f4f4f2' });
      b.window(3.2, y + 1.3, 0.8, 0.9, { panes: 1, frame: '#f4f4f2' });
      b.window(5, y + 1.3, 0.8, 0.9, { panes: 1, frame: '#f4f4f2' });
      b.window(6.7, y + 1, 1.6, 1.3, { frame: '#f4f4f2' });
    }
  },
  oldBase: (b) => {
    b.fill('#cfc7ba');
    b.rect(0, 0, 9, 0.5, '#a89f92');
    b.window(0.8, 1, 2.6, 1.3, { panes: 3, frame: '#f0efec' });
    b.window(6, 1, 2, 1.3, { frame: '#f0efec' });
    b.rect(4.1, 0, 1.4, 2.3, '#6d7176');
    b.rect(4.2, 0, 1.2, 2.15, '#93a5b0');
  },
  shopBase1: storefront,
  shopBase2: storefront,
  shopBase3: storefront,
  shopFront1: (b) => shopFront(b, '#eeeae2', '#d8d2c7'),
  shopFront2: (b) => shopFront(b, '#e4e6e7', '#c4c9cd'),
  shopFront3: (b) => shopFront(b, '#ddd3c6', '#c2b5a4'),
  shopBack: (b) => {
    b.fill('#efece6');
    for (const y of [0, 3]) {
      b.window(1.2, y + 1.1, 1.8, 1.3, { frame: '#a4a9ad' });
      b.window(5.7, y + 1.1, 1.8, 1.3, { frame: '#a4a9ad' });
    }
  },
  glass: (b) => {
    b.fill('#7f8a92');
    for (let i = 0; i < 6; i++) {
      for (const y of [0, 3]) {
        b.window(i * 1.5 + 0.08, y + 0.75, 1.34, 2.15, { panes: 1, frame: '#79838b' });
        b.rect(i * 1.5 + 0.08, y + 0.06, 1.34, 0.6, b.pick(['#8c99a2', '#95a2ab', '#84929c']));
      }
    }
  },
  brick: (b) => {
    b.fill('#e3dcd4');
    for (let j = 0; j < 30; j++) {
      for (let i = -1; i < 13; i++) {
        const tone = Math.round(b.range(214, 255));
        b.rect(i * 0.5 + (j % 2) * 0.25 + 0.012, j * 0.1 + 0.01, 0.476, 0.08, `rgb(${tone},${tone - 6},${tone - 12})`);
      }
    }
    b.window(1, 1, 1.5, 1.25);
    b.window(4, 1, 1.1, 1.25);
  },
  villa: (b) => {
    b.fill('#fbf8f2');
    b.rect(0, 0, 7, 0.14, '#ddd6ca');
    b.window(0.8, 0.9, 2.4, 1.5, { panes: 3 });
    b.window(4.5, 1.05, 1.5, 1.25);
    b.rect(0.7, 0.25, 2.6, 0.55, 'rgba(150,150,150,0.35)');
  },
  villaBase: (b) => {
    // 1층이 주차장인 다세대 주택
    b.fill('#4a4c4f');
    b.rect(0, 2.55, 7, 0.45, '#d9d3c8');
    for (const x of [0, 3.3, 6.6]) b.rect(x, 0, 0.4, 3, '#cfc9be');
    b.rect(3.9, 0, 1.3, 2.3, '#7d8a93');
  },
  metal: (b) => {
    b.fill('#f4f5f5');
    for (let x = 0; x < 12; x += 0.3) b.rect(x, 0, 0.05, 6, '#dcdfe0');
    b.rect(0, 0, 12, 0.08, '#c9cdcf');
    for (const x of [1.2, 5.2, 9.2]) b.window(x, 3.9, 1.8, 0.9, { panes: 3, frame: '#c4c9cc' });
  },
  metalBase: (b) => {
    b.fill('#f4f5f5');
    for (let x = 0; x < 12; x += 0.3) b.rect(x, 0, 0.05, 6, '#dcdfe0');
    b.rect(0, 0, 12, 0.7, '#a9adb0');
    b.rect(1, 0, 4, 4.2, '#9aa3aa');
    for (let y = 0; y < 4.2; y += 0.25) b.rect(1, y, 4, 0.05, '#838c93');
    b.window(7, 1.3, 1.9, 1.1, { panes: 3, frame: '#c4c9cc' });
    b.rect(10, 0, 1, 2.1, '#7b858d');
  },
  school: (b) => {
    b.fill('#fbf3e4');
    b.rect(0, 0, 9, 0.75, '#f0ddbb');
    b.rect(0, 0, 9, 0.1, '#d9c7a6');
    b.window(0.5, 0.95, 3.6, 1.65, { panes: 4, frame: '#f6f6f4' });
    b.window(4.9, 0.95, 3.6, 1.65, { panes: 4, frame: '#f6f6f4' });
  },
  public: (b) => {
    b.fill('#e9e7e2');
    for (const y of [0, 3]) {
      b.rect(0, y, 9, 0.6, '#d3d0c8');
      for (let i = 0; i < 4; i++) b.window(i * 2.25 + 0.3, y + 0.7, 1.65, 2, { frame: '#7c868d' });
    }
  },
  other: (b) => {
    b.fill('#f5f3ee');
    b.rect(0, 0, 8, 0.1, '#dad6ce');
    b.window(1, 0.95, 1.8, 1.35);
    b.window(5, 0.95, 1.8, 1.35);
  },
  roof: (b) =>
    noise(b, '#f5f5f3', [
      [40, [0.6, 2], ['rgba(214,214,208,0.35)', 'rgba(255,255,255,0.35)']],
      [900, [0.015, 0.05], ['rgba(180,180,175,0.5)']],
    ]),
  sheet: (b) => {
    b.fill('#ffffff');
    for (let x = 0; x < 4; x += 0.4) {
      b.rect(x, 0, 0.06, 4, '#d5d9db');
      b.rect(x + 0.06, 0, 0.05, 4, '#f0f2f3');
    }
  },
};

/** 무늬 하나를 그림판에 그린다. */
export function paintLayer(name: Layer): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  PAINTERS[name](new Brush(ctx, LAYERS[name][0], LAYERS[name][1], seedOf(name)));
  return canvas;
}

/** 모든 무늬를 층층이 쌓은 한 장. 건물과 땅을 한 번에 그릴 수 있게 한다. */
export function paintTextures(anisotropy: number): DataArrayTexture {
  const bytes = SIZE * SIZE * 4;
  const data = new Uint8Array(bytes * LAYER_NAMES.length);
  LAYER_NAMES.forEach((name, i) => {
    const { data: image } = paintLayer(name).getContext('2d')!.getImageData(0, 0, SIZE, SIZE);
    // 그림판은 위에서부터, 무늬는 아래에서부터 읽는다.
    for (let y = 0; y < SIZE; y++) {
      const row = y * SIZE * 4;
      data.set(image.subarray(row, row + SIZE * 4), i * bytes + bytes - row - SIZE * 4);
    }
  });
  const texture = new DataArrayTexture(data, SIZE, SIZE, LAYER_NAMES.length);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}
