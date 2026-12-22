/** 상가 벽 무늬: 업종마다 다른 1층 유리창 안의 모습과 위층 창문. 간판은 따로 단다. */
import type { Brush } from './brush';
import type { Room } from './layers';

const GOODS = ['#c8443a', '#d8a12c', '#4f8a4a', '#3b6ea8', '#e3ddd0', '#b9632f', '#7d4f86', '#efe7d2', '#8fb0b8', '#d77f8c'];
const CLOTHES = ['#e9e4d8', '#3d4a63', '#a63d45', '#7f9aa8', '#d9b99b', '#2e2f33', '#c7cdd1', '#6e8b6a'];

/** 가게 안의 빛깔: [색상, 진하기, 천장 쪽 밝기, 바닥 쪽 밝기] */
const GLOW: Record<Room, readonly [number, number, number, number]> = {
  eat: [30, 34, 50, 21],
  cafe: [34, 36, 54, 23],
  mart: [52, 12, 78, 46],
  clinic: [150, 8, 80, 50],
  office: [42, 8, 64, 34],
  beauty: [18, 14, 68, 32],
  wash: [204, 14, 74, 42],
  goods: [40, 18, 68, 36],
  empty: [36, 6, 24, 12],
};

/** 유리창 안쪽. 왼쪽 아래가 (x, 0)이고 폭은 w */
type Furnish = (b: Brush, x: number, w: number) => void;

function dot(b: Brush, x: number, y: number, r: number, color: string): void {
  b.ctx.fillStyle = color;
  b.ctx.beginPath();
  b.ctx.arc(x, y, r, 0, Math.PI * 2);
  b.ctx.fill();
}

function glow(b: Brush, x: number, y: number, r: number, color: string, strength: number): void {
  const g = b.ctx.createRadialGradient(x, y, 0.01, x, y, r);
  g.addColorStop(0, `rgba(${color},${strength})`);
  g.addColorStop(1, `rgba(${color},0)`);
  b.rect(x - r, y - r, r * 2, r * 2, g);
}

/** 진열대. heights마다 한 단이고 물건을 빽빽하게 놓는다. */
function shelves(b: Brush, x: number, w: number, heights: readonly number[], colors: readonly string[], [low, high]: readonly [number, number], full = 0.9): void {
  for (const y of heights) {
    b.rect(x, y, w, 0.035, 'rgba(60,56,50,0.7)');
    for (let k = x + 0.03; k < x + w - 0.08; ) {
      const size = b.range(0.06, 0.15);
      if (b.next() < full) {
        const tall = b.range(low, high);
        b.rect(k, y + 0.035, size, tall, b.pick(colors));
        b.rect(k, y + 0.035 + tall * 0.45, size, tall * 0.22, 'rgba(255,255,255,0.35)');
      }
      k += size + 0.015;
    }
  }
}

function table(b: Brush, x: number, w: number, top: string): void {
  for (const [at, way] of [[x - 0.26, 1], [x + w + 0.21, -1]] as const) {
    b.rect(at, 0.12, 0.05, 0.86, '#2b2420');
    b.rect(way > 0 ? at : at - 0.21, 0.46, 0.26, 0.05, '#4a3a2e');
  }
  b.rect(x + w / 2 - 0.04, 0.12, 0.08, 0.6, '#33281f');
  b.rect(x, 0.72, w, 0.06, top);
  for (const k of [0.2, 0.5, 0.74]) b.rect(x + w * k, 0.78, 0.07, b.range(0.06, 0.16), b.pick(['#e9e4d8', '#c8443a', '#8fb0b8', '#d8a12c']));
}

const lines = (b: Brush, x: number, y: number, w: number, count: number, color: string): void => {
  for (let k = 0; k < count; k++) b.rect(x, y - k * 0.075, w * b.range(0.55, 1), 0.03, color);
};

