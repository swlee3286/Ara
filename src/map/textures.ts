/** 벽, 땅, 지붕 무늬를 그림판(canvas)에 그려 층층이 묶는다. 사진이나 실제 상표는 쓰지 않는다. */
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type Texture, type WebGLRenderer } from 'three';
import { Brush, cloudy, DEEP } from './brush';
import { GROUND_LAYERS, LAYERS, LAYER_NAMES, ROOMS, type Layer } from './layers';
import { random, seedOf } from './random';
import { storefront, streaks, UPSTAIRS } from './shop-paint';
import { paintSigns } from './sign-paint';

/** 무늬 한 장의 점 수: 땅, 벽, 벽의 튀어나온 정도 */
const GROUND = 1024;
const WALL = 768;
const RELIEF = 512;

type Painter = (b: Brush) => void;

function apartment(b: Brush, wall: string, frame: string, back: boolean): void {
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

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

function noise(b: Brush, base: string, dots: [number, [number, number], string[]][]): void {
  b.fill(base);
  for (const [count, size, colors] of dots) b.grain(count, size, colors);
}

const PAINTERS: Record<Layer, Painter> = {
  plain: (b) => b.fill('#ffffff'),
  grass: (b) => {
    const wide = cloudy(b.size, [4, 9, 19, 41], 12);
    const next = random(17);
    b.dots((i) => {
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
    const wide = cloudy(b.size, [4, 9, 21, 60], 31);
    const next = random(33);
    b.dots((i) => {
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
  asphalt: (b) => {
    const soft = cloudy(b.size, [5, 11, 23], 5);
    const next = random(91);
    b.dots((i) => {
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
  stone: (b) => {
    b.fill('#cfccc5');
    for (let j = 0; j < 10; j++) {
      for (let i = -1; i < 5; i++) {
        const tone = Math.round(b.range(214, 250));
        b.rect(i + (j % 2) * 0.5 + 0.02, j * 0.5 + 0.02, 0.96, 0.46, `rgb(${tone},${tone - 3},${tone - 9})`);
      }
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
  shopBase1: (b) => storefront(b, ROOMS.slice(0, 3)),
  shopBase2: (b) => storefront(b, ROOMS.slice(3, 6)),
  shopBase3: (b) => storefront(b, ROOMS.slice(6, 9)),
  shopFront1: UPSTAIRS.panel,
  shopFront2: UPSTAIRS.ribbon,
  shopFront3: UPSTAIRS.tile,
  board: (b) => {
    // 간판 판: 가장자리 테두리와 옅은 윤기
    b.fill('#f4f4f2');
    b.fade(0, 1, 1, 0.5, '255,255,255', 1);
    b.fade(0, 0, 1, 0.3, '60,62,66', 0.16);
    b.rect(0, 0, 1, 0.045, '#8d8d8a');
    b.rect(0, 0.955, 1, 0.045, '#ffffff');
    for (const x of [0, 0.991]) b.rect(x, 0, 0.009, 1, '#a3a3a0');
  },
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
    // 붉은 벽돌집. 창틀은 희고 1층부터 방범창이 있다.
    b.fill('#8f8378');
    b.raise(0, 0, 7, 3, -0.015);
    for (let j = 0; j < 40; j++) {
      for (let i = -1; i < 28; i++) {
        const [tone, warm] = [b.range(0.78, 1.08), b.range(-8, 10)];
        const [x, y] = [i * 0.25 + (j % 2) * 0.125 + 0.006, j * 0.075 + 0.006];
        b.rect(x, y, 0.238, 0.063, `rgb(${Math.round(tone * 168 + warm)},${Math.round(tone * 94)},${Math.round(tone * 70)})`);
        b.raise(x, y, 0.238, 0.063, 0);
      }
    }
    b.rect(0, 0, 7, 0.16, '#cfc6b8');
    b.window(0.8, 0.95, 2.2, 1.4, { panes: 2, frame: '#f1f1ee' });
    b.window(4.4, 1.1, 1.4, 1.2, { frame: '#f1f1ee' });
    for (const [x, w] of [[0.8, 2.2], [4.4, 1.4]]) {
      b.rect(x - 0.08, 0.86, w + 0.16, 0.09, '#d9d2c6');
      for (let k = x; k <= x + w + 0.01; k += 0.2) b.rect(k, 0.95, 0.02, 0.55, 'rgba(232,234,234,0.85)');
      b.rect(x, 1.48, w, 0.025, '#e4e6e6');
    }
    streaks(b, 10, 0.3);
  },
  granite: (b) => {
    // 돌판을 붙이고 검은 창틀을 단 새 빌라
    b.fill('#a49c90');
    for (let j = 0; j < 6; j++) {
      for (let i = -1; i < 8; i++) {
        const tone = b.range(0.94, 1.03);
        const [x, y] = [i * 0.9 + (j % 2) * 0.45 + 0.006, j * 0.5 + 0.006];
        b.rect(x, y, 0.888, 0.488, `rgb(${Math.round(tone * 214)},${Math.round(tone * 206)},${Math.round(tone * 194)})`);
        b.raise(x, y, 0.888, 0.488, 0.015);
      }
    }
    b.grain(1800, [0.006, 0.014], ['rgba(110,104,96,0.35)', 'rgba(255,252,246,0.35)']);
    b.rect(3.7, 0, 0.55, 3, '#4c4a49');
    b.window(0.5, 0.55, 2.8, 1.95, { panes: 3, frame: '#2f3235' });
    b.rect(0.45, 0.5, 2.9, 0.75, 'rgba(205,220,228,0.28)');
    b.rect(0.45, 1.24, 2.9, 0.04, '#c9cdd0');
    b.window(4.8, 1.05, 1.5, 1.3, { frame: '#2f3235' });
    b.slab(0, 0, 7, 0.14, '#dcd6cb', 0.04);
  },
  villa: (b) => {
    b.fill('#fbf8f2');
    b.rect(0, 0, 7, 0.14, '#ddd6ca');
    b.window(0.8, 0.9, 2.4, 1.5, { panes: 3 });
    b.window(4.5, 1.05, 1.5, 1.25);
    b.rect(0.7, 0.25, 2.6, 0.55, 'rgba(150,150,150,0.35)');
  },
  villaBase: (b) => {
    // 1층이 주차장인 다세대 주택. 기둥 사이로 어두운 안쪽과 세워 둔 차가 보인다.
    b.fill('#37393c');
    b.fade(0, 0, 14, 1.6, '150,148,142', 0.55);
    b.rect(0.85, 0.32, 1.75, 0.62, '#d9dcde');
    b.rect(1.05, 0.94, 1.35, 0.5, '#d9dcde');
    b.rect(1.13, 0.96, 1.19, 0.4, '#1d2328');
    for (const x of [0.9, 2.29]) b.rect(x, 0.62, 0.26, 0.16, '#b3261e');
    for (const x of [0.97, 2.23]) b.rect(x, 0.12, 0.24, 0.24, '#15171a');
    b.rect(1.45, 0.42, 0.55, 0.14, '#f4f4f0');
    b.rect(8.2, 0.6, 1.9, 0.5, '#23262a');
    b.rect(0, 2.55, 14, 0.45, '#d9d3c8');
    b.fade(0, 2.55, 14, 2.1, '6,8,12', 0.6);
    for (const x of [0, 3.05, 6.62, 10.3, 13.62]) {
      b.rect(x, 0, 0.38, 2.6, '#cfc9be');
      b.raise(x, 0, 0.38, 2.6, 0.1);
      b.rect(x, 0, 0.38, 0.5, '#e2b52c');
      for (const y of [0.05, 0.3]) b.rect(x, y, 0.38, 0.12, '#33342f');
    }
    // 현관
    b.rect(4, 0, 2.2, 2.5, '#b9b2a6');
    b.rect(4.35, 0, 1.5, 2.2, '#4a5258');
    b.glass(4.42, 0.06, 1.36, 2.08, 0.9);
    b.rect(5.08, 0.05, 0.05, 2.1, '#2f3539');
    b.slab(3.9, 2.3, 2.4, 0.2, '#efebe2', 0.3);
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
  raw: (b) => {
    // 짓는 중인 건물의 콘크리트 벽. 창을 달 자리가 뚫려 있고 안쪽에 받침대가 서 있다.
    b.fill('#d3d0c9');
    streaks(b, 18, 0.34);
    for (const [x, y, w, h] of [[0.7, 0.3, 3.3, 2.25], [4.9, 0.95, 1.5, 1.45], [7.1, 0.3, 1.2, 2.1]] as const) {
      b.raise(x, y, w, h, -0.3);
      b.rect(x, y, w, h, '#3b3a39');
      b.fade(x, y + h, w, y, '12,13,16', 0.8);
      for (let k = x + 0.35; k < x + w - 0.1; k += b.range(0.5, 0.9)) b.rect(k, y, 0.05, h, b.pick(['#a7774a', '#8f9599', '#6d6a63']));
      b.rect(x, y, w, 0.05, '#bcb8b0');
    }
    b.slab(0, 2.8, 9, 0.2, '#e0ded8', 0.05);
    for (const x of [2.2, 4.5, 6.8]) b.rect(x, 0, 0.02, 2.8, 'rgba(84,80,74,0.35)');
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
  signs: paintSigns,
};

/** 색이 고르기만 해야 하는 무늬 */
const CLEAN: ReadonlySet<Layer> = new Set(['plain', 'asphalt', 'grass', 'soil', 'signs']);

function sheet(size: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

/** 같은 크기의 그림을 층층이 쌓은 것 */
class Pile {
  readonly data: Uint8Array;

  constructor(
    readonly size: number,
    private readonly count: number,
  ) {
    this.data = new Uint8Array(size * size * 4 * count);
  }

  /** 그 층에서 위에서 y번째 줄이 시작하는 곳. 그림판은 위에서부터, 무늬는 아래에서부터 읽는다. */
  row(layer: number, y: number): number {
    return (layer * this.size + this.size - 1 - y) * this.size * 4;
  }

  build(anisotropy: number): DataArrayTexture {
    const texture = new DataArrayTexture(this.data, this.size, this.size, this.count);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
    // 그래픽 장치에 올리고 나면 원본을 버려 메모리를 아낀다.
    texture.onUpdate = () => (texture.image.data = new Uint8Array(0));
    return texture;
  }
}

export interface Textures {
  /** 땅에 까는 무늬 */
  ground: DataArrayTexture;
  /** 벽과 지붕을 비롯한 모든 무늬 */
  wall: DataArrayTexture;
  /** 빨강과 초록은 면이 기운 방향, 파랑은 유리인 정도, 투명도 자리는 유리 번호 */
  relief: DataArrayTexture;
}

/** 비스듬히 본 무늬를 또렷하게 하는 정도(1이면 하지 않는다)를 바꾼다. 그래픽 장치에 이미 올린 그림은 다시 올리지 않고 그 자리에서 고친다. */
export function sharpen(renderer: WebGLRenderer, textures: readonly Texture[], level: number): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const able = gl.getExtension('EXT_texture_filter_anisotropic');
  for (const texture of textures) {
    texture.anisotropy = level;
    const { __webglTexture: loaded } = renderer.properties.get(texture) as { __webglTexture?: WebGLTexture };
    if (!able || !loaded) continue;
    const kind = texture instanceof DataArrayTexture ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    renderer.state.bindTexture(kind, loaded);
    gl.texParameterf(kind, able.TEXTURE_MAX_ANISOTROPY_EXT, level);
  }
}

export function paintTextures(anisotropy: number): Textures {
  const wall = new Pile(WALL, LAYER_NAMES.length);
  const relief = new Pile(RELIEF, LAYER_NAMES.length);
  const ground = new Pile(GROUND, GROUND_LAYERS.length);
  // 벽이 새 종이처럼 고르지 않게 하는 때와 알갱이
  const next = random(402);
  const dirt = cloudy(WALL, [3, 7, 17], 401).map((v) => 0.93 + v * 0.1 + (next() - 0.5) * 0.05);
  const easel = { face: sheet(WALL), deep: sheet(RELIEF), shine: sheet(RELIEF) };
  const wide = { ...easel, face: sheet(GROUND) };
  const paint = (name: Layer, on: typeof easel) => PAINTERS[name](new Brush(on, LAYERS[name][0], LAYERS[name][1], seedOf(name)));

  LAYER_NAMES.forEach((name, layer) => {
    paint(name, easel);
    const from = easel.face.getImageData(0, 0, WALL, WALL).data;
    const clean = CLEAN.has(name);
    for (let y = 0; y < WALL; y++) {
      const to = wall.row(layer, y);
      const row = y * WALL;
      for (let x = 0; x < WALL; x++) {
        const k = clean ? 1 : dirt[row + x];
        for (let c = 0; c < 3; c++) wall.data[to + x * 4 + c] = Math.min(255, from[(row + x) * 4 + c] * k);
        wall.data[to + x * 4 + 3] = 255;
      }
    }
    tilt(relief, layer, easel.deep, easel.shine, LAYERS[name]);
  });
  GROUND_LAYERS.forEach((name, layer) => {
    paint(name, wide);
    const from = wide.face.getImageData(0, 0, GROUND, GROUND).data;
    for (let y = 0; y < GROUND; y++) ground.data.set(from.subarray(y * GROUND * 4, (y + 1) * GROUND * 4), ground.row(layer, y));
  });

  const textures = { ground: ground.build(anisotropy), wall: wall.build(anisotropy), relief: relief.build(Math.min(4, anisotropy)) };
  textures.ground.colorSpace = textures.wall.colorSpace = SRGBColorSpace;
  return textures;
}

/** 튀어나온 정도를 면이 기운 방향으로 바꾸어 유리 자리와 함께 담는다. */
function tilt(pile: Pile, layer: number, deep: CanvasRenderingContext2D, shine: CanvasRenderingContext2D, [w, h]: readonly [number, number]): void {
  const { size: n, data } = pile;
  const high = deep.getImageData(0, 0, n, n).data;
  const glass = shine.getImageData(0, 0, n, n).data;
  const [kx, ky] = [n / (4 * DEEP * w), n / (4 * DEEP * h)];
  for (let y = 0; y < n; y++) {
    const to = pile.row(layer, y);
    const [line, over, below] = [y * n, ((y + n - 1) % n) * n, ((y + 1) % n) * n];
    for (let x = 0; x < n; x++) {
      const gx = (high[(line + ((x + 1) % n)) * 4] - high[(line + ((x + n - 1) % n)) * 4]) * kx;
      const gy = (high[(over + x) * 4] - high[(below + x) * 4]) * ky;
      const long = Math.hypot(gx, gy, 1);
      const [i, k] = [to + x * 4, (line + x) * 4];
      data[i] = 128 - (gx / long) * 127;
      data[i + 1] = 128 - (gy / long) * 127;
      data[i + 2] = glass[k];
      data[i + 3] = glass[k + 1];
    }
  }
}
