/**
 * 고운 화면에 쓰는 무늬. 색 그림을 네 배 촘촘하게 그리고,
 * 벽에서 튀어나온 정도와 유리 자리를 따로 그려 햇빛과 하늘이 비치게 한다.
 */
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { LAYERS, LAYER_NAMES, type Layer } from '../layers';
import { random, seedOf } from '../random';
import { BOARD, Brush, PAINTERS, TRADES, UPPER, type WindowStyle } from '../textures';

const COLOR = 1024;
const RELIEF = 512;
/** 깊이 그림에서 1m가 뜻하는 밝기 차이 */
const DEEP = 400;

type Paint = string | CanvasGradient;

class FineBrush extends Brush {
  constructor(
    ctx: CanvasRenderingContext2D,
    private readonly deep: CanvasRenderingContext2D,
    private readonly shine: CanvasRenderingContext2D,
    w: number,
    h: number,
    seed: number,
  ) {
    super(ctx, w, h, seed, COLOR);
    for (const [c, color] of [[deep, 'rgb(128,128,128)'], [shine, '#000000']] as const) {
      c.setTransform(RELIEF / w, 0, 0, -RELIEF / h, 0, RELIEF);
      c.fillStyle = color;
      c.fillRect(0, 0, w, h);
    }
  }

  /** 벽보다 m만큼 튀어나오거나(+) 들어간(-) 자리 */
  raise(x: number, y: number, w: number, h: number, m: number): void {
    const tone = Math.max(0, Math.min(255, Math.round(128 + m * DEEP)));
    this.deep.fillStyle = `rgb(${tone},${tone},${tone})`;
    this.deep.fillRect(x, y, w, h);
  }

  /** 하늘이 비치는 유리. 칸마다 번호를 달아 조금씩 다른 쪽을 비추게 한다. */
  glass(x: number, y: number, w: number, h: number, amount = 1): void {
    this.shine.fillStyle = `rgb(${Math.round(amount * 255)},${1 + Math.floor(this.next() * 254)},0)`;
    this.shine.fillRect(x, y, w, h);
  }

  /** 위아래로 옅어지는 띠. from쪽이 진하다. */
  fade(x: number, from: number, w: number, to: number, color: string, strength: number): void {
    const g = this.ctx.createLinearGradient(0, from, 0, to);
    g.addColorStop(0, `rgba(${color},${strength})`);
    g.addColorStop(1, `rgba(${color},0)`);
    this.rect(x, Math.min(from, to), w, Math.abs(to - from), g);
  }

  /** 앞으로 튀어나온 네모. 아래에 그늘이 진다. */
  slab(x: number, y: number, w: number, h: number, color: Paint, m: number): void {
    this.fade(x, y, w, y - m * 1.6, '20,22,28', 0.42);
    this.rect(x, y, w, h, color);
    this.rect(x, y + h - 0.03, w, 0.03, 'rgba(255,255,255,0.4)');
    this.rect(x, y, w, 0.03, 'rgba(0,0,0,0.25)');
    this.raise(x, y, w, h, m);
  }

  override window(x: number, y: number, w: number, h: number, { panes = 2, frame = '#e9ebec', dark = 0 }: WindowStyle = {}): void {
    const f = 0.05;
    this.raise(x - f, y - f, w + f * 2, h + f * 2, -0.08);
    this.rect(x - f, y - f, w + f * 2, h + f * 2, frame);
    const each = w / panes;
    for (let i = 0; i < panes; i++) this.pane(x + i * each + (i ? 0.025 : 0), y, each - (i ? 0.025 : 0) - (i < panes - 1 ? 0.025 : 0), h, dark);
    this.fade(x - f, y + h + f, w + f * 2, y + h - 0.2, '8,12,18', 0.6);
    this.fade(x - 0.05, y - f - 0.05, w + 0.1, y - f - 0.62, '70,62,52', 0.16);
    this.rect(x - 0.09, y - f - 0.05, w + 0.18, 0.05, '#dcdad4');
    this.raise(x - 0.09, y - f - 0.05, w + 0.18, 0.05, 0.04);
  }