const FURNISH: Record<Room, Furnish> = {
  eat: (b, x, w) => {
    for (let k = x; k < x + w; k += 0.22) b.rect(k, 0.5, 0.015, 1.5, 'rgba(40,22,10,0.35)');
    b.rect(x + 0.25, 1.12, 1.2, 0.36, '#efe4c8');
    lines(b, x + 0.32, 1.4, 1, 3, 'rgba(60,40,30,0.75)');
    for (const at of [0.42, 1.62, 2.72]) table(b, x + at, 0.62, '#a87246');
    // 유리에 붙인 음식 사진
    for (let k = 0; k < 6; k++) {
      const at = x + 0.08 + k * ((w - 0.1) / 6);
      b.rect(at, 1.56, 0.5, 0.36, b.pick(['#f4ead2', '#d9402f', '#f3c437', '#f4ead2']));
      dot(b, at + 0.25, 1.74, 0.13, '#fbfaf5');
      dot(b, at + 0.25, 1.74, 0.09, b.pick(['#b5442a', '#c98a35', '#7a8f45', '#d9723c']));
    }
  },
  cafe: (b, x, w) => {
    b.rect(x, 0.5, w, 1.5, 'rgba(214,186,146,0.25)');
    b.rect(x + 1.75, 0.12, w - 1.91, 0.93, '#77503a');
    for (let k = 1.8; k < w - 0.2; k += 0.17) b.rect(x + k, 0.12, 0.02, 0.93, 'rgba(30,16,8,0.4)');
    b.rect(x + 1.7, 1.05, 1.75, 0.06, '#e2d2b4');
    b.rect(x + 1.95, 1.11, 0.5, 0.3, '#c3c8cb');
    b.rect(x + 1.95, 1.2, 0.5, 0.05, '#3c4146');
    b.rect(x + 2.7, 1.11, 0.6, 0.27, 'rgba(236,244,247,0.7)');
    shelves(b, x + 2.74, 0.52, [1.12], ['#c98a35', '#e6c98d', '#8a4f2c', '#f1e3c4'], [0.06, 0.12]);
    b.rect(x + 1.8, 1.5, 1.6, 0.36, '#27282a');
    for (const k of [1.88, 2.42, 2.96]) lines(b, x + k, 1.79, 0.38, 4, 'rgba(244,240,228,0.85)');
    table(b, x + 0.55, 0.55, '#d3b083');
    for (let k = 0; k < 26; k++) dot(b, x + 0.16 + b.range(-0.14, 0.2), 0.62 + b.range(-0.24, 0.5), b.range(0.05, 0.1), b.pick(['#4e7a45', '#6a9a57', '#3a5f38']));
    b.rect(x + 0.06, 0.12, 0.26, 0.26, '#d8cfc0');
    for (const k of [0.8, 1.5, 2.2, 2.9]) {
      b.rect(x + k - 0.008, 1.7, 0.016, 0.3, '#2a2622');
      b.rect(x + k - 0.09, 1.6, 0.18, 0.1, '#2f2a26');
      glow(b, x + k, 1.56, 0.3, '255,216,150', 0.9);
    }
  },
  mart: (b, x, w) => {
    shelves(b, x + 0.05, w - 1.1, [0.2, 0.55, 0.9, 1.25], GOODS, [0.14, 0.28]);
    // 음료 냉장고
    b.rect(x + w - 1, 0.12, 0.95, 1.72, '#dff0f6');
    shelves(b, x + w - 0.97, 0.89, [0.2, 0.54, 0.88, 1.22, 1.55], ['#3b6ea8', '#4f8a4a', '#d8a12c', '#c8443a', '#e9f0ee'], [0.18, 0.25], 1);
    b.rect(x + w - 0.54, 0.12, 0.03, 1.72, '#8b979c');
    // 할인 전단
    for (let k = 0; k < 4; k++) {
      const at = x + 0.12 + k * 0.62;
      b.rect(at, 1.5, 0.52, 0.38, b.pick(['#f6d32f', '#e33e2c', '#f6d32f', '#fbfaf5']));
      lines(b, at + 0.06, 1.8, 0.4, 3, 'rgba(120,20,16,0.8)');
    }
  },
  clinic: (b, x, w) => {
    shelves(b, x + 0.1, w - 0.2, [0.86, 1.14, 1.42, 1.68], ['#fbfbf8', '#e8f1ec', '#bcd9c6', '#a9c9dd', '#f4e9c9', '#e7b9b0'], [0.12, 0.22]);
    b.rect(x + 0.3, 0.12, w - 0.6, 0.66, '#f3f4f1');
    b.rect(x + 0.3, 0.75, w - 0.6, 0.05, '#c3cdc8');
    b.rect(x, 0.86, w, 0.16, 'rgba(66,150,96,0.75)');
    b.rect(x + 0.24, 1.36, 0.42, 0.14, '#2f9a58');
    b.rect(x + 0.38, 1.22, 0.14, 0.42, '#2f9a58');
  },
  office: (b, x) => {
    b.rect(x + 2, 0.66, 1.3, 0.05, '#d9d2c4');
    for (const k of [2.1, 2.75]) b.rect(x + k, 0.74, 0.42, 0.3, '#23272b');
    b.rect(x + 2.05, 0.12, 1.2, 0.54, 'rgba(120,112,100,0.6)');
    // 유리에 빼곡히 붙인 매물 종이
    for (let j = 0; j < 5; j++) {
      for (let i = 0; i < 9; i++) {
        if (b.next() < 0.16 || (i > 4 && j < 3)) continue;
        const [at, y] = [x + 0.08 + i * 0.385, 0.2 + j * 0.34];
        b.rect(at, y, 0.33, 0.29, b.pick(['#fbfaf4', '#fbfaf4', '#f8efb8', '#e4eef7', '#fbe0d6']));
        b.rect(at + 0.03, y + 0.21, 0.27, 0.05, b.pick(['#c8322b', '#1f5fae', '#2c8a4b']));
        lines(b, at + 0.03, y + 0.15, 0.24, 2, 'rgba(50,52,58,0.7)');
      }
    }
  },
  beauty: (b, x, w) => {
    for (const k of [0.35, 1.45, 2.55]) {
      b.rect(x + k - 0.05, 0.78, 0.8, 1.02, '#efe6da');
      b.rect(x + k, 0.83, 0.7, 0.92, '#b9cbd2');
      b.fade(x + k, 1.75, 0.7, 0.9, '255,255,255', 0.6);
      for (const y of [0.9, 1.12, 1.34, 1.56]) for (const e of [-0.02, 0.72]) dot(b, x + k + e, y, 0.035, '#fff6da');
      b.rect(x + k + 0.14, 0.42, 0.42, 0.52, '#2a2527');
      b.rect(x + k + 0.31, 0.12, 0.08, 0.3, '#a9adb0');
    }
    // 유리에 붙인 옅은 띠와 문 옆의 둥근 등
    b.rect(x, 0.12, w, 0.3, 'rgba(238,230,226,0.6)');
    b.rect(x + w - 0.24, 0.9, 0.16, 0.8, '#f7f7f4');
    for (let k = 0; k < 5; k++) b.rect(x + w - 0.24, 0.92 + k * 0.16, 0.16, 0.07, k % 2 ? '#2a5fae' : '#c8322b');
  },
  wash: (b, x, w) => {
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 4; i++) {
        const [at, y] = [x + w - 2.62 + i * 0.64, 0.14 + j * 0.74];
        b.rect(at, y, 0.6, 0.7, '#eef1f2');
        b.rect(at, y + 0.58, 0.6, 0.1, '#5d7f9a');
        dot(b, at + 0.3, y + 0.3, 0.23, '#9aa7ae');
        dot(b, at + 0.3, y + 0.3, 0.19, '#27323a');
        b.rect(at + 0.18, y + 0.2, 0.24, 0.08, b.pick(CLOTHES));
      }
    }
    // 비닐을 씌워 걸어 둔 옷
    b.rect(x + 0.05, 1.7, w - 0.1, 0.03, '#7d8589');
    for (let k = x + 0.1; k < x + 0.85; k += 0.12) {
      const tall = b.range(0.7, 1.1);
      b.rect(k, 1.7 - tall, 0.1, tall, b.pick(CLOTHES));
      b.rect(k + 0.07, 1.7 - tall, 0.03, tall, 'rgba(255,255,255,0.4)');
    }
  },
  goods: (b, x, w) => {
    shelves(b, x + 0.1, w - 0.2, [1.05, 1.42], GOODS, [0.12, 0.26], 0.8);
    // 창가에 내놓은 상품
    for (let k = 0; k < 7; k++) {
      const at = x + 0.24 + k * 0.5;
      b.rect(at - 0.15, 0.12, 0.3, b.range(0.18, 0.42), b.pick(['#e8e2d6', '#c9b99c', '#d4d9db']));
      for (let n = 0; n < 9; n++) dot(b, at + b.range(-0.16, 0.16), 0.6 + b.range(-0.16, 0.2), b.range(0.05, 0.09), b.pick(['#d9556b', '#f2c94c', '#4e8a4a', '#f4efe6', '#8d5fae', '#e9853c', '#5c9a5a']));
    }
    b.rect(x + 0.1, 1.72, w - 0.2, 0.18, 'rgba(250,246,236,0.8)');
    lines(b, x + 0.3, 1.8, 1.6, 1, 'rgba(180,50,60,0.8)');
  },
  empty: (b, x, w) => {
    // 내린 셔터와 빈 가게를 알리는 종이
    b.rect(x, 0.1, w, 1.92, '#a7abac');
    for (let y = 0.1; y < 2; y += 0.095) {
      b.rect(x, y, w, 0.03, '#868a8b');
      b.rect(x, y + 0.05, w, 0.02, '#c3c6c6');
    }
    b.rect(x + 0.9, 0.95, 1.7, 0.6, '#fbfaf4');
    b.text('임대 문의', x + 1.75, 1.25, 0.32, '#c22a22', 1.5);
  },
};

