/**
 * 차 안의 단추에 적힌 글자와 그림.
 * 그림판 한 장에 모두 그려 두고, 저마다의 자리에 얇은 딱지로 붙인다.
 */
import { AddEquation, BufferAttribute, BufferGeometry, CanvasTexture, CustomBlending, LinearFilter, LinearMipmapLinearFilter, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector3, type Matrix4, type Texture } from 'three';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
const FONT = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'NanumGothic', Arial, sans-serif";
const INK = '#dfe3e6';

const text = (ctx: CanvasRenderingContext2D, what: string, x: number, y: number, size: number, weight = 600, color = INK): void => {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillText(what, x, y);
};
/** 이어 그린 선 하나. 점은 [x, y]이다. */
const line = (ctx: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], width = 5, close = false): void => {
  ctx.lineWidth = width;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
  ctx.stroke();
};
const ring = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, from = 0, to = Math.PI * 2, width = 5): void => {
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, from, to);
  ctx.stroke();
};
/** 바람개비 날개 */
const fan = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void => {
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((k * Math.PI) / 2);
    ctx.beginPath();
    ctx.ellipse(r * 0.24, -r * 0.52, r * 0.27, r * 0.5, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
};
/** 김이 서리지 않게 하는 유리. 앞은 부채꼴, 뒤는 네모 */
const defrost = (ctx: CanvasRenderingContext2D, x: number, y: number, front: boolean): void => {
  const top = front ? [[-24, 14], [-19, -17], [0, -21], [19, -17], [24, 14]] : [[-23, 14], [-23, -18], [23, -18], [23, 14]];
  line(ctx, top.map(([a, b]) => [x + a, y + b] as const), 4, true);
  for (const k of [-10, 0, 10]) line(ctx, [[x + k, y + 24], [x + k - 4, y + 16], [x + k + 4, y + 6], [x + k, y - 3]], 3.4);
};

/** 이름마다 폭이 높이의 몇 배인지와 그리는 법. 높이는 96이다. */
const MARKS = {
  hazard: [1, (ctx) => {
    ctx.strokeStyle = '#ee3b30';
    ctx.lineJoin = 'round';
    line(ctx, [[48, 14], [86, 80], [10, 80]], 7, true);
    line(ctx, [[48, 39], [65, 69], [31, 69]], 5, true);
  }],
  climate: [5.2, (ctx, w) => {
    for (const x of [88, w - 88]) text(ctx, 'AUTO', x, 28, 21, 700, '#ffb256');
    defrost(ctx, 88, 66, true);
    defrost(ctx, w - 88, 66, false);
    text(ctx, 'A/C', w / 2 - 74, 28, 22, 700);
    text(ctx, 'SYNC', w / 2 + 76, 28, 21, 700);
    ctx.fillStyle = INK;
    fan(ctx, w / 2, 27, 18);
    for (let k = 0; k < 7; k++) {
      ctx.fillStyle = k < 3 ? '#7cc4ff' : '#4a4f54';
      ctx.fillRect(w / 2 - 66 + k * 20, 72 - k * 2.6, 12, 8 + k * 2.6);
    }
  }],
  warm: [2, (ctx, w) => text(ctx, '22.0', w / 2, 50, 66, 600, '#f2f4f6')],
  trunk: [1, (ctx) => {
    line(ctx, [[8, 66], [8, 50], [24, 46], [36, 32], [60, 32], [68, 46], [88, 50], [88, 66]], 5);
    line(ctx, [[66, 40], [84, 14]], 5);
    ring(ctx, 28, 68, 8);
    ring(ctx, 70, 68, 8);
    line(ctx, [[40, 68], [58, 68]], 5);
  }],
  skid: [1, (ctx) => {
    line(ctx, [[26, 40], [32, 22], [64, 22], [70, 40]], 5);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(18, 40, 60, 18, 6);
    ctx.stroke();
    for (const x of [30, 58]) line(ctx, [[x, 66], [x + 10, 73], [x - 2, 80], [x + 8, 88]], 4.5);
  }],
  dim: [1, (ctx) => {
    ring(ctx, 48, 48, 14);
    for (let k = 0; k < 8; k++) line(ctx, [[48 + Math.cos((k * Math.PI) / 4) * 24, 48 + Math.sin((k * Math.PI) / 4) * 24], [48 + Math.cos((k * Math.PI) / 4) * 36, 48 + Math.sin((k * Math.PI) / 4) * 36]], 5);
  }],
  start: [1, (ctx, w) => {
    text(ctx, 'ENGINE', w / 2, 24, 17, 700);
    text(ctx, 'START', w / 2, 49, 24, 700);
    text(ctx, 'STOP', w / 2, 74, 20, 700);
  }],
  airbag: [4.4, (ctx, w) => text(ctx, 'AIRBAG', w / 2, 50, 74, 700, 'rgba(92, 88, 82, 0.95)')],
  warning: [1.7, (ctx, w, h) => {
    ctx.fillStyle = '#f0d43a';
    ctx.fillRect(4, 4, w - 8, 24);
    ctx.fillStyle = '#f4f2ec';
    ctx.fillRect(4, 28, w - 8, h - 32);
    text(ctx, '경고', w / 2, 17, 18, 800, '#141414');
    ctx.fillStyle = '#6d6d6a';
    for (let k = 0; k < 5; k++) ctx.fillRect(66, 36 + k * 10, w - 82 - (k % 2) * 14, 4);
    ctx.strokeStyle = '#c8281e';
    ring(ctx, 36, 60, 20, 0, Math.PI * 2, 5);
    line(ctx, [[22, 46], [50, 74]], 5);
  }],
  window: [1, (ctx) => {
    line(ctx, [[14, 76], [14, 44], [40, 18], [82, 18], [82, 76]], 6, true);
    line(ctx, [[14, 48], [82, 48]], 5);
    line(ctx, [[48, 30], [48, 66]], 5);
    line(ctx, [[39, 57], [48, 67], [57, 57]], 5);
  }],
  lock: [1, (ctx) => {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(22, 44, 52, 38, 6);
    ctx.fill();
    ring(ctx, 48, 40, 17, Math.PI, 0, 7);
  }],
  mirror: [1, (ctx) => {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(14, 26, 54, 40, 12);
    ctx.stroke();
    line(ctx, [[68, 58], [84, 72]], 7);
  }],
  plus: [1, (ctx) => { line(ctx, [[22, 48], [74, 48]], 9); line(ctx, [[48, 22], [48, 74]], 9); }],
  minus: [1, (ctx) => line(ctx, [[22, 48], [74, 48]], 9)],
  mode: [2, (ctx, w) => text(ctx, 'MODE', w / 2, 50, 50, 700)],
  resume: [2, (ctx, w) => text(ctx, 'RES+', w / 2, 50, 50, 700)],
  set: [2, (ctx, w) => text(ctx, 'SET−', w / 2, 50, 50, 700)],
  cruise: [1, (ctx) => {
    ring(ctx, 48, 58, 32, Math.PI, 0, 6);
    line(ctx, [[48, 58], [66, 36]], 6);
    line(ctx, [[12, 74], [84, 74]], 6);
  }],
  lane: [1, (ctx) => {
    line(ctx, [[20, 84], [34, 14]], 6);
    line(ctx, [[76, 84], [62, 14]], 6);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(36, 44, 24, 30, 6);
    ctx.stroke();
  }],
  phone: [1, (ctx) => {
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(26, 26);
    ctx.quadraticCurveTo(30, 66, 70, 70);
    ctx.stroke();
    line(ctx, [[20, 30], [34, 22]], 13);
    line(ctx, [[66, 76], [74, 62]], 13);
  }],
  voice: [1, (ctx) => {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(38, 14, 20, 40, 10);
    ctx.fill();
    ring(ctx, 48, 44, 22, 0, Math.PI, 5);
    line(ctx, [[48, 66], [48, 82]], 5);
  }],
  star: [1, (ctx) => {
    ctx.fillStyle = INK;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const [a, r] = [(k * Math.PI) / 5 - Math.PI / 2, k % 2 ? 15 : 36];
      ctx.lineTo(48 + Math.cos(a) * r, 50 + Math.sin(a) * r);
    }
    ctx.fill();
  }],
  ara: [3.4, (ctx, w) => {
    const shine = ctx.createLinearGradient(0, 10, 0, 86);
    shine.addColorStop(0, '#f3f4f5');
    shine.addColorStop(0.5, '#a9adb1');
    shine.addColorStop(1, '#dfe1e3');
    ctx.strokeStyle = shine;
    ctx.lineJoin = 'miter';
    const wide = 66;
    [0, 1, 2].forEach((k) => {
      const x = w / 2 + (k - 1) * 96;
      if (k === 1) {
        line(ctx, [[x - wide / 2, 84], [x - wide / 2, 16], [x + wide / 2, 16], [x + wide / 2, 52], [x - wide / 2 + 6, 52]], 11);
        line(ctx, [[x, 52], [x + wide / 2, 84]], 11);
      } else line(ctx, [[x - wide / 2, 84], [x, 14], [x + wide / 2, 84]], 11);
    });
  }],
} satisfies Record<string, [aspect: number, draw: Draw]>;