  /** 유리 한 칸과 그 뒤로 보이는 방 안 */
  private pane(x: number, y: number, w: number, h: number, dark: number): void {
    const light = 19 + this.next() * 9 - dark * 0.3;
    const g = this.ctx.createLinearGradient(0, y + h, 0, y);
    g.addColorStop(0, `hsl(212 16% ${light - 6}%)`);
    g.addColorStop(1, `hsl(206 14% ${light + 7}%)`);
    this.rect(x, y, w, h, g);
    const kind = this.next();
    let amount = 1;
    if (kind < 0.26) {
      // 얇은 커튼
      const cover = this.pick([1, 1, 0.5]);
      const at = this.next() < 0.5 ? x : x + w * (1 - cover);
      this.rect(at, y, w * cover, h, 'rgba(222,220,212,0.62)');
      for (let k = 0; k < w * cover * 9; k++) this.rect(at + (k + this.next() * 0.5) / 9, y, 0.035, h, 'rgba(120,118,110,0.22)');
      amount = 0.75;
    } else if (kind < 0.4) {
      // 내려온 블라인드
      const drop = h * this.range(0.3, 0.95);
      this.rect(x, y + h - drop, w, drop, 'rgba(214,212,204,0.72)');
      for (let k = y + h - drop; k < y + h; k += 0.06) this.rect(x, k, w, 0.02, 'rgba(96,96,92,0.4)');
      amount = 0.7;
    }
    this.glass(x, y, w, h, amount);
  }
}

type Painter = (b: FineBrush) => void;

/** 이음매 없이 이어지는 부드러운 얼룩. 0~1 */
function blotches(size: number, cells: number, seed: number): Float32Array {
  const next = random(seed);
  const grid = Float32Array.from({ length: cells * cells }, next);
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const j = Math.floor(fy);
    const v = smooth(fy - j);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const i = Math.floor(fx);
      const u = smooth(fx - i);
      const at = (a: number, b: number) => grid[((j + b) % cells) * cells + ((i + a) % cells)];
      out[y * size + x] = (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
    }
  }
  return out;
}

/** 여러 크기의 얼룩을 겹친 것. 0~1 */
function cloudy(size: number, cells: readonly number[], seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let total = 0;
  cells.forEach((n, i) => {
    const weight = 0.6 ** i;
    total += weight;
    const layer = blotches(size, n, seed + i * 77);
    for (let k = 0; k < out.length; k++) out[k] += layer[k] * weight;
  });
  for (let k = 0; k < out.length; k++) out[k] /= total;
  return out;
}

/** 그림판 전체를 점마다 정한 색으로 채운다. */
function dots(b: FineBrush, color: (i: number, x: number, y: number) => readonly [number, number, number]): void {
  const image = b.ctx.createImageData(COLOR, COLOR);
  for (let i = 0; i < COLOR * COLOR; i++) {
    const c = color(i, i % COLOR, Math.floor(i / COLOR));
    image.data.set(c, i * 4);
    image.data[i * 4 + 3] = 255;
  }
  b.ctx.putImageData(image, 0, 0);
}

function apartment(b: FineBrush, wall: string, frame: string, back: boolean): void {
  b.fill(wall);
  for (const y of [0, 3]) {
    // 벽면을 나누는 가는 줄눈
    b.rect(0, y + 1.5, 9, 0.02, 'rgba(90,86,78,0.18)');
    if (back) {
      b.window(0.9, y + 1.05, 1.5, 1.25, { frame });
      b.window(3.5, y + 1.05, 0.8, 1.1, { panes: 1, frame });
      b.window(5.3, y + 1.05, 0.8, 1.1, { panes: 1, frame });
      b.window(6.9, y + 1.05, 1.5, 1.25, { frame });
    } else {
      b.window(0.6, y + 0.42, 3.6, 2.2, { panes: 3, frame });
      // 거실 창 아래쪽의 유리 난간
      b.rect(0.6, y + 0.42, 3.6, 0.85, 'rgba(196,214,222,0.2)');
      b.rect(0.55, y + 1.24, 3.7, 0.05, '#c9cdd0');
      for (const x of [0.58, 1.78, 2.98, 4.18]) b.rect(x, y + 0.36, 0.04, 0.92, '#c9cdd0');
      b.window(4.75, y + 0.92, 1.75, 1.6, { frame });
      // 실외기실 문살
      b.raise(6.95, y + 0.92, 1.35, 1.6, -0.05);
      b.rect(6.95, y + 0.92, 1.35, 1.6, '#7f8488');
      for (let k = 0; k < 16; k++) {
        b.rect(6.99, y + 0.94 + k * 0.1, 1.27, 0.06, '#a9adaf');
        b.rect(6.99, y + 0.94 + k * 0.1, 1.27, 0.018, '#5d6266');
      }
      b.fade(6.95, y + 2.52, 1.35, y + 2.36, '10,14,20', 0.5);
    }
    b.slab(0, y, 9, 0.2, back ? '#eeebe4' : '#dedad2', 0.06);
  }
  for (const x of back ? [4.6] : [0, 8.72]) {
    b.rect(x, 0, 0.28, 6, back ? '#cfcac0' : '#bdb8ae');
    b.raise(x, 0, 0.28, 6, 0.05);
  }
}