const FRAMES: Record<Room, string> = {
  eat: '#4b382b',
  cafe: '#2f2a27',
  mart: '#c9cdce',
  clinic: '#eceeed',
  office: '#c4c8ca',
  beauty: '#3a3b3e',
  wash: '#d9dcdd',
  goods: '#5a5f63',
  empty: '#8f9394',
};

/** 가게 한 칸(폭 4m). 유리문 안쪽으로 가게 안이 보인다. */
function shop(b: Brush, x: number, room: Room): void {
  const [left, wide] = [x + 0.22, 3.56];
  const frame = FRAMES[room];
  const [hue, rich, high, low] = GLOW[room];
  b.raise(left, 0.1, wide, 1.92, -0.12);
  const inside = b.ctx.createLinearGradient(0, 2, 0, 0.1);
  inside.addColorStop(0, `hsl(${hue} ${rich}% ${high}%)`);
  inside.addColorStop(0.6, `hsl(${hue} ${rich}% ${(high + low) / 2}%)`);
  inside.addColorStop(1, `hsl(${hue} ${rich * 0.7}% ${low}%)`);
  b.rect(left, 0.1, wide, 1.92, inside);
  b.ctx.save();
  b.ctx.beginPath();
  b.ctx.rect(left, 0.1, wide, 1.92);
  b.ctx.clip();
  FURNISH[room](b, left, wide);
  if (room !== 'empty') for (let k = left + 0.4; k < left + wide; k += 0.92) glow(b, k, 1.95, 0.36, room === 'eat' || room === 'cafe' ? '255,224,166' : '255,252,240', 0.95);
  b.ctx.restore();
  b.fade(left, 2.02, wide, 1.7, '10,12,16', 0.5);
  if (room !== 'empty') {
    const door = 1 + Math.floor(b.next() * 2);
    for (let i = 0; i < 4; i++) {
      const at = left + (wide * i) / 4;
      b.glass(at + 0.03, 0.12, wide / 4 - 0.06, 1.86, 0.62);
      if (i !== door) continue;
      b.rect(at + 0.05, 0.1, wide / 4 - 0.1, 0.16, frame);
      b.rect(at + 0.12, 0.76, 0.04, 0.56, '#e9ebec');
      b.rect(at + 0.3, 1.12, 0.36, 0.2, '#fbfaf4');
      b.text('영업중', at + 0.48, 1.22, 0.11, '#2b5a9c', 0.32);
      b.raise(at + 0.12, 0.76, 0.04, 0.56, 0);
    }
    for (let i = 0; i <= 4; i++) {
      b.rect(left + (wide * i) / 4 - 0.03, 0.1, 0.06, 1.92, frame);
      b.raise(left + (wide * i) / 4 - 0.03, 0.1, 0.06, 1.92, -0.05);
    }
  }
  b.rect(left, 0.06, wide, 0.07, frame);
  b.rect(left, 1.97, wide, 0.06, frame);
}