export type MarkName = keyof typeof MARKS;
export interface Mark {
  name: MarkName;
  /** 딱지의 가운데. 앞면이 +z, 위가 +y를 본다. */
  at: Matrix4;
  /** 높이(m) */
  size: number;
}
export type Marks = Mark[];

const [WIDE, TALL, GAP] = [1536, 512, 6];
const LINE = 96;

/** 이름마다 그림판에서 차지하는 자리. 왼쪽 위부터 차례로 놓는다. */
const CELLS = (() => {
  const cells = new Map<MarkName, { x: number; y: number; w: number }>();
  let [x, y] = [GAP, GAP];
  for (const [name, [aspect]] of Object.entries(MARKS).sort((a, b) => b[1][0] - a[1][0]) as [MarkName, [number, Draw]][]) {
    const w = Math.round(aspect * LINE);
    if (x + w + GAP > WIDE) [x, y] = [GAP, y + LINE + GAP];
    cells.set(name, { x, y, w });
    x += w + GAP;
  }
  if (y + LINE > TALL) throw new Error('딱지를 그릴 자리가 모자란다');
  return cells;
})();

/** 모든 글자와 그림을 그린 그림판 */
export function markSheet(sharp: number): Texture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [WIDE, TALL];
  const ctx = canvas.getContext('2d')!;
  for (const [name, { x, y, w }] of CELLS) {
    ctx.save();
    ctx.translate(x, y);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    (MARKS[name][1] as Draw)(ctx, w, LINE);
    ctx.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.premultiplyAlpha = true;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = sharp;
  return texture;
}

/** 딱지들을 한 모양으로 모은다. */
export function buildMarks(marks: Marks): BufferGeometry {
  const [spots, uvs, index]: [number[], number[], number[]] = [[], [], []];
  for (const { name, at, size } of marks) {
    const { x, y, w } = CELLS.get(name)!;
    const i = spots.length / 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      spots.push(...new Vector3(((a - 0.5) * size * w) / LINE, (b - 0.5) * size, 0).applyMatrix4(at).toArray());
      uvs.push((x + a * w) / WIDE, 1 - (y + (1 - b) * LINE) / TALL);
    }
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
  shape.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  shape.setIndex(index);
  return shape;
}

export const markSkin = (map: Texture): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms: { map: { value: map } },
    vertexShader: 'varying vec2 vUv;\nvoid main() {\n  vUv = uv;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: 'uniform sampler2D map;\nvarying vec2 vUv;\nvoid main() {\n  gl_FragColor = texture2D(map, vUv) * 0.86;\n}',
  });