const SMALL: Partial<Record<string, string>> = {
  약국: '처방 조제', 편의점: '24시간', 카페: 'COFFEE', 부동산: '매매 전세 월세', 치킨: '포장 배달', 분식: '떡볶이 순대',
  세탁소: '운동화 이불', 헤어샵: 'HAIR', 안경: '콘택트렌즈', 정육점: '한우 한돈', 떡집: '당일 제조', 김밥: '포장 환영',
  과일: '당일 입고', 꽃집: 'FLOWER', 문구: '복사 팩스', 호프: '생맥주', 횟집: '자연산', 반찬: '매일 새로', 국밥: '24시 영업',
  칼국수: '손칼국수', 철물: '공구 전기', 슈퍼: '생필품', 마트: '할인', 네일: 'NAIL',
};
const GOODS = ['#c8443a', '#d8a12c', '#4f8a4a', '#3b6ea8', '#e3ddd0', '#b9632f', '#7d4f86', '#efe7d2', '#8fb0b8', '#d77f8c'];

/** 가게 하나. 유리문 안쪽으로 진열대와 불빛이 보인다. */
function shop(b: FineBrush, x: number, w: number): void {
  const trade = b.pick(TRADES);
  const [back, ink] = b.pick(BOARD);
  const frame = b.pick(['#3a3f45', '#5b5148', '#c9cccd', '#4a4f55']);
  const [left, wide] = [x + 0.2, w - 0.4];
  const hue = b.range(24, 48);
  b.raise(left, 0.1, wide, 1.92, -0.12);
  const room = b.ctx.createLinearGradient(0, 2, 0, 0.1);
  room.addColorStop(0, `hsl(${hue} 26% 46%)`);
  room.addColorStop(0.55, `hsl(${hue} 22% 30%)`);
  room.addColorStop(1, `hsl(${hue} 14% 17%)`);
  b.rect(left, 0.1, wide, 1.92, room);
  // 진열대
  for (const y of [0.42, 0.78, 1.14]) {
    b.rect(left + 0.1, y, wide - 0.2, 0.035, 'rgba(30,26,22,0.75)');
    for (let k = left + 0.12; k < left + wide - 0.25; ) {
      const size = b.range(0.07, 0.17);
      if (b.next() < 0.8) {
        b.ctx.globalAlpha = 0.72;
        b.rect(k, y + 0.035, size, b.range(0.13, 0.28), b.pick(GOODS));
        b.ctx.globalAlpha = 1;
      }
      k += size + 0.02;
    }
  }
  // 천장 불빛
  for (let k = left + 0.35; k < left + wide - 0.1; k += 0.62) {
    const glow = b.ctx.createRadialGradient(k, 1.86, 0.01, k, 1.86, 0.3);
    glow.addColorStop(0, 'rgba(255,244,214,1)');
    glow.addColorStop(0.18, 'rgba(255,236,190,0.75)');
    glow.addColorStop(1, 'rgba(255,226,170,0)');
    b.rect(k - 0.3, 1.56, 0.6, 0.46, glow);
  }
  b.fade(left, 2.02, wide, 1.72, '10,12,16', 0.42);
  // 유리에 붙인 띠와 포스터
  if (b.next() < 0.6) b.rect(left, 0.86, wide, 0.13, b.next() < 0.5 ? 'rgba(236,240,242,0.55)' : back);
  for (let n = Math.floor(b.next() * 4); n > 0; n--) {
    const at = left + b.range(0.05, Math.max(0.1, wide - 0.5));
    b.rect(at, 1.04, 0.34, 0.48, b.pick(['#f6f3ea', '#f3d24a', '#d9483c', '#e9eef2']));
    for (let k = 0; k < 4; k++) b.rect(at + 0.05, 1.12 + k * 0.09, b.range(0.12, 0.24), 0.035, 'rgba(40,40,44,0.6)');
  }
  // 창살과 문
  const parts = Math.max(2, Math.round(wide / 1.05));
  const door = Math.floor(b.next() * parts);
  for (let i = 0; i < parts; i++) {
    const at = left + (wide * i) / parts;
    b.glass(at + 0.03, 0.12, wide / parts - 0.06, 1.86, 0.78);
    if (i !== door) continue;
    b.rect(at + 0.06, 0.1, wide / parts - 0.12, 0.17, frame);
    b.rect(at + 0.16, 0.78, 0.035, 0.55, '#dfe2e4');
    b.raise(at + 0.16, 0.78, 0.035, 0.55, 0);
  }
  for (let i = 0; i <= parts; i++) {
    b.rect(left + (wide * i) / parts - 0.03, 0.1, 0.06, 1.92, frame);
    b.raise(left + (wide * i) / parts - 0.03, 0.1, 0.06, 1.92, -0.05);
  }
  b.rect(left, 0.06, wide, 0.07, frame);
  b.rect(left, 1.97, wide, 0.06, frame);
  // 간판: 판, 테두리, 글자와 글자 그림자
  const board = b.ctx.createLinearGradient(0, 2.94, 0, 2.06);
  board.addColorStop(0, back);
  board.addColorStop(1, back);
  b.slab(x + 0.05, 2.06, w - 0.1, 0.88, board, 0.12);
  b.fade(x + 0.05, 2.94, w - 0.1, 2.5, '255,255,255', 0.16);
  const small = SMALL[trade];
  const middle = x + w / 2;
  const tall = small ? 0.52 : 0.6;
  const y = small ? 2.58 : 2.49;
  b.text(trade, middle + 0.018, y - 0.02, tall, 'rgba(0,0,0,0.28)', w - 0.6);
  b.text(trade, middle, y, tall, ink, w - 0.6);
  if (small) b.text(small, middle, 2.2, 0.17, ink, w - 0.6);
}