/** 1층 가게 세 칸 */
export function storefront(b: Brush, rooms: readonly Room[]): void {
  b.fill('#bdb8ae');
  for (let y = 0; y < 3; y += 0.5) b.rect(0, y, 12, 0.012, 'rgba(70,66,60,0.4)');
  b.rect(0, 0, 12, 0.1, '#6b6863');
  rooms.forEach((room, i) => shop(b, i * 4, room));
}

/** 물 얼룩이 흘러내린 벽 */
export function streaks(b: Brush, count: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    const [x, top, long] = [b.range(0, b.w), b.range(b.h * 0.3, b.h), b.range(0.6, 2.4)];
    b.fade(x, top, b.range(0.03, 0.22), top - long, '84,78,68', strength * b.next());
  }
}

/** 창에 붙인 색 띠 */
function film(b: Brush, x: number, y: number, w: number): void {
  if (b.next() < 0.3) b.rect(x, y, w, b.pick([0.3, 0.45, 1.5]), b.pick(['rgba(52,104,176,0.4)', 'rgba(226,184,48,0.4)', 'rgba(74,140,92,0.4)', 'rgba(236,238,236,0.5)']));
}

/** 상가 위층 두 층. 창문 아래의 빈 자리(바닥에서 0.2~1.05m)에 간판을 단다. */
export const UPSTAIRS: Record<'panel' | 'ribbon' | 'tile', (b: Brush) => void> = {
  /** 밝은 판을 붙이고 칸마다 기둥이 있는 벽 */
  panel: (b) => {
    b.fill('#ece8df');
    for (let k = 0; k < 6; k += 0.6) b.rect(0, k, 12, 0.012, 'rgba(80,74,66,0.22)');
    for (const y of [0, 3]) {
      for (const x of [0.4, 4.4, 8.4]) {
        b.window(x, y + 1.15, 3.2, 1.55, { panes: 4, frame: '#6d747a' });
        film(b, x, y + 1.15, 3.2);
      }
    }
    for (const x of [0, 4, 8]) {
      b.rect(x, 0, 0.32, 6, '#cfc8bb');
      b.rect(x + 0.32, 0, 0.05, 6, 'rgba(20,22,26,0.2)');
      b.raise(x, 0, 0.32, 6, 0.12);
    }
    streaks(b, 14, 0.18);
  },
  /** 층마다 창이 길게 이어지는 금속판 벽 */
  ribbon: (b) => {
    b.fill('#dfe2e4');
    for (const y of [0, 3]) {
      for (let x = 0; x < 12; x += 1.5) b.rect(x, y, 0.018, 3, 'rgba(70,78,86,0.45)');
      b.rect(0, y + 0.55, 12, 0.015, 'rgba(70,78,86,0.35)');
      b.window(0.02, y + 1.15, 11.96, 1.6, { panes: 10, frame: '#3f464c' });
      for (const x of [0, 4.8, 8.4]) film(b, x, y + 1.15, 2.4);
    }
    b.fade(0, 6, 12, 5.8, '20,24,30', 0.25);
  },
  /** 창이 둘씩 난 벽돌색 타일 벽과 에어컨 바깥 기계 */
  tile: (b) => {
    b.fill('#cdae92');
    for (let y = 0; y < 6; y += 0.1) {
      b.rect(0, y, 12, 0.014, 'rgba(96,66,46,0.4)');
      for (let x = (Math.round(y * 10) % 2) * 0.15; x < 12; x += 0.3) {
        if (b.next() < 0.5) b.rect(x, y + 0.014, 0.29, 0.086, b.pick(['rgba(255,240,220,0.16)', 'rgba(120,70,44,0.16)', 'rgba(90,56,40,0.1)']));
      }
    }
    for (const y of [0, 3]) {
      for (const x of [0.35, 2.15, 4.35, 6.15, 8.35, 10.15]) {
        b.window(x, y + 1.15, 1.5, 1.5, { frame: '#eceeee' });
        film(b, x, y + 1.15, 1.5);
      }
      for (const x of [0, 4, 8]) {
        if (b.next() < 0.45) continue;
        b.slab(x + 3.76, y + 1.2, 0.42, 0.6, '#d9dbda', 0.25);
        dot(b, x + 3.97, y + 1.5, 0.16, '#6c7276');
      }
    }
  },
};
