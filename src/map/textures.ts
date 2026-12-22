/** 벽, 땅, 지붕 무늬를 그림판(canvas)에 그려 층층이 묶는다. 사진이나 실제 상표는 쓰지 않는다. */
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { Brush, cloudy, DEEP } from './brush';
import { GROUND_LAYERS, LAYERS, LAYER_NAMES, type Layer } from './layers';
import { random, seedOf } from './random';

/** 무늬 한 장의 점 수: 땅, 벽, 벽의 튀어나온 정도 */
const GROUND = 1024;
const WALL = 768;
const RELIEF = 512;

type Painter = (b: Brush) => void;

/** 업종 이름만 쓴다. 실제 가게 이름은 지도에 있는 것만 따로 간판으로 단다. */
const TRADES = [
  '약국', '편의점', '카페', '부동산', '치킨', '분식', '세탁소', '헤어샵', '안경', '정육점', '떡집', '김밥',
  '과일', '꽃집', '문구', '호프', '횟집', '반찬', '국밥', '칼국수', '철물', '슈퍼', '마트', '네일',
];
const UPPER = [
  '영어학원', '수학학원', '태권도', '피아노', '치과', '한의원', '내과', '스터디카페', '필라테스', '미술학원',
  'PC방', '당구장', '노래연습장', '헬스', '스크린골프', '공인중개사', '법무사', '세무회계', '독서실', '발레',
];
const BOARD = [
  ['#1f5fae', '#ffffff'], ['#c8322b', '#ffffff'], ['#f2c230', '#2a2a2a'], ['#ffffff', '#1c4f9c'], ['#2c8a4b', '#ffffff'],
  ['#ffffff', '#c02a2a'], ['#3b3b3f', '#ffffff'], ['#f08a24', '#ffffff'], ['#ffffff', '#1f6b3a'], ['#6a3f8f', '#ffffff'],
] as const;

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

const SMALL: Partial<Record<string, string>> = {
  약국: '처방 조제', 편의점: '24시간', 카페: 'COFFEE', 부동산: '매매 전세 월세', 치킨: '포장 배달', 분식: '떡볶이 순대',
  세탁소: '운동화 이불', 헤어샵: 'HAIR', 안경: '콘택트렌즈', 정육점: '한우 한돈', 떡집: '당일 제조', 김밥: '포장 환영',
  과일: '당일 입고', 꽃집: 'FLOWER', 문구: '복사 팩스', 호프: '생맥주', 횟집: '자연산', 반찬: '매일 새로', 국밥: '24시 영업',
  칼국수: '손칼국수', 철물: '공구 전기', 슈퍼: '생필품', 마트: '할인', 네일: 'NAIL',
};
const GOODS = ['#c8443a', '#d8a12c', '#4f8a4a', '#3b6ea8', '#e3ddd0', '#b9632f', '#7d4f86', '#efe7d2', '#8fb0b8', '#d77f8c'];

/** 가게 하나. 유리문 안쪽으로 진열대와 불빛이 보인다. */
function shop(b: Brush, x: number, w: number): void {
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

function storefront(b: Brush): void {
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
function film(b: Brush, text: string, x: number, y: number, w: number): void {
  const letters = [...text].slice(0, 4);
  const color = b.pick(['rgba(255,255,255,0.92)', 'rgba(248,214,72,0.92)', 'rgba(240,96,72,0.9)', 'rgba(150,214,255,0.92)']);
  letters.forEach((c, i) => b.text(c, x + (w * (i + 0.5)) / letters.length, y, 0.62, color, 0.7));
}

function shopFront(b: Brush, wall: string, pier: string): void {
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
function streaks(b: Brush, count: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    const [x, top, long] = [b.range(0, b.w), b.range(b.h * 0.3, b.h), b.range(0.6, 2.4)];
    b.fade(x, top, b.range(0.03, 0.22), top - long, '84,78,68', strength * b.next());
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
};

/** 색이 고르기만 해야 하는 무늬 */
const CLEAN: ReadonlySet<Layer> = new Set(['plain', 'asphalt', 'grass', 'soil']);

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