function storefront(b: FineBrush): void {
  b.fill('#bdb8ae');
  for (let y = 0; y < 3; y += 0.5) b.rect(0, y, 12, 0.012, 'rgba(70,66,60,0.4)');
  b.rect(0, 0, 12, 0.1, '#6b6863');
  let x = 0;
  while (x < 11.9) {
    const width = Math.min(12 - x, b.pick([3, 4, 4, 5]));
    const w = 12 - x - width < 2 ? 12 - x : width;
    shop(b, x, w);
    x += w;
  }
}

/** 창문에 붙인 큰 글자. 학원과 병원 건물에 흔하다. */
function film(b: FineBrush, text: string, x: number, y: number, w: number): void {
  const letters = [...text].slice(0, 4);
  const color = b.pick(['rgba(255,255,255,0.92)', 'rgba(248,214,72,0.92)', 'rgba(240,96,72,0.9)', 'rgba(150,214,255,0.92)']);
  letters.forEach((c, i) => b.text(c, x + (w * (i + 0.5)) / letters.length, y, 0.62, color, 0.7));
}

function shopFront(b: FineBrush, wall: string, pier: string): void {
  b.fill(wall);
  for (const y of [0, 3]) {
    for (let k = 0; k < 6; k += 0.6) b.rect(0, k, 12, 0.012, 'rgba(80,74,66,0.22)');
    for (const x of [0.4, 4.4, 8.4]) {
      b.window(x, y + 1.15, 3.2, 1.55, { panes: 4, frame: '#6d747a' });
      if (b.next() < 0.4) film(b, b.pick(UPPER), x, y + 1.9, 3.2);
      if (b.next() < 0.68) {
        const [back, ink] = b.pick(BOARD);
        b.slab(x - 0.05, y + 0.24, 3.3, 0.76, back, 0.12);
        const word = b.pick(UPPER);
        b.text(word, x + 1.615, y + 0.605, 0.5, 'rgba(0,0,0,0.25)', 2.9);
        b.text(word, x + 1.6, y + 0.62, 0.5, ink, 2.9);
      }
    }
  }
  for (const x of [0, 4, 8]) {
    b.rect(x, 0, 0.32, 6, pier);
    b.rect(x + 0.32, 0, 0.05, 6, 'rgba(20,22,26,0.2)');
    b.raise(x, 0, 0.32, 6, 0.12);
  }
}

/** 물 얼룩이 흘러내린 벽 */
function streaks(b: FineBrush, count: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    const [x, top, long] = [b.range(0, b.w), b.range(b.h * 0.3, b.h), b.range(0.6, 2.4)];
    b.fade(x, top, b.range(0.03, 0.22), top - long, '84,78,68', strength * b.next());
  }
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

const FINE: Partial<Record<Layer, Painter>> = {
  asphalt: (b) => {
    const soft = cloudy(COLOR, [5, 11, 23], 5);
    const next = random(91);
    dots(b, (i) => {
      const grit = next();
      const v = 206 + soft[i] * 34 + (grit < 0.07 ? 34 : grit > 0.9 ? -42 : (grit - 0.5) * 26);
      return [v, v, v + 2];
    });
    // 가는 금
    const { ctx } = b;
    ctx.lineCap = 'round';
    for (let n = 0; n < 5; n++) {
      let [x, y, way] = [b.range(0.6, 6.4), b.range(0.6, 6.4), b.range(0, 6.28)];
      ctx.strokeStyle = 'rgba(70,72,76,0.5)';
      ctx.lineWidth = 0.012;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 14; k++) {
        way += b.range(-0.7, 0.7);
        x += Math.cos(way) * 0.11;
        y += Math.sin(way) * 0.11;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  },
  grass: (b) => {
    const wide = cloudy(COLOR, [4, 9, 19, 41], 12);
    const next = random(17);
    dots(b, (i) => {
      const t = wide[i];
      const k = 0.86 + (next() - 0.5) * 0.24;
      return [mix(196, 250, t) * k, mix(216, 252, t) * k, mix(150, 214, t) * k];
    });
    for (let n = 0; n < 9000; n++) {
      const [x, y, tall] = [b.range(0, 14), b.range(0, 14), b.range(0.05, 0.16)];
      b.rect(x, y, 0.022, tall, b.pick(['rgba(96,122,62,0.55)', 'rgba(232,240,186,0.6)', 'rgba(140,166,92,0.55)', 'rgba(70,96,48,0.4)']));
    }
  },
  soil: (b) => {
    const wide = cloudy(COLOR, [4, 9, 21, 60], 31);
    const next = random(33);
    dots(b, (i) => {
      const v = 176 + wide[i] * 80 + (next() - 0.5) * 34;
      return [v, v * 0.985, v * 0.95];
    });
  },
  paving: (b) => {
    // 가로 60cm, 세로 30cm 보도블록을 어긋나게 깐다.
    b.fill('#8d877e');
    b.raise(0, 0, 3, 3, -0.02);
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 5; j++) {
        const x = i * 0.3;
        const y = j * 0.6 + (i % 2) * 0.3;
        const tone = b.range(0.8, 1);
        const warm = b.next();
        const color = `rgb(${Math.round(tone * mix(222, 246, warm))},${Math.round(tone * mix(222, 236, warm))},${Math.round(tone * mix(222, 220, warm))})`;
        for (const dy of [0, -3]) {
          b.rect(x + 0.008, y + dy + 0.008, 0.284, 0.584, color);
          b.rect(x + 0.008, y + dy + 0.574, 0.284, 0.018, 'rgba(255,255,255,0.35)');
          b.rect(x + 0.274, y + dy + 0.008, 0.018, 0.584, 'rgba(0,0,0,0.12)');
          b.raise(x + 0.008, y + dy + 0.008, 0.284, 0.584, 0);
        }
      }
    }
    b.grain(2600, [0.003, 0.009], ['rgba(70,64,58,0.35)', 'rgba(255,252,244,0.4)']);
  },
  concrete: (b) => {
    b.fill('#efeeea');
    streaks(b, 26, 0.3);
    for (const [x, y, w, h] of [[0, 0, 6, 0.02], [0, 3, 6, 0.02], [0, 0, 0.02, 6]] as const) {
      b.rect(x, y, w, h, '#bdbab2');
      b.raise(x, y, w, h, -0.03);
    }
  },
  blank: (b) => {
    b.fill('#fbfaf7');
    streaks(b, 14, 0.16);
    for (const y of [0, 3]) {
      b.rect(0, y, 6, 0.05, '#cdc9c0');
      b.raise(0, y, 6, 0.05, -0.04);
    }
  },
  newFront: (b) => apartment(b, '#fbfaf7', '#565c62', false),
  newBack: (b) => apartment(b, '#fbfaf7', '#565c62', true),
  newBase: (b) => {
    b.fill('#8b867d');
    for (let i = 0; i < 9; i += 1) {
      for (let j = 0; j < 6; j++) {
        b.rect(i + 0.01, j * 0.5 + 0.01, 0.98, 0.48, b.pick(['#b6b1a8', '#aca79d', '#bdb8af', '#a49f95']));
        b.raise(i + 0.01, j * 0.5 + 0.01, 0.98, 0.48, 0.02);
      }
    }
    b.window(1.2, 0.8, 1.6, 1.5, { frame: '#4c5257' });
    b.raise(5.1, 0, 2.2, 2.7, -0.2);
    b.rect(5.1, 0, 2.2, 2.7, '#3f454a');
    b.rect(5.25, 0.06, 1.9, 2.4, '#4e5a62');
    b.glass(5.25, 0.06, 1.9, 2.4, 0.9);
    b.rect(6.17, 0, 0.06, 2.46, '#3f454a');
    b.slab(4.95, 2.6, 2.5, 0.22, '#d2cdc4', 0.25);
  },
  shopBase1: storefront,
  shopBase2: storefront,
  shopBase3: storefront,
  shopFront1: (b) => shopFront(b, '#ece8df', '#cfc8bb'),
  shopFront2: (b) => shopFront(b, '#dfe2e4', '#b9bfc4'),
  shopFront3: (b) => shopFront(b, '#d9cebf', '#b8a996'),
  shopBack: (b) => {
    b.fill('#ece8e1');
    streaks(b, 22, 0.24);
    for (const y of [0, 3]) {
      b.window(1.2, y + 1.1, 1.8, 1.3, { frame: '#8d9498' });
      b.window(5.7, y + 1.1, 1.8, 1.3, { frame: '#8d9498' });
      // 벽에 매단 실외기
      if (b.next() < 0.7) {
        b.slab(3.7, y + 0.6, 0.85, 0.62, '#dcdedd', 0.3);
        b.ctx.fillStyle = '#6c7276';
        b.ctx.beginPath();
        b.ctx.arc(4.05, y + 0.91, 0.23, 0, Math.PI * 2);
        b.ctx.fill();
      }
    }
  },
  glass: (b) => {
    b.fill('#59636b');
    for (let i = 0; i < 6; i++) {
      for (const y of [0, 3]) {
        const tone = b.range(16, 26);
        for (const [from, tall, shift] of [[0.75, 2.17, 0], [0.05, 0.62, 5]]) {
          b.raise(i * 1.5 + 0.05, y + from, 1.4, tall, -0.04);
          b.rect(i * 1.5 + 0.05, y + from, 1.4, tall, `hsl(205 24% ${tone + shift}%)`);
          b.glass(i * 1.5 + 0.05, y + from, 1.4, tall);
        }
      }
    }
  },
  brick: (b) => {
    b.fill('#b9b0a6');
    b.raise(0, 0, 6, 3, -0.015);
    for (let j = 0; j < 40; j++) {
      for (let i = -1; i < 25; i++) {
        const tone = b.range(0.74, 1);
        b.rect(i * 0.25 + (j % 2) * 0.125 + 0.006, j * 0.075 + 0.006, 0.238, 0.063, `rgb(${Math.round(tone * 250)},${Math.round(tone * 242)},${Math.round(tone * 234)})`);
        b.raise(i * 0.25 + (j % 2) * 0.125 + 0.006, j * 0.075 + 0.006, 0.238, 0.063, 0);
      }
    }
    b.window(1, 1, 1.5, 1.25);
    b.window(4, 1, 1.1, 1.25);
  },
};

/** 색이 고르기만 해야 하는 무늬 */
const CLEAN: ReadonlySet<Layer> = new Set(['plain', 'asphalt', 'grass', 'soil']);

function canvas(size: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c.getContext('2d', { willReadFrequently: true })!;
}

function stack(data: Uint8Array, size: number, anisotropy: number): DataArrayTexture {
  const texture = new DataArrayTexture(data, size, size, LAYER_NAMES.length);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

export interface FineTextures {
  color: DataArrayTexture;
  /** 빨강과 초록은 면이 기운 방향, 파랑은 유리인 정도, 투명도 자리는 유리 번호 */
  relief: DataArrayTexture;
}

export function paintFine(anisotropy: number): FineTextures {
  const color = new Uint8Array(COLOR * COLOR * 4 * LAYER_NAMES.length);
  const relief = new Uint8Array(RELIEF * RELIEF * 4 * LAYER_NAMES.length);
  // 벽이 새 종이처럼 고르지 않게 하는 때와 알갱이
  const dirt = cloudy(COLOR, [3, 7, 17], 401);
  const next = random(402);
  const speck = Float32Array.from({ length: COLOR * COLOR }, () => (next() - 0.5) * 0.05);
  LAYER_NAMES.forEach((name, layer) => {
    const [w, h] = LAYERS[name];
    const [face, deep, shine] = [canvas(COLOR), canvas(RELIEF), canvas(RELIEF)];
    const brush = new FineBrush(face, deep, shine, w, h, seedOf(name));
    (FINE[name] ?? PAINTERS[name])(brush);

    // 그림판은 위에서부터, 무늬는 아래에서부터 읽는다.
    const from = face.getImageData(0, 0, COLOR, COLOR).data;
    const base = layer * COLOR * COLOR * 4;
    const clean = CLEAN.has(name);
    for (let y = 0; y < COLOR; y++) {
      const to = base + (COLOR - 1 - y) * COLOR * 4;
      const row = y * COLOR;
      if (clean) {
        color.set(from.subarray(row * 4, (row + COLOR) * 4), to);
        continue;
      }
      for (let x = 0; x < COLOR; x++) {
        const k = 0.93 + dirt[row + x] * 0.1 + speck[row + x];
        for (let c = 0; c < 3; c++) color[to + x * 4 + c] = Math.min(255, from[(row + x) * 4 + c] * k);
        color[to + x * 4 + 3] = 255;
      }
    }

    const high = deep.getImageData(0, 0, RELIEF, RELIEF).data;
    const glass = shine.getImageData(0, 0, RELIEF, RELIEF).data;
    const start = layer * RELIEF * RELIEF * 4;
    const at = (x: number, y: number) => high[(((y + RELIEF) % RELIEF) * RELIEF + ((x + RELIEF) % RELIEF)) * 4];
    for (let y = 0; y < RELIEF; y++) {
      for (let x = 0; x < RELIEF; x++) {
        const gx = ((at(x + 1, y) - at(x - 1, y)) / DEEP / ((2 * w) / RELIEF)) * 0.5;
        const gy = ((at(x, y - 1) - at(x, y + 1)) / DEEP / ((2 * h) / RELIEF)) * 0.5;
        const long = Math.hypot(gx, gy, 1);
        const to = start + ((RELIEF - 1 - y) * RELIEF + x) * 4;
        const k = (y * RELIEF + x) * 4;
        relief[to] = 128 - (gx / long) * 127;
        relief[to + 1] = 128 - (gy / long) * 127;
        relief[to + 2] = glass[k];
        relief[to + 3] = glass[k + 1];
      }
    }
  });
  const textures = { color: stack(color, COLOR, anisotropy), relief: stack(relief, RELIEF, anisotropy) };
  textures.color.colorSpace = SRGBColorSpace;
  textures.relief.colorSpace = NoColorSpace;
  return textures;
}
